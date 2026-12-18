import { useEffect, useRef, useState } from 'react'
import { chargerCreditsReseau } from '../services/creditsReseauService.js'
import { getStorageKey } from '../config/clientIsolation.js'
import { businessDateKey } from '../utils/businessDate.js'
import { useEnLigne } from './useEnLigne.js'

/**
 * Les crédits du réseau pour le client désigné (spec 2026-12-15-credits-reseau).
 *
 * ⚠ RIEN N'ATTEND CETTE RÉPONSE. Elle part en fond ; le formulaire reste
 *   utilisable, et la caisse ne bloque rien sur un crédit ailleurs.
 *
 * ⚠ CHAQUE APPEL COÛTE ~3 LECTURES (profil, boutique active, requête). D'où :
 *   · une PAUSE de 400 ms : un numéro de huit chiffres tapé au clavier passe
 *     par sept chiffres, qui feraient sinon un appel pour rien ;
 *   · une MÉMOIRE d'une minute : le même client redésigné ne refait pas
 *     d'appel. Au-delà, elle n'est plus lue : un crédit payé entre-temps
 *     s'afficherait encore.
 *
 * ⚠ HORS LIGNE, RIEN (décision de l'utilisateur, 2026-12-16) : pas d'appel,
 *   pas de message, l'écran reste comme avant. Seul un crédit appris il y a
 *   moins d'une minute reste affiché : c'est une information, pas un message.
 *
 * ⚠ EN LIGNE, LE SILENCE SE LIRAIT « AUCUN CRÉDIT ». D'où `verification` pour
 *   une réponse qui tarde (passé 1,5 s : en deçà, une ligne qui clignoterait à
 *   chaque client serait du bruit), et `non-verifie` pour un échec.
 */

const MEMOIRE_MS = 60_000
const PAUSE_MS = 400
const ATTENTE_VISIBLE_MS = 1500

/** cle → { valeur, a } : les réponses de la dernière minute, pour tout le poste. */
const memoire = new Map()

/** Vide la mémoire : une opération vient d'être enregistrée, la réponse d'avant peut être fausse. */
export function oublierCreditsReseau() {
  memoire.clear()
}

/**
 * Le badge de remboursement de chaque client, pour la journée de la boutique
 * (spec 2026-12-18-statistiques-client §10.2) : `{ jour, parClient }`.
 *
 * ⚠ UNE AUTRE MÉMOIRE QUE CELLE DES CRÉDITS, ET `oublierCreditsReseau` NE LA
 *   VIDE PAS. Un crédit payé change à la minute ; un badge est une moyenne de
 *   30 jours, qui ne bouge pas d'une opération à l'autre. La garder la journée
 *   évite une lecture par client servi, et le badge reste affiché hors ligne.
 *
 * ⚠ GARDÉE AUSSI SUR LE POSTE. Un Android modeste tue l'appli en arrière-plan :
 *   en mémoire seulement, le badge disparaîtrait au rechargement hors ligne, et
 *   en ligne il serait relu. Le stockage peut manquer (navigation privée,
 *   plein) : la mémoire de l'appli ouverte suffit alors.
 */
const CLE_BADGES = getStorageKey('badges_remboursement_v1')
let badges = null

/** La mémoire du jour, relue du poste au premier besoin ou au changement de jour. */
const badgesDuJour = () => {
  const jour = businessDateKey()
  if (badges?.jour === jour) return badges
  badges = { jour, parClient: {} }
  try {
    const garde = JSON.parse(localStorage.getItem(CLE_BADGES) ?? 'null')
    if (garde?.jour === jour && garde.parClient && typeof garde.parClient === 'object') badges.parClient = { ...garde.parClient }
  } catch { /* illisible ou bloqué : la journée repart de zéro */ }
  return badges
}

const garderBadge = (clientId, badge) => {
  const memoireDuJour = badgesDuJour()
  memoireDuJour.parClient[clientId] = badge
  try {
    localStorage.setItem(CLE_BADGES, JSON.stringify(memoireDuJour))
  } catch { /* plein ou bloqué : gardé le temps que l'appli reste ouverte */ }
}

/** Vide la mémoire des badges (les tests, qui partent d'un poste neuf). */
export function oublierBadgesRemboursement() {
  badges = null
  try { localStorage.removeItem(CLE_BADGES) } catch { /* rien à vider */ }
}

/** Le badge connu aujourd'hui pour ce client, ou `undefined` s'il ne l'est pas. */
const badgeDuJour = (clientId) => {
  if (!clientId) return undefined
  const { parClient } = badgesDuJour()
  return Object.hasOwn(parClient, clientId) ? parClient[clientId] : undefined
}

/** La réponse gardée pour cette clé, si elle a moins d'une minute. */
const memoireFraiche = (cle) => {
  const gardee = memoire.get(cle)
  return gardee && Date.now() - gardee.a < MEMOIRE_MS ? gardee : null
}

/** Garde une réponse, et jette au passage celles qui ont passé la minute. */
const memoriser = (cle, valeur) => {
  const a = Date.now()
  for (const [autre, gardee] of memoire) {
    if (a - gardee.a >= MEMOIRE_MS) memoire.delete(autre)
  }
  memoire.set(cle, { valeur, a })
  return a
}

const RIEN = Object.freeze({ etat: 'rien', credits: [], total: 0 })
const VERIFICATION = Object.freeze({ ...RIEN, etat: 'verification' })
const NON_VERIFIE = Object.freeze({ ...RIEN, etat: 'non-verifie' })

const lire = (valeur) => (valeur?.credits?.length > 0
  ? { etat: 'credits', credits: valeur.credits, total: valeur.total }
  : RIEN)

/**
 * @param {{ cle: string, clientId?: string, codes: string[] } | null} demande  `demandeDeCredits`
 * @returns {{ etat: 'rien'|'verification'|'credits'|'non-verifie', credits: object[], total: number, badge: string|null }}
 */
export function useCreditsReseau(demande) {
  const enLigne = useEnLigne()
  const cle = demande?.cle ?? null
  // `{ cle, valeur, a }` ou `{ cle, echec: true, a }` : la réponse du dernier
  // appel POUR LE CLIENT DÉSIGNÉ.
  const [reponse, setReponse] = useState(null)
  // La `cle` dont l'appel a passé ATTENTE_VISIBLE_MS sans réponse.
  const [lente, setLente] = useState(null)

  // ⚠ UN NOUVEAU CLIENT DÉSIGNÉ REPART À ZÉRO, même s'il revient. La réponse
  //   d'une désignation d'il y a cinq minutes ne vaut plus ; celle de la
  //   mémoire, si elle a moins d'une minute, prend le relais.
  const [cleVue, setCleVue] = useState(cle)
  if (cle !== cleVue) {
    setCleVue(cle)
    setReponse(null)
    setLente(null)
  }

  // La demande courante, lue par l'appel sans en faire une dépendance : elle
  // change d'objet à chaque mise à jour de la liste, sa `cle`, elle, ne bouge pas.
  const courante = useRef(demande)
  useEffect(() => { courante.current = demande })

  useEffect(() => {
    if (!cle || !enLigne || memoireFraiche(cle)) return undefined

    let abandonne = false
    let lenteur = null
    const minuteur = setTimeout(async () => {
      const { clientId, codes } = courante.current ?? {}
      lenteur = setTimeout(() => { if (!abandonne) setLente(cle) }, ATTENTE_VISIBLE_MS)
      try {
        const connu = badgeDuJour(clientId) !== undefined
        const valeur = await chargerCreditsReseau({ ...(clientId ? { clientId } : {}), codes, ...(connu ? { sansBadge: true } : {}) })
        if (clientId && Object.hasOwn(valeur, 'badge')) garderBadge(clientId, valeur.badge)
        const a = memoriser(cle, valeur)
        // Une réponse pour le client d'avant ne s'affiche jamais sur le suivant.
        if (!abandonne) setReponse({ cle, valeur, a })
      } catch {
        if (!abandonne) setReponse({ cle, echec: true, a: Date.now() })
      } finally {
        clearTimeout(lenteur)
      }
    }, PAUSE_MS)
    return () => {
      abandonne = true
      clearTimeout(minuteur)
      clearTimeout(lenteur)
    }
  }, [cle, enLigne])

  if (!cle) return { ...RIEN, badge: null }

  // La plus récente des deux sources : la réponse de cette désignation, ou
  // celle qu'un autre formulaire du poste a obtenue depuis.
  const gardee = memoireFraiche(cle)
  const derniere = reponse?.cle === cle ? reponse : null
  const plusRecente = derniere && (!gardee || derniere.a >= gardee.a) ? derniere : gardee

  // Le badge du jour, hors ligne compris : il ne dépend pas de la réponse des crédits.
  const badge = badgeDuJour(demande?.clientId) ?? null
  if (plusRecente && !plusRecente.echec) return { ...lire(plusRecente.valeur), badge }
  if (!enLigne) return { ...RIEN, badge }
  if (plusRecente?.echec) return { ...NON_VERIFIE, badge }
  return { ...(lente === cle ? VERIFICATION : RIEN), badge }
}

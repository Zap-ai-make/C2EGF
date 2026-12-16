import { useEffect, useRef, useState } from 'react'
import { chargerCreditsReseau } from '../services/creditsReseauService.js'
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
 *     d'appel.
 *
 * ⚠ HORS LIGNE OU EN ÉCHEC, ON LE DIT (`non-verifie`). L'absence d'alerte se
 *   lirait sinon comme « aucun crédit ».
 *
 * ⚠ UNE RÉPONSE QUI TARDE AUSSI (`verification`), passé 1,5 s. En deçà, rien :
 *   la plupart des réponses arrivent avant, et une ligne qui clignoterait à
 *   chaque client serait du bruit.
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

const RIEN = Object.freeze({ etat: 'rien', credits: [], total: 0, horsLigne: false })

const lire = (valeur) => (valeur?.credits?.length > 0
  ? { etat: 'credits', credits: valeur.credits, total: valeur.total, horsLigne: false }
  : RIEN)

/**
 * @param {{ cle: string, clientId?: string, codes: string[] } | null} demande  `demandeDeCredits`
 * @returns {{ etat: 'rien'|'verification'|'credits'|'non-verifie', credits: object[], total: number, horsLigne: boolean }}
 */
export function useCreditsReseau(demande) {
  const enLigne = useEnLigne()
  const cle = demande?.cle ?? null
  // `{ cle, valeur }` ou `{ cle, echec: true }` : la réponse du DERNIER appel.
  const [reponse, setReponse] = useState(null)
  // La `cle` dont l'appel a passé ATTENTE_VISIBLE_MS sans réponse.
  const [lente, setLente] = useState(null)

  // La demande courante, lue par l'appel sans en faire une dépendance : elle
  // change d'objet à chaque mise à jour de la liste, sa `cle`, elle, ne bouge pas.
  const courante = useRef(demande)
  useEffect(() => { courante.current = demande })

  useEffect(() => {
    if (!cle || !enLigne) return undefined
    const gardee = memoire.get(cle)
    if (gardee && Date.now() - gardee.a < MEMOIRE_MS) return undefined

    let abandonne = false
    let lenteur = null
    const minuteur = setTimeout(async () => {
      const { clientId, codes } = courante.current ?? {}
      lenteur = setTimeout(() => { if (!abandonne) setLente(cle) }, ATTENTE_VISIBLE_MS)
      try {
        const valeur = await chargerCreditsReseau({ ...(clientId ? { clientId } : {}), codes })
        memoire.set(cle, { valeur, a: Date.now() })
        // Une réponse pour le client d'avant ne s'affiche jamais sur le suivant.
        if (!abandonne) setReponse({ cle, valeur })
      } catch {
        if (!abandonne) setReponse({ cle, echec: true })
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

  if (!cle) return RIEN
  if (!enLigne) return { ...RIEN, etat: 'non-verifie', horsLigne: true }
  if (reponse?.cle === cle) return reponse.echec ? { ...RIEN, etat: 'non-verifie' } : lire(reponse.valeur)
  // Pas encore de réponse pour ce client : celle de la mémoire, sinon, passé
  // le délai, « vérification », sinon rien.
  const gardee = memoire.get(cle)
  if (gardee) return lire(gardee.valeur)
  return lente === cle ? { ...RIEN, etat: 'verification' } : RIEN
}

import { totauxReseau } from './chiffreAffairesService.js'
import { nonTermineesAJour } from './reseauEnDirect.js'
import { garderReserve, lireReserve, surOubli } from './reservePatron.js'

/**
 * Les totaux du jour du réseau : la dernière valeur lue, gardée d'un onglet et
 * d'une ouverture à l'autre, et relue en arrière-plan (spec
 * 2026-12-28-patron-instantane §3).
 *
 * ⚠ JAMAIS LES TOTAUX D'UN AUTRE JOUR. L'état porte sa journée d'exploitation
 *   (`cle`) ; demandé pour une autre, il repart de rien.
 * ⚠ UN ÉCHEC NE REMPLACE PAS UNE VALEUR : elle reste, avec son heure, et l'écran
 *   dit que la mise à jour a échoué.
 * ⚠ UNE RELECTURE COÛTE 27 AGRÉGATIONS : rien n'est relu tant que le réseau n'a
 *   pas bougé, et au plus toutes les deux minutes sinon (`delaiAvantRelecture`).
 */

export const FRAIS_MS = 120_000
/** Au-delà, une lecture sans réponse est abandonnée : elle ne bloque plus la suivante. */
export const ATTENTE_MAX_MS = 30_000

const abonnes = new Set()
let etat = null
let enVol = null

const vide = (cle) => ({ cle, totaux: null, luA: null, tenteA: null, enCours: false, echec: null })

function publier(suivant) {
  etat = suivant
  abonnes.forEach((rappel) => rappel())
}

/** @returns {{ cle: string, totaux: object|null, luA: number|null, tenteA: number|null, enCours: boolean, echec: null|'echec'|'incomplet' }} */
export function lireTotaux(cle) {
  if (etat?.cle !== cle) {
    const reserve = lireReserve('totaux')
    etat = reserve?.cle === cle && reserve.totaux ? { ...vide(cle), totaux: reserve.totaux, luA: reserve.luA } : vide(cle)
  }
  return etat
}

export function abonnerTotaux(rappel) {
  abonnes.add(rappel)
  return () => abonnes.delete(rappel)
}

/** Relit les totaux de la journée `cle` ; une seule lecture à la fois. */
export function rafraichirTotaux(cle) {
  if (enVol?.cle === cle && Date.now() - enVol.depuis < ATTENTE_MAX_MS) return enVol.promesse
  const lecture = { cle, depuis: Date.now() }
  enVol = lecture
  publier({ ...lireTotaux(cle), enCours: true, tenteA: Date.now() })
  lecture.promesse = totauxReseau({ type: 'jour', cle }, { nonTerminees: nonTermineesAJour })
    .catch(() => ({ ca: null, incomplet: false }))
    .then((r) => {
      // Une déconnexion ou un changement de jour a pris la suite.
      if (enVol !== lecture) return
      enVol = null
      const avant = lireTotaux(cle)
      if (r.ca === null) {
        publier({ ...avant, enCours: false, echec: r.incomplet ? 'incomplet' : 'echec' })
        return
      }
      const luA = Date.now()
      publier({ ...avant, totaux: r, luA, enCours: false, echec: null })
      garderReserve('totaux', { cle, totaux: r, luA })
    })
  return lecture.promesse
}

/**
 * Dans combien de temps relire, `null` s'il n'y a pas lieu.
 *
 * ⚠ COMPARÉ AU DÉBUT DE LA DERNIÈRE LECTURE, PAS À SA FIN : une opération
 *   arrivée pendant qu'elle courait n'y est peut-être pas.
 *
 * @param {{ tenteA: number|null, enCours?: boolean }} totaux  le début de la
 *   dernière lecture, et si elle court encore
 * @param {{ misAJour: number|null, enDirect: boolean }} reseau  l'état du direct :
 *   `misAJour` avance à chaque opération d'une boutique
 */
export function delaiAvantRelecture({ tenteA, enCours = false }, { misAJour, enDirect }, maintenant) {
  if (tenteA === null) return 0
  if (enCours) return Math.max(0, tenteA + ATTENTE_MAX_MS - maintenant)
  const reste = Math.max(0, tenteA + FRAIS_MS - maintenant)
  if (misAJour !== null && misAJour > tenteA) return reste
  // Sans le direct, rien ne dit si le réseau a bougé : on relit ce qui a vieilli
  // en revenant sur l'écran, sans jamais boucler.
  return !enDirect && reste === 0 ? 0 : null
}

surOubli(() => {
  enVol = null
  publier(null)
})

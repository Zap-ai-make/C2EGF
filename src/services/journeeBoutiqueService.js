import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../config/firebase.js'
import { getBusinessDayBounds } from '../utils/businessDate.js'

/**
 * La journée d'une boutique, pour le gérant qui l'ouvre depuis son espace :
 * ses non terminées et ses validées créées ce jour-là. Une lecture unique,
 * ≈ 60 à 80 documents ; le calcul est celui de la caissière
 * (`utils/journeeBoutique.js`). Les règles l'autorisent au seul gérant
 * (`firestore.rules`, `clients/{storeId}/drafts` et `history`).
 *
 * Une erreur remonte telle quelle : l'écran dit « Chiffre indisponible »,
 * jamais une journée à zéro.
 *
 * ⚠ SANS RÉSEAU, `getDocs` NE LÈVE PAS : il répond avec ce que l'appareil a
 *   gardé, sans prévenir (même piège que `firestore.js`, `lireCollection`).
 *   `depuisServeur` le dit à l'écran, qui ne doit présenter ni un cache vide
 *   comme une journée sans opération, ni un cache ancien comme frais.
 *
 * @param {string} storeId
 * @param {string} jour 'YYYY-MM-DD', journée d'exploitation
 * @returns {Promise<{ nonTerminees: object[], historique: object[], depuisServeur: boolean }>}
 */
export async function lireJourneeBoutique(storeId, jour) {
  const { start, end } = getBusinessDayBounds(jour)
  const lire = (nom) => getDocs(query(
    collection(db, `clients/${storeId}/${nom}`),
    where('createdAt', '>=', start),
    where('createdAt', '<', end),
  ))
  const [brouillons, historique] = await Promise.all([lire('drafts'), lire('history')])
  const lignes = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  return {
    nonTerminees: lignes(brouillons),
    historique: lignes(historique),
    depuisServeur: brouillons.metadata?.fromCache !== true && historique.metadata?.fromCache !== true,
  }
}

import { doc, getDoc } from 'firebase/firestore'
import { db } from '../config/firebase'
import { runStoreTransactionCommand } from './storeTransactionCommandService.js'

/**
 * La position de la boutique, qu'Oxygen sert à ses agents pour trouver les
 * boutiques les plus proches (docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * ⚠ JAMAIS PAR LA FILE D'ENVOI, comme les numéros : un réglage qui partirait
 *   plus tard sans le dire. Sans réseau, l'appel échoue tout de suite, et la
 *   boutique le lit.
 */

/** Une lecture de la fiche : `{ position, positionLe }`, `position` à `null` sans position. */
export async function lirePositionBoutique(storeId) {
  const fiche = (await getDoc(doc(db, 'stores', storeId))).data() ?? {}
  const { lat, lng } = fiche.position ?? {}
  const lisible = Number.isFinite(lat) && Number.isFinite(lng)
  return {
    position: lisible ? fiche.position : null,
    positionLe: lisible && typeof fiche.positionLe?.toDate === 'function' ? fiche.positionLe.toDate() : null,
  }
}

/** `{ lat, lng, precisionM?, source }` ; le serveur valide et arrondit. */
export const enregistrerPositionBoutique = (position) =>
  runStoreTransactionCommand({ action: 'updateStorePosition', position })

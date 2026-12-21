import { collection, getDocs } from 'firebase/firestore'
import { db } from '../config/firebase.js'

/**
 * Les opérations non terminées d'UNE boutique, lues quand le patron touche sa
 * case « Crédit » ou « Retraits non payés » (spec 2026-12-21-credit-et-tableau-
 * patron §1). Le tri et les sommes sont dans `utils/enAttenteBoutique.js`.
 *
 * ⚠ UNE LECTURE PAR OPÉRATION, SEULEMENT À LA DEMANDE : quelques dizaines pour
 *   une boutique, rien à l'ouverture de l'onglet. Les règles l'autorisent au
 *   gérant système (`firestore.rules`, `/{path=**}/drafts/{docId}`).
 * ⚠ SANS RÉSEAU, `getDocs` NE LÈVE PAS : il répond avec ce que l'appareil a
 *   gardé (même piège que `journeeBoutiqueService.js`). `depuisServeur` le dit.
 *
 * Une erreur remonte telle quelle : la fenêtre dit « La liste n'a pas pu être
 * lue », jamais « Rien en attente ».
 *
 * @param {string} storeId
 * @returns {Promise<{ lignes: object[], depuisServeur: boolean }>}
 */
export async function lireEnAttenteBoutique(storeId) {
  const snap = await getDocs(collection(db, `clients/${storeId}/drafts`))
  return {
    lignes: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    depuisServeur: snap.metadata?.fromCache !== true,
  }
}

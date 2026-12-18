/**
 * rattrapageStats.mjs — ce que le rattrapage des statistiques décide, sans rien
 * lire ni écrire (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md §11).
 *
 * `scripts/rattraperStatsClients.mjs` apporte les documents ; ce module dit
 * lesquels se comptent et sous quelle fiche.
 */

import { enMillisecondes, plierType } from '../../functions/src/clients/historiqueClient.js'
import { mesureDeLigne } from '../../functions/src/clients/statsClient.js'

/** Les lignes qui n'ont pas eu lieu, écrites par `storeTransactionCommand`. */
export const STATUTS_RETIRES = Object.freeze(['Supprimée', 'Annulée'])

/**
 * Cette ligne d'historique se rattrape-t-elle ?
 *
 * ⚠ « PASSÉE PAR LES NON TERMINÉES » SE LIT À `validatedAt`. Une opération
 *   validée d'un geste n'en a pas — demande d'agent acceptée comprise
 *   (`directValidation` sans `validatedAt`) : personne n'a attendu.
 *
 * ⚠ UNE LIGNE ROUVERTE SANS MARQUE N'EST PAS COMPTÉE. Elle garde le
 *   `createdAt` de sa première saisie et la date de sa correction : son vrai
 *   temps de remboursement est parti avec la ligne d'origine (§7.3).
 *
 * ⚠ UNE LIGNE MARQUÉE A DÉJÀ ÉTÉ COMPTÉE, par le serveur ou par un passage
 *   précédent de ce script : c'est ce qui le rend relançable.
 */
export function ligneARattraper(donnees, { depuis }) {
  if (!donnees) return false
  if (!['depot', 'retrait'].includes(plierType(donnees.type))) return false
  if (typeof donnees.clientId !== 'string' || donnees.clientId.length === 0) return false
  const valideeLe = enMillisecondes(donnees.validatedAt)
  if (!valideeLe || valideeLe < depuis.getTime()) return false
  if (donnees.statsMesure) return false
  if (donnees.reopenedFromHistoryId) return false
  if (STATUTS_RETIRES.includes(donnees.statut)) return false
  return true
}

/**
 * La mesure d'une ligne à rattraper, rangée sous la fiche gardée quand son
 * `clientId` est celui d'une fiche réunie (`anciennesFiches`).
 */
export function mesureRattrapee(donnees, ficheGardee = new Map()) {
  const mesure = mesureDeLigne(donnees, new Date(enMillisecondes(donnees?.validatedAt)))
  if (!mesure) return null
  return { ...mesure, fiche: ficheGardee.get(mesure.fiche) ?? mesure.fiche }
}

/** Les entrées `{ chemin, mesure }` rangées par fiche, dans l'ordre d'arrivée. */
export function grouperParFiche(entrees = []) {
  const groupes = new Map()
  for (const entree of entrees) {
    const fiche = entree.mesure.fiche
    if (!groupes.has(fiche)) groupes.set(fiche, [])
    groupes.get(fiche).push(entree)
  }
  return groupes
}

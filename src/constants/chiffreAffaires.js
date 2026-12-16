/**
 * Ce qui n'entre pas dans le chiffre d'affaires — partagé par l'agrégation
 * du gérant (`services/chiffreAffairesService.js`) et le calcul de la journée
 * en mémoire (`utils/journeeBoutique.js`). Un seul endroit, pour que les deux
 * écrans ne divergent jamais. Module pur : aucune dépendance à Firebase.
 *
 * Le raisonnement complet (pourquoi ces types, pourquoi ces statuts) est en
 * tête de `chiffreAffairesService.js`.
 */

export const TYPES_DEALER = Object.freeze(['Ravitaillement', 'Retour', 'Clôture'])
// Le rétablir dans le CA = retirer « Remb. siège » de cette liste.
// Le transfert d'argent non plus (spec 2026-11-23) : l'argent est au client
// ordinaire et au siège, la boutique ne fait que le faire passer.
export const TYPES_HORS_CA = Object.freeze([...TYPES_DEALER, 'Remb. siège', 'Transfert argent'])
export const STATUTS_DEFAITS = Object.freeze(['Annulée', 'Supprimée'])

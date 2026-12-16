/**
 * codesTransfert.mjs — les codes de retrait des transferts déjà clos : quels
 * champs effacer (audit du 14 décembre, SEC-21).
 *
 * Le code permet de retirer l'argent chez le service. Depuis SEC-21, le
 * serveur l'efface quand la ligne est validée ou annulée, et ne le recopie plus
 * dans le journal. Les lignes closes avant, et leurs journaux, le gardent :
 * `scripts/effacerCodesTransfert.mjs` les nettoie avec ces deux fonctions.
 *
 * PUR : aucune lecture ni écriture Firestore. Testé par TC-466.
 */

export const TYPE_TRANSFERT_ARGENT = 'Transfert argent'

/** Les seules actions dont le journal recopiait la ligne, code compris. */
export const ACTIONS_JOURNAL_TRANSFERT = Object.freeze(['updateMoneyTransfer', 'trashMoneyTransfer'])

/** Une ligne encore en cours garde son code : la caissière en a besoin. */
const EN_COURS = 'Non Terminées'

/** Les champs à effacer d'une ligne : son code, si elle est un transfert clos. */
export function champsLigne(donnees) {
  if (donnees?.type !== TYPE_TRANSFERT_ARGENT || donnees.statut === EN_COURS) return []
  return donnees.codeTransfert === undefined ? [] : ['codeTransfert']
}

/** Les champs à effacer d'un journal : le code recopié avant et après. */
export function champsJournal(donnees) {
  if (!ACTIONS_JOURNAL_TRANSFERT.includes(donnees?.action)) return []
  return ['before', 'after']
    .filter((cote) => donnees[cote]?.codeTransfert !== undefined)
    .map((cote) => `${cote}.codeTransfert`)
}

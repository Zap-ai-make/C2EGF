/**
 * TC-466 — Les codes de retrait des lignes déjà closes : quels champs effacer
 * (audit du 14 décembre, SEC-21 ; `scripts/effacerCodesTransfert.mjs`).
 *
 * Depuis SEC-21, le serveur efface le code quand le transfert se ferme. Les
 * lignes closes avant, et leurs journaux, le gardent : le script les nettoie.
 * Cette logique est pure ; le script ne fait que lire et écrire.
 */

import { describe, expect, it } from 'vitest'
import { ACTIONS_JOURNAL_TRANSFERT, champsLigne, champsJournal } from '../../scripts/lib/codesTransfert.mjs'

const CODE = 'MTCN 123'

describe('TC-466 — les champs à effacer', () => {
  it('[TC-466-01] une ligne de transfert close garde son code : on l’efface', () => {
    expect(champsLigne({ type: 'Transfert argent', statut: 'Validée', codeTransfert: CODE, nomClient: 'DIALLO Awa' })).toEqual(['codeTransfert'])
    expect(champsLigne({ type: 'Transfert argent', statut: 'Supprimée', codeTransfert: CODE })).toEqual(['codeTransfert'])
  })

  it('[TC-466-02] une ligne sans code, ou qui n’est pas un transfert : rien', () => {
    expect(champsLigne({ type: 'Transfert argent', statut: 'Validée', nomClient: 'DIALLO Awa' })).toEqual([])
    // Le `code` d'un dépôt est le code agent : il n'a rien à voir.
    expect(champsLigne({ type: 'Dépôt', statut: 'Validée', code: '4082157', codeTransfert: CODE })).toEqual([])
  })

  it('[TC-466-03] une ligne encore en cours garde son code : la caissière en a besoin', () => {
    expect(champsLigne({ type: 'Transfert argent', statut: 'Non Terminées', codeTransfert: CODE })).toEqual([])
  })

  it('[TC-466-04] un journal de modification ou d’annulation : avant et après', () => {
    expect(champsJournal({ action: 'updateMoneyTransfer', before: { codeTransfert: CODE }, after: { codeTransfert: 'MTCN 9' } }))
      .toEqual(['before.codeTransfert', 'after.codeTransfert'])
    expect(champsJournal({ action: 'trashMoneyTransfer', before: { codeTransfert: CODE, nomClient: 'DIALLO Awa' } }))
      .toEqual(['before.codeTransfert'])
  })

  it('[TC-466-05] un journal sans code, ou d’une autre action : rien', () => {
    expect(champsJournal({ action: 'trashMoneyTransfer', historyId: 'h1' })).toEqual([])
    expect(champsJournal({ action: 'updateDraft', before: { codeTransfert: CODE } })).toEqual([])
  })

  it('[TC-466-06] les actions lues sont celles qui recopiaient le code', () => {
    expect(ACTIONS_JOURNAL_TRANSFERT).toEqual(['updateMoneyTransfer', 'trashMoneyTransfer'])
  })
})

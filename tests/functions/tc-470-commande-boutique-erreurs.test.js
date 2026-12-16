/**
 * TC-470 — `storeTransactionCommand` trie ses erreurs imprévues comme les
 * règlements (audit du 14 décembre, RES-05 ; même tri que BUG-12).
 *
 * Sans `catch`, une erreur déterministe et ordinaire, comme « Type de
 * transaction non reconnu. », devenait `internal` : la file d'envoi, ordonnée,
 * la retentait sans fin, et bloquait tout derrière elle.
 *
 * Une base simulée suffit : l'erreur naît dans `runTransaction`.
 */

import { describe, expect, it } from 'vitest'
import { FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { DealerRequestError } from '../../functions/src/errors.js'

const appeler = (erreur) => {
  const journal = []
  const db = { runTransaction: async () => { throw erreur } }
  const promesse = storeTransactionCommandHandler(
    { auth: { uid: 'u-1' }, data: { action: 'add', transaction: {}, commandeId: 'c-1' } },
    { db, FieldValue, logWriter: (ligne) => journal.push(ligne) },
  )
  return { journal, refus: promesse.then(() => { throw new Error('Aucun refus') }, (e) => e) }
}

describe('TC-470 — les erreurs imprévues de storeTransactionCommand', () => {
  it('[TC-470-01] une erreur déterministe devient un refus définitif, journalisé', async () => {
    const { journal, refus } = appeler(new TypeError('Type de transaction non reconnu.'))
    const erreur = await refus
    expect(erreur).toBeInstanceOf(DealerRequestError)
    expect(erreur.code).toBe('TRANSACTION_FAILED')
    expect(journal).toHaveLength(1)
    expect(journal[0]).toMatchObject({ severity: 'ERROR', action: 'storeTransactionCommand', actorUid: 'u-1', errorCode: 'UNEXPECTED_INTERNAL_ERROR' })
  })

  it('[TC-470-02] une panne passagère de Firestore remonte telle quelle, pour être retentée', async () => {
    const contention = Object.assign(new Error('10 ABORTED: contention'), { code: 10 })
    const { journal, refus } = appeler(contention)
    expect(await refus).toBe(contention)
    expect(journal).toEqual([expect.objectContaining({ severity: 'WARNING', event: 'STORE_COMMAND_PANNE_PASSAGERE', action: 'add', actorUid: 'u-1', grpcCode: 10 })])
  })

  it('[TC-470-03] un refus métier passe tel quel, sans journal', async () => {
    const metier = new DealerRequestError('STORE_TRANSACTION_INVALID', 'Montant invalide.')
    const { journal, refus } = appeler(metier)
    expect(await refus).toBe(metier)
    expect(journal).toEqual([])
  })
})

// Relecture du lot E4, mineur 5 : après le commit, l'opération est appliquée.
// Une levée à ce moment deviendrait TRANSACTION_FAILED, et la file d'envoi
// tiendrait pour refusée une saisie bel et bien faite.
describe('TC-470 — après le commit, rien ne lève', () => {
  const journalQuiLeve = () => { throw new Error('journal indisponible') }

  it('[TC-470-04] le journal d’INFO qui lève : la réponse de l’opération appliquée revient quand même', async () => {
    const applique = { id: 'c-1' }
    const db = { runTransaction: async () => applique }
    await expect(storeTransactionCommandHandler(
      { auth: { uid: 'u-1' }, data: { action: 'add', transaction: {}, commandeId: 'c-1' } },
      { db, FieldValue, logWriter: journalQuiLeve },
    )).resolves.toBe(applique)
  })

  it('[TC-470-05] le signal Oxygen et son journal qui lèvent : la réponse revient quand même', async () => {
    const applique = { accepted: true, operationId: 'd-1', statut: 'Validée' }
    const db = { runTransaction: async () => applique }
    const signalerOxygen = async () => { throw Object.assign(new Error('injoignable'), { statut: 503 }) }
    await expect(storeTransactionCommandHandler(
      { auth: { uid: 'u-1' }, data: { action: 'acceptAgentRequest', demandeId: 'd-1' } },
      { db, FieldValue, logWriter: journalQuiLeve, signalerOxygen },
    )).resolves.toBe(applique)
  })
})

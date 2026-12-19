import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'

/**
 * TC-542 (drapeau) — profil sans `bankOperations` : les quatre commandes de la
 * banque refusent. Fichier à part : `vi.mock` vaut pour tout le fichier.
 */
vi.mock('../../functions/src/config/storeProfile.js', async (original) => ({
  ...(await original()),
  BANK_OPERATIONS_ENABLED: false,
}))

const { storeTransactionCommandHandler } = await import('../../functions/src/storeTransactions/storeTransactionCommand.js')

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'bqd-gerant', store: 'bqd-boutique' }

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${A.uid}`).set({ role: 'store_admin', active: true, storeId: A.store, name: 'Awa', email: `${A.uid}@c2egf.test` })
  await db.doc(`stores/${A.store}`).set({ active: true, name: A.store, adminUid: A.uid })
  await db.doc(`clients/${A.store}/networkBalances/current`).set({ balances: { Orange: { stock: 300_000, liquidite: 1_250_000 } } })
})

const call = (data) => storeTransactionCommandHandler({ auth: { uid: A.uid }, data }, { db, FieldValue, logWriter: () => {} })
const refus = async promesse => promesse.then(() => { throw new Error('Aucun refus') }, e => e)

describe('TC-542 — le drapeau de profil', () => {
  it('[TC-542-15] les quatre commandes refusent', async () => {
    for (const data of [
      { action: 'addBankOperation', transaction: { operation: 'depot', montant: 1000 }, statut: 'Validée' },
      { action: 'settleBankOperation', draftId: 'x', amount: 1000 },
      { action: 'updateBankOperation', draftId: 'x', updates: { montant: 1000 } },
      { action: 'trashBankOperation', draftId: 'x' },
    ]) {
      const erreur = await refus(call(data))
      expect(erreur.code, data.action).toBe('STORE_TRANSACTION_INVALID')
      expect(erreur.message, data.action).toBe('Les opérations en banque sont désactivées.')
    }
    expect((await db.doc(`clients/${A.store}/networkBalances/current`).get()).data().balances.Orange).toEqual({ stock: 300_000, liquidite: 1_250_000 })
  })
})

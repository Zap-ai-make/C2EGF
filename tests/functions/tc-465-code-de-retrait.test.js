/**
 * TC-465 — Le code de retrait s'efface quand le transfert est fini
 * (audit du 14 décembre, SEC-21 ; décision de l'utilisateur, §12 point 6).
 *
 * Le `codeTransfert` est ce qui permet de retirer l'argent chez Western Union,
 * Ria ou MoneyGram. Il était gardé sans limite sur la ligne close, et recopié
 * dans `auditLogs`. Il ne sert plus une fois la ligne validée ou annulée : il
 * s'efface alors, et le journal ne le recopie plus. Le nom et le téléphone
 * restent.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'cr-gerant'
const STORE = 'cr-boutique'
const CODE = 'MTCN 4455667788'

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
// 30 s : le premier passage attend le démarrage de firebase-admin (comme TC-458).
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${UID}`).set({ role: 'store_admin', active: true, storeId: STORE, name: 'Awa', email: 'awa@c2egf.test' })
  await db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique CR', adminUid: UID, transfertsArgent: true })
  await db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 300_000, liquidite: 200_000 } } })
}, 30000)

const call = (data) => storeTransactionCommandHandler({ auth: { uid: UID }, data }, { db, FieldValue, logWriter: () => {} })
const lire = async (sous, id) => (await db.doc(`clients/${STORE}/${sous}/${id}`).get()).data()
const journaux = async () => (await db.collection(`clients/${STORE}/auditLogs`).get()).docs.map((d) => d.data())
const ajouter = async (commandeId) => (await call({
  action: 'addMoneyTransfer', commandeId,
  transaction: { service: 'Western Union', operation: 'transfert', nomClient: 'DIALLO Awa', telephone: '70123456', codeTransfert: CODE, montant: 50_000, balanceType: 'stock' },
})).id

describe('TC-465 — le code de retrait', () => {
  it('[TC-465-01] en cours, la ligne garde son code ; validée, elle ne l’a plus, et garde nom et téléphone', async () => {
    const id = await ajouter('t-1')
    await call({ action: 'settleMoneyTransfer', draftId: id, amount: 20_000, commandeId: 't-1a' })
    expect((await lire('drafts', id)).codeTransfert).toBe(CODE)

    await call({ action: 'settleMoneyTransfer', draftId: id, amount: 30_000, commandeId: 't-1b' })
    const validee = await lire('history', id)
    expect(validee.statut).toBe('Validée')
    expect(validee).not.toHaveProperty('codeTransfert')
    expect(validee).toMatchObject({ nomClient: 'DIALLO Awa', telephone: '70123456' })
  })

  it('[TC-465-02] annulée en cours : la corbeille n’a plus le code, ni le journal', async () => {
    const id = await ajouter('t-2')
    const { historyId } = await call({ action: 'trashMoneyTransfer', draftId: id, commandeId: 't-2x' })
    const corbeille = await lire('history', historyId)
    expect(corbeille.statut).not.toBe('Non Terminées')
    expect(corbeille).not.toHaveProperty('codeTransfert')
    expect(corbeille).toMatchObject({ nomClient: 'DIALLO Awa', telephone: '70123456' })
    expect(JSON.stringify(await journaux())).not.toContain(CODE)
  })

  it('[TC-465-03] une ligne validée avant ce correctif, annulée : son code s’efface', async () => {
    await db.doc(`clients/${STORE}/history/t-3`).set({
      type: 'Transfert argent', service: 'Western Union', operation: 'transfert', nomClient: 'DIALLO Awa',
      codeTransfert: CODE, montant: 50_000, balanceType: 'stock', montantTraite: 50_000, resteATraiter: 0,
      tranches: [], reseau: 'Orange', statut: 'Validée', storeId: STORE,
    })
    await call({ action: 'trashMoneyTransfer', historyId: 't-3' })
    const annulee = await lire('history', 't-3')
    expect(annulee.statut).not.toBe('Validée')
    expect(annulee).not.toHaveProperty('codeTransfert')
  })

  it('[TC-465-04] modifiée : la ligne prend le nouveau code, le journal n’en recopie aucun', async () => {
    const id = await ajouter('t-4')
    await call({ action: 'updateMoneyTransfer', draftId: id, updates: { codeTransfert: 'MTCN 999', montant: 60_000 }, commandeId: 't-4m' })
    expect((await lire('drafts', id)).codeTransfert).toBe('MTCN 999')
    const texte = JSON.stringify(await journaux())
    expect(texte).not.toContain(CODE)
    expect(texte).not.toContain('MTCN 999')
  })
})

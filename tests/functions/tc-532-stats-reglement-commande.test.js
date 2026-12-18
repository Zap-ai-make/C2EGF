import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { cleJour } from '../../functions/src/clients/statsClient.js'

/**
 * TC-532 — valider, rouvrir et corriger tiennent les statistiques du client
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §7.3, §8.2).
 *
 * Les soldes ne sont pas vérifiés ici : TC-210, TC-222, TC-351, TC-357, TC-358
 * et TC-359 les figent, et passent avant comme après ce lot.
 *
 * Exécution : émulateur Firestore, projet demo-akayis-test.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'st-gerant-a', store: 'st-boutique-a' }
const B = { uid: 'st-gerant-b', store: 'st-boutique-b' }
const MIN = 60_000

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  for (const { uid, store } of [A, B]) {
    await db.doc(`users/${uid}`).set({ role: 'store_admin', active: true, storeId: store, name: 'Awa', email: `${uid}@c2egf.test` })
    await db.doc(`stores/${store}`).set({ active: true, name: store, adminUid: uid })
    await db.doc(`clients/${store}/networkBalances/current`).set({ balances: { Orange: { stock: 500_000, liquidite: 300_000 } } })
  }
}, 30000)

const commande = ({ uid }, data) => storeTransactionCommandHandler({ auth: { uid }, data }, { db, FieldValue, logWriter: () => {} })
const transaction = (extra) => ({ clientId: 'client-1', client: { nom: 'Ouedraogo', prenom: 'Kader' }, type: 'Dépôt', reseau: 'Orange', code: '000111', montant: 100_000, statut: 'Non Terminées', ...extra })
/** Une non terminée notée il y a `ageMs` (l'instant de la caisse, lot G4a). */
const noter = async (qui, extra = {}, ageMs = 40 * MIN) => (await commande(qui, { action: 'add', transaction: transaction(extra), ageMs })).id
const stats = async () => (await db.doc('statsClients/client-1').get())
const ligne = async ({ store }, id) => (await db.doc(`clients/${store}/history/${id}`).get()).data()
const aujourdhui = () => cleJour(new Date())

describe('TC-532 — un règlement compte', () => {
  it('[TC-532-01] encaisser par validateDraft compte un remboursement', async () => {
    const id = await noter(A)
    const { historyId } = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })

    const marque = (await ligne(A, historyId)).statsMesure
    expect(marque).toMatchObject({ fiche: 'client-1', type: 'depot', jour: aujourdhui(), modes: { Cash: 100_000 } })
    expect(marque.ms).toBeGreaterThanOrEqual(40 * MIN)
    expect(marque.ms).toBeLessThan(41 * MIN)

    const compartiment = (await stats()).data().jours[aujourdhui()].depot
    expect(compartiment).toMatchObject({ n: 1, sommeMs: marque.ms, minMs: marque.ms, maxMs: marque.ms })
    expect(compartiment.tranches.bon).toBe(1)
  })

  it('[TC-532-02] un retrait payé compte un retrait', async () => {
    const id = await noter(A, { type: 'Retrait' }, 2 * 60 * MIN)
    const { historyId } = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })
    const marque = (await ligne(A, historyId)).statsMesure
    expect(marque.type).toBe('retrait')
    expect(marque).not.toHaveProperty('modes')
    const jour = (await stats()).data().jours[aujourdhui()]
    expect(jour.retrait.n).toBe(1)
    expect(jour.depot).toBeUndefined()
  })

  it('[TC-532-03] validateDraft rejoué avec le même commandeId compte une fois', async () => {
    const id = await noter(A)
    await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash', commandeId: 'cmd-valider-1' })
    const rejeu = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash', commandeId: 'cmd-valider-1' })
    expect(rejeu.idempotent).toBe(true)
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(1)
  })

  it('[TC-532-06] deux boutiques règlent le même client en même temps', async () => {
    const [idA, idB] = await Promise.all([noter(A), noter(B)])
    await Promise.all([
      commande(A, { action: 'validateDraft', draftId: idA, paymentMethod: 'Cash' }),
      commande(B, { action: 'validateDraft', draftId: idB, paymentMethod: 'Orange Money' }),
    ])
    const compartiment = (await stats()).data().jours[aujourdhui()].depot
    expect(compartiment.n).toBe(2)
    expect(compartiment.modes).toEqual({ Cash: 100_000, 'Orange Money': 100_000 })
  })

  it('[TC-532-07] une validation d’un geste ne compte pas', async () => {
    const { id } = await commande(A, { action: 'add', transaction: transaction({ statut: 'Validée' }) })
    expect((await ligne(A, id)).statsMesure).toBeUndefined()
    expect((await stats()).exists).toBe(false)
  })
})

describe('TC-532 — une correction ne compte pas deux fois', () => {
  it('[TC-532-04] rouvrir puis revalider, puis corriger d’un geste : rien ne change', async () => {
    const id = await noter(A)
    const { historyId } = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })
    const origine = (await ligne(A, historyId)).statsMesure
    const avant = (await stats()).data()

    const { draftId } = await commande(A, { action: 'reopenHistory', historyId })
    expect((await db.doc(`clients/${A.store}/drafts/${draftId}`).get()).data().statsMesure).toEqual(origine)
    const revalidee = await commande(A, { action: 'validateDraft', draftId, paymentMethod: 'Cash' })
    expect((await ligne(A, revalidee.historyId)).statsMesure).toEqual(origine)
    expect((await stats()).data().jours).toEqual(avant.jours)

    const corrigee = await commande(A, { action: 'correctHistory', historyId: revalidee.historyId, updates: { montant: 90_000 } })
    expect((await ligne(A, corrigee.historyId)).statsMesure).toEqual(origine)
    expect((await stats()).data().jours).toEqual(avant.jours)
  })

  it('[TC-532-05] une ligne corrigée réglée avant la mise en service ne compte pas', async () => {
    const ilYa = (jours) => Timestamp.fromMillis(Date.now() - jours * 24 * 60 * MIN)
    await db.doc(`clients/${A.store}/history/ancienne`).set({
      ...transaction({ statut: 'Encaissé par Cash' }),
      storeId: A.store,
      paymentMethod: 'Cash',
      settlementAmount: 100_000,
      originalAmount: 100_000,
      paidAmount: 100_000,
      refundedAmount: 0,
      remainingAmount: 0,
      settlementStatus: 'settled',
      date: '15/12/2026',
      createdAt: ilYa(3),
      validatedAt: ilYa(3),
    })
    const { draftId } = await commande(A, { action: 'reopenHistory', historyId: 'ancienne' })
    const { historyId } = await commande(A, { action: 'validateDraft', draftId, paymentMethod: 'Cash' })
    expect((await ligne(A, historyId)).statsMesure).toBeUndefined()
    expect((await stats()).exists).toBe(false)
  })

  it('[TC-532-10] corrigée par correctHistory (la route du front actuel), une ligne réglée avant la mise en service ne compte pas', async () => {
    const ilYa = (jours) => Timestamp.fromMillis(Date.now() - jours * 24 * 60 * MIN)
    await db.doc(`clients/${A.store}/history/ancienne`).set({
      ...transaction({ statut: 'Encaissé par Cash' }),
      storeId: A.store,
      paymentMethod: 'Cash',
      settlementAmount: 100_000,
      originalAmount: 100_000,
      paidAmount: 100_000,
      refundedAmount: 0,
      remainingAmount: 0,
      settlementStatus: 'settled',
      date: '15/12/2026',
      createdAt: ilYa(3),
      validatedAt: ilYa(3),
    })
    const { historyId } = await commande(A, { action: 'correctHistory', historyId: 'ancienne', updates: { montant: 90_000 } })
    expect((await ligne(A, historyId)).statsMesure).toBeUndefined()
    expect((await stats()).exists).toBe(false)
  })

  it('[TC-532-08] une correction qui change le type retire la mesure', async () => {
    const id = await noter(A)
    const { historyId } = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })
    expect((await stats()).exists).toBe(true)

    const corrigee = await commande(A, { action: 'correctHistory', historyId, updates: { type: 'Retrait' } })
    expect((await ligne(A, corrigee.historyId)).statsMesure).toBeUndefined()
    expect((await stats()).exists).toBe(false)
  })

  it('[TC-532-09] une correction qui change l’agent déplace la mesure vers le bon agent', async () => {
    const id = await noter(A)
    const { historyId } = await commande(A, { action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })
    const origine = (await ligne(A, historyId)).statsMesure

    const corrigee = await commande(A, { action: 'correctHistory', historyId, updates: { clientId: 'client-2', client: { nom: 'Sawadogo', prenom: 'Issa' } } })
    expect((await ligne(A, corrigee.historyId)).statsMesure).toEqual({ ...origine, fiche: 'client-2' })
    expect((await stats()).exists).toBe(false)
    const bonAgent = (await db.doc('statsClients/client-2').get()).data()
    expect(bonAgent.jours[origine.jour].depot).toMatchObject({ n: 1, sommeMs: origine.ms })
  })
})

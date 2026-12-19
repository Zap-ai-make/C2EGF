import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { cleJour } from '../../functions/src/clients/statsClient.js'

/**
 * TC-550 — chaque opération en banque porte sa marque de passage, posée à la
 * saisie, suivie jusqu'à l'historique, retirée à l'annulation
 * (docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « La marque
 * `passageBanque` »). Le tableau réseau du patron compte ces marques.
 *
 * Soldes de départ : stock 300 000, liquidité 1 250 000.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'pb-gerant', store: 'pb-boutique' }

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
const lire = async (sous, id) => (await db.doc(`clients/${A.store}/${sous}/${id}`).get()).data()
const ajouter = (operation, montant, statut = 'Non Terminées', extra = {}) =>
  call({ action: 'addBankOperation', transaction: { operation, montant }, statut, ...extra })
const marqueDuJour = (depot) => {
  const jour = cleJour(new Date())
  return { jour, mois: jour.slice(0, 7), depot }
}

describe('TC-550 — la marque suit la ligne', () => {
  it('[TC-550-02] un dépôt en non terminée porte sa marque dès la saisie', async () => {
    const { id } = await ajouter('depot', 500_000)
    expect((await lire('drafts', id)).passageBanque).toEqual(marqueDuJour(1))
  })

  it('[TC-550-03] encaissé en deux tranches, la ligne d’historique la porte encore', async () => {
    const { id } = await ajouter('depot', 500_000)
    await call({ action: 'settleBankOperation', draftId: id, amount: 200_000 })
    const marque = (await lire('drafts', id)).passageBanque
    expect(marque).toEqual(marqueDuJour(1))
    await call({ action: 'settleBankOperation', draftId: id, amount: 300_000 })
    expect((await lire('history', id)).passageBanque).toEqual(marque)
  })

  it('[TC-550-04] un retrait validé d’un coup porte depot: 0', async () => {
    const { id } = await ajouter('retrait', 200_000, 'Validée')
    expect((await lire('history', id)).passageBanque).toEqual(marqueDuJour(0))
  })

  it('[TC-550-05] modifier le montant ne touche pas la marque', async () => {
    const { id } = await ajouter('depot', 500_000)
    const avant = (await lire('drafts', id)).passageBanque
    await call({ action: 'updateBankOperation', draftId: id, updates: { montant: 300_000 } })
    expect((await lire('drafts', id)).passageBanque).toEqual(avant)
  })
})

describe('TC-550 — l’annulation la retire', () => {
  it('[TC-550-06] annulée en attente ou validée : plus de marque', async () => {
    const { id } = await ajouter('depot', 500_000)
    const { historyId } = await call({ action: 'trashBankOperation', draftId: id })
    const corbeille = await lire('history', historyId)
    expect(corbeille).toMatchObject({ type: 'Banque', statut: 'Supprimée', origin: 'draft' })
    expect(corbeille).not.toHaveProperty('passageBanque')

    const { id: valide } = await ajouter('retrait', 200_000, 'Validée')
    await call({ action: 'trashBankOperation', historyId: valide })
    const ligne = await lire('history', valide)
    expect(ligne).toMatchObject({ statut: 'Supprimée', origin: 'history' })
    expect(ligne).not.toHaveProperty('passageBanque')
  })

  it('[TC-550-07] validée hors connexion, annulée, puis la saisie rejouée en retard : la marque ne revient pas', async () => {
    const saisie = { action: 'addBankOperation', transaction: { operation: 'retrait', montant: 200_000 }, statut: 'Validée', commandeId: 'op-p', ageMs: 20_000 }
    await call(saisie)
    await call({ action: 'trashBankOperation', historyId: 'op-p', commandeId: 'banque-annulation-op-p' })
    expect(await call(saisie)).toMatchObject({ idempotent: true, historyId: 'op-p' })
    expect(await lire('history', 'op-p')).not.toHaveProperty('passageBanque')
  })

  it('[TC-550-09] (relecture M-5) en attente hors connexion, annulée, puis la saisie rejouée : ni brouillon ni marque ne reviennent', async () => {
    const saisie = { action: 'addBankOperation', transaction: { operation: 'depot', montant: 100_000 }, statut: 'Non Terminées', commandeId: 'op-q', ageMs: 20_000 }
    await call(saisie)
    await call({ action: 'trashBankOperation', draftId: 'op-q', commandeId: 'banque-annulation-op-q', ageMs: 20_000 })
    expect(await call(saisie)).toMatchObject({ idempotent: true })
    expect(await lire('drafts', 'op-q')).toBeUndefined()
    expect(await lire('history', 'banque-annulation-op-q')).not.toHaveProperty('passageBanque')
  })

  it('[TC-550-08] saisie hors connexion la veille : le jour de la marque est la veille', async () => {
    const ageMs = 30 * 3_600_000
    const { id } = await ajouter('depot', 100_000, 'Non Terminées', { commandeId: 'op-veille', ageMs })
    const attendu = cleJour(new Date(Date.now() - ageMs))
    expect((await lire('drafts', id)).passageBanque).toMatchObject({ jour: attendu, mois: attendu.slice(0, 7), depot: 1 })
  })
})

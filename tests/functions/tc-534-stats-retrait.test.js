import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { cleJour } from '../../functions/src/clients/statsClient.js'

/**
 * TC-534 — une opération retirée sort des statistiques du client
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §7.3, §8.3).
 *
 * Corbeille, annulation, et non terminée rouverte effacée : la mesure part, et
 * le plus court ou le plus long qu'elle tenait est recalculé sur les lignes qui
 * restent. Une ligne retirée perd sa marque : un second retrait ne trouve rien.
 *
 * Exécution : émulateur Firestore, projet demo-akayis-test.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'sr-gerant-a', store: 'sr-boutique-a' }
const MIN = 60_000

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${A.uid}`).set({ role: 'store_admin', active: true, storeId: A.store, name: 'Awa', email: 'sr@c2egf.test' })
  await db.doc(`stores/${A.store}`).set({ active: true, name: A.store, adminUid: A.uid })
  await db.doc(`clients/${A.store}/networkBalances/current`).set({ balances: { Orange: { stock: 900_000, liquidite: 300_000 } } })
}, 30000)

const commande = (data) => storeTransactionCommandHandler({ auth: { uid: A.uid }, data }, { db, FieldValue, logWriter: () => {} })
const transaction = (extra) => ({ clientId: 'client-1', client: { nom: 'Ouedraogo', prenom: 'Kader' }, type: 'Dépôt', reseau: 'Orange', code: '000111', montant: 100_000, statut: 'Non Terminées', ...extra })
/** Un remboursement compté : une non terminée notée il y a `ageMs`, encaissée en Cash. */
const rembourse = async (ageMs) => {
  const { id } = await commande({ action: 'add', transaction: transaction(), ageMs })
  return (await commande({ action: 'validateDraft', draftId: id, paymentMethod: 'Cash' })).historyId
}
const stats = async () => (await db.doc('statsClients/client-1').get())
const ligne = async (id) => (await db.doc(`clients/${A.store}/history/${id}`).get()).data()
const aujourdhui = () => cleJour(new Date())

describe('TC-534 — retirer une ligne comptée', () => {
  it('[TC-534-01] mettre à la corbeille un remboursement compté le retire', async () => {
    const id = await rembourse(10 * MIN)
    expect((await stats()).exists).toBe(true)
    await commande({ action: 'trashHistory', historyId: id })
    expect((await stats()).exists).toBe(false)
    expect((await ligne(id)).statsMesure).toBeUndefined()
  })

  it('[TC-534-02] annuler retire aussi', async () => {
    const id = await rembourse(10 * MIN)
    await commande({ action: 'cancelHistory', historyId: id })
    expect((await stats()).exists).toBe(false)
    expect((await ligne(id)).statsMesure).toBeUndefined()
  })

  it('[TC-534-03] supprimer le plus long recalcule le plus long', async () => {
    await rembourse(10 * MIN)
    const moyen = await rembourse(40 * MIN)
    const long = await rembourse(5 * 60 * MIN)
    const msMoyen = (await ligne(moyen)).statsMesure.ms

    await commande({ action: 'trashHistory', historyId: long })

    const fiche = (await stats()).data()
    expect(fiche.jours[aujourdhui()].depot).toMatchObject({ n: 2, maxMs: msMoyen })
    expect(fiche.mois[aujourdhui().slice(0, 7)].depot).toMatchObject({ n: 2, maxMs: msMoyen })
    expect(fiche.jours[aujourdhui()].depot.tranches.tresMauvais).toBe(0)
  })

  it('[TC-534-04] corbeille rejouée : retiré une fois', async () => {
    await rembourse(10 * MIN)
    const id = await rembourse(20 * MIN)
    await commande({ action: 'trashHistory', historyId: id, commandeId: 'cmd-corbeille-1' })
    const rejeu = await commande({ action: 'trashHistory', historyId: id, commandeId: 'cmd-corbeille-1' })
    expect(rejeu.idempotent).toBe(true)
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(1)
  })

  it('[TC-534-05] effacer une non terminée rouverte retire sa mesure (corbeille, puis suppression)', async () => {
    const parCorbeille = await rembourse(10 * MIN)
    const parSuppression = await rembourse(20 * MIN)
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(2)

    const r1 = await commande({ action: 'reopenHistory', historyId: parCorbeille })
    await commande({ action: 'trashDraft', draftId: r1.draftId })
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(1)
    const corbeille = (await db.collection(`clients/${A.store}/history`).where('origin', '==', 'draft').get()).docs[0].data()
    expect(corbeille.statsMesure).toBeUndefined()

    const r2 = await commande({ action: 'reopenHistory', historyId: parSuppression })
    await commande({ action: 'deleteDraft', draftId: r2.draftId })
    expect((await stats()).exists).toBe(false)
  })

  it('[TC-534-06] une ligne sans marque : statistiques intactes', async () => {
    await rembourse(10 * MIN)
    const avant = (await stats()).data()
    const { id } = await commande({ action: 'add', transaction: transaction({ statut: 'Validée' }) })
    await commande({ action: 'trashHistory', historyId: id })
    expect((await stats()).data()).toEqual(avant)
  })
})

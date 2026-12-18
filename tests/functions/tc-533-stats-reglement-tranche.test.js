import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { addTransactionPaymentHandler } from '../../functions/src/settlements/addTransactionPayment.js'
import { cleJour } from '../../functions/src/clients/statsClient.js'

/**
 * TC-533 — la tranche qui solde la ligne tient les statistiques du client
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §8.2).
 *
 * Deux portes, une seule tranche (`tranche.js`) : « Encaisser » à la caisse
 * (`addTransactionPayment`) et le remboursement accepté depuis l'app
 * (`acceptAgentRequest`, contrat v10 §11.3).
 *
 * Exécution : émulateur Firestore, projet demo-akayis-test.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'stt-caisse'
const STORE = 'stt-boutique'
const MIN = 60_000

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const credit = (over = {}) => ({
  type: 'Dépôt', montant: 5000, clientId: 'c1', client: { nom: 'KABORE', prenom: 'Awa' }, code: '70123456',
  reseau: 'Orange', statut: 'Non Terminées', storeId: STORE, createdAt: Timestamp.fromMillis(Date.now() - 25 * MIN), ...over,
})

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc(`users/${UID}`).set({ role: 'member', active: true, storeId: STORE, name: 'Caissière', email: 'c@c2egf.test' }),
    db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique T' }),
    db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 100_000, liquidite: 50_000 } } }),
    db.doc('globalClients/c1').set({ nom: 'KABORE', prenom: 'Awa', orange: '70123456' }),
    db.doc(`clients/${STORE}/drafts/op-1`).set(credit()),
  ])
})

const deps = () => ({ db, FieldValue, logWriter: () => {}, signalerOxygen: async () => {} })
const encaisser = (amount, paymentMethod, idempotencyKey) => addTransactionPaymentHandler(
  { auth: { uid: UID }, data: { draftId: 'op-1', amount, paymentMethod, idempotencyKey } },
  deps(),
)
const lire = async (chemin) => (await db.doc(chemin).get())
const stats = () => lire('statsClients/c1')
const aujourdhui = () => cleJour(new Date())

describe('TC-533 — la tranche finale compte', () => {
  it('[TC-533-01] deux tranches Cash 3 000 puis Orange Money 2 000 : un remboursement, modes partagés', async () => {
    await encaisser(3000, 'Cash', 'cle-1')
    expect((await stats()).exists).toBe(false)

    await encaisser(2000, 'Orange Money', 'cle-2')
    const ligne = (await lire(`clients/${STORE}/history/op-1`)).data()
    expect(ligne.statsMesure).toMatchObject({ fiche: 'c1', type: 'depot', jour: aujourdhui(), modes: { Cash: 3000, 'Orange Money': 2000 } })
    expect(ligne.statsMesure.ms).toBeGreaterThanOrEqual(25 * MIN)

    const compartiment = (await stats()).data().jours[aujourdhui()].depot
    expect(compartiment).toMatchObject({ n: 1, modes: { Cash: 3000, 'Orange Money': 2000 } })
    expect(compartiment.tranches.tresBon).toBe(1)
  })

  it('[TC-533-02] la tranche finale rejouée avec la même clé compte une fois', async () => {
    await encaisser(5000, 'Cash', 'cle-unique')
    const rejeu = await encaisser(5000, 'Cash', 'cle-unique')
    expect(rejeu).toMatchObject({ idempotent: true })
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(1)
  })

  it('[TC-533-03] le remboursement demandé depuis l’app compte', async () => {
    await db.doc(`clients/${STORE}/demandesAgent/r1`).set({
      distributeurId: 'c2egf', compteOxygen: 'ox-1', liaisonId: 'L1', clientId: 'c1',
      agent: { nom: 'KABORE', prenom: 'Awa', code: '70123456' },
      boutiqueId: STORE, boutiqueNom: 'Boutique T', sens: 'depot', reseau: 'Orange', montant: 5000,
      saisieLe: Timestamp.now(), etat: 'en_attente', creeLe: Timestamp.now(),
      reponduLe: null, reponduPar: null, operationId: null,
      nature: 'remboursement', cibleId: 'op-1', mode: 'Orange Money',
    })
    const r = await storeTransactionCommandHandler({ auth: { uid: UID }, data: { action: 'acceptAgentRequest', demandeId: 'r1' } }, deps())
    expect(r).toMatchObject({ accepted: true, fullySettled: true })
    expect((await lire(`clients/${STORE}/history/op-1`)).data().statsMesure.modes).toEqual({ 'Orange Money': 5000 })
    expect((await stats()).data().jours[aujourdhui()].depot.n).toBe(1)
  })

  it('[TC-533-04] un brouillon rouvert soldé par tranche garde sa mesure', async () => {
    const origine = { fiche: 'c1', type: 'depot', ms: 12 * MIN, jour: aujourdhui(), mois: aujourdhui().slice(0, 7), modes: { Cash: 5000 } }
    await db.doc(`clients/${STORE}/drafts/op-1`).set(credit({ statsMesure: origine, reopenedFromHistoryId: 'h-avant' }))
    await encaisser(5000, 'Cash', 'cle-rouverte')
    expect((await lire(`clients/${STORE}/history/op-1`)).data().statsMesure).toEqual(origine)
    expect((await stats()).exists).toBe(false)
  })
})

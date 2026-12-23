/**
 * TC-569 — Une SIM qui quitte la fiche, ou dont le code change, perd la
 *   position que son point de vente avait déclarée (vérifier mon compte).
 *
 * La position est celle du point de vente d'un AGENT : elle ne suit pas la SIM
 * chez un autre agent (décision de l'utilisateur, 2026-12-23), ni sous un autre
 * code (revue de sécurité du 2026-12-23 : Oxygen la renverra sous le nouveau).
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.5.
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { commandeSimHandler } from '../../functions/src/clients/commandeSim.js'
import { appliquerGeste } from '../../functions/src/clients/simsFiche.js'
import { COLLECTION_JOURNAL_VERIFICATION } from '../../functions/src/clients/identitesClients.js'

let adminApp
let db
const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Reçu : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
  return db.doc('chauffe/x').get()
}, 60000)

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

const T0 = Date.UTC(2026, 11, 23, 9, 0)
const deps = () => ({ db, Timestamp, maintenant: () => T0, signalerSims: async () => {} })

const CAISSIERE_A = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF SANKARIARE', active: true }
const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1 }
const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const MOUSSA_DEUX_SIM = appliquerGeste(MOUSSA, {
  action: 'ajouter', simId: 's2', dateAjout: '02/06/2026',
  sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' },
}, { boutique: { storeId: 'store-a', storeName: 'C2EGF SANKARIARE' } }).fiche
const AVEC_POSITIONS = (positions) => ({ ...MOUSSA_DEUX_SIM, oxygen: { positions } })
const ALI = { nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE' }

beforeEach(async () => {
  const url = `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Impossible de vider l'émulateur Firestore : HTTP ${res.status}`)
  await Promise.all([
    db.doc('stores/store-a').set({ active: true }),
    db.doc(`users/${CAISSIERE_A.uid}`).set(CAISSIERE_A),
    db.doc('globalClients/f1').set(AVEC_POSITIONS({ principale: POS, s2: POS })),
    db.doc('globalClients/f2').set(ALI),
  ])
}, 30000)

let numero = 0
const appel = (data) => commandeSimHandler({ auth: { uid: 'u-a' }, data: { commandeId: `cmd-${++numero}`, ...data } }, deps())
const lire = async (id) => (await db.doc(`globalClients/${id}`).get()).data()
const journal = async () => (await db.collection(COLLECTION_JOURNAL_VERIFICATION).get()).docs.map((d) => d.data())

describe('TC-569 — la position d’une SIM qui change de main ou de code', () => {
  it('[TC-569-01] déplacée chez un autre agent : elle part sans sa position', async () => {
    await appel({ action: 'deplacer', clientId: 'f2', simId: 'n1', sourceId: 'f1', sourceSimId: 's2', sim: {}, dateAjout: '23/12/2026' })
    expect((await lire('f1')).oxygen.positions).toEqual({ principale: POS })
    expect((await lire('f2')).oxygen).toBeUndefined()
    const [entree, ...reste] = await journal()
    expect(reste).toEqual([])
    expect(entree).toMatchObject({ type: 'position', clientId: 'f1', simId: 's2', position: null, cause: 'deplacement', appliquee: true })
    expect(entree.heure.toMillis()).toBe(T0)
  })

  it('[TC-569-02] retirée : sa position part avec elle', async () => {
    await appel({ action: 'retirer', clientId: 'f1', simId: 's2' })
    expect((await lire('f1')).oxygen.positions).toEqual({ principale: POS })
    expect(await journal()).toEqual([expect.objectContaining({ simId: 's2', cause: 'retrait', position: null })])
  })

  it('[TC-569-03] une SIM sans position : aucune entrée de journal', async () => {
    await db.doc('globalClients/f1').set(AVEC_POSITIONS({ principale: POS }))
    await appel({ action: 'retirer', clientId: 'f1', simId: 's2' })
    expect((await lire('f1')).oxygen.positions).toEqual({ principale: POS })
    expect(await journal()).toEqual([])
  })

  it('[TC-569-04] son code change : la position part ; sa localité seule change : elle reste', async () => {
    await appel({ action: 'modifier', clientId: 'f1', simId: 's2', sim: { localite: 'Kossodo' } })
    expect((await lire('f1')).oxygen.positions).toEqual({ principale: POS, s2: POS })
    expect(await journal()).toEqual([])

    await appel({ action: 'modifier', clientId: 'f1', simId: 's2', sim: { codeAgent: '4082399' } })
    expect((await lire('f1')).oxygen.positions).toEqual({ principale: POS })
    expect(await journal()).toEqual([expect.objectContaining({ simId: 's2', cause: 'modification', position: null })])
  })
})

/**
 * TC-446 — Le verrou de `relier` ne coupe plus l'agent dont une SIM est
 * partie (spec docs/superpowers/specs/2026-12-07-sim-partie-oxygen-design.md).
 *
 * Comportement protégé : quand le nouveau titulaire d'une SIM relie son app,
 * la liaison de l'ancien reste active si sa fiche ne porte plus cette SIM —
 * principale comprise, fiche supprimée comprise. Une fiche qui porte encore
 * l'identifiant (doublon d'avant la purge) voit sa liaison fermée, comme avant.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { genererCodeLiaisonHandler } from '../../functions/src/oxygen/genererCodeLiaison.js'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Reçu : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

const COLLECTIONS = ['users', 'globalClients', 'codesLiaisonOxygen', 'liaisonsOxygen', 'journalLiaisonsOxygen']
const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

const T0 = Date.UTC(2026, 11, 6, 9, 0)
let maintenantMs = T0
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' }
const deps = () => ({ db, Timestamp, maintenant: () => maintenantMs, oxygen: OXYGEN })
const CAISSIERE = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF OUAGA', active: true, name: 'C2EGF OUAGA' }

/** Une fiche à plusieurs SIM, telle que `commandeSim` l'écrit. */
const ficheSims = (nom, prenom, sims) => ({
  nom, prenom, registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA',
  codeAgent: sims[0].codeAgent, numeroAgent: sims[0].numeroAgent, orange: sims[0].codeAgent || sims[0].numeroAgent,
  sims, identifiantsAgent: sims.flatMap((s) => [s.codeAgent, s.numeroAgent]).filter(Boolean),
})
const AWA = ficheSims('OUEDRAOGO', 'Awa', [
  { id: 'principale', codeAgent: '2345678', numeroAgent: '70998877' },
  { id: 's2', codeAgent: '', numeroAgent: '76445566' },
])
const ISSA = ficheSims('KABORE', 'Issa', [{ id: 'principale', codeAgent: '7654321', numeroAgent: '' }])

beforeEach(async () => {
  maintenantMs = T0
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    // SEC-18 : les callables relisent la boutique du compte, active.
    ...['store-a', 'store-b'].map((id) => db.doc(`stores/${id}`).set({ active: true })),
    db.doc(`users/${CAISSIERE.uid}`).set(CAISSIERE),
    db.doc('globalClients/f-a').set(AWA),
    db.doc('globalClients/f-b').set(ISSA),
  ])
}, 30000)

const generer = async (clientId) => (await genererCodeLiaisonHandler({ auth: { uid: CAISSIERE.uid }, data: { clientId } }, deps())).code
const relier = async (identifiant, clientId, compteOxygen) => {
  const { statut, corps } = await traiterDemandeOxygen(
    { action: 'relier', distributeurId: 'c2egf', identifiant, code: await generer(clientId), compteOxygen }, deps(),
  )
  expect(statut).toBe(200)
  expect(corps.ok).toBe(true)
  return corps
}
const liaison = async (id) => (await db.doc(`liaisonsOxygen/${id}`).get()).data()

/** La SIM `simId` de `depuis` passe sur `vers`, comme `commandeSim` l'écrirait (plan 5). */
const deplacer = async (depuis, simId, vers) => {
  const source = (await db.doc(`globalClients/${depuis}`).get()).data()
  const cible = (await db.doc(`globalClients/${vers}`).get()).data()
  const sim = source.sims.find((s) => s.id === simId)
  const reste = source.sims.filter((s) => s.id !== simId)
  if (reste.length === 0) await db.doc(`globalClients/${depuis}`).delete()
  else await db.doc(`globalClients/${depuis}`).set(ficheSims(source.nom, source.prenom, reste))
  await db.doc(`globalClients/${vers}`).set(ficheSims(cible.nom, cible.prenom, [...cible.sims, { ...sim, id: 'n1' }]))
}

describe('TC-446 — une SIM partie ne coupe pas l’agent', () => {
  it('[TC-446-01] la SIM 2 d’Awa passe chez Issa, Issa relie son app : la liaison d’Awa reste active', async () => {
    const la = await relier('2345678', 'f-a', 'cpt-awa')
    maintenantMs += 3_600_000
    await deplacer('f-a', 's2', 'f-b')
    const lb = await relier('7654321', 'f-b', 'cpt-issa')
    expect((await liaison(la.liaison)).finLe).toBeNull()
    expect((await liaison(lb.liaison)).finLe).toBeNull()
    expect(lb).not.toHaveProperty('ancienCompte')
  })

  it('[TC-446-02] la principale d’Awa partie : sa liaison reste active malgré le verrou hérité', async () => {
    const la = await relier('2345678', 'f-a', 'cpt-awa')
    maintenantMs += 3_600_000
    await deplacer('f-a', 'principale', 'f-b')
    await relier('7654321', 'f-b', 'cpt-issa')
    expect((await liaison(la.liaison)).finLe).toBeNull()
  })

  it('[TC-446-03] la fiche de l’ancien titulaire supprimée avec sa dernière SIM : sa liaison reste active', async () => {
    await db.doc('globalClients/f-c').set(ficheSims('SANOU', 'Ali', [{ id: 'principale', codeAgent: '5550001', numeroAgent: '' }]))
    const lc = await relier('5550001', 'f-c', 'cpt-ali')
    maintenantMs += 3_600_000
    await deplacer('f-c', 'principale', 'f-b')
    await relier('7654321', 'f-b', 'cpt-issa')
    expect((await liaison(lc.liaison)).finLe).toBeNull()
  })

  it('[TC-446-04] une autre fiche qui porte encore la SIM (doublon) voit sa liaison fermée, comme avant', async () => {
    await db.doc('globalClients/f-d').set(ficheSims('KONE', 'Ali', [{ id: 'principale', codeAgent: '8880001', numeroAgent: '' }]))
    const ld = await relier('8880001', 'f-d', 'cpt-kone')
    maintenantMs += 3_600_000
    await db.doc('globalClients/f-b').set(ficheSims('KABORE', 'Issa', [
      { id: 'principale', codeAgent: '7654321', numeroAgent: '' },
      { id: 's2', codeAgent: '8880001', numeroAgent: '' },
    ]))
    const lb = await relier('7654321', 'f-b', 'cpt-issa')
    expect((await liaison(ld.liaison)).finLe).not.toBeNull()
    expect(lb.ancienCompte).toBe('cpt-kone')
  })

  it('[TC-446-05] une liaison d’avant v6 (cleVerrou seul) trouvée par la principale de la fiche reliée, sur une fiche qui ne la porte plus : reste active', async () => {
    await db.doc('liaisonsOxygen/L-v5').set({
      distributeurId: 'c2egf', clientId: 'f-a', cleVerrou: '7654321', compteOxygen: 'cpt-awa', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null,
    })
    await relier('7654321', 'f-b', 'cpt-issa')
    expect((await liaison('L-v5')).finLe).toBeNull()
  })
})

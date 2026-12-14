/**
 * TC-434 — `relier` et `rechercher` en liaison v6 (fiche unique, SIM partagées).
 *   Handlers avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 6, §10.2 ;
 * docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « La part CRM
 * du contrat liaison-agent v6 ».
 *
 * Comportement protégé :
 *   rechercher : trouve une fiche par une SIM qui n'est pas la principale, et
 *                ne rend toujours que le distributeur.
 *   relier     : rend `codes` (rejeu compris) ; la liaison porte `clesVerrou` ;
 *                le verrou ferme une liaison qui partage une SIM ; `autre_nom`
 *                et `fiche_double` sans consommer le code, et seulement une
 *                fois le code reconnu bon.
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

const T0 = Date.UTC(2026, 11, 5, 9, 0)
let maintenantMs = T0
const maintenant = () => maintenantMs
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' }
const deps = () => ({ db, Timestamp, maintenant, oxygen: OXYGEN })

const CAISSIERE = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF OUAGA', active: true, name: 'C2EGF OUAGA' }

const fiche = (over = {}) => ({
  nom: 'OUEDRAOGO', prenom: 'Awa', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA', ...over,
})

/** Une fiche à deux SIM ; la seconde n'a qu'un numéro, et n'est pas en haut. */
const MULTI = fiche({
  codeAgent: '2345678', numeroAgent: '70998877', orange: '2345678',
  sims: [
    { id: 'principale', codeAgent: '2345678', numeroAgent: '70998877' },
    { id: 's2', codeAgent: '', numeroAgent: '76445566' },
  ],
  identifiantsAgent: ['2345678', '70998877', '76445566'],
})
const CODES_MULTI = [{ code: '2345678', numero: '70998877' }, { numero: '76445566' }]

beforeEach(async () => {
  maintenantMs = T0
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    // SEC-18 : les callables relisent la boutique du compte, active.
    ...['store-a', 'store-b'].map((id) => db.doc(`stores/${id}`).set({ active: true })),
    db.doc(`users/${CAISSIERE.uid}`).set(CAISSIERE),
    db.doc('globalClients/f-multi').set(MULTI),
    // Même nom que f-multi, une autre fiche pas encore réunie.
    db.doc('globalClients/f-awa').set(fiche({ codeAgent: '1234567', numeroAgent: '70112233', orange: '1234567' })),
    // Un autre nom.
    db.doc('globalClients/f-ancien').set(fiche({ nom: 'KABORE', orange: '7654321' })),
  ])
}, 30000)

const generer = async (clientId) => {
  const { code } = await genererCodeLiaisonHandler({ auth: { uid: CAISSIERE.uid }, data: { clientId } }, deps())
  return code
}

const appel = (corps) => traiterDemandeOxygen(corps, deps())

const relier = async (identifiant, code, compteOxygen = 'cpt-1') => {
  const { statut, corps } = await appel({ action: 'relier', distributeurId: 'c2egf', identifiant, code, compteOxygen })
  expect(statut).toBe(200)
  return corps
}

const codeDe = async (clientId) => (await db.doc(`codesLiaisonOxygen/${clientId}`).get()).data()

describe('TC-434 — rechercher et relier, une fiche à plusieurs SIM', () => {
  it('[TC-434-01] rechercher trouve la fiche par une SIM qui n’est pas la principale, sans rien dire d’autre', async () => {
    const { statut, corps } = await appel({ action: 'rechercher', identifiant: '76445566' })
    expect(statut).toBe(200)
    expect(corps).toEqual({ trouve: true, distributeurId: 'c2egf', nom: 'C2EGF' })
  })

  it('[TC-434-02] relier par cette SIM rend toutes les SIM de la fiche ; la liaison porte les clés de la fiche', async () => {
    const reponse = await relier('76445566', await generer('f-multi'))
    expect(reponse).toEqual({
      ok: true, liaison: expect.any(String), nom: 'C2EGF', prenomAgent: 'Awa', nomAgent: 'OUEDRAOGO', codes: CODES_MULTI,
    })
    const liaison = (await db.doc(`liaisonsOxygen/${reponse.liaison}`).get()).data()
    expect(liaison).toMatchObject({
      clientId: 'f-multi', cleVerrou: '2345678', clesVerrou: ['f-multi', '2345678', '70998877', '76445566'], finLe: null,
    })
  })

  it('[TC-434-03] le rejeu rend la même réponse, codes compris', async () => {
    const code = await generer('f-multi')
    const premiere = await relier('2345678', code)
    expect(await relier('2345678', code)).toEqual(premiere)
    expect(premiere.codes).toEqual(CODES_MULTI)
  })

  it('[TC-434-04] le verrou ferme la liaison d’un autre compte qui partage une SIM de la fiche', async () => {
    // L'autre fiche PORTE encore la SIM (un doublon d'avant la purge) : depuis
    // le plan 6, des clés figées ne suffisent plus à fermer une liaison.
    await db.doc('globalClients/f-autre').set(fiche({ nom: 'SANOU', codeAgent: '9999999', numeroAgent: '76445566', orange: '9999999' }))
    await db.doc('liaisonsOxygen/L-autre').set({
      distributeurId: 'c2egf', clientId: 'f-autre', cleVerrou: '9999999', clesVerrou: ['f-autre', '9999999', '76445566'],
      compteOxygen: 'cpt-9', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null,
    })
    const reponse = await relier('2345678', await generer('f-multi'))
    expect(reponse).toMatchObject({ ok: true, ancienCompte: 'cpt-9' })
    const fermee = (await db.doc('liaisonsOxygen/L-autre').get()).data()
    expect(fermee).toMatchObject({ finLe: Timestamp.fromMillis(T0), fermeePar: reponse.liaison })
  })

  it('[TC-434-05] autre_nom : le compte tient une fiche à un autre nom ; le code reste bon', async () => {
    expect(await relier('7654321', await generer('f-ancien'))).toMatchObject({ ok: true })
    const code = await generer('f-multi')
    expect(await relier('2345678', code)).toEqual({ ok: false, raison: 'autre_nom' })
    const doc = await codeDe('f-multi')
    expect(doc.utiliseLe).toBeNull()
    expect(doc.echecs ?? 0).toBe(0)
    // Le code n'a pas été consommé : un autre compte s'en sert ensuite.
    expect(await relier('2345678', code, 'cpt-2')).toMatchObject({ ok: true, codes: CODES_MULTI })
  })

  it('[TC-434-06] fiche_double : le compte tient une autre fiche au même nom ; le code reste bon', async () => {
    expect(await relier('1234567', await generer('f-awa'))).toMatchObject({ ok: true })
    const code = await generer('f-multi')
    expect(await relier('76445566', code)).toEqual({ ok: false, raison: 'fiche_double' })
    expect((await codeDe('f-multi')).utiliseLe).toBeNull()
  })

  it('[TC-434-07] une liaison active dont la fiche n’existe plus ne compte pas', async () => {
    await db.doc('liaisonsOxygen/L-fantome').set({
      distributeurId: 'c2egf', clientId: 'f-supprimee', cleVerrou: '1111111', clesVerrou: ['f-supprimee', '1111111'],
      compteOxygen: 'cpt-1', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null,
    })
    expect(await relier('2345678', await generer('f-multi'))).toMatchObject({ ok: true, codes: CODES_MULTI })
  })

  it('[TC-434-08] un mauvais code reste code_incorrect : le nom ne se juge qu’une fois le code bon', async () => {
    expect(await relier('7654321', await generer('f-ancien'))).toMatchObject({ ok: true })
    const code = await generer('f-multi')
    const mauvais = code === '000000' ? '000001' : '000000'
    expect(await relier('2345678', mauvais)).toEqual({ ok: false, raison: 'code_incorrect' })
    expect((await codeDe('f-multi')).echecs).toBe(1)
  })
})

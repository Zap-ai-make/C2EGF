/**
 * TC-566 — `poserPositions` : la position de chaque SIM, déclarée par le point
 *   de vente qui la tient chez Oxygen.
 *
 * Contrat : liaison-agent v8 §11.4, corrections C7 à C10 (dépôt Oxygen, commit 5af2477).
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.4.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp, FieldValue, FieldPath } from 'firebase-admin/firestore'
import { genererCodeLiaisonHandler } from '../../functions/src/oxygen/genererCodeLiaison.js'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'
import { majAnnuaireClientsHandler } from '../../functions/src/clients/annuaireClients.js'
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
let maintenantMs = T0
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' }
const deps = () => ({ db, Timestamp, maintenant: () => maintenantMs, oxygen: OXYGEN })

const CAISSIERE_A = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF OUAGA', active: true, name: 'C2EGF OUAGA' }
const BOUTIQUE = { registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA' }
// La personne à prévenir concorde partout ici (v11 §14.4) : elle a ses propres
// cas dans TC-576, et ne doit pas masquer la raison que chaque test regarde.
const PREVENIR = { nom: 'ZONGO ADAMA', numero: '70556677' }
const FICHE = { nom: 'OUEDRAOGO', prenom: 'Awa', numeroIdentite: 'B12345678', codeAgent: '1234567', numeroAgent: '70112233', personneAPrevenir: PREVENIR, ...BOUTIQUE }
const SIMS = [
  { id: 'principale', codeAgent: '1234567', numeroAgent: '70112233', localite: 'Tanghin', ...BOUTIQUE, dateAjout: '01/12/2026' },
  { id: 's2', codeAgent: '7654322', numeroAgent: '', localite: 'Gounghin', ...BOUTIQUE, dateAjout: '02/12/2026' },
]
const ANCIENNE = { nom: 'KABORE', prenom: 'Issa', numeroIdentite: 'B87654321', orange: '7654321', personneAPrevenir: PREVENIR, ...BOUTIQUE }
const LECTURE = {
  nom: 'OUEDRAOGO', prenoms: 'AWA', numero: 'B12345678', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: T0 - 60_000,
}
const ENVOYE_PAR = { compte: 'cpt-1', personne: 'cpt-1', nom: 'Awa Ouedraogo', titre: 'Patron' }
const POS = { lat: 12.37, lng: -1.52, accordLe: T0 - 3_600_000 }

beforeEach(async () => {
  maintenantMs = T0
  const url = `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Impossible de vider l'émulateur Firestore : HTTP ${res.status}`)
  await Promise.all([
    db.doc('stores/store-a').set({ active: true }),
    db.doc(`users/${CAISSIERE_A.uid}`).set(CAISSIERE_A),
    db.doc('globalClients/f-awa').set(FICHE),
    db.doc('globalClients/f-ancien').set(ANCIENNE),
  ])
  for (const id of ['f-awa', 'f-ancien']) {
    await majAnnuaireClientsHandler({ params: { clientId: id } }, { db, FieldValue, FieldPath })
  }
  // Le répertoire rempli une fois (scripts/remplirIdentitesClients.mjs).
  await db.doc('identitesClients/_etat').set({ complet: true })
}, 30000)

const appeler = (corps) => traiterDemandeOxygen(corps, deps())

async function relie(clientId = 'f-awa', identifiant = '1234567') {
  const { code } = await genererCodeLiaisonHandler({ auth: { uid: 'u-a' }, data: { clientId } }, deps())
  const { corps } = await appeler({ action: 'relier', distributeurId: 'c2egf', identifiant, code, compteOxygen: 'cpt-1' })
  return corps.liaison
}

const poser = (liaison, positions, { envoyeLe = T0 - 1000, envoyePar = ENVOYE_PAR } = {}) =>
  appeler({ action: 'poserPositions', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison, envoyePar, envoyeLe, positions })

const deposer = (liaison, lecture = LECTURE) =>
  appeler({ action: 'deposerLecture', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison, lecture, declare: { prevenir: PREVENIR } })

const journal = async () => (await db.collection(COLLECTION_JOURNAL_VERIFICATION).where('type', '==', 'position').get()).docs.map((d) => d.data())
const fiche = async (id = 'f-awa') => (await db.doc(`globalClients/${id}`).get()).data()

describe('TC-566 — poserPositions', () => {
  it('[TC-566-01] deux SIM d’une fiche : rangées par SIM, journalisées sans nom ni titre', async () => {
    const liaison = await relie()
    await db.doc('globalClients/f-awa').update({ sims: SIMS })
    const { statut, corps } = await poser(liaison, [{ code: '1234567', position: { ...POS, precisionM: 25 } }, { code: '7654322', position: POS }])
    expect(statut).toBe(200)
    expect(corps.ok).toBe(true)
    expect((await fiche()).oxygen.positions).toEqual({
      principale: { position: { ...POS, precisionM: 25 }, envoyeLe: T0 - 1000, recuLe: T0, sim: { codeAgent: '1234567', numeroAgent: '70112233' } },
      s2: { position: POS, envoyeLe: T0 - 1000, recuLe: T0, sim: { codeAgent: '7654322', numeroAgent: '' } },
    })
    const entrees = await journal()
    expect(entrees).toHaveLength(2)
    for (const entree of entrees) {
      expect(entree).toMatchObject({ type: 'position', clientId: 'f-awa', cause: 'oxygen', appliquee: true, envoyePar: { compte: 'cpt-1', personne: 'cpt-1' } })
      expect(entree.envoyePar).not.toHaveProperty('nom')
      expect(entree.envoyePar).not.toHaveProperty('titre')
    }
  })

  // 14 SIM par fiche depuis le 27 décembre, 10 au plus par envoi : Oxygen coupe
  // en deux envois de même `envoyeLe` et `envoyePar`, sans SIM commune. La règle
  // « plus ancien » est par SIM : les deux passent (question d'Oxygen, 27 décembre).
  it('[TC-566-13] une fiche de 12 SIM, en deux envois de même envoyeLe sans SIM commune : les deux sont appliqués', async () => {
    const liaison = await relie()
    const douze = [SIMS[0], ...Array.from({ length: 11 }, (_, i) => ({ id: `s${i + 2}`, codeAgent: `76500${10 + i}`, numeroAgent: '', ...BOUTIQUE, dateAjout: '02/12/2026' }))]
    await db.doc('globalClients/f-awa').update({ sims: douze })
    const codes = douze.map((s) => s.codeAgent)
    const premier = await poser(liaison, codes.slice(0, 10).map((code) => ({ code, position: POS })), { envoyeLe: T0 - 1000 })
    const second = await poser(liaison, codes.slice(10).map((code) => ({ code, position: POS })), { envoyeLe: T0 - 1000 })
    expect(premier.corps.ok).toBe(true)
    expect(second.corps.ok).toBe(true)
    const positions = (await fiche()).oxygen.positions
    expect(Object.keys(positions).sort()).toEqual(douze.map((s) => s.id).sort())
    for (const p of Object.values(positions)) expect(p).toMatchObject({ position: POS, envoyeLe: T0 - 1000 })
    expect((await journal()).filter((e) => e.appliquee)).toHaveLength(12)
  })

  it('[TC-566-02] un code inconnu : tout l’envoi est refusé, rien n’est écrit', async () => {
    const liaison = await relie()
    expect(await poser(liaison, [{ code: '1234567', position: POS }, { code: '9999999', position: POS }]))
      .toEqual({ statut: 200, corps: { ok: false, raison: 'code_inconnu', code: '9999999' } })
    expect((await fiche()).oxygen).toBeUndefined()
    expect(await journal()).toEqual([])
  })

  it('[TC-566-03] un envoi plus ancien que la position gardée : journalisé, pas appliqué', async () => {
    const liaison = await relie()
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    await poser(liaison, [{ code: '1234567', position: { ...POS, lat: 11.18 } }], { envoyeLe: T0 - 5000 })
    expect((await fiche()).oxygen.positions.principale.position.lat).toBe(12.37)
    expect((await journal()).map((e) => e.appliquee).sort()).toEqual([false, true])
  })

  it('[TC-566-04] le même envoi renvoyé : rien n’est écrit', async () => {
    const liaison = await relie()
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    const avant = await fiche()
    maintenantMs = T0 + 60_000
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    expect((await fiche()).updatedAt).toEqual(avant.updatedAt)
    expect(await journal()).toHaveLength(1)
  })

  it('[TC-566-04b] la même position, envoyée plus tard : seule l’heure d’envoi avance, sans journal', async () => {
    const liaison = await relie()
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 })
    expect((await fiche()).oxygen.positions.principale).toMatchObject({ position: POS, envoyeLe: T0 })
    expect(await journal()).toHaveLength(1)
  })

  it('[TC-566-09] null (t1), null (t3), puis une position en retard (t2) : elle ne passe pas', async () => {
    const liaison = await relie()
    await poser(liaison, [{ code: '1234567', position: null }], { envoyeLe: T0 - 3000 })
    await poser(liaison, [{ code: '1234567', position: null }], { envoyeLe: T0 - 1000 })
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 2000 })
    expect((await fiche()).oxygen.positions.principale).toMatchObject({ position: null, envoyeLe: T0 - 1000 })
  })

  it('[TC-566-11] le numéro de la SIM corrigé : l’ancienne position ne compte plus, un envoi en retard reste refusé', async () => {
    const liaison = await relie()
    await deposer(liaison)
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    // Une boutique corrige le numéro agent (fiche à une SIM : écriture directe).
    await db.doc('globalClients/f-awa').update({ numeroAgent: '70112244' })
    const tardif = await poser(liaison, [{ code: '1234567', position: { ...POS, lat: 11.18 } }], { envoyeLe: T0 - 2000 })
    expect(tardif.corps.verification).toMatchObject({ statut: 'nonVerifie', raison: 'positionManquante' })
    expect((await fiche()).oxygen.positions.principale.position.lat).toBe(12.37)
    // Oxygen renvoie la position sous les identifiants d'aujourd'hui : elle compte.
    const renvoi = await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 })
    expect(renvoi.corps.verification.statut).toBe('verifie')
    expect((await fiche()).oxygen.positions.principale.sim).toEqual({ codeAgent: '1234567', numeroAgent: '70112244' })
  })

  it('[TC-566-12] le même envoi rejoué après une correction du numéro : refusé, la position reste caduque', async () => {
    const liaison = await relie()
    await deposer(liaison)
    await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    await db.doc('globalClients/f-awa').update({ numeroAgent: '70112244' })
    const rejeu = await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 1000 })
    expect(rejeu.corps.verification).toMatchObject({ statut: 'nonVerifie', raison: 'positionManquante' })
    expect((await fiche()).oxygen.positions.principale.sim).toEqual({ codeAgent: '1234567', numeroAgent: '70112233' })
  })

  it('[TC-566-10] deux codes pour la même SIM (code et numéro agent) : 400, rien n’est écrit', async () => {
    const liaison = await relie()
    const { statut } = await poser(liaison, [{ code: '1234567', position: POS }, { code: '70112233', position: null }])
    expect(statut).toBe(400)
    expect((await fiche()).oxygen).toBeUndefined()
    expect(await journal()).toEqual([])
  })

  it('[TC-566-05] « plus de position » : gardé avec son envoi, le statut redescend', async () => {
    const liaison = await relie()
    await deposer(liaison)
    const pose = await poser(liaison, [{ code: '1234567', position: POS }], { envoyeLe: T0 - 2000 })
    expect(pose.corps.verification.statut).toBe('verifie')
    const retire = await poser(liaison, [{ code: '1234567', position: null }], { envoyeLe: T0 - 1000 })
    expect(retire.corps.verification).toMatchObject({ statut: 'nonVerifie', raison: 'positionManquante' })
    expect((await fiche()).oxygen.positions.principale).toEqual({ position: null, envoyeLe: T0 - 1000, recuLe: T0, sim: { codeAgent: '1234567', numeroAgent: '70112233' } })
  })

  it('[TC-566-06] une fiche d’avant la séparation (`orange` seul) : la position va sous `principale`', async () => {
    const liaison = await relie('f-ancien', '7654321')
    await deposer(liaison, { ...LECTURE, nom: 'KABORE', prenoms: 'ISSA', numero: 'B87654321' })
    const { corps } = await poser(liaison, [{ code: '7654321', position: POS }])
    expect(Object.keys((await fiche('f-ancien')).oxygen.positions)).toEqual(['principale'])
    expect(corps.verification.statut).toBe('verifie')
  })

  it('[TC-566-07] `envoyePar` n’a que les quatre clés de `demandeur` : 400', async () => {
    const liaison = await relie()
    const { statut } = await poser(liaison, [{ code: '1234567', position: POS }], {
      envoyePar: { ...ENVOYE_PAR, verification: { statut: 'verifie', base: 'pieceSeule' } },
    })
    expect(statut).toBe(400)
    expect((await poser(liaison, [{ code: '1234567', position: { ...POS, precisionM: 0 } }])).statut).toBe(400)
  })

  it('[TC-566-08] la fiche n’existe plus : fiche_absente', async () => {
    const liaison = await relie()
    await db.doc('globalClients/f-awa').delete()
    expect(await poser(liaison, [{ code: '1234567', position: POS }])).toEqual({ statut: 200, corps: { ok: false, raison: 'fiche_absente' } })
  })
})

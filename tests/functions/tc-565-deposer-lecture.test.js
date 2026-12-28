/**
 * TC-565 / TC-567 — `deposerLecture` et le statut rendu par `lireActivite`.
 *   Handlers avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Contrat : liaison-agent v8 §11.2, §11.5 (dépôt Oxygen, commit 5af2477).
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.3, §6.5.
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
const maintenant = () => maintenantMs
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' }
const deps = () => ({ db, Timestamp, maintenant, oxygen: OXYGEN })

const CAISSIERE_A = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF OUAGA', active: true, name: 'C2EGF OUAGA' }
const FICHE = {
  nom: 'OUEDRAOGO', prenom: 'Awa', numeroIdentite: 'B 1234-5678', codeAgent: '1234567', numeroAgent: '70112233',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA',
  personneAPrevenir: { nom: 'Zongo Adama', numero: '70556677' },
}
const LECTURE = {
  nom: 'OUEDRAOGO', prenoms: 'AWA', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: T0 - 60_000,
}
const PREVENIR = { nom: 'ZONGO ADAMA', numero: '70556677' }
const DECLARE = { quartier: 'Tanghin', numeroPersonnel: '70112233', whatsapp: '+22670112233', prevenir: PREVENIR }

beforeEach(async () => {
  maintenantMs = T0
  const url = `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Impossible de vider l'émulateur Firestore : HTTP ${res.status}`)
  await Promise.all([
    db.doc('stores/store-a').set({ active: true }),
    db.doc(`users/${CAISSIERE_A.uid}`).set(CAISSIERE_A),
    db.doc('globalClients/f-awa').set(FICHE),
  ])
  // Le répertoire des numéros, comme le déclencheur le tient.
  await majAnnuaireClientsHandler({ params: { clientId: 'f-awa' } }, { db, FieldValue, FieldPath })
  // Le répertoire rempli une fois (scripts/remplirIdentitesClients.mjs).
  await db.doc('identitesClients/_etat').set({ complet: true })
}, 30000)

const appeler = (corps) => traiterDemandeOxygen(corps, deps())

/** Relie cpt-1 à f-awa, comme TC-377. */
async function relie() {
  const { code } = await genererCodeLiaisonHandler({ auth: { uid: 'u-a' }, data: { clientId: 'f-awa' } }, deps())
  const { corps } = await appeler({ action: 'relier', distributeurId: 'c2egf', identifiant: '1234567', code, compteOxygen: 'cpt-1' })
  return corps.liaison
}

const deposer = (liaison, lecture = LECTURE, declare = DECLARE, enPlus = {}) =>
  appeler({ action: 'deposerLecture', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison, lecture, ...(declare ? { declare } : {}), ...enPlus })

const journal = async () => (await db.collection(COLLECTION_JOURNAL_VERIFICATION).get()).docs.map((d) => d.data())
const fiche = async () => (await db.doc('globalClients/f-awa').get()).data()

describe('TC-565 — deposerLecture', () => {
  it('[TC-565-10] un dépôt conforme : la lecture sur la fiche, le statut, un journal sans identité', async () => {
    const liaison = await relie()
    const { statut, corps } = await deposer(liaison)
    expect(statut).toBe(200)
    // Lecture juste, mais aucune position encore : la dernière raison.
    expect(corps).toEqual({
      ok: true,
      verification: { statut: 'nonVerifie', raison: 'positionManquante', base: 'pieceEtFiche', calculeLe: T0 },
    })
    const lue = await fiche()
    expect(lue.oxygen.lecture).toEqual({ ...LECTURE, recuLe: T0 })
    expect(lue.oxygen.declare).toEqual(DECLARE)
    const [entree, ...reste] = await journal()
    expect(reste).toEqual([])
    expect(entree).toMatchObject({ type: 'lecture', clientId: 'f-awa', liaisonId: liaison, luLe: LECTURE.luLe, retenue: true, statut: 'nonVerifie', raison: 'positionManquante' })
    expect(JSON.stringify(entree)).not.toMatch(/OUEDRAOGO|B12345678|Tanghin|1990/)
  })

  it('[TC-565-11] une forme mauvaise est une panne de l’appelant : 400', async () => {
    const liaison = await relie()
    expect((await deposer(liaison, { ...LECTURE, numero: 'b123' })).statut).toBe(400)
    expect((await deposer(liaison, LECTURE, DECLARE, { image: 'x' })).statut).toBe(400)
    expect(await journal()).toEqual([])
  })

  it('[TC-565-12] liaison inconnue, puis fermée : refus métier en 200', async () => {
    expect(await deposer('inexistante')).toEqual({ statut: 200, corps: { ok: false, raison: 'liaison_inconnue' } })
    const liaison = await relie()
    await db.doc(`liaisonsOxygen/${liaison}`).update({ finLe: Timestamp.fromMillis(T0) })
    expect(await deposer(liaison)).toEqual({ statut: 200, corps: { ok: false, raison: 'liaison_fermee' } })
  })

  it('[TC-565-13] la fiche n’existe plus : fiche_absente', async () => {
    const liaison = await relie()
    await db.doc('globalClients/f-awa').delete()
    expect(await deposer(liaison)).toEqual({ statut: 200, corps: { ok: false, raison: 'fiche_absente' } })
  })

  it('[TC-565-14] rejoué : rien d’écrit, le statut du moment', async () => {
    const liaison = await relie()
    await deposer(liaison)
    const avant = await fiche()
    maintenantMs = T0 + 60_000
    const { corps } = await deposer(liaison)
    expect(corps.verification.calculeLe).toBe(T0 + 60_000)
    expect((await fiche()).updatedAt).toEqual(avant.updatedAt)
    expect(await journal()).toHaveLength(1)
  })

  it('[TC-565-15] une lecture plus ancienne : journalisée, pas retenue', async () => {
    const liaison = await relie()
    await deposer(liaison)
    await deposer(liaison, { ...LECTURE, luLe: LECTURE.luLe - 1000, numero: 'B99999999' })
    expect((await fiche()).oxygen.lecture.numero).toBe('B12345678')
    const retenues = (await journal()).map((e) => e.retenue).sort()
    expect(retenues).toEqual([false, true])
  })

  it('[TC-565-16] chaque dépôt remplace lecture et déclaration, jamais les positions', async () => {
    const liaison = await relie()
    const positions = { principale: { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '70112233' } } }
    await db.doc('globalClients/f-awa').update({ 'oxygen.positions': positions })
    await deposer(liaison)
    const { corps } = await deposer(liaison, { ...LECTURE, luLe: LECTURE.luLe + 1000 }, { whatsapp: '+22670112233', prevenir: PREVENIR })
    const lue = await fiche()
    expect(lue.oxygen.declare).toEqual({ whatsapp: '+22670112233', prevenir: PREVENIR })
    expect(lue.oxygen.positions).toEqual(positions)
    // Tout concorde, la position y est : vérifié.
    expect(corps.verification).toEqual({ statut: 'verifie', base: 'pieceEtFiche', calculeLe: T0 })
  })

  it('[TC-565-17] liaison Oxygen fermée par le profil : 403, comme les autres actions', async () => {
    const liaison = await relie()
    const { statut } = await traiterDemandeOxygen(
      { action: 'deposerLecture', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison, lecture: LECTURE },
      { ...deps(), oxygen: { ...OXYGEN, actif: false } },
    )
    expect(statut).toBe(403)
  })
})

describe('TC-575 — une saisie à la main déposée (v10 §13)', () => {
  const SAISIE = { ...LECTURE, controlesJustes: false, source: 'saisie' }

  it('[TC-575-20] gardée telle quelle, jugée sans controleFaux, et le journal dit « saisie »', async () => {
    const liaison = await relie()
    const { statut, corps } = await deposer(liaison, SAISIE)
    expect(statut).toBe(200)
    // Tout concorde sauf la position, qui manque encore : la dernière raison.
    expect(corps.verification).toEqual({ statut: 'nonVerifie', raison: 'positionManquante', base: 'pieceEtFiche', calculeLe: T0 })
    expect((await fiche()).oxygen.lecture).toEqual({ ...SAISIE, recuLe: T0 })
    const [entree] = await journal()
    expect(entree).toMatchObject({ type: 'lecture', luLe: SAISIE.luLe, retenue: true, source: 'saisie' })
  })

  it('[TC-575-21] sans source, la bande : la lecture reste sans source, le journal dit « bande »', async () => {
    const liaison = await relie()
    await deposer(liaison)
    expect((await fiche()).oxygen.lecture).not.toHaveProperty('source')
    const [entree] = await journal()
    expect(entree.source).toBe('bande')
  })

  it('[TC-575-22] une saisie qui prétend aux contrôles, ou sans naissance : 400, rien d’écrit', async () => {
    const liaison = await relie()
    expect((await deposer(liaison, { ...SAISIE, controlesJustes: true })).statut).toBe(400)
    const { naissance: _n, ...sansNaissance } = SAISIE
    expect((await deposer(liaison, sansNaissance)).statut).toBe(400)
    expect((await deposer(liaison, { ...SAISIE, source: 'photo' })).statut).toBe(400)
    expect(await journal()).toEqual([])
    expect((await fiche()).oxygen).toBeUndefined()
  })
})

describe('TC-578 — la personne à prévenir et le commercial déposés (v11 §14)', () => {
  it('[TC-578-10] gardés sur la fiche, jamais au journal ; la raison y est', async () => {
    const liaison = await relie()
    const { corps } = await deposer(liaison, LECTURE, { prevenir: { nom: 'KONE ALI', numero: '76001122' }, commercial: 'Ilboudo Paul' })
    expect(corps.verification).toEqual({ statut: 'nonVerifie', raison: 'prevenirDifferent', base: 'pieceEtFiche', calculeLe: T0 })
    expect((await fiche()).oxygen.declare).toEqual({ prevenir: { nom: 'KONE ALI', numero: '76001122' }, commercial: 'Ilboudo Paul' })
    const [entree] = await journal()
    expect(entree.raison).toBe('prevenirDifferent')
    expect(JSON.stringify(entree)).not.toMatch(/KONE|76001122|Ilboudo|Zongo/i)
  })

  it('[TC-578-11] sans personne à prévenir dans l’envoi, ou sur la fiche : prevenirAbsent', async () => {
    const liaison = await relie()
    expect((await deposer(liaison, LECTURE, null)).corps.verification.raison).toBe('prevenirAbsent')
    await db.doc('globalClients/f-awa').update({ personneAPrevenir: FieldValue.delete() })
    expect((await deposer(liaison, { ...LECTURE, luLe: LECTURE.luLe + 1 })).corps.verification.raison).toBe('prevenirAbsent')
  })

  it('[TC-578-12] renvoyé avec le même luLe : un rejeu, la correction est ignorée ; avec un luLe nouveau, elle compte', async () => {
    const liaison = await relie()
    const KONE = { prevenir: { nom: 'KONE ALI', numero: '76001122' } }
    await deposer(liaison, LECTURE, KONE)
    const rejeu = await deposer(liaison)
    expect(rejeu.statut).toBe(200)
    expect(rejeu.corps.verification.raison).toBe('prevenirDifferent')
    expect((await fiche()).oxygen.declare).toEqual(KONE)
    expect((await deposer(liaison, { ...LECTURE, luLe: LECTURE.luLe + 1 })).corps.verification.raison).toBe('positionManquante')
  })

  it('[TC-578-13] une forme fausse : 400, rien d’écrit', async () => {
    const liaison = await relie()
    expect((await deposer(liaison, LECTURE, { prevenir: { nom: 'ZONGO ADAMA' } })).statut).toBe(400)
    expect((await deposer(liaison, LECTURE, { prevenir: PREVENIR, commercial: ' Paul' })).statut).toBe(400)
    expect(await journal()).toEqual([])
    expect((await fiche()).oxygen).toBeUndefined()
  })
})

describe('TC-567 — le statut dans lireActivite', () => {
  const lire = (liaison, curseur) =>
    appeler({ action: 'lireActivite', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison, ...(curseur ? { curseur } : {}) })

  it('[TC-567-01] première page d’une liaison active seulement', async () => {
    const liaison = await relie()
    const premiere = await lire(liaison)
    expect(premiere.corps.verification).toEqual({ statut: 'nonVerifie', raison: 'aucuneLecture', base: 'pieceEtFiche', calculeLe: T0 })

    await deposer(liaison)
    expect((await lire(liaison)).corps.verification.raison).toBe('positionManquante')
    expect((await lire(liaison, premiere.corps.curseur)).corps).not.toHaveProperty('verification')
  })

  it('[TC-567-02] ni pour une liaison fermée, ni sans fiche', async () => {
    const liaison = await relie()
    await db.doc('globalClients/f-awa').delete()
    expect((await lire(liaison)).corps).not.toHaveProperty('verification')
    await db.doc('globalClients/f-awa').set(FICHE)
    await db.doc(`liaisonsOxygen/${liaison}`).update({ finLe: Timestamp.fromMillis(T0) })
    expect((await lire(liaison)).corps).not.toHaveProperty('verification')
  })
})

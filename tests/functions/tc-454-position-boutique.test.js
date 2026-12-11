import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'

/**
 * TC-454 — La position de la boutique : enregistrée par le compte boutique
 * (`updateStorePosition`), servie à Oxygen dans `listerBoutiques`.
 *
 * Spec : docs/superpowers/specs/2026-12-11-position-boutique-design.md.
 *
 * Comportement protégé :
 *   la fiche porte `position: { lat, lng, precisionM?, source }` et
 *   `positionLe`, arrondie à 6 décimales ; un journal avec l'avant et l'après ;
 *   la même position : inchangé, aucun journal ; une valeur fausse : refusée,
 *   rien d'écrit ; le compte boutique seul ;
 *   Oxygen reçoit `position: { lat, lng }` seulement, rien sans position.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'pos-gerant-a', store: 'pos-boutique-a' }
const B = { uid: 'pos-gerant-b', store: 'pos-boutique-b' }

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
  }
})

const call = (uid, data) => storeTransactionCommandHandler({ auth: { uid }, data }, { db, FieldValue, logWriter: () => {} })
const fiche = async (store) => (await db.doc(`stores/${store}`).get()).data()
const journaux = async (store) => (await db.collection(`clients/${store}/auditLogs`).where('action', '==', 'updateStorePosition').get()).docs.map((d) => d.data())
const echec = (promesse) => promesse.then(() => null, (e) => e)

const ICI = { lat: 12.371430, lng: -1.519712, precisionM: 40, source: 'appareil' }

describe('TC-454 — updateStorePosition', () => {
  it('[TC-454-01] enregistre la position, son heure, et un journal avec l’avant et l’après', async () => {
    expect(await call(A.uid, { action: 'updateStorePosition', position: ICI })).toEqual({ position: ICI })
    const lue = await fiche(A.store)
    expect(lue.position).toEqual(ICI)
    expect(lue.positionLe).toBeDefined()
    expect((await fiche(B.store)).position).toBeUndefined()
    const [journal] = await journaux(A.store)
    expect(journal).toMatchObject({ uid: A.uid, avant: null, apres: ICI })
  })

  it('[TC-454-02] la même position : inchangé, aucun journal de plus', async () => {
    await call(A.uid, { action: 'updateStorePosition', position: ICI })
    expect(await call(A.uid, { action: 'updateStorePosition', position: ICI })).toEqual({ position: ICI, inchange: true })
    expect(await journaux(A.store)).toHaveLength(1)
  })

  it('[TC-454-03] une valeur fausse est refusée, rien ne s’écrit', async () => {
    for (const position of [
      { ...ICI, lat: 91 }, { ...ICI, lng: 'x' }, { ...ICI, lat: Number.NaN }, { ...ICI, lng: -181 },
      { ...ICI, precisionM: -3 }, { ...ICI, source: 'gps' }, null, 'ici',
    ]) {
      const erreur = await echec(call(A.uid, { action: 'updateStorePosition', position }))
      expect(erreur?.code).toBe('STORE_TRANSACTION_INVALID')
      expect(erreur.message).toBe('Position invalide.')
    }
    expect((await fiche(A.store)).position).toBeUndefined()
    expect(await journaux(A.store)).toHaveLength(0)
  })

  it('[TC-454-04] un compte qui n’est pas la boutique est refusé', async () => {
    await db.doc(`users/${A.uid}`).update({ role: 'member' })
    const erreur = await echec(call(A.uid, { action: 'updateStorePosition', position: ICI }))
    expect(erreur?.code).toBe('ROLE_FORBIDDEN')
    expect(erreur.message).toBe('Seul le compte boutique modifie sa position.')
  })

  it('[TC-454-05] arrondie à 6 décimales ; collée, sans précision : pas de precisionM', async () => {
    const collee = { lat: 12.37143027, lng: -1.51971234, source: 'saisie' }
    expect(await call(A.uid, { action: 'updateStorePosition', position: collee }))
      .toEqual({ position: { lat: 12.37143, lng: -1.519712, source: 'saisie' } })
    expect((await fiche(A.store)).position).toEqual({ lat: 12.37143, lng: -1.519712, source: 'saisie' })
  })

  it('[TC-454-07] (relecture M-5) une clé inconnue, une précision nulle ou infinie, un tableau, (0, 0) : refusés', async () => {
    for (const position of [
      { ...ICI, altitude: 1 }, { ...ICI, precisionM: 0 }, { ...ICI, precisionM: null }, { ...ICI, precisionM: Number.POSITIVE_INFINITY },
      [12.37, -1.52], { lat: 0, lng: 0, source: 'saisie' },
    ]) {
      const erreur = await echec(call(A.uid, { action: 'updateStorePosition', position }))
      expect(erreur?.code).toBe('STORE_TRANSACTION_INVALID')
    }
    expect((await fiche(A.store)).position).toBeUndefined()
  })

  it('[TC-454-08] (relecture M-5) les mêmes coordonnées, collées après avoir été trouvées : écrites', async () => {
    await call(A.uid, { action: 'updateStorePosition', position: ICI })
    const collee = { lat: ICI.lat, lng: ICI.lng, source: 'saisie' }
    expect(await call(A.uid, { action: 'updateStorePosition', position: collee })).toEqual({ position: collee })
    expect(await journaux(A.store)).toHaveLength(2)
  })
})

describe('TC-454 — listerBoutiques rend la position', () => {
  const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF', remboursement: true }
  const T0 = Date.UTC(2026, 11, 11, 9, 0)
  const lister = () => traiterDemandeOxygen(
    { action: 'listerBoutiques', distributeurId: 'c2egf', compteOxygen: 'ox-1', liaison: 'L1', avecToutes: true },
    { db, Timestamp, maintenant: () => T0, oxygen: OXYGEN },
  )

  it('[TC-454-06] `position: { lat, lng }` en nombres, rien d’autre ; rien pour une boutique sans position', async () => {
    await Promise.all([
      db.doc('liaisonsOxygen/L1').set({ compteOxygen: 'ox-1', distributeurId: 'c2egf', clientId: 'c1', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null }),
      db.doc('globalClients/c1').set({ nom: 'KABORE', prenom: 'Awa', orange: '70123456' }),
      db.doc(`clients/${A.store}/history/h1`).set({ clientId: 'c1', type: 'Dépôt', montant: 1000, createdAt: Timestamp.fromMillis(T0 - 500) }),
    ])
    await call(A.uid, { action: 'updateStorePosition', position: ICI })

    const { corps } = await lister()
    const parId = Object.fromEntries(corps.boutiques.map((b) => [b.id, b]))
    expect(parId[A.store].position).toEqual({ lat: 12.37143, lng: -1.519712 })
    expect(parId[B.store]).not.toHaveProperty('position')
    expect(corps.servies).toEqual([expect.objectContaining({ id: A.store, position: { lat: 12.37143, lng: -1.519712 } })])
  })
})

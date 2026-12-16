/**
 * TC-458 — La position de la boutique mesurée par un téléphone
 * (`positionParTelephone`). Handler avec l'émulateur Firestore, l'horloge et
 * l'aléa injectés.
 *
 * Spec : docs/superpowers/specs/2026-12-13-position-par-telephone-design.md.
 *
 * Comportement protégé :
 *   ouvrir  : le compte boutique seul ; un jeton de 16 octets (base64url),
 *             valable 10 minutes, en attente ;
 *   deposer : sans compte ; un jeton connu, en attente, non expiré, servi une
 *             fois ; une position valide ; la fiche de la boutique jamais
 *             touchée ; sinon JETON_INVALIDE, et rien ne s'écrit ;
 *   fermer  : le compte qui a ouvert le jeton ; un jeton fermé ne reçoit plus
 *             rien (relecture finale, m-7).
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import {
  COLLECTION_JETONS_POSITION, DUREE_JETON_MS, creerLimiteurDepots, positionParTelephoneHandler,
} from '../../functions/src/boutiques/positionParTelephone.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const T0 = Date.UTC(2026, 11, 13, 9, 0)
let maintenantMs = T0
const ALEA = Buffer.from('0123456789abcdef')
const JETON = ALEA.toString('base64url')
// Un limiteur par test (relecture du lot E4, mineur 8) : celui du module,
// partagé avec une horloge figée, comptait les dépôts de tout le fichier. La
// limite elle-même est testée dans TC-473.
let limiteur = creerLimiteurDepots()
const appel = (uid, data) => positionParTelephoneHandler(
  { auth: uid ? { uid } : null, data },
  { db, Timestamp, maintenant: () => maintenantMs, aleatoire: () => ALEA, limiteur },
)
const echec = (promesse) => promesse.then(() => null, (e) => e)
const jeton = async () => (await db.doc(`${COLLECTION_JETONS_POSITION}/${JETON}`).get()).data()

const ICI = { lat: 12.371431, lng: -1.519712, precisionM: 8 }

beforeEach(async () => {
  maintenantMs = T0
  limiteur = creerLimiteurDepots()
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('users/u-admin').set({ role: 'store_admin', active: true, storeId: 'store-a', name: 'Awa' }),
    db.doc('users/u-admin2').set({ role: 'store_admin', active: true, storeId: 'store-a', name: 'Moussa' }),
    db.doc('users/u-membre').set({ role: 'member', active: true, storeId: 'store-a', name: 'Issa' }),
    db.doc('users/u-inactif').set({ role: 'store_admin', active: false, storeId: 'store-b', name: 'Ali' }),
    db.doc('stores/store-a').set({ active: true, name: 'Boutique A' }),
  ])
// 30 s : le premier passage attend le démarrage de firebase-admin, près de
// 10 s sur cette machine (même raison que TC-256).
}, 30000)

describe('TC-458 — positionParTelephone', () => {
  it('[TC-458-01] ouvrir : un jeton de 16 octets, en attente, valable 10 minutes, pour la boutique du compte', async () => {
    // Une DURÉE, pas une heure : le PC la compte depuis la réponse, quelle que
    // soit son horloge (relecture finale, I-2).
    expect(await appel('u-admin', { action: 'ouvrir' })).toEqual({ jeton: JETON, dureeMs: DUREE_JETON_MS })
    expect(DUREE_JETON_MS).toBe(600_000)
    const lu = await jeton()
    expect(lu).toMatchObject({ storeId: 'store-a', uid: 'u-admin', etat: 'attente' })
    expect(lu.expireLe.toMillis()).toBe(T0 + DUREE_JETON_MS)
  })

  it('[TC-458-02] ouvrir : sans compte, pour un membre ou un compte désactivé, refusé', async () => {
    expect((await echec(appel(null, { action: 'ouvrir' })))?.code).toBe('UNAUTHENTICATED')
    expect((await echec(appel('u-membre', { action: 'ouvrir' })))?.code).toBe('ROLE_FORBIDDEN')
    expect((await echec(appel('u-inactif', { action: 'ouvrir' })))?.code).toBe('PROFILE_INACTIVE')
    expect(await jeton()).toBeUndefined()
  })

  it('[TC-458-03] deposer : sans compte, la position arrive sur le jeton ; la fiche de la boutique n’est pas touchée', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    maintenantMs = T0 + 60_000
    expect(await appel(null, { action: 'deposer', jeton: JETON, position: ICI })).toEqual({ ok: true })
    const lu = await jeton()
    expect(lu).toMatchObject({ etat: 'deposee', position: { ...ICI, source: 'appareil' } })
    expect(lu.deposeeLe.toMillis()).toBe(T0 + 60_000)
    expect((await db.doc('stores/store-a').get()).data().position).toBeUndefined()
  })

  it('[TC-458-04] un jeton expiré, déjà servi, inconnu ou mal formé : JETON_INVALIDE, rien ne s’écrit', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    maintenantMs = T0 + DUREE_JETON_MS + 1
    const expire = await echec(appel(null, { action: 'deposer', jeton: JETON, position: ICI }))
    expect(expire?.code).toBe('JETON_INVALIDE')
    expect(expire.message).toBe('Ce QR code n’est plus valable. Recommencez depuis le PC.')
    expect((await jeton()).etat).toBe('attente')

    maintenantMs = T0
    await appel(null, { action: 'deposer', jeton: JETON, position: ICI })
    expect((await echec(appel(null, { action: 'deposer', jeton: JETON, position: { ...ICI, lat: 12.4 } })))?.code).toBe('JETON_INVALIDE')
    expect((await jeton()).position.lat).toBe(ICI.lat)

    expect((await echec(appel(null, { action: 'deposer', jeton: 'AAAAAAAAAAAAAAAAAAAAAA', position: ICI })))?.code).toBe('JETON_INVALIDE')
    expect((await echec(appel(null, { action: 'deposer', jeton: '../stores/store-a', position: ICI })))?.code).toBe('JETON_INVALIDE')
  })

  it('[TC-458-05] une position invalide est refusée, le jeton reste en attente', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    for (const position of [{ ...ICI, lat: 91 }, { lat: 0, lng: 0 }, null, 'ici', { ...ICI, altitude: 3 }]) {
      expect((await echec(appel(null, { action: 'deposer', jeton: JETON, position })))?.code).toBe('POSITION_INVALIDE')
    }
    expect((await jeton()).etat).toBe('attente')
  })

  it('[TC-458-06] une action inconnue, ou un champ en trop, est refusée', async () => {
    expect((await echec(appel('u-admin', { action: 'effacer' })))?.code).toBe('INVALID_COMMANDE')
    expect((await echec(appel('u-admin', { action: 'ouvrir', storeId: 'store-b' })))?.code).toBe('INVALID_REQUEST_ID')
  })

  it('[TC-458-07] deux dépôts au même instant : un seul passe, l’autre est refusé', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    const LA = { ...ICI, lat: 12.4 }
    const resultats = await Promise.all([
      echec(appel(null, { action: 'deposer', jeton: JETON, position: ICI })).then((e) => e?.code ?? 'ok'),
      echec(appel(null, { action: 'deposer', jeton: JETON, position: LA })).then((e) => e?.code ?? 'ok'),
    ])
    expect([...resultats].sort()).toEqual(['JETON_INVALIDE', 'ok'])
    const gagnant = resultats[0] === 'ok' ? ICI : LA
    expect((await jeton()).position.lat).toBe(gagnant.lat)
  })

  it('[TC-458-08] la source vient du serveur : « saisie » envoyée par le téléphone devient « appareil »', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    await appel(null, { action: 'deposer', jeton: JETON, position: { ...ICI, source: 'saisie' } })
    expect((await jeton()).position.source).toBe('appareil')
  })

  it('[TC-458-09] un jeton sans date d’expiration est refusé', async () => {
    await db.doc(`${COLLECTION_JETONS_POSITION}/${JETON}`).set({ storeId: 'store-a', uid: 'u-admin', etat: 'attente' })
    expect((await echec(appel(null, { action: 'deposer', jeton: JETON, position: ICI })))?.code).toBe('JETON_INVALIDE')
    expect((await jeton()).etat).toBe('attente')
  })

  it('[TC-458-10] fermer : le compte qui l’a ouvert ; ensuite, le téléphone est refusé', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    expect((await echec(appel(null, { action: 'fermer', jeton: JETON })))?.code).toBe('UNAUTHENTICATED')
    expect((await echec(appel('u-admin2', { action: 'fermer', jeton: JETON })))?.code).toBe('JETON_INVALIDE')
    expect((await jeton()).etat).toBe('attente')

    expect(await appel('u-admin', { action: 'fermer', jeton: JETON })).toEqual({ ok: true })
    expect((await jeton()).etat).toBe('fermee')
    expect((await echec(appel(null, { action: 'deposer', jeton: JETON, position: ICI })))?.code).toBe('JETON_INVALIDE')
    expect((await jeton()).position).toBeUndefined()
  })

  it('[TC-458-11] fermer un jeton déjà servi ne change rien, sans erreur', async () => {
    await appel('u-admin', { action: 'ouvrir' })
    await appel(null, { action: 'deposer', jeton: JETON, position: ICI })
    expect(await appel('u-admin', { action: 'fermer', jeton: JETON })).toEqual({ ok: true })
    expect(await jeton()).toMatchObject({ etat: 'deposee', position: { ...ICI, source: 'appareil' } })
  })
})

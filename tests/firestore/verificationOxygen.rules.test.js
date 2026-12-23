/**
 * TC-571 — Règles Firestore de « Vérifier mon compte ».
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.6 ;
 * contrat liaison-agent v8 §11.6 : « lu par toutes les boutiques, écrit par le
 * serveur seul ».
 *
 * Comportement protégé :
 *   - le bloc `oxygen` d'une fiche (la lecture de la CNIB, les positions) ne
 *     s'écrit ni à la création ni à la modification depuis un navigateur. Sans
 *     cela, « Vérifié » se poserait depuis n'importe quel poste ;
 *   - une correction ordinaire d'une fiche qui porte `oxygen` passe ;
 *   - `identitesClients` : fermé à tous ; `journalVerification` : le patron lit,
 *     personne n'écrit.
 *
 * Testé avec deux boutiques, comme l'exige AGENTS.md.
 */

import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, deleteField } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSucceeds, assertFails, getAuthenticatedContext, seedDocument, emulateurFirestore } from './helpers.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf-8')

let testEnv

beforeAll(async () => {
  const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || ''
  if (projectId !== 'demo-akayis-test') {
    throw new Error(`SÉCURITÉ : projectId doit être exactement "demo-akayis-test". Valeur reçue : "${projectId}"`)
  }
  testEnv = await initializeTestEnvironment({ projectId: 'demo-akayis-test', firestore: { rules, ...emulateurFirestore() } })
})

afterAll(async () => {
  if (testEnv) await testEnv.cleanup()
})

const LECTURE = { nom: 'TRAORE', prenoms: 'AWA', numero: 'B12345678', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1 }
const POSITIONS = { principale: { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1 } }
const FICHE_A = { nom: 'TRAORE', prenom: 'Awa', numeroIdentite: 'B12345678', codeAgent: '1234567', registeredStoreId: 'store-a', registeredStoreName: 'A' }

beforeEach(async () => {
  await testEnv.clearFirestore()
  await Promise.all([
    seedDocument(testEnv, 'stores', 'store-a', { name: 'A', active: true }),
    seedDocument(testEnv, 'stores', 'store-b', { name: 'B', active: true }),
    seedDocument(testEnv, 'users', 'u-admin-a', { active: true, role: 'store_admin', storeId: 'store-a', storeName: 'A' }),
    seedDocument(testEnv, 'users', 'u-member-b', { active: true, role: 'member', storeId: 'store-b', storeName: 'B' }),
    seedDocument(testEnv, 'users', 'u-patron', { active: true, role: 'system_manager' }),
    seedDocument(testEnv, 'globalClients', 'f1', { ...FICHE_A, oxygen: { lecture: LECTURE, positions: POSITIONS } }),
    seedDocument(testEnv, 'identitesClients', 'B12345678', { fiches: ['f1'] }),
    seedDocument(testEnv, 'journalVerification', 'j1', { type: 'lecture', clientId: 'f1', statut: 'verifie' }),
  ])
})

const fs = (uid) => getAuthenticatedContext(testEnv, uid).firestore()

describe('TC-571 — le bloc oxygen, écrit par le serveur seul', () => {
  it('[TC-571-01] une boutique ne crée pas une fiche avec `oxygen` ; sans, elle la crée', async () => {
    await assertFails(setDoc(doc(fs('u-admin-a'), 'globalClients', 'f-neuve'), { ...FICHE_A, oxygen: { lecture: LECTURE } }))
    await assertSucceeds(setDoc(doc(fs('u-admin-a'), 'globalClients', 'f-neuve'), FICHE_A))
  })

  it('[TC-571-02] une autre boutique ne touche ni à la lecture, ni à une position, ni n’efface le bloc', async () => {
    const fiche = doc(fs('u-member-b'), 'globalClients', 'f1')
    await assertFails(updateDoc(fiche, { 'oxygen.lecture.controlesJustes': false }))
    await assertFails(updateDoc(fiche, { 'oxygen.lecture': { ...LECTURE, numero: 'B99999999' } }))
    await assertFails(updateDoc(fiche, { 'oxygen.positions.principale': null }))
    await assertFails(updateDoc(fiche, { oxygen: deleteField() }))
    // Sa propre boutique non plus.
    await assertFails(updateDoc(doc(fs('u-admin-a'), 'globalClients', 'f1'), { 'oxygen.declare': { quartier: 'X' } }))
  })

  it('[TC-571-03] une correction ordinaire d’une fiche qui porte `oxygen` passe', async () => {
    await assertSucceeds(updateDoc(doc(fs('u-member-b'), 'globalClients', 'f1'), { numeroIdentite: 'B 1234-5678', prenom: 'Awa Mariam' }))
  })
})

describe('TC-571 — le répertoire et le journal', () => {
  it('[TC-571-04] `identitesClients` : ni boutique ni patron ne lit ni n’écrit', async () => {
    for (const uid of ['u-admin-a', 'u-member-b', 'u-patron']) {
      await assertFails(getDoc(doc(fs(uid), 'identitesClients', 'B12345678')))
      await assertFails(getDocs(collection(fs(uid), 'identitesClients')))
      await assertFails(setDoc(doc(fs(uid), 'identitesClients', 'B12345678'), { fiches: [] }))
    }
  })

  it('[TC-571-05] `journalVerification` : le patron lit ; personne n’écrit ni n’efface', async () => {
    await assertSucceeds(getDoc(doc(fs('u-patron'), 'journalVerification', 'j1')))
    for (const uid of ['u-admin-a', 'u-member-b']) {
      await assertFails(getDoc(doc(fs(uid), 'journalVerification', 'j1')))
    }
    for (const uid of ['u-admin-a', 'u-member-b', 'u-patron']) {
      await assertFails(setDoc(doc(fs(uid), 'journalVerification', 'j2'), { type: 'lecture' }))
      await assertFails(deleteDoc(doc(fs(uid), 'journalVerification', 'j1')))
    }
  })
})

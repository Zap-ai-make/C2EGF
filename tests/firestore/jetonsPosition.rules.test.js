/**
 * TC-458-R — Les jetons de la position par téléphone : lus par le compte qui
 * les a ouverts, écrits par le serveur seul
 * (spec docs/superpowers/specs/2026-12-13-position-par-telephone-design.md).
 *
 * ⚠ L'ÉMULATEUR DE L'ENVIRONNEMENT : ce fichier lit FIRESTORE_EMULATOR_HOST
 *   au lieu du port 8080 en dur, pour tourner sur un émulateur de test séparé.
 */

import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSucceeds, assertFails, getAuthenticatedContext, getUnauthenticatedContext, seedDocument } from './helpers.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf-8')

let testEnv

beforeAll(async () => {
  const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || ''
  if (projectId !== 'demo-akayis-test') {
    throw new Error(`SÉCURITÉ : projectId doit être exactement "demo-akayis-test". Valeur reçue : "${projectId}"`)
  }
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-akayis-test',
    firestore: { rules, host, port: Number(port) },
  })
})

afterAll(async () => {
  if (testEnv) await testEnv.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  await Promise.all([
    seedDocument(testEnv, 'users', 'u-admin-a', { active: true, role: 'store_admin', storeId: 'store-a', storeName: 'A' }),
    seedDocument(testEnv, 'users', 'u-admin-a2', { active: true, role: 'store_admin', storeId: 'store-a', storeName: 'A' }),
    seedDocument(testEnv, 'users', 'u-admin-b', { active: true, role: 'store_admin', storeId: 'store-b', storeName: 'B' }),
    seedDocument(testEnv, 'jetonsPosition', 'j1', { storeId: 'store-a', uid: 'u-admin-a', etat: 'attente' }),
  ])
})

const fs = (uid) => (uid ? getAuthenticatedContext(testEnv, uid) : getUnauthenticatedContext(testEnv)).firestore()

describe('TC-458-R — jetonsPosition', () => {
  it('[TC-458-R1] le compte qui a ouvert le jeton le lit', async () => {
    await assertSucceeds(getDoc(doc(fs('u-admin-a'), 'jetonsPosition', 'j1')))
  })

  it('[TC-458-R2] un autre compte, ou personne, ne le lit pas', async () => {
    await assertFails(getDoc(doc(fs('u-admin-b'), 'jetonsPosition', 'j1')))
    await assertFails(getDoc(doc(fs(null), 'jetonsPosition', 'j1')))
  })

  it('[TC-458-R4] un autre compte de la même boutique ne le lit pas : la règle suit le compte', async () => {
    await assertFails(getDoc(doc(fs('u-admin-a2'), 'jetonsPosition', 'j1')))
  })

  it('[TC-458-R3] personne n’écrit depuis un navigateur', async () => {
    for (const uid of ['u-admin-a', 'u-admin-b', null]) {
      await assertFails(setDoc(doc(fs(uid), 'jetonsPosition', 'j2'), { storeId: 'store-a', uid: 'u-admin-a', etat: 'attente' }))
      await assertFails(updateDoc(doc(fs(uid), 'jetonsPosition', 'j1'), { etat: 'deposee', position: { lat: 12, lng: -1 } }))
      await assertFails(deleteDoc(doc(fs(uid), 'jetonsPosition', 'j1')))
    }
  })
})

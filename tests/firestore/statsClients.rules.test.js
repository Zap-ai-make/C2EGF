/**
 * TC-531-R — `statsClients` est fermé au navigateur
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §5).
 *
 * Seul l'Admin SDK lit et écrit ces fiches : `listClientHistory` les rend à
 * qui a le droit de les voir. La règle finale `/{document=**}` les ferme déjà ;
 * ce test garde la porte fermée si quelqu'un ouvre un jour la collection.
 */

import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertFails, getAuthenticatedContext, getUnauthenticatedContext, seedDocument } from './helpers.js'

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
    seedDocument(testEnv, 'users', 'u-admin-b', { active: true, role: 'store_admin', storeId: 'store-b', storeName: 'B' }),
    seedDocument(testEnv, 'users', 'u-patron', { active: true, role: 'system_manager' }),
    seedDocument(testEnv, 'statsClients', 'f1', { jours: {}, mois: {} }),
  ])
})

const fs = (uid) => (uid ? getAuthenticatedContext(testEnv, uid) : getUnauthenticatedContext(testEnv)).firestore()
const QUI = ['u-admin-a', 'u-admin-b', 'u-patron', null]

describe('TC-531-R — statsClients fermé', () => {
  it('[TC-531-R1] lecture refusée aux deux boutiques, au patron et à l’anonyme', async () => {
    for (const uid of QUI) await assertFails(getDoc(doc(fs(uid), 'statsClients/f1')))
  })

  it('[TC-531-R2] écriture et suppression refusées aux mêmes', async () => {
    for (const uid of QUI) {
      await assertFails(setDoc(doc(fs(uid), 'statsClients/f1'), { jours: {}, mois: {} }))
      await assertFails(setDoc(doc(fs(uid), 'statsClients/f2'), { jours: {}, mois: {} }))
      await assertFails(deleteDoc(doc(fs(uid), 'statsClients/f1')))
    }
  })
})

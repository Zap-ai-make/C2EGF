/**
 * TC-463 — Une boutique désactivée perd aussi la base clients
 * (audit du 14 décembre, SEC-18).
 *
 * SEC-05 a posé la règle : une boutique passée à `active: false` perd ses
 * accès, même si ses comptes restent actifs. `hasProfile()`, qui garde la fiche
 * commune et l'annuaire, ne relisait pas la boutique : un compte d'une boutique
 * désactivée lisait encore les ~15 700 fiches, et pouvait les modifier.
 *
 * Deux boutiques : A active, B désactivée. Leurs comptes sont tous actifs.
 *
 * ⚠ L'ÉMULATEUR DE L'ENVIRONNEMENT (`emulateurFirestore`), pour tourner sur
 *   un émulateur de test séparé.
 */

import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSucceeds, assertFails, emulateurFirestore, getAuthenticatedContext, seedDocument } from './helpers.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf-8')

let testEnv

beforeAll(async () => {
  const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || ''
  if (projectId !== 'demo-akayis-test') {
    throw new Error(`SÉCURITÉ : projectId doit être exactement "demo-akayis-test". Valeur reçue : "${projectId}"`)
  }
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-akayis-test',
    firestore: { rules, ...emulateurFirestore() },
  })
})

afterAll(async () => {
  if (testEnv) await testEnv.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  await Promise.all([
    seedDocument(testEnv, 'stores', 'store-a', { active: true, name: 'A' }),
    seedDocument(testEnv, 'stores', 'store-b', { active: false, name: 'B' }),
    seedDocument(testEnv, 'users', 'u-a', { active: true, role: 'store_admin', storeId: 'store-a', storeName: 'A' }),
    seedDocument(testEnv, 'users', 'u-b', { active: true, role: 'store_admin', storeId: 'store-b', storeName: 'B' }),
    seedDocument(testEnv, 'users', 'u-b-caisse', { active: true, role: 'member', storeId: 'store-b', storeName: 'B' }),
    seedDocument(testEnv, 'users', 'u-sans-boutique', { active: true, role: 'store_admin', storeId: 'store-absente', storeName: 'X' }),
    seedDocument(testEnv, 'globalClients', 'fiche-a', { nom: 'Alpha', prenom: 'Awa', registeredStoreId: 'store-a', registeredStoreName: 'A' }),
    seedDocument(testEnv, 'globalClients', 'fiche-b', { nom: 'Beta', prenom: 'Issa', registeredStoreId: 'store-b', registeredStoreName: 'B' }),
    seedDocument(testEnv, 'annuaireClients', '00', { fiches: {} }),
  ])
})

const fs = (uid) => getAuthenticatedContext(testEnv, uid).firestore()
const nouvelleFiche = (storeId) => ({ nom: 'Gamma', prenom: 'Kader', registeredStoreId: storeId, registeredStoreName: storeId })

describe('TC-463 — une boutique désactivée et la base clients', () => {
  it('[TC-463-01] la boutique active lit la fiche commune et l’annuaire', async () => {
    await assertSucceeds(getDoc(doc(fs('u-a'), 'globalClients', 'fiche-b')))
    await assertSucceeds(getDocs(collection(fs('u-a'), 'globalClients')))
    await assertSucceeds(getDoc(doc(fs('u-a'), 'annuaireClients', '00')))
  })

  it('[TC-463-02] la boutique désactivée ne lit ni une fiche, ni la base, ni l’annuaire', async () => {
    for (const uid of ['u-b', 'u-b-caisse']) {
      await assertFails(getDoc(doc(fs(uid), 'globalClients', 'fiche-a')))
      await assertFails(getDocs(collection(fs(uid), 'globalClients')))
      await assertFails(getDoc(doc(fs(uid), 'annuaireClients', '00')))
    }
  })

  it('[TC-463-03] la boutique désactivée ne crée, ne modifie ni ne supprime une fiche', async () => {
    await assertFails(setDoc(doc(fs('u-b'), 'globalClients', 'fiche-neuve'), nouvelleFiche('store-b')))
    await assertFails(updateDoc(doc(fs('u-b'), 'globalClients', 'fiche-a'), { prenom: 'Changé' }))
    await assertFails(deleteDoc(doc(fs('u-b'), 'globalClients', 'fiche-b')))
  })

  it('[TC-463-04] la boutique active garde les mêmes gestes', async () => {
    await assertSucceeds(setDoc(doc(fs('u-a'), 'globalClients', 'fiche-neuve'), nouvelleFiche('store-a')))
    await assertSucceeds(updateDoc(doc(fs('u-a'), 'globalClients', 'fiche-b'), { prenom: 'Changé' }))
    await assertSucceeds(deleteDoc(doc(fs('u-a'), 'globalClients', 'fiche-a')))
  })

  // Relecture du lot E2, m4. `lastLogin` passe par `hasProfile() || isActiveUser()` :
  // la caissière (`member`) d'une boutique désactivée est refusée ; le compte
  // boutique passe encore par `isActiveUser()`, qui ne lit pas la boutique. Le
  // front ne l'écrit qu'après une connexion réussie, que les règles refusent
  // déjà à une boutique désactivée (`stores/{id}` illisible).
  it('[TC-463-06] lastLogin d’une boutique désactivée : la caissière refusée, le compte boutique accepté', async () => {
    await assertFails(updateDoc(doc(fs('u-b-caisse'), 'users', 'u-b-caisse'), { lastLogin: new Date() }))
    await assertSucceeds(updateDoc(doc(fs('u-b'), 'users', 'u-b'), { lastLogin: new Date() }))
    await assertSucceeds(updateDoc(doc(fs('u-a'), 'users', 'u-a'), { lastLogin: new Date() }))
  })

  it('[TC-463-05] un compte dont la boutique n’existe pas ne lit rien', async () => {
    await assertFails(getDoc(doc(fs('u-sans-boutique'), 'globalClients', 'fiche-a')))
    await assertFails(getDoc(doc(fs('u-sans-boutique'), 'annuaireClients', '00')))
  })
})

/**
 * TC-426 — Règles Firestore globalClients : la liste des SIM est au serveur.
 *
 * Spec : docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Qui écrit quoi ».
 *
 * Comportement protégé :
 *   - `sims`, `identifiantsAgent`, `anciennesFiches` : jamais écrits par un
 *     navigateur, ni à la création ni à la modification (commandeSim, Admin SDK) ;
 *   - fiche à plusieurs SIM : ses champs du haut sont ceux de la principale, un
 *     poste resté sur l'ancienne version ne peut pas les changer ; il peut
 *     encore corriger le nom en réécrivant les mêmes valeurs ;
 *   - fiche à une SIM : rien ne change, son code se corrige comme avant ;
 *   - `autresNumerosPersonnels` : deux numéros au plus, au format de
 *     `numeroPersonnel` ;
 *   - une fiche à plusieurs SIM ne se supprime pas directement.
 */

import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, updateDoc, setDoc, deleteDoc } from 'firebase/firestore'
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
  // SEC-18 : `hasProfile()` relit la boutique du profil, active.
  for (const storeId of ['store-a', 'store-b']) await seedDocument(testEnv, 'stores', storeId, { active: true })
  await seedDocument(testEnv, 'users', 'uid-a', { active: true, storeId: 'store-a', role: 'member', storeName: 'Store A' })
  await seedDocument(testEnv, 'users', 'uid-b', { active: true, storeId: 'store-b', role: 'store_admin', storeName: 'Store B' })

  const sims = [
    { id: 'principale', codeAgent: '4082157', numeroAgent: '07123456', localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'Store A', dateAjout: '14/03/2026' },
    { id: 's2', codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P', registeredStoreId: 'store-b', registeredStoreName: 'Store B', dateAjout: '02/06/2026' },
  ]
  await seedDocument(testEnv, 'globalClients', 'f-multi', {
    nom: 'TRAORÉ', prenom: 'Moussa', registeredStoreId: 'store-a', registeredStoreName: 'Store A',
    codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157', localite: 'Sankaryaré', agentCommercial: 'P',
    sims, identifiantsAgent: ['4082157', '07123456', '4082311'],
  })
  await seedDocument(testEnv, 'globalClients', 'f-simple', {
    nom: 'ZONGO', prenom: 'Awa', registeredStoreId: 'store-a', registeredStoreName: 'Store A',
    codeAgent: '4100587', numeroAgent: '', orange: '4100587', localite: 'Gounghin', agentCommercial: 'K',
  })
})

const fiche = (uid, id) => doc(getAuthenticatedContext(testEnv, uid).firestore(), 'globalClients', id)

const nouvelle = (over = {}) => ({
  nom: 'SANOU', prenom: 'Issa', registeredStoreId: 'store-a', registeredStoreName: 'Store A', ...over,
})

describe('TC-426 — la liste des SIM est au serveur', () => {
  it('[TC-426-01] refuse de créer une fiche avec sims, identifiantsAgent ou anciennesFiches', async () => {
    await assertFails(setDoc(fiche('uid-a', 'n1'), nouvelle({ sims: [] })))
    await assertFails(setDoc(fiche('uid-a', 'n2'), nouvelle({ identifiantsAgent: ['1'] })))
    await assertFails(setDoc(fiche('uid-a', 'n3'), nouvelle({ anciennesFiches: ['x'] })))
    await assertSucceeds(setDoc(fiche('uid-a', 'n4'), nouvelle()))
  })

  it('[TC-426-02] refuse à toute boutique de modifier sims, identifiantsAgent, anciennesFiches', async () => {
    await assertFails(updateDoc(fiche('uid-b', 'f-multi'), { sims: [] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-multi'), { identifiantsAgent: [] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-simple'), { sims: [] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-simple'), { anciennesFiches: ['x'] }))
  })

  it('[TC-426-03] fiche à plusieurs SIM : changer un champ du haut est refusé (ancien poste)', async () => {
    await assertFails(updateDoc(fiche('uid-b', 'f-multi'), { codeAgent: '9999999' }))
    await assertFails(updateDoc(fiche('uid-a', 'f-multi'), { orange: '9999999' }))
    await assertFails(updateDoc(fiche('uid-a', 'f-multi'), { localite: 'Pissy' }))
    await assertFails(updateDoc(fiche('uid-a', 'f-multi'), { agentCommercial: 'Autre' }))
    await assertFails(updateDoc(fiche('uid-a', 'f-multi'), { numeroAgent: '' }))
  })

  it('[TC-426-04] fiche à plusieurs SIM : corriger le nom en réécrivant les mêmes miroirs passe', async () => {
    await assertSucceeds(updateDoc(fiche('uid-b', 'f-multi'), {
      nom: 'TRAORE', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157', localite: 'Sankaryaré', agentCommercial: 'P',
    }))
  })

  it('[TC-426-05] fiche à une SIM : changer le code reste permis, comme aujourd\'hui', async () => {
    await assertSucceeds(updateDoc(fiche('uid-b', 'f-simple'), { codeAgent: '4100588', orange: '4100588', localite: 'Pissy' }))
  })

  it('[TC-426-06] autresNumerosPersonnels : deux numéros valides passent ; trois, ou un mal formé, sont refusés', async () => {
    await assertSucceeds(updateDoc(fiche('uid-a', 'f-simple'), { autresNumerosPersonnels: ['76 44 55 66', '+226 65000000'] }))
    await assertSucceeds(updateDoc(fiche('uid-a', 'f-simple'), { autresNumerosPersonnels: [] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-simple'), { autresNumerosPersonnels: ['76445566', '65000000', '70000000'] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-simple'), { autresNumerosPersonnels: ['abc'] }))
    await assertFails(updateDoc(fiche('uid-a', 'f-simple'), { autresNumerosPersonnels: '76445566' }))
    await assertFails(setDoc(fiche('uid-a', 'n5'), nouvelle({ autresNumerosPersonnels: [12345678] })))
  })

  it('[TC-578-01] personneAPrevenir : la forme exacte, à la création comme à la modification, depuis toute boutique (v11 §14.3)', async () => {
    const ZONGO = { nom: 'ZONGO ADAMA', numero: '70556677' }
    await assertSucceeds(setDoc(fiche('uid-a', 'p1'), nouvelle({ personneAPrevenir: ZONGO })))
    // Une autre boutique la corrige, y compris sur une fiche à plusieurs SIM ; null la retire.
    await assertSucceeds(updateDoc(fiche('uid-b', 'f-simple'), { personneAPrevenir: ZONGO }))
    await assertSucceeds(updateDoc(fiche('uid-b', 'f-multi'), { personneAPrevenir: ZONGO }))
    await assertSucceeds(updateDoc(fiche('uid-b', 'f-simple'), { personneAPrevenir: null }))
  })

  it('[TC-578-02] personneAPrevenir : toute autre forme est refusée', async () => {
    const mauvaises = [
      'ZONGO', ['ZONGO'], {}, { nom: 'ZONGO ADAMA' }, { numero: '70556677' },
      { nom: 'ZONGO ADAMA', numero: '70556677', adresse: 'x' }, { nom: 'Z', numero: '70556677' },
      { nom: 'Z'.repeat(81), numero: '70556677' }, { nom: 12, numero: '70556677' },
      { nom: 'ZONGO ADAMA', numero: '7055667' }, { nom: 'ZONGO ADAMA', numero: '70 55 66 77' }, { nom: 'ZONGO ADAMA', numero: 70556677 },
    ]
    for (const [i, personneAPrevenir] of mauvaises.entries()) {
      await assertFails(setDoc(fiche('uid-a', `m${i}`), nouvelle({ personneAPrevenir })))
      await assertFails(updateDoc(fiche('uid-b', 'f-simple'), { personneAPrevenir }))
    }
  })

  it('[TC-426-07] une fiche à plusieurs SIM ne se supprime pas directement, même par sa boutique', async () => {
    await assertFails(deleteDoc(fiche('uid-a', 'f-multi')))
    await assertSucceeds(deleteDoc(fiche('uid-a', 'f-simple')))
  })
})

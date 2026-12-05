import { describe, it, expect, vi, beforeAll } from 'vitest'

/**
 * TC-427 (suite) — `_refuserDoublonAgent` voit les SIM non principales
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Les gestes »).
 *
 * Une fiche à plusieurs SIM ne porte en haut que la principale. Sans la
 * quatrième requête, sur `identifiantsAgent` en chiffres seuls, une fiche
 * pourrait être créée sur le code de sa deuxième SIM.
 */

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(), addDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(),
  deleteDoc: vi.fn(), onSnapshot: vi.fn(), query: vi.fn(), orderBy: vi.fn(), where: vi.fn(), getDocs: vi.fn(),
  limit: vi.fn(), startAfter: vi.fn(), writeBatch: vi.fn(), runTransaction: vi.fn(), serverTimestamp: vi.fn(),
}))
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(), connectAuthEmulator: vi.fn() }))
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})), setLogLevel: vi.fn(), getApp: vi.fn() }))
vi.mock('../../src/config/firebase', () => ({ db: {}, auth: {}, firebaseInfo: {}, default: {} }))
vi.mock('../../src/config/clientIsolation', () => ({
  CLIENT_ID: 'test-client',
  getStorageKey: vi.fn((key) => `test-client_${key}`),
  getFirestoreCollectionPath: vi.fn((name) => name),
}))
vi.mock('../../src/utils/cacheManager', () => ({
  default: { setFetchFunction: vi.fn(), get: vi.fn(), set: vi.fn(), invalidate: vi.fn() },
  cacheUtils: { invalidatePattern: vi.fn() },
}))

import { FirestoreService } from '../../src/services/firestore.js'

const MOUSSA = { id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE' }

let svc
beforeAll(() => { svc = new FirestoreService() })

/** `getCollection` simulé : la fiche f1 porte 4082311 dans `identifiantsAgent` seulement. */
const base = () => vi.fn(async (_collection, { where: [{ field, operator, value }] }) => (
  field === 'identifiantsAgent' && operator === 'array-contains' && value === '4082311' ? [MOUSSA] : []
))

describe('TC-427 — le doublon d\'une SIM non principale', () => {
  it('[TC-427-30] refuse une fiche créée sur le code d\'une deuxième SIM, écrit avec des espaces', async () => {
    svc.getCollection = base()
    await expect(svc._refuserDoublonAgent({ codeAgent: '4082 311', numeroAgent: '' }, 'store-b'))
      .rejects.toMatchObject({ code: 'CLIENT_DOUBLON', message: expect.stringContaining('TRAORÉ Moussa') })
    expect(svc.getCollection).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ where: [{ field: 'identifiantsAgent', operator: 'array-contains', value: '4082311' }] }),
      false,
    )
  })

  it('[TC-427-32] validateClientData refuse un autre numéro personnel mal formé, ou plus de deux', () => {
    // Revue finale, I4 : sans ce contrôle, la fiche partait en file et les
    // règles la refusaient plus tard (« Missing or insufficient permissions »).
    const base = { nom: 'SANOU', prenom: 'Issa', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF A' }
    expect(svc.validateData('globalClients', { ...base, autresNumerosPersonnels: ['76445566'] }).isValid).toBe(true)
    expect(svc.validateData('globalClients', { ...base, autresNumerosPersonnels: ['7644556'] }).isValid).toBe(false)
    expect(svc.validateData('globalClients', { ...base, autresNumerosPersonnels: ['76445566', '65000000', '70000000'] }).isValid).toBe(false)
  })

  it('[TC-427-31] la fiche elle-même n\'est pas son propre doublon', async () => {
    svc.getCollection = base()
    await expect(svc._refuserDoublonAgent({ codeAgent: '4082311', numeroAgent: '' }, 'store-a', 'f1')).resolves.toBeUndefined()
  })
})

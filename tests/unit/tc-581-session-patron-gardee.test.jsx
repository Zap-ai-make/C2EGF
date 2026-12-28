import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'

/**
 * TC-581 — l'espace du patron s'affiche avant la vérification du compte, et la
 * vérification a toujours le dernier mot (spec 2026-12-28-patron-instantane §1).
 *
 * ⚠ LE SEUL CONTRÔLE D'ACCÈS RESTE CELUI DU SERVEUR. La session gardée n'ouvre
 *   aucune donnée : elle dit seulement quoi dessiner en attendant.
 */

let repondreAuth
const getDoc = vi.fn()
const signOut = vi.fn(() => Promise.resolve())
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => { repondreAuth = cb; return vi.fn() },
  signOut: (...a) => signOut(...a),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  updatePassword: vi.fn(),
  deleteUser: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  setPersistence: vi.fn(() => Promise.resolve()),
  browserLocalPersistence: 'LOCAL',
}))
vi.mock('firebase/firestore', () => ({
  doc: (_db, ...segments) => segments.join('/'),
  getDoc: (...a) => getDoc(...a),
  setDoc: vi.fn(() => Promise.resolve()),
  serverTimestamp: () => 'TS',
  writeBatch: vi.fn(),
}))
vi.mock('../../src/config/firebase', () => ({ auth: {}, db: {}, functions: {}, default: {} }))
const setActiveStore = vi.fn()
vi.mock('../../src/services/firestore', () => ({ firestoreService: { setActiveStore: (...a) => setActiveStore(...a) } }))

const { AuthProvider, useAuth } = await import('../../src/context/AuthContext.jsx')
const { garderReserve, garderSession, lireReserve, lireSession } = await import('../../src/services/reservePatron.js')

const PATRON = { name: 'Le Patron', role: 'system_manager', active: true }
const existe = (data) => ({ exists: () => true, data: () => data })
const rendus = []
function Sonde() {
  const { loading, currentUser, userProfile, role, authError, logout } = useAuth()
  rendus.push({ loading, uid: currentUser?.uid ?? null, role })
  return (
    <div>
      <p data-testid="etat">{loading ? 'attente' : currentUser ? (userProfile ? `ouvert:${role}:${userProfile.name}` : 'bloque') : 'connexion'}</p>
      <p data-testid="erreur">{authError}</p>
      <button type="button" onClick={() => logout().catch(() => {})}>Se déconnecter</button>
    </div>
  )
}
const ouvrir = () => render(<AuthProvider><Sonde /></AuthProvider>)
const etat = () => screen.getByTestId('etat').textContent
const auth = (utilisateur) => act(async () => { await repondreAuth(utilisateur) })

beforeEach(() => {
  localStorage.clear()
  rendus.length = 0
  getDoc.mockReset()
  setActiveStore.mockClear()
})

describe('TC-581 — le patron, tout de suite', () => {
  it('[TC-581-01] sans session gardée : l’attente, comme avant', () => {
    ouvrir()
    expect(etat()).toBe('attente')
  })

  it('[TC-581-02] avec une session gardée : l’espace est ouvert dès le premier rendu', () => {
    garderSession('u1', PATRON)
    ouvrir()
    expect(rendus[0]).toEqual({ loading: false, uid: 'u1', role: 'system_manager' })
    expect(etat()).toBe('ouvert:system_manager:Le Patron')
  })

  it('[TC-581-03] la vérification réussit : jamais un retour à l’attente, et le profil est mis à jour', async () => {
    garderSession('u1', PATRON)
    getDoc.mockResolvedValue(existe({ ...PATRON, name: 'Nouveau Nom' }))
    ouvrir()
    await auth({ uid: 'u1' })
    expect(etat()).toBe('ouvert:system_manager:Nouveau Nom')
    expect(rendus.some((r) => r.loading || r.uid === null || r.role === null)).toBe(false)
    expect(lireSession().profil.name).toBe('Nouveau Nom')
  })

  it('[TC-581-04] la première connexion du patron garde sa session', async () => {
    getDoc.mockResolvedValue(existe(PATRON))
    ouvrir()
    await auth({ uid: 'u1' })
    expect(lireSession()).toEqual({ uid: 'u1', profil: PATRON })
  })

  it('[TC-581-05] réseau absent, serveur en panne ou quota atteint : l’affichage reste', async () => {
    for (const code of ['unavailable', 'deadline-exceeded', 'resource-exhausted', 'internal']) {
      garderSession('u1', PATRON)
      getDoc.mockRejectedValueOnce(Object.assign(new Error('panne'), { code }))
      const { unmount } = ouvrir()
      await auth({ uid: 'u1' })
      expect(etat()).toBe('ouvert:system_manager:Le Patron')
      expect(lireSession()).not.toBeNull()
      unmount()
    }
  })
})

describe('TC-581 — la vérification refuse', () => {
  const REFUS = [
    ['plus connecté', null, null, 'connexion'],
    ['compte inactif', { uid: 'u1' }, () => Promise.resolve(existe({ ...PATRON, active: false })), 'bloque'],
    ['profil disparu', { uid: 'u1' }, () => Promise.resolve({ exists: () => false }), 'bloque'],
    ['lecture refusée', { uid: 'u1' }, () => Promise.reject(Object.assign(new Error('non'), { code: 'permission-denied' })), 'bloque'],
  ]
  it.each(REFUS)('[TC-581-06] %s : l’espace se ferme et le téléphone oublie tout', async (_nom, utilisateur, reponse, attendu) => {
    garderSession('u1', PATRON)
    garderReserve('reseau', { misAJour: 1 })
    if (reponse) getDoc.mockImplementationOnce(reponse)
    ouvrir()
    await auth(utilisateur)
    expect(etat()).toBe(attendu)
    expect(lireSession()).toBeNull()
    expect(lireReserve('reseau')).toBeNull()
  })

  it('[TC-581-07] rôle changé : le nouveau rôle s’applique, la réserve du patron est effacée', async () => {
    garderSession('u1', PATRON)
    garderReserve('reseau', { misAJour: 1 })
    getDoc.mockResolvedValue(existe({ name: 'Dealer', role: 'dealer', active: true }))
    ouvrir()
    await auth({ uid: 'u1' })
    expect(etat()).toBe('ouvert:dealer:Dealer')
    expect(lireSession()).toBeNull()
    expect(lireReserve('reseau')).toBeNull()
  })

  it('[TC-581-08] un autre compte sur le téléphone : rien du précédent ne reste, attente comprise', async () => {
    garderSession('u1', PATRON)
    garderReserve('reseau', { misAJour: 1 })
    let repondre
    getDoc.mockImplementation((chemin) => (chemin.startsWith('users/')
      ? new Promise((r) => { repondre = () => r(existe({ name: 'Caisse', role: 'store_admin', active: true, storeId: 's1' })) })
      : Promise.resolve(existe({ name: 'FADA', active: true }))))
    ouvrir()
    let fini
    act(() => { fini = repondreAuth({ uid: 'u2' }) })
    expect(etat()).toBe('attente')
    expect(lireReserve('reseau')).toBeNull()
    await act(async () => { repondre(); await fini })
    expect(etat()).toBe('ouvert:store_admin:Caisse')
    expect(lireSession()).toBeNull()
  })

  it('[TC-581-09] « Se déconnecter » efface la session et les chiffres du téléphone', async () => {
    garderSession('u1', PATRON)
    garderReserve('reseau', { misAJour: 1 })
    ouvrir()
    await act(async () => { screen.getByRole('button', { name: 'Se déconnecter' }).click() })
    expect(signOut).toHaveBeenCalled()
    expect(lireSession()).toBeNull()
    expect(lireReserve('reseau')).toBeNull()
  })
})

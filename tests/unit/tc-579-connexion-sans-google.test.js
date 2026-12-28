import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * TC-579 — la connexion n'attend pas Google (spec 2026-12-28-patron-instantane §1).
 *
 * `getAuth()` branche le résolveur des fenêtres de connexion Google : sur un
 * téléphone, le SDK charge alors `apis.google.com/js/api.js` avant de dire qui
 * est connecté, et Firestore attend avec lui. L'application n'ouvre jamais de
 * fenêtre Google.
 *
 * ⚠ LES PERSISTANCES SONT CELLES DE `getAuth`, DANS LE MÊME ORDRE. C'est ce qui
 *   garde connectées les caissières et le patron au passage à cette version : une
 *   session rangée dans une persistance oubliée ici serait perdue.
 */

const getAuth = vi.fn(() => ({ par: 'getAuth' }))
const initializeAuth = vi.fn(() => ({ par: 'initializeAuth' }))
vi.mock('firebase/app', () => ({ initializeApp: () => ({ app: true }), setLogLevel: () => {} }))
vi.mock('firebase/auth', () => ({
  getAuth,
  initializeAuth,
  connectAuthEmulator: vi.fn(),
  indexedDBLocalPersistence: 'INDEXEDDB',
  browserLocalPersistence: 'LOCAL',
  browserSessionPersistence: 'SESSION',
  browserPopupRedirectResolver: 'RESOLVEUR',
}))
vi.mock('firebase/firestore', () => ({ getFirestore: () => ({}), connectFirestoreEmulator: vi.fn() }))
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), connectFunctionsEmulator: vi.fn() }))
vi.mock('../../src/config/firebaseRuntime', () => ({
  lireEnvRuntime: () => ({}),
  resolveFirebaseRuntime: () => ({ production: false, useEmulators: false }),
}))

beforeEach(() => {
  vi.resetModules()
  for (const nom of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID']) {
    vi.stubEnv(`VITE_FIREBASE_${nom}`, 'demo')
  }
})
afterEach(() => vi.unstubAllEnvs())

describe('TC-579 — l’authentification sans le résolveur de fenêtres', () => {
  it('[TC-579-01] aucune fenêtre Google branchée, et les trois persistances de getAuth', async () => {
    const { auth } = await import('../../src/config/firebase.js')
    expect(getAuth).not.toHaveBeenCalled()
    expect(auth).toEqual({ par: 'initializeAuth' })
    const [app, options] = initializeAuth.mock.calls[0]
    expect(app).toEqual({ app: true })
    expect(options).toEqual({ persistence: ['INDEXEDDB', 'LOCAL', 'SESSION'] })
  })

  // Le jour où quelqu'un ajoute une connexion par fenêtre, il doit repasser ici :
  // sans résolveur, `signInWithPopup` échoue.
  it('[TC-579-02] aucune connexion par fenêtre ni redirection dans l’application', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const fautifs = readdirSync('src', { recursive: true })
      .filter((f) => /\.jsx?$/.test(f))
      .filter((f) => /signInWith(Popup|Redirect)|linkWithPopup|reauthenticateWithPopup|getRedirectResult/.test(readFileSync(`src/${f}`, 'utf8')))
    expect(fautifs).toEqual([])
  })
})

/**
 * TC-030 — Tests unitaires dealerService.js (contre-revue V2-5)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks hoistés
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  addDoc: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  collection: vi.fn((_db, ...parts) => ({ path: parts.join('/') })),
  collectionGroup: vi.fn((_db, id) => ({ group: id })),
  doc: vi.fn((_db, ...parts) => ({ path: parts.join('/') })),
  query: vi.fn((...args) => ({ query: args })),
  where: vi.fn((f, op, v) => ({ where: { f, op, v } })),
  orderBy: vi.fn((f, dir) => ({ orderBy: { f, dir } })),
  limit: vi.fn(n => ({ limit: n })),
  startAfter: vi.fn(d => ({ startAfter: d })),
  httpsCallable: vi.fn(),
  lireBoutiquesActives: vi.fn(),
}))

vi.mock('firebase/functions', () => ({ httpsCallable: mocks.httpsCallable }))

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  collectionGroup: mocks.collectionGroup,
  doc: mocks.doc,
  getDoc: mocks.getDoc,
  getDocs: mocks.getDocs,
  addDoc: mocks.addDoc,
  query: mocks.query,
  where: mocks.where,
  orderBy: mocks.orderBy,
  limit: mocks.limit,
  startAfter: mocks.startAfter,
  serverTimestamp: mocks.serverTimestamp,
}))

// Les boutiques actives viennent de l'écoute partagée (lot A4a), tenue par
// TC-366 ; ici, seule compte la façon dont le service s'en sert.
vi.mock('../../src/services/boutiquesActives.js', () => ({
  lireBoutiquesActives: mocks.lireBoutiquesActives,
}))

vi.mock('../../src/config/firebase', () => ({
  db: {},
  auth: {},
  functions: {},
}))

// ---------------------------------------------------------------------------
// Imports après mocks
// ---------------------------------------------------------------------------

import {
  createDealerRequest,
  listActiveStores,
  listAllActiveStores,
  getStoreBalances,
  listDealerRequests,
  listNetworkCaisses,
  listArgentDehors,
  parseDealerAmount,
} from '../../src/services/dealerService'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const DEALER_USER = { uid: 'dealer-uid-001' }
const DEALER_PROFILE = {
  role: 'dealer',
  active: true,
  email: 'dealer@test.com',
  name: 'Dealer Test',
}
const STORE_DATA = { name: 'Boutique Alpha', active: true }

function makeStoreSnap(exists = true, data = STORE_DATA) {
  return { exists: () => exists, data: () => data }
}

function makeDocSnap(exists = true, data = {}) {
  return { exists: () => exists, data: () => data }
}

function makeQuerySnap(docs = []) {
  return {
    docs: docs.map((d, i) => ({
      id: `doc-${i}`,
      data: () => d,
      ...d,
    })),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.serverTimestamp.mockReturnValue('SERVER_TS')
})

describe('TC-030-OUT — argent dehors via agrégat serveur', () => {
  const AGREGAT = { success: true, parBoutique: [], depots: 1000, retraits: 200, dehors: 800, illisibles: 0, horsReseau: 0 }
  const BOUTIQUES = [
    { id: 'store-a', data: () => ({ name: 'FADA', active: true }) },
    { id: 'store-b', data: () => ({ name: 42, active: true }) },
  ]
  const refus = (code) => Object.assign(new Error(code), { code: `functions/${code}` })

  it('[OUT-01] envoie les boutiques de l’écoute partagée, et ne lit aucun brouillon depuis le navigateur', async () => {
    // Lot A4b : la callable n'a plus à relire les 84 boutiques. L'argument de
    // l'appelant reste ignoré : la liste vient toujours de l'écoute partagée.
    mocks.lireBoutiquesActives.mockResolvedValue(BOUTIQUES)
    const callable = vi.fn(async () => ({ data: AGREGAT }))
    mocks.httpsCallable.mockReturnValue(callable)

    await expect(listArgentDehors({ boutiques: [{ storeId: 'ignoree' }] })).resolves.toMatchObject({ dehors: 800 })
    expect(mocks.httpsCallable).toHaveBeenCalledWith({}, 'listOutstandingDrafts')
    // Un nom illisible part à `null` : la callable refuserait la liste entière.
    expect(callable).toHaveBeenCalledWith({ boutiques: [{ id: 'store-a', name: 'FADA' }, { id: 'store-b', name: null }] })
    expect(mocks.collectionGroup).not.toHaveBeenCalledWith({}, 'drafts')
  })

  it('[OUT-02] l’écoute des boutiques en échec : l’appel part sans la liste, comme avant', async () => {
    mocks.lireBoutiquesActives.mockRejectedValue(refus('permission-denied'))
    const callable = vi.fn(async () => ({ data: AGREGAT }))
    mocks.httpsCallable.mockReturnValue(callable)

    await expect(listArgentDehors()).resolves.toMatchObject({ dehors: 800 })
    expect(callable).toHaveBeenCalledTimes(1)
    expect(callable).toHaveBeenCalledWith({})
  })

  it('[OUT-03] une callable antérieure à A4b refuse la liste : second appel sans elle', async () => {
    mocks.lireBoutiquesActives.mockResolvedValue(BOUTIQUES)
    const callable = vi.fn()
      .mockRejectedValueOnce(refus('invalid-argument'))
      .mockResolvedValueOnce({ data: AGREGAT })
    mocks.httpsCallable.mockReturnValue(callable)

    await expect(listArgentDehors()).resolves.toMatchObject({ dehors: 800 })
    expect(callable).toHaveBeenCalledTimes(2)
    expect(callable.mock.calls[1][0]).toEqual({})
  })

  it('[OUT-04] tout autre refus remonte traduit, sans second appel', async () => {
    mocks.lireBoutiquesActives.mockResolvedValue(BOUTIQUES)
    const callable = vi.fn().mockRejectedValue(refus('permission-denied'))
    mocks.httpsCallable.mockReturnValue(callable)

    await expect(listArgentDehors()).rejects.toThrow('Accès refusé')
    expect(callable).toHaveBeenCalledTimes(1)
  })

  it('[OUT-05] sans liste envoyée, un refus de format n’est pas rejoué', async () => {
    mocks.lireBoutiquesActives.mockRejectedValue(new Error('écoute tombée'))
    const callable = vi.fn().mockRejectedValue(refus('invalid-argument'))
    mocks.httpsCallable.mockReturnValue(callable)

    await expect(listArgentDehors()).rejects.toBeTruthy()
    expect(callable).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// §0 — parseDealerAmount (strict)
// ---------------------------------------------------------------------------

describe('TC-030-PA — parseDealerAmount', () => {
  it('[PA-01] entier valide "50000" → 50000', () => {
    expect(parseDealerAmount('50000')).toBe(50000)
  })

  it('[PA-02] entier number 50000 → 50000', () => {
    expect(parseDealerAmount(50000)).toBe(50000)
  })

  it('[PA-03] "1 000" avec espace interne → null (rejeté)', () => {
    expect(parseDealerAmount('1 000')).toBeNull()
  })

  it('[PA-04] "1000.5" décimal → null', () => {
    expect(parseDealerAmount('1000.5')).toBeNull()
  })

  it('[PA-05] "1e3" notation scientifique → null', () => {
    expect(parseDealerAmount('1e3')).toBeNull()
  })

  it('[PA-06] "0" → null (pas strictement positif)', () => {
    expect(parseDealerAmount('0')).toBeNull()
  })

  it('[PA-07] "-1" → null', () => {
    expect(parseDealerAmount('-1')).toBeNull()
  })

  it('[PA-08] "" vide → null', () => {
    expect(parseDealerAmount('')).toBeNull()
  })

  it('[PA-09] Number.MAX_SAFE_INTEGER+1 → null (unsafe integer)', () => {
    expect(parseDealerAmount(Number.MAX_SAFE_INTEGER + 1)).toBeNull()
  })

  it('[PA-10] Number.MAX_SAFE_INTEGER → valide', () => {
    expect(parseDealerAmount(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  })
})

// ---------------------------------------------------------------------------
// §1 — Validation contexte dealer
// ---------------------------------------------------------------------------

describe('TC-030-CTX — Validation contexte dealer', () => {
  it('[CTX-01] utilisateur null → erreur non connecté', async () => {
    await expect(
      createDealerRequest({ currentUser: null, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('non connecté')
  })

  it('[CTX-02] uid vide → UID invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: { uid: '' }, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('UID utilisateur invalide')
  })

  it('[CTX-03] uid espaces blancs → UID invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: { uid: '   ' }, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('UID utilisateur invalide')
  })

  it('[CTX-04] profil null → erreur profil introuvable', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: null, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('Profil introuvable')
  })

  it('[CTX-05] rôle store_admin → accès réservé dealers', async () => {
    const p = { ...DEALER_PROFILE, role: 'store_admin' }
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: p, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('réservé aux dealers')
  })

  it('[CTX-06] profil inactif → compte inactif', async () => {
    const p = { ...DEALER_PROFILE, active: false }
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: p, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('inactif')
  })

  it('[CTX-07] email absent → email manquant', async () => {
    const p = { ...DEALER_PROFILE, email: undefined }
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: p, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('Email dealer manquant')
  })

  it('[CTX-08] nom absent → nom manquant', async () => {
    const p = { ...DEALER_PROFILE, name: undefined }
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: p, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('Nom dealer manquant')
  })
})

// ---------------------------------------------------------------------------
// §2 — Validation boutique
// ---------------------------------------------------------------------------

describe('TC-030-STR — Validation boutique cible', () => {
  it('[STR-01] targetStoreId vide → boutique manquante', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: '', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('Boutique cible manquante')
  })

  it('[STR-02] boutique inexistante → erreur introuvable', async () => {
    mocks.getDoc.mockResolvedValue(makeStoreSnap(false))
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-missing', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('introuvable')
  })

  it('[STR-03] boutique inactive → erreur inactive', async () => {
    mocks.getDoc.mockResolvedValue(makeStoreSnap(true, { name: 'Store', active: false }))
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-inactive', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('inactive')
  })

  it('[STR-04] boutique sans name → erreur nom invalide', async () => {
    mocks.getDoc.mockResolvedValue(makeStoreSnap(true, { active: true }))
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-noname', requestType: 'stock_add', amount: 1000 })
    ).rejects.toThrow('nom valide')
  })
})

// ---------------------------------------------------------------------------
// §3 — Validation type
// ---------------------------------------------------------------------------

describe('TC-030-TYP — Validation type de demande', () => {
  it('[TYP-01] type invalide → erreur type invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'invalid_type', amount: 1000 })
    ).rejects.toThrow('Type de demande invalide')
  })
})

// ---------------------------------------------------------------------------
// §4 — Validation montant (via createDealerRequest, strict)
// ---------------------------------------------------------------------------

describe('TC-030-AMT — Validation montant (politique stricte)', () => {
  it('[AMT-01] montant 0 → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 0 })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-02] montant négatif → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: -500 })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-03] montant décimal 1000.5 → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 1000.5 })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-04] string "1000.5" → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: '1000.5' })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-05] string "1e3" → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: '1e3' })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-06] string "abc" → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 'abc' })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-07] string vide → invalide', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: '' })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-08] "1 000" avec espace interne → REJETÉ (politique stricte chiffres seulement)', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: '1 000' })
    ).rejects.toThrow('Montant invalide')
  })

  it('[AMT-09] Number.MAX_SAFE_INTEGER + 1 → invalide (unsafe integer)', async () => {
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: Number.MAX_SAFE_INTEGER + 1 })
    ).rejects.toThrow('Montant invalide')
  })
})

// ---------------------------------------------------------------------------
// §5 — Création réussie
// ---------------------------------------------------------------------------

describe('TC-030-CREATE — Création réussie', () => {
  beforeEach(() => {
    mocks.getDoc.mockResolvedValue(makeStoreSnap(true, { name: 'Boutique Alpha', active: true }))
    mocks.addDoc.mockResolvedValue({ id: 'new-req-id' })
  })

  it('[CREATE-01] payload contient exactement les 18 champs attendus', async () => {
    const result = await createDealerRequest({
      currentUser: DEALER_USER,
      userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha',
      requestType: 'stock_add',
      amount: 50000,
    })

    const payload = mocks.addDoc.mock.calls[0][1]

    expect(payload.dealerUid).toBe('dealer-uid-001')
    expect(payload.dealerEmail).toBe('dealer@test.com')
    expect(payload.dealerName).toBe('Dealer Test')
    expect(payload.targetStoreName).toBe('Boutique Alpha')
    expect(payload.network).toBe('Orange')
    expect(payload.status).toBe('pending')
    expect(payload.targetStoreId).toBe('store-alpha')
    expect(payload.requestType).toBe('stock_add')
    expect(payload.amount).toBe(50000)
    expect(payload.createdAt).toBe('SERVER_TS')
    expect(payload.updatedAt).toBe('SERVER_TS')
    expect(payload.confirmedBy).toBeNull()
    expect(payload.confirmedAt).toBeNull()
    expect(payload.rejectedBy).toBeNull()
    expect(payload.rejectedAt).toBeNull()
    expect(payload.rejectionReason).toBeNull()
    expect(payload.previousBalance).toBeNull()
    expect(payload.newBalance).toBeNull()
    expect(payload.liquidityAmount).toBeNull()
    expect(Object.keys(payload).length).toBe(19)
    expect(result.id).toBe('new-req-id')
  })

  it('[CREATE-08] réseau explicite ∈ profil → écrit tel quel dans le payload', async () => {
    await createDealerRequest({
      currentUser: DEALER_USER, userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha', requestType: 'stock_add', amount: 5000,
      network: 'Orange', // ∈ DEALER_NETWORKS (profil mono TAOFIC)
    })
    expect(mocks.addDoc.mock.calls[0][1].network).toBe('Orange')
  })

  it('[CREATE-09] réseau hors profil → rejeté (Réseau invalide), aucune écriture', async () => {
    await expect(createDealerRequest({
      currentUser: DEALER_USER, userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha', requestType: 'stock_add', amount: 5000,
      network: 'Moov', // ∉ DEALER_NETWORKS en mono
    })).rejects.toThrow('Réseau invalide')
    expect(mocks.addDoc).not.toHaveBeenCalled()
  })

  it('[CREATE-02] serverTimestamp appelé deux fois', async () => {
    await createDealerRequest({
      currentUser: DEALER_USER,
      userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha',
      requestType: 'liquidity_add',
      amount: 100000,
    })
    expect(mocks.serverTimestamp).toHaveBeenCalledTimes(2)
  })

  it('[CREATE-03] dealerUid imposé depuis currentUser.uid', async () => {
    await createDealerRequest({
      currentUser: { uid: 'uid-from-context' },
      userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha',
      requestType: 'stock_add',
      amount: 5000,
    })
    expect(mocks.addDoc.mock.calls[0][1].dealerUid).toBe('uid-from-context')
  })

  it('[CREATE-04] targetStoreName imposé depuis la boutique réelle', async () => {
    await createDealerRequest({
      currentUser: DEALER_USER,
      userProfile: DEALER_PROFILE,
      targetStoreId: 'store-alpha',
      requestType: 'stock_add',
      amount: 5000,
    })
    expect(mocks.addDoc.mock.calls[0][1].targetStoreName).toBe('Boutique Alpha')
  })
})

// ---------------------------------------------------------------------------
// §6 — Gestion erreurs Firestore
// ---------------------------------------------------------------------------

describe('TC-030-ERR — Gestion erreurs Firestore', () => {
  it('[ERR-01] permission-denied → message utilisateur lisible', async () => {
    const fsError = Object.assign(new Error('Firebase: permission denied'), { code: 'permission-denied' })
    mocks.getDoc.mockRejectedValue(fsError)
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 5000 })
    ).rejects.toThrow('Accès refusé')
  })

  it('[ERR-02] unavailable → message utilisateur', async () => {
    const fsError = Object.assign(new Error('unavailable'), { code: 'unavailable' })
    mocks.getDoc.mockRejectedValue(fsError)
    await expect(
      createDealerRequest({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, targetStoreId: 'store-a', requestType: 'stock_add', amount: 5000 })
    ).rejects.toThrow('indisponible')
  })
})

// ---------------------------------------------------------------------------
// §7 — listActiveStores (paginée)
// ---------------------------------------------------------------------------

describe('TC-030-LST — listActiveStores (paginée, limit N+1)', () => {
  it('[LST-01] retourne { stores, lastDoc, hasMore } — format objet plat', async () => {
    mocks.getDocs.mockResolvedValue(makeQuerySnap([
      { name: 'Boutique A', active: true },
      { name: 'Boutique B', active: true },
    ]))
    const result = await listActiveStores()
    expect(result).toHaveProperty('stores')
    expect(result).toHaveProperty('lastDoc')
    expect(result).toHaveProperty('hasMore')
    expect(result.stores).toHaveLength(2)
    expect(result.stores[0].name).toBe('Boutique A')
    expect(result.stores[0].id).toBeDefined()
  })

  it('[LST-02] 19 docs → hasMore = false, 19 stores retournés', async () => {
    const docs = Array.from({ length: 19 }, (_, i) => ({ name: `Store ${i}`, active: true }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listActiveStores()
    expect(result.hasMore).toBe(false)
    expect(result.stores).toHaveLength(19)
  })

  it('[LST-03] 20 docs → hasMore = false, 20 stores retournés', async () => {
    const docs = Array.from({ length: 20 }, (_, i) => ({ name: `Store ${i}`, active: true }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listActiveStores()
    expect(result.hasMore).toBe(false)
    expect(result.stores).toHaveLength(20)
  })

  it('[LST-04] 21 docs → hasMore = true, seulement 20 stores retournés', async () => {
    const docs = Array.from({ length: 21 }, (_, i) => ({ name: `Store ${i}`, active: true }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listActiveStores()
    expect(result.hasMore).toBe(true)
    expect(result.stores).toHaveLength(20)
  })

  it('[LST-05] 0 docs → hasMore = false, stores vide, lastDoc null', async () => {
    mocks.getDocs.mockResolvedValue(makeQuerySnap([]))
    const result = await listActiveStores()
    expect(result.hasMore).toBe(false)
    expect(result.stores).toHaveLength(0)
    expect(result.lastDoc).toBeNull()
  })

  it('[LST-06] avec cursor lastDoc → startAfter appelé', async () => {
    const cursor = { id: 'last-store' }
    mocks.getDocs.mockResolvedValue(makeQuerySnap([{ name: 'Store Next', active: true }]))
    await listActiveStores({ lastDoc: cursor })
    expect(mocks.startAfter).toHaveBeenCalledWith(cursor)
  })

  it('[LST-07] permission-denied → message mappé', async () => {
    const fsError = Object.assign(new Error('permission denied'), { code: 'permission-denied' })
    mocks.getDocs.mockRejectedValue(fsError)
    await expect(listActiveStores()).rejects.toThrow('Accès refusé')
  })
})

// ---------------------------------------------------------------------------
// §7 bis — listAllActiveStores (NON paginée) — spec S5
//
// Les deux fonctions coexistent volontairement : l'une sert les listes qu'on
// parcourt, l'autre les CHOIX qui doivent être complets. Les tests ci-dessous
// tiennent surtout la différence — c'est elle qui a manqué, et qui a laissé le
// formulaire de ravitaillement n'offrir que 20 boutiques sur 84 (tc-205).
// ---------------------------------------------------------------------------

describe('TC-030-ALL — listAllActiveStores (sans pagination)', () => {
  it('[ALL-01] rend TOUTES les boutiques, bien au-delà de la taille de page', async () => {
    const docs = Array.from({ length: 84 }, (_, i) => ({ name: `Store ${i}`, active: true }))
    mocks.lireBoutiquesActives.mockResolvedValue(makeQuerySnap(docs).docs)

    const result = await listAllActiveStores()

    expect(result.stores).toHaveLength(84)
    expect(result.stores[83].name).toBe('Store 83')
  })

  it('[ALL-02] lit l’écoute partagée, sans requête ni curseur à elle', async () => {
    // L'absence de limite est tenue là où la requête vit désormais :
    // TC-366 [BA-01]. Ici, le formulaire ne doit plus lancer sa propre lecture.
    mocks.lireBoutiquesActives.mockResolvedValue(makeQuerySnap([{ name: 'A', active: true }]).docs)

    await listAllActiveStores()

    expect(mocks.lireBoutiquesActives).toHaveBeenCalledTimes(1)
    expect(mocks.getDocs).not.toHaveBeenCalled()
    expect(mocks.limit).not.toHaveBeenCalled()
    expect(mocks.startAfter).not.toHaveBeenCalled()
  })

  it('[ALL-03] n’expose ni lastDoc ni hasMore : il n’y a pas de suite', async () => {
    mocks.lireBoutiquesActives.mockResolvedValue(makeQuerySnap([{ name: 'A', active: true }]).docs)

    const result = await listAllActiveStores()

    expect(result).not.toHaveProperty('lastDoc')
    expect(result).not.toHaveProperty('hasMore')
  })

  it('[ALL-04] réseau vide → liste vide, pas une erreur', async () => {
    mocks.lireBoutiquesActives.mockResolvedValue([])
    await expect(listAllActiveStores()).resolves.toEqual({ stores: [] })
  })

  it('[ALL-05] permission-denied → message mappé, comme la version paginée', async () => {
    const fsError = Object.assign(new Error('permission denied'), { code: 'permission-denied' })
    mocks.lireBoutiquesActives.mockRejectedValue(fsError)
    await expect(listAllActiveStores()).rejects.toThrow('Accès refusé')
  })
})

// ---------------------------------------------------------------------------
// §8 — getStoreBalances
// ---------------------------------------------------------------------------

describe('TC-030-BAL — getStoreBalances', () => {
  it('[BAL-01] document existant → retourne data avec balances', async () => {
    mocks.getDoc.mockResolvedValue(makeDocSnap(true, {
      balances: { Orange: { stock: 5000, liquidite: 2000 } },
    }))
    const result = await getStoreBalances('store-a')
    expect(result.balances.Orange.stock).toBe(5000)
    expect(result.balances.Orange.liquidite).toBe(2000)
  })

  it('[BAL-02] document absent → { balances: {} }', async () => {
    mocks.getDoc.mockResolvedValue(makeDocSnap(false))
    const result = await getStoreBalances('store-a')
    expect(result).toEqual({ balances: {} })
  })
})

// ---------------------------------------------------------------------------
// §9 — listDealerRequests (contrat requests, limit N+1)
// ---------------------------------------------------------------------------

describe('TC-030-REQ — listDealerRequests', () => {
  it('[REQ-01] retourne { requests, lastDoc, hasMore } — objets plats', async () => {
    mocks.getDocs.mockResolvedValue(makeQuerySnap([
      { dealerUid: 'dealer-uid-001', status: 'pending', amount: 1000 },
    ]))
    const result = await listDealerRequests({
      currentUser: DEALER_USER,
      userProfile: DEALER_PROFILE,
      statusFilter: null,
    })
    expect(result).toHaveProperty('requests')
    expect(result).toHaveProperty('lastDoc')
    expect(result).toHaveProperty('hasMore')
    expect(result.requests).toHaveLength(1)
    expect(result.requests[0].status).toBe('pending')
    expect(result.requests[0].id).toBeDefined()
  })

  it('[REQ-02] sans filtre statut → where dealerUid uniquement', async () => {
    mocks.getDocs.mockResolvedValue(makeQuerySnap([]))
    await listDealerRequests({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, statusFilter: null })
    const whereFieldArgs = mocks.where.mock.calls.map(c => c[0])
    expect(whereFieldArgs).not.toContain('status')
  })

  it('[REQ-03] avec filtre statut → where status inclus', async () => {
    mocks.getDocs.mockResolvedValue(makeQuerySnap([]))
    await listDealerRequests({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE, statusFilter: 'pending' })
    const statusWhereCall = mocks.where.mock.calls.find(c => c[0] === 'status')
    expect(statusWhereCall).toBeDefined()
    expect(statusWhereCall[2]).toBe('pending')
  })

  it('[REQ-04] 20 docs retournés → hasMore = false (stratégie N+1)', async () => {
    const docs = Array.from({ length: 20 }, (_, i) => ({ dealerUid: 'uid', status: 'pending', i }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listDealerRequests({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE })
    expect(result.hasMore).toBe(false)
    expect(result.requests).toHaveLength(20)
  })

  it('[REQ-05] 21 docs retournés → hasMore = true, seulement 20 requests', async () => {
    const docs = Array.from({ length: 21 }, (_, i) => ({ dealerUid: 'uid', status: 'pending', i }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listDealerRequests({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE })
    expect(result.hasMore).toBe(true)
    expect(result.requests).toHaveLength(20)
  })

  it('[REQ-06] 19 docs → hasMore = false', async () => {
    const docs = Array.from({ length: 19 }, (_, i) => ({ dealerUid: 'uid', status: 'pending', i }))
    mocks.getDocs.mockResolvedValue(makeQuerySnap(docs))
    const result = await listDealerRequests({ currentUser: DEALER_USER, userProfile: DEALER_PROFILE })
    expect(result.hasMore).toBe(false)
    expect(result.requests).toHaveLength(19)
  })

  it('[REQ-07] contexte dealer invalide → erreur sans appel Firestore', async () => {
    await expect(
      listDealerRequests({ currentUser: null, userProfile: DEALER_PROFILE })
    ).rejects.toThrow('non connecté')
    expect(mocks.getDocs).not.toHaveBeenCalled()
  })

  it('[REQ-08] uid vide → UID invalide sans appel Firestore', async () => {
    await expect(
      listDealerRequests({ currentUser: { uid: '' }, userProfile: DEALER_PROFILE })
    ).rejects.toThrow('UID utilisateur invalide')
    expect(mocks.getDocs).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// listNetworkCaisses — l'état des caisses de tout le réseau (spec S2)
// ---------------------------------------------------------------------------

/** Snapshot de boutiques : chaque doc porte son id et ses données. */
function makeStoresSnap(stores) {
  return { docs: stores.map(s => ({ id: s.id, data: () => ({ name: s.name, active: true }) })) }
}

/**
 * Snapshot de requête de GROUPE. La forme importe : un document `current` ne
 * connaît sa boutique que par son grand-parent, `ref.parent.parent.id`.
 */
function makeBalancesSnap(entries) {
  return {
    docs: entries.map(e => ({
      ref: { parent: { parent: e.storeId === null ? null : { id: e.storeId } } },
      data: () => ({ balances: e.balances, ...('updatedAt' in e ? { updatedAt: e.updatedAt } : {}) }),
    })),
  }
}

const orange = (stock, liquidite) => ({ Orange: { stock, liquidite } })

describe('listNetworkCaisses', () => {
  it('[CAI-01] joint les boutiques de l’écoute partagée et les soldes, relus en une requête', async () => {
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([
        { id: 'store-a', name: 'POUYTENGA' },
        { id: 'store-b', name: 'ZORGHO' },
      ]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
        { storeId: 'store-a', balances: orange(180000, 2940000) },
        { storeId: 'store-b', balances: orange(4180000, 410000) },
      ]))

    const r = await listNetworkCaisses()

    expect(mocks.lireBoutiquesActives).toHaveBeenCalledTimes(1)
    // Les soldes changent à chaque opération : eux restent lus au serveur.
    expect(mocks.getDocs).toHaveBeenCalledTimes(1)
    expect(mocks.collectionGroup).toHaveBeenCalledWith({}, 'networkBalances')
    expect(r.total).toBe(2)
    expect(r.caisses[0]).toMatchObject({ storeId: 'store-a', name: 'POUYTENGA', stock: 180000, liquidite: 2940000 })
    expect(r.sommeStock).toBe(4360000)
    expect(r.sommeLiquidite).toBe(3350000)
    expect(r.illisibles).toBe(0)
  })

  it('[CAI-02] ignore les soldes des boutiques inactives', async () => {
    // La requête de groupe rend AUSSI les documents des boutiques fermées.
    // Partir des soldes plutôt que des boutiques actives gonflerait la somme
    // d'un argent qui n'est plus en service.
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([{ id: 'store-a', name: 'POUYTENGA' }]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
        { storeId: 'store-a', balances: orange(100, 200) },
        { storeId: 'store-fermee', balances: orange(999999, 999999) },
      ]))

    const r = await listNetworkCaisses()

    expect(r.total).toBe(1)
    expect(r.sommeStock).toBe(100)
    expect(r.sommeLiquidite).toBe(200)
  })

  it('[CAI-03] une caisse sans document de soldes est INCONNUE, pas vide', async () => {
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([
        { id: 'store-a', name: 'POUYTENGA' },
        { id: 'store-neuve', name: 'BOUTIQUE NEUVE' },
      ]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
        { storeId: 'store-a', balances: orange(500, 700) },
      ]))

    const r = await listNetworkCaisses()

    // null, jamais 0 : l'écran doit pouvoir dire « on ne sait pas ».
    expect(r.caisses[1]).toMatchObject({ storeId: 'store-neuve', stock: null, liquidite: null })
    expect(r.illisibles).toBe(1)
    // Les totaux n'inventent rien à partir d'une caisse inconnue.
    expect(r.sommeStock).toBe(500)
  })

  it('[CAI-04] un montant non numérique est inconnu, il n’est pas lu comme zéro', async () => {
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([{ id: 'store-a', name: 'POUYTENGA' }]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
        { storeId: 'store-a', balances: { Orange: { stock: 'beaucoup', liquidite: 300 } } },
      ]))

    const r = await listNetworkCaisses()

    expect(r.caisses[0].stock).toBeNull()
    expect(r.caisses[0].liquidite).toBe(300)
    expect(r.illisibles).toBe(1)
  })

  it('[CAI-05] un réseau absent du document rend une caisse inconnue', async () => {
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([{ id: 'store-a', name: 'POUYTENGA' }]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
        { storeId: 'store-a', balances: { Moov: { stock: 10, liquidite: 20 } } },
      ]))

    const r = await listNetworkCaisses()

    expect(r.caisses[0]).toMatchObject({ stock: null, liquidite: null })
    expect(r.illisibles).toBe(1)
  })

  it('[CAI-06] un réseau vide ne rend aucune caisse, et aucune somme', async () => {
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([]))

    const r = await listNetworkCaisses()

    expect(r.total).toBe(0)
    expect(r.caisses).toEqual([])
    expect(r.sommeStock).toBe(0)
    expect(r.illisibles).toBe(0)
  })

  it('[CAI-07] une erreur Firestore remonte traduite, jamais brute', async () => {
    const err = new Error('raw')
    err.code = 'permission-denied'
    mocks.lireBoutiquesActives.mockResolvedValue([])
    mocks.getDocs.mockRejectedValue(err)

    await expect(listNetworkCaisses()).rejects.toThrow('Accès refusé')
  })

  it('[CAI-08] une écoute des boutiques refusée remonte traduite aussi', async () => {
    const err = new Error('raw')
    err.code = 'permission-denied'
    mocks.lireBoutiquesActives.mockRejectedValue(err)
    mocks.getDocs.mockResolvedValue(makeBalancesSnap([]))

    await expect(listNetworkCaisses()).rejects.toThrow('Accès refusé')
  })

  it('[CAI-09] chaque caisse porte les numéros de la boutique et la date de leur dernier changement, lus sur la même fiche', async () => {
    // Constat SEC-14 de l'audit du 18 novembre : le patron doit voir quand une
    // boutique change son numéro dealer. Aucune lecture de plus : la fiche est
    // celle que l'écoute partagée lit déjà.
    const le18 = new Date(2026, 10, 18, 10, 42)
    mocks.lireBoutiquesActives.mockResolvedValueOnce([
      { id: 'store-a', data: () => ({ name: 'A', active: true, flotte: '70111111', dealer: { Orange: '76111111' }, numerosModifiesLe: { toDate: () => le18 } }) },
      { id: 'store-b', data: () => ({ name: 'B', active: true }) },
    ])
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([]))

    const { caisses } = await listNetworkCaisses()

    expect(caisses[0].numeros).toEqual({ flotte: '70111111', dealer: '76111111', modifiesLe: le18 })
    expect(caisses[1].numeros).toEqual({ flotte: null, dealer: null, modifiesLe: null })
  })

  // Chantier 6 (spec 2026-12-22-boutiques-actives) : le patron ne compte que les
  // boutiques qui ont travaillé ces dernières 24 h. La date est celle de la
  // dernière réécriture des soldes — le document déjà lu, aucune lecture de plus.
  it('[CAI-10] chaque caisse porte la date de son dernier mouvement, ou null', async () => {
    const hier = new Date(2026, 11, 21, 18, 5)
    mocks.lireBoutiquesActives.mockResolvedValueOnce(makeStoresSnap([
      { id: 'store-a', name: 'A' },
      { id: 'store-b', name: 'B' },
      { id: 'store-c', name: 'C' },
      { id: 'store-d', name: 'D' },
    ]).docs)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([
      { storeId: 'store-a', balances: orange(1, 2), updatedAt: { toDate: () => hier } },
      { storeId: 'store-b', balances: orange(1, 2) },
      { storeId: 'store-c', balances: orange(1, 2), updatedAt: 'hier' },
    ]))

    const { caisses } = await listNetworkCaisses()

    expect(caisses.map((c) => c.derniereActivite)).toEqual([hier, null, null, null])
  })

  // Relecture finale du chantier 6, I-1 : hors connexion, les soldes viennent du
  // cache de l'appareil, parfois vieux de plusieurs jours. L'écran doit le savoir
  // pour ne pas juger « 24 h » sur des dates anciennes.
  it('[CAI-11] dit si les soldes viennent du cache de l’appareil', async () => {
    mocks.lireBoutiquesActives.mockResolvedValue(makeStoresSnap([{ id: 'store-a', name: 'A' }]).docs)
    mocks.getDocs.mockResolvedValueOnce({ ...makeBalancesSnap([]), metadata: { fromCache: true } })
    expect((await listNetworkCaisses()).depuisCache).toBe(true)
    mocks.getDocs.mockResolvedValueOnce({ ...makeBalancesSnap([]), metadata: { fromCache: false } })
    expect((await listNetworkCaisses()).depuisCache).toBe(false)
    mocks.getDocs.mockResolvedValueOnce(makeBalancesSnap([]))
    expect((await listNetworkCaisses()).depuisCache).toBe(false)
  })
})

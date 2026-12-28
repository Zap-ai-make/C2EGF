// @vitest-environment jsdom
/**
 * TC-583 — le réseau du patron, en direct : une seule source pour tout son
 * espace (spec 2026-12-28-patron-instantane §2).
 *
 * Firestore est simulé à sa frontière (`onSnapshot`) ; tout le reste est vrai.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({ ecoutes: [] }))
vi.mock('firebase/firestore', () => ({
  collection: (_db, nom) => ({ nom }),
  collectionGroup: (_db, nom) => ({ nom }),
  query: (cible) => cible,
  where: () => null,
  orderBy: () => null,
  onSnapshot: (cible, options, suivant, erreur) => {
    const ecoute = { nom: cible.nom, options, suivant, erreur, fermee: false }
    mocks.ecoutes.push(ecoute)
    return () => { ecoute.fermee = true }
  },
}))
vi.mock('firebase/auth', () => ({ onAuthStateChanged: () => () => {} }))
vi.mock('../../src/config/firebase', () => ({ db: {}, auth: { currentUser: { uid: 'patron' } } }))

const HEURE = 3_600_000
const DEBUT = Date.parse('2026-12-28T10:00:00.000Z')
let service
let reserve

const ts = (ms) => ({ toDate: () => new Date(ms), toMillis: () => ms })
const boutique = (id, name) => ({ id, data: () => ({ name, flotte: '70111111' }) })
const solde = (id, stock, liquidite, il_y_a = HEURE) => ({
  ref: { parent: { parent: { id } } },
  data: () => ({ balances: { Orange: { stock, liquidite } }, updatedAt: ts(Date.now() - il_y_a) }),
})
const operation = (storeId, id, champs) => ({
  id, ref: { path: `clients/${storeId}/drafts/${id}`, parent: { parent: { id: storeId } } }, data: vi.fn(() => champs),
})
// Comme le SDK : ce qui a changé depuis la réponse précédente de cette écoute.
const instantane = (ecoute, docs, { cache = false, change = true } = {}) => {
  const avant = ecoute.docs ?? []
  if (change) ecoute.docs = docs
  const chemins = new Set(docs.map((d) => d.ref?.path))
  return {
    docs: change ? docs : avant,
    metadata: { fromCache: cache },
    docChanges: () => (change ? [
      ...avant.filter((d) => !chemins.has(d.ref?.path)).map((doc) => ({ type: 'removed', doc })),
      ...docs.filter((d) => !avant.includes(d)).map((doc) => ({ type: 'added', doc })),
    ] : []),
  }
}
const ouvertes = (nom) => mocks.ecoutes.filter((e) => e.nom === nom && !e.fermee)
const recevoir = (nom, docs, options) => {
  const ecoute = ouvertes(nom).at(-1)
  ecoute.suivant(instantane(ecoute, docs, options))
}

const toutConfirmer = () => {
  recevoir('stores', [boutique('s1', 'FADA'), boutique('s2', 'KAYA')])
  recevoir('networkBalances', [solde('s1', 1000, 500), solde('s2', 2000, 700)])
  recevoir('drafts', [operation('s1', 'd1', { type: 'Dépôt', montant: 70 }), operation('s2', 'd2', { type: 'Retrait', montant: 20 })])
}
// Chaque cas a son module neuf, mais un seul document : un lecteur oublié
// rouvrirait ses écoutes au prochain changement de visibilité.
const lecteurs = []
const abonner = (rappel) => {
  const quitter = service.abonnerReseau(rappel)
  lecteurs.push(quitter)
  return quitter
}
let enLigne = true
const visibilite = (etat) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => etat })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(DEBUT)
  vi.resetModules()
  mocks.ecoutes.length = 0
  localStorage.clear()
  enLigne = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  reserve = await import('../../src/services/reservePatron.js')
  service = await import('../../src/services/reseauEnDirect.js')
})
afterEach(() => {
  lecteurs.splice(0).forEach((quitter) => quitter())
  reserve.oublierPatron()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Une ouverture précédente : ses chiffres sont sur le téléphone, la mémoire est neuve. */
const apresUneOuverture = async (dureeFermee = 2 * HEURE) => {
  const quitter = abonner(() => {})
  toutConfirmer()
  quitter()
  vi.resetModules()
  mocks.ecoutes.length = 0
  vi.setSystemTime(DEBUT + dureeFermee)
  reserve = await import('../../src/services/reservePatron.js')
  service = await import('../../src/services/reseauEnDirect.js')
}

describe('TC-583 — la première ouverture', () => {
  it('[TC-583-01] trois écoutes, une seule fois pour tous les lecteurs, et rien d’inventé en attendant', () => {
    abonner(() => {})
    abonner(() => {})
    expect(mocks.ecoutes.map((e) => e.nom).sort()).toEqual(['drafts', 'networkBalances', 'stores'])
    expect(service.lireReseau()).toMatchObject({
      caisses: null, caissesErreur: null, dehors: null, dehorsEnEchec: false, enDirect: false, misAJour: null, echec: false,
    })
  })

  it('[TC-583-02] le cache de Firestore ne sert jamais de total avant la première réponse du serveur', () => {
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')])
    recevoir('networkBalances', [solde('s1', 1, 1)], { cache: true })
    recevoir('drafts', [operation('s1', 'd1', { type: 'Dépôt', montant: 1 })], { cache: true })
    expect(service.lireReseau()).toMatchObject({ caisses: null, dehors: null, enDirect: false })
    expect(service.nonTermineesDe('s1')).toBeNull()
  })

  it('[TC-583-03] le serveur a répondu : caisses, crédit, lignes par boutique, « en direct »', () => {
    abonner(() => {})
    toutConfirmer()
    const etat = service.lireReseau()
    expect(etat.caisses.caisses.map((c) => [c.storeId, c.name, c.stock, c.liquidite])).toEqual([['s1', 'FADA', 1000, 500], ['s2', 'KAYA', 2000, 700]])
    expect(etat.caisses.caisses[0].numeros.flotte).toBe('70111111')
    expect(etat.dehors).toMatchObject({ depots: 70, retraits: 20, illisibles: 0, horsReseau: 0 })
    expect(etat).toMatchObject({ enDirect: true, luA: DEBUT, misAJour: DEBUT })
    expect(service.nonTermineesDe('s1')).toEqual([{ id: 'd1', storeId: 's1', type: 'Dépôt', montant: 70 }])
    expect(service.nonTermineesDe('s9')).toEqual([])
    expect(service.toutesNonTerminees()).toHaveLength(2)
  })

  it('[TC-583-04] les caisses n’attendent pas les non terminées', () => {
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')])
    recevoir('networkBalances', [solde('s1', 1000, 500)])
    expect(service.lireReseau().caisses.total).toBe(1)
    expect(service.lireReseau()).toMatchObject({ dehors: null, dehorsEnEchec: false, enDirect: false })
  })
})

describe('TC-583 — ce qui bouge se voit', () => {
  it('[TC-583-05] un solde, un crédit, une boutique créée : chacun prévient les lecteurs', () => {
    const prevenu = vi.fn()
    abonner(prevenu)
    toutConfirmer()
    prevenu.mockClear()

    recevoir('networkBalances', [solde('s1', 1500, 0, 0), solde('s2', 2000, 700)])
    expect(service.lireReseau().caisses.caisses[0].stock).toBe(1500)
    recevoir('drafts', [operation('s1', 'd1', { type: 'Dépôt', montant: 90 })])
    expect(service.lireReseau().dehors).toMatchObject({ depots: 90, retraits: 0 })
    recevoir('stores', [boutique('s1', 'FADA'), boutique('s2', 'KAYA'), boutique('s3', 'NEUVE')])
    expect(service.lireReseau().caisses.total).toBe(3)
    expect(prevenu).toHaveBeenCalledTimes(3)
  })

  it('[TC-583-06] rien n’a bougé : le même état, sans prévenir personne', () => {
    const prevenu = vi.fn()
    abonner(prevenu)
    toutConfirmer()
    const avant = service.lireReseau()
    prevenu.mockClear()
    recevoir('drafts', [], { change: false })
    recevoir('networkBalances', [], { change: false })
    expect(service.lireReseau()).toBe(avant)
    expect(prevenu).not.toHaveBeenCalled()
  })

  it('[TC-583-23] une opération validée s’en va, une nouvelle arrive, les autres ne sont pas relues', () => {
    abonner(() => {})
    const stable = operation('s1', 'd1', { type: 'Dépôt', montant: 70 })
    recevoir('stores', [boutique('s1', 'FADA'), boutique('s2', 'KAYA')])
    recevoir('drafts', [stable, operation('s2', 'd2', { type: 'Retrait', montant: 20 })])
    const lu = stable.data.mock.calls.length
    recevoir('drafts', [stable, operation('s2', 'd3', { type: 'Dépôt', montant: 5 })])
    expect(service.toutesNonTerminees().map((l) => l.id)).toEqual(['d1', 'd3'])
    expect(service.nonTermineesDe('s2').map((l) => l.id)).toEqual(['d3'])
    expect(service.lireReseau().dehors).toMatchObject({ depots: 75, retraits: 0 })
    expect(stable.data).toHaveBeenCalledTimes(lu)
  })

  // Une boutique peut devenir active sous les yeux du patron, jamais l'inverse
  // (TC-563-04) : la référence des 24 h est l'ouverture, pas l'heure qu'il est.
  it('[TC-583-07] la référence des 24 h ne bouge pas à chaque opération', () => {
    abonner(() => {})
    toutConfirmer()
    vi.setSystemTime(DEBUT + 2 * HEURE)
    recevoir('networkBalances', [solde('s1', 1500, 0, 0), solde('s2', 2000, 700)])
    expect(service.lireReseau().luA).toBe(DEBUT)
  })
})

describe('TC-583 — la réserve : les derniers chiffres, tout de suite', () => {
  it('[TC-583-08] à la réouverture, les derniers chiffres et leur heure, avant toute réponse', async () => {
    await apresUneOuverture()
    const etat = service.lireReseau()
    expect(etat.caisses.caisses.map((c) => c.stock)).toEqual([1000, 2000])
    expect(etat.caisses.caisses[0].derniereActivite).toEqual(new Date(DEBUT - HEURE))
    expect(etat.dehors).toMatchObject({ depots: 70, retraits: 20 })
    expect(etat).toMatchObject({ enDirect: false, misAJour: DEBUT, luA: DEBUT, echec: false })
    expect(mocks.ecoutes).toHaveLength(0)
  })

  it('[TC-583-09] un cache partiel ne remplace pas la réserve ; le serveur, si', async () => {
    await apresUneOuverture()
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')])
    recevoir('drafts', [], { cache: true })
    recevoir('networkBalances', [], { cache: true })
    expect(service.lireReseau().dehors.depots).toBe(70)
    expect(service.lireReseau().caisses.caisses[0].stock).toBe(1000)

    recevoir('networkBalances', [solde('s1', 5, 5)])
    expect(service.lireReseau().caisses.caisses[0].stock).toBe(5)
    // Le crédit affiché est encore celui de la réserve : l'heure le dit.
    expect(service.lireReseau()).toMatchObject({ enDirect: false, misAJour: DEBUT, dehors: { depots: 70 } })
    recevoir('drafts', [operation('s1', 'd', { type: 'Dépôt', montant: 8 })])
    expect(service.lireReseau()).toMatchObject({ enDirect: true, misAJour: DEBUT + 2 * HEURE, dehors: { depots: 8 } })
  })

  it('[TC-583-10] hors connexion, ou serveur muet : la réserve reste', async () => {
    await apresUneOuverture()
    abonner(() => {})
    vi.advanceTimersByTime(60_000)
    expect(service.lireReseau()).toMatchObject({ enDirect: false, misAJour: DEBUT, dehorsEnEchec: false, caissesErreur: null })
    expect(service.lireReseau().caisses.depuisCache).toBeFalsy()
  })

  it('[TC-583-11] la réserve s’enregistre par paquets, et tout de suite en quittant l’écran', () => {
    const ecrire = vi.spyOn(Storage.prototype, 'setItem')
    abonner(() => {})
    toutConfirmer()
    for (let i = 0; i < 20; i += 1) recevoir('drafts', [operation('s1', 'd1', { type: 'Dépôt', montant: i })])
    expect(ecrire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(service.ENREGISTREMENT_MS)
    expect(ecrire).toHaveBeenCalledTimes(1)
    recevoir('drafts', [operation('s1', 'd1', { type: 'Dépôt', montant: 99 })])
    visibilite('hidden')
    expect(reserve.lireReserve('reseau').dehors.depots).toBe(99)
  })

  it('[TC-583-24] une heure en direct sans opération : l’heure gardée est celle du départ, pas de la dernière opération', () => {
    abonner(() => {})
    toutConfirmer()
    vi.advanceTimersByTime(HEURE)
    visibilite('hidden')
    expect(reserve.lireReserve('reseau').misAJour).toBe(DEBUT + HEURE)
  })
})

describe('TC-583 — sans réserve et sans serveur', () => {
  it('[TC-583-12] hors connexion : les soldes du cache, annoncés comme tels ; le crédit en échec', () => {
    enLigne = false
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')], { cache: true })
    recevoir('networkBalances', [solde('s1', 1000, 500)], { cache: true })
    recevoir('drafts', [], { cache: true })
    expect(service.lireReseau()).toMatchObject({ caisses: { total: 1, depuisCache: true }, dehors: null, dehorsEnEchec: true, enDirect: false })
    // Le réseau revient : tout reprend, seul.
    enLigne = true
    toutConfirmer()
    expect(service.lireReseau()).toMatchObject({ dehorsEnEchec: false, enDirect: true, dehors: { depots: 70 } })
    expect(service.lireReseau().caisses.depuisCache).toBe(false)
  })

  it('[TC-583-13] wifi sans internet : pareil, passé le délai d’attente', () => {
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')], { cache: true })
    recevoir('networkBalances', [solde('s1', 1000, 500)], { cache: true })
    recevoir('drafts', [], { cache: true })
    expect(service.lireReseau().caisses).toBeNull()
    vi.advanceTimersByTime(10_000)
    expect(service.lireReseau()).toMatchObject({ caisses: { total: 1, depuisCache: true }, dehorsEnEchec: true })
  })
})

describe('TC-583 — la connexion tombe, puis revient', () => {
  it('[TC-583-14] les chiffres restent, « en direct » s’éteint avec l’heure de la coupure, et se rallume', () => {
    abonner(() => {})
    toutConfirmer()
    vi.setSystemTime(DEBUT + HEURE)
    recevoir('drafts', [], { cache: true, change: false })
    expect(service.lireReseau()).toMatchObject({ enDirect: false, misAJour: DEBUT + HEURE, dehors: { depots: 70 } })
    vi.setSystemTime(DEBUT + 2 * HEURE)
    recevoir('drafts', [], { change: false })
    expect(service.lireReseau()).toMatchObject({ enDirect: true, dehors: { depots: 70 } })
  })
})

describe('TC-583 — sans serveur, l’écran peut le dire', () => {
  it('[TC-583-25] muet dix secondes, puis présent, puis coupé', () => {
    abonner(() => {})
    expect(service.lireReseau().sansServeur).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(service.lireReseau().sansServeur).toBe(true)
    toutConfirmer()
    expect(service.lireReseau()).toMatchObject({ enDirect: true, sansServeur: false })
    recevoir('drafts', [], { cache: true, change: false })
    expect(service.lireReseau()).toMatchObject({ enDirect: false, sansServeur: true })
  })
})

describe('TC-583 — l’arrière-plan', () => {
  it('[TC-583-15] 30 s caché : les écoutes se ferment ; au retour, elles se rouvrent, chiffres gardés', () => {
    abonner(() => {})
    toutConfirmer()
    visibilite('hidden')
    vi.advanceTimersByTime(29_000)
    expect(ouvertes('drafts')).toHaveLength(1)
    vi.advanceTimersByTime(1_000)
    expect(ouvertes('drafts')).toHaveLength(0)
    expect(ouvertes('networkBalances')).toHaveLength(0)

    vi.advanceTimersByTime(HEURE)
    visibilite('visible')
    expect(ouvertes('drafts')).toHaveLength(1)
    // Le cache rouvert ne remplace rien ; l'heure est celle du départ.
    recevoir('drafts', [], { cache: true })
    expect(service.lireReseau()).toMatchObject({ enDirect: false, misAJour: DEBUT, dehors: { depots: 70 } })
    toutConfirmer()
    expect(service.lireReseau()).toMatchObject({ enDirect: true, luA: Date.now() })
  })

  it('[TC-583-16] un aller-retour rapide ne rouvre rien', () => {
    abonner(() => {})
    toutConfirmer()
    visibilite('hidden')
    vi.advanceTimersByTime(5_000)
    visibilite('visible')
    vi.advanceTimersByTime(60_000)
    expect(mocks.ecoutes).toHaveLength(3)
    expect(service.lireReseau().enDirect).toBe(true)
  })

  // Un téléphone gèle les minuteurs d'une app cachée : au réveil, une écoute
  // vieille de plusieurs heures se croirait encore « en direct ».
  it('[TC-583-17] téléphone gelé : au réveil, les écoutes sont rouvertes quand même', () => {
    abonner(() => {})
    toutConfirmer()
    visibilite('hidden')
    vi.setSystemTime(DEBUT + 3 * HEURE)
    visibilite('visible')
    expect(mocks.ecoutes.filter((e) => e.nom === 'drafts')).toHaveLength(2)
    expect(ouvertes('drafts')).toHaveLength(1)
    expect(service.lireReseau()).toMatchObject({ enDirect: false, misAJour: DEBUT })
  })
})

describe('TC-583 — échecs et déconnexion', () => {
  const refus = Object.assign(new Error('non'), { code: 'permission-denied' })

  it('[TC-583-18] sans réserve : les soldes en échec le disent ; le crédit en échec laisse les soldes', () => {
    abonner(() => {})
    recevoir('stores', [boutique('s1', 'FADA')])
    ouvertes('networkBalances')[0].erreur(refus)
    expect(service.lireReseau().caisses).toBeNull()
    expect(service.lireReseau().caissesErreur).toMatch(/n’ont pas pu être lus/)

    service.relancerReseau()
    expect(service.lireReseau()).toMatchObject({ caissesErreur: null, echec: false })
    recevoir('networkBalances', [solde('s1', 1000, 500)])
    ouvertes('drafts')[0].erreur(refus)
    expect(service.lireReseau()).toMatchObject({ dehors: null, dehorsEnEchec: true, echec: true })
    expect(service.lireReseau().caisses.total).toBe(1)
  })

  it('[TC-583-19] avec une réserve : les chiffres restent, et l’échec se dit', async () => {
    await apresUneOuverture()
    abonner(() => {})
    ouvertes('networkBalances')[0].erreur(refus)
    ouvertes('drafts')[0].erreur(refus)
    expect(service.lireReseau()).toMatchObject({ echec: true, caissesErreur: null, dehorsEnEchec: false, misAJour: DEBUT, dehors: { depots: 70 } })
  })

  it('[TC-583-20] les boutiques refusées se disent, et « Réessayer » rouvre tout', () => {
    abonner(() => {})
    ouvertes('stores')[0].erreur(refus)
    expect(service.lireReseau().caissesErreur).toBeTruthy()
    service.relancerReseau()
    toutConfirmer()
    expect(service.lireReseau()).toMatchObject({ enDirect: true, caissesErreur: null })
  })

  // Relecture R44 de l'écran Boutiques (2026-10) : une première tentative qui
  // échoue APRÈS que la seconde a réussi remplaçait le bon crédit par « — ».
  it('[TC-583-26] l’échec en retard d’une tentative abandonnée ne touche pas la suivante', () => {
    abonner(() => {})
    const [ancienne] = ouvertes('drafts')
    service.relancerReseau()
    toutConfirmer()
    ancienne.erreur(refus)
    ancienne.suivant(instantane(ancienne, []))
    expect(service.lireReseau()).toMatchObject({ enDirect: true, echec: false, dehors: { depots: 70 } })
  })

  it('[TC-583-21] la déconnexion ferme tout et ne laisse aucun chiffre, ni en mémoire ni sur le téléphone', () => {
    const prevenu = vi.fn()
    abonner(prevenu)
    toutConfirmer()
    prevenu.mockClear()
    reserve.oublierPatron()
    expect(ouvertes('drafts')).toHaveLength(0)
    expect(ouvertes('networkBalances')).toHaveLength(0)
    expect(service.lireReseau()).toMatchObject({ caisses: null, dehors: null, misAJour: null, enDirect: false })
    expect(service.toutesNonTerminees()).toBeNull()
    expect(prevenu).toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(reserve.lireReserve('reseau')).toBeNull()
  })

  it('[TC-583-22] plus aucun lecteur : les écoutes se ferment ; le suivant les rouvre, chiffres gardés', () => {
    const quitter = abonner(() => {})
    toutConfirmer()
    quitter()
    expect(ouvertes('drafts')).toHaveLength(0)
    abonner(() => {})
    expect(ouvertes('drafts')).toHaveLength(1)
    expect(service.lireReseau().dehors.depots).toBe(70)
  })
})

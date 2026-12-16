/**
 * TC-484 — Les lectures du gérant : totaux du réseau (validées ET non
 * terminées) et journée d'une boutique. Forme des appels du VRAI service,
 * Firestore simulé ; la sémantique Firestore réelle est vérifiée par TC-485
 * sur l'émulateur.
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §6.4.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getBusinessDayBounds } from '../../src/utils/businessDate.js'

const getAggregateFromServer = vi.fn()
const getDocs = vi.fn()
const sum = vi.fn((champ) => ({ sum: champ }))
const count = vi.fn(() => ({ count: true }))
const collectionGroup = vi.fn((_db, nom) => ({ groupe: nom }))
const collection = vi.fn((_db, chemin) => ({ chemin }))
const query = vi.fn((base, ...c) => ({ base, c }))
const where = vi.fn((f, op, v) => ({ f, op, v }))
vi.mock('firebase/firestore', () => ({
  getAggregateFromServer: (...a) => getAggregateFromServer(...a),
  getDocs: (...a) => getDocs(...a),
  sum: (...a) => sum(...a),
  count: (...a) => count(...a),
  collectionGroup: (...a) => collectionGroup(...a),
  collection: (...a) => collection(...a),
  query: (...a) => query(...a),
  where: (...a) => where(...a),
}))
vi.mock('../../src/config/firebase.js', () => ({ db: {} }))

const { totauxReseau } = await import('../../src/services/chiffreAffairesService.js')
const { lireJourneeBoutique } = await import('../../src/services/journeeBoutiqueService.js')

const filtres = (q) => Object.fromEntries(q.c.filter((w) => w.op === '==').map((w) => [w.f, w.v]))

/** Un réseau simulé : (groupe, type, statut) → { nombre, montant }. */
const RESEAU = {
  'history||': { nombre: 10, montant: 1000 },
  'history|Dépôt|': { nombre: 3, montant: 300 },
  'history|Dépôt|Annulée': { nombre: 1, montant: 50 },
  'history||Annulée': { nombre: 1, montant: 50 },
  'history|Retrait|': { nombre: 2, montant: 150 },
  'history|Ravitaillement|': { nombre: 1, montant: 400 },
  'drafts||': { nombre: 1, montant: 100 },
  'drafts|Dépôt|': { nombre: 1, montant: 100 },
}
const repondre = (q) => {
  const { type = '', statut = '' } = filtres(q)
  const v = RESEAU[`${q.base.groupe}|${type}|${statut}`] ?? { nombre: 0, montant: 0 }
  return { data: () => v }
}

beforeEach(() => {
  getAggregateFromServer.mockReset()
  getDocs.mockReset()
  for (const f of [sum, count, collectionGroup, collection, query, where]) f.mockClear()
})

describe('TC-484 — totaux du réseau', () => {
  it('[TR-01] toutes les agrégations sur history, puis toutes sur drafts', async () => {
    getAggregateFromServer.mockImplementation(async (q) => repondre(q))
    await totauxReseau({ type: 'jour', cle: '2026-12-15' })
    const groupes = collectionGroup.mock.calls.map((c) => c[1])
    expect(groupes).toContain('history')
    expect(groupes).toContain('drafts')
    expect(groupes.lastIndexOf('history')).toBeLessThan(groupes.indexOf('drafts'))
    expect(getAggregateFromServer.mock.calls[0][1]).toEqual({ nombre: { count: true }, montant: { sum: 'montant' } })
  })

  it('[TR-02] dépôts = total − annulées − supprimées, validées et non terminées ; CA par exclusion', async () => {
    getAggregateFromServer.mockImplementation(async (q) => repondre(q))
    const r = await totauxReseau({ type: 'jour', cle: '2026-12-15' })
    expect(r).toEqual({
      ca: 1000 - 400 - 50 + 100,
      depots: { nombre: 3 - 1 + 1, montant: 300 - 50 + 100 },
      retraits: { nombre: 2, montant: 150 },
      incomplet: false,
    })
  })

  it('[TR-03] une agrégation qui lève : tout est indisponible, jamais un total partiel', async () => {
    let n = 0
    getAggregateFromServer.mockImplementation(async (q) => {
      n += 1
      if (n === 30) throw new Error('index manquant')
      return repondre(q)
    })
    expect(await totauxReseau({ type: 'jour', cle: '2026-12-15' }))
      .toEqual({ ca: null, depots: null, retraits: null, incomplet: false })
  })

  it('[TR-04] une réponse sans total numérique : total incomplet', async () => {
    getAggregateFromServer.mockImplementation(async (q) => (
      q.base.groupe === 'drafts' && filtres(q).type === 'Retrait' && !filtres(q).statut
        ? { data: () => ({ nombre: 1, montant: undefined }) }
        : repondre(q)
    ))
    expect(await totauxReseau({ type: 'mois', cle: '2026-12' }))
      .toEqual({ ca: null, depots: null, retraits: null, incomplet: true })
  })
})

describe('TC-484 — la journée d’une boutique', () => {
  it('[TR-05] lit drafts et history de la boutique, sur la journée d’exploitation', async () => {
    const instantane = (docs) => ({ docs: docs.map(([id, data]) => ({ id, data: () => data })) })
    getDocs.mockImplementation(async (q) => (
      q.base.chemin.endsWith('/drafts')
        ? instantane([['d1', { type: 'Dépôt', montant: 5 }]])
        : instantane([['h1', { type: 'Retrait', montant: 7 }]])
    ))
    const r = await lireJourneeBoutique('s1', '2026-12-15')

    expect(collection.mock.calls.map((c) => c[1]).sort()).toEqual(['clients/s1/drafts', 'clients/s1/history'])
    const { start, end } = getBusinessDayBounds('2026-12-15')
    for (const q of query.mock.calls.map(([base, ...c]) => ({ base, c }))) {
      expect(q.c).toContainEqual({ f: 'createdAt', op: '>=', v: start })
      expect(q.c).toContainEqual({ f: 'createdAt', op: '<', v: end })
    }
    expect(r).toEqual({
      nonTerminees: [{ id: 'd1', type: 'Dépôt', montant: 5 }],
      historique: [{ id: 'h1', type: 'Retrait', montant: 7 }],
      depuisServeur: true,
    })
  })

  // Sans réseau, `getDocs` ne lève pas : il répond avec ce que l'appareil a
  // gardé (`firestore.js`, `lireCollection`). Le gérant doit le savoir.
  it('[TR-06] une réponse venue du cache de l’appareil le dit', async () => {
    getDocs.mockImplementation(async (q) => ({
      docs: [],
      metadata: { fromCache: q.base.chemin.endsWith('/history') },
    }))
    expect((await lireJourneeBoutique('s1', '2026-12-15')).depuisServeur).toBe(false)
  })
})

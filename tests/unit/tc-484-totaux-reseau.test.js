/**
 * TC-484 — Les totaux du réseau pour le gérant (validées ET non terminées).
 * Forme des appels du VRAI service, Firestore simulé ; la sémantique Firestore
 * réelle est vérifiée par TC-485 sur l'émulateur. La journée d'une boutique
 * (TR-05, TR-06) est tenue par TC-586 depuis qu'elle est suivie en direct.
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §6.4.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const getAggregateFromServer = vi.fn()
const sum = vi.fn((champ) => ({ sum: champ }))
const count = vi.fn(() => ({ count: true }))
const collectionGroup = vi.fn((_db, nom) => ({ groupe: nom }))
const query = vi.fn((base, ...c) => ({ base, c }))
const where = vi.fn((f, op, v) => ({ f, op, v }))
vi.mock('firebase/firestore', () => ({
  getAggregateFromServer: (...a) => getAggregateFromServer(...a),
  sum: (...a) => sum(...a),
  count: (...a) => count(...a),
  collectionGroup: (...a) => collectionGroup(...a),
  query: (...a) => query(...a),
  where: (...a) => where(...a),
}))
vi.mock('../../src/config/firebase.js', () => ({ db: {} }))

const { totauxReseau } = await import('../../src/services/chiffreAffairesService.js')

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
  for (const f of [sum, count, collectionGroup, query, where]) f.mockClear()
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

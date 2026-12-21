/**
 * TC-553 — le service du tableau réseau : les agrégations qu'il pose pour une
 * boutique. Firestore simulé ; la sémantique réelle des requêtes est vérifiée
 * par TC-551 sur l'émulateur.
 *
 * Spec : docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « Les
 * requêtes, leur coût, leur mémoire ». Depuis le chantier 5 (spec
 * 2026-12-21-credit-et-tableau-patron), une boutique à la fois seulement : la
 * lecture des boutiques 8 par 8 (`chiffresReseau`, TC-553-02 et 05) est partie
 * avec la carte du tableau de bord qui s'en servait.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const getAggregateFromServer = vi.fn()
const sum = vi.fn((champ) => ({ sum: champ }))
const count = vi.fn(() => ({ count: true }))
const collection = vi.fn((_db, chemin) => ({ chemin }))
const query = vi.fn((base, ...c) => ({ base, c }))
const where = vi.fn((f, op, v) => ({ f, op, v }))
vi.mock('firebase/firestore', () => ({
  getAggregateFromServer: (...a) => getAggregateFromServer(...a),
  sum: (...a) => sum(...a),
  count: (...a) => count(...a),
  collection: (...a) => collection(...a),
  query: (...a) => query(...a),
  where: (...a) => where(...a),
}))
vi.mock('../../src/config/firebase.js', () => ({ db: {} }))

const { chiffresBoutique } = await import('../../src/services/tableauReseauService.js')
const { requetesBoutique } = await import('../../src/utils/tableauReseau.js')

const reponse = (nombre, somme) => ({ data: () => ({ nombre, somme }) })
const MOIS = { type: 'mois', cle: '2026-12' }

beforeEach(() => {
  getAggregateFromServer.mockReset()
  for (const f of [sum, count, collection, query, where]) f.mockClear()
})

describe('TC-553 — une boutique', () => {
  it('[TC-553-01] les trois agrégations de requetesBoutique, chacune avec son nombre et sa somme', async () => {
    getAggregateFromServer.mockResolvedValue(reponse(1, 1))
    const chiffres = await chiffresBoutique('s1', MOIS, { banque: true })
    const posees = getAggregateFromServer.mock.calls.map(([q, champs]) => ({
      chemin: q.base.chemin,
      filtres: q.c.map((w) => [w.f, w.op, w.v]),
      somme: champs.somme.sum,
      nombre: Boolean(champs.nombre.count),
    }))
    expect(posees).toEqual(requetesBoutique('s1', MOIS, { banque: true }).map((r) => ({
      chemin: r.chemin, filtres: r.filtres, somme: r.somme, nombre: true,
    })))
    expect(chiffres.ok).toBe(true)
  })

  it('[TC-553-03] une agrégation qui échoue : la boutique est illisible, jamais un chiffre partiel', async () => {
    getAggregateFromServer.mockImplementation(async (q) => {
      if (q.base.chemin === 'clients/s3/drafts') throw new Error('panne')
      return reponse(2, 1)
    })
    expect(await chiffresBoutique('s3', MOIS, { banque: true })).toEqual({ ok: false })
  })

  it('[TC-553-06] (relecture I-2) `drafts` ne part qu’après les réponses de `history`', async () => {
    const enAttente = []
    getAggregateFromServer.mockImplementation((q) => new Promise((resoudre) => enAttente.push({ q, resoudre })))
    const fin = chiffresBoutique('s1', MOIS, { banque: true })
    await new Promise((r) => setTimeout(r, 0))
    expect(enAttente.map((e) => e.q.base.chemin)).toEqual(['clients/s1/history', 'clients/s1/history'])
    for (const e of [...enAttente]) e.resoudre(reponse(1, 1))
    await new Promise((r) => setTimeout(r, 0))
    expect(enAttente.map((e) => e.q.base.chemin)).toEqual(['clients/s1/history', 'clients/s1/history', 'clients/s1/drafts'])
    enAttente[2].resoudre(reponse(1, 0))
    expect((await fin).banque).toEqual({ passages: 2, depots: 1, retraits: 1 })
  })

  it('[TC-553-04] sans la banque, une seule agrégation par boutique', async () => {
    getAggregateFromServer.mockResolvedValue(reponse(0, 0))
    await chiffresBoutique('s1', MOIS, { banque: false })
    expect(getAggregateFromServer).toHaveBeenCalledTimes(1)
  })
})

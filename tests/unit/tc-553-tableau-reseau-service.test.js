/**
 * TC-553 — le service du tableau réseau : les agrégations qu'il pose pour une
 * boutique, et la lecture des boutiques 8 par 8. Firestore simulé ; la
 * sémantique réelle des requêtes est vérifiée par TC-551 sur l'émulateur.
 *
 * Spec : docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « Les
 * requêtes, leur coût, leur mémoire ».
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

const { chiffresBoutique, chiffresReseau } = await import('../../src/services/tableauReseauService.js')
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
})

describe('TC-553 — le réseau', () => {
  it('[TC-553-02] 20 boutiques : jamais plus de 8 en vol, et toutes arrivent', async () => {
    const enAttente = []
    getAggregateFromServer.mockImplementation((q) => new Promise((resoudre) => enAttente.push({ q, resoudre })))
    const enVol = () => new Set(enAttente.filter((e) => !e.fait).map((e) => e.q.base.chemin.split('/')[1])).size
    const arrivees = []
    const ids = Array.from({ length: 20 }, (_, i) => `s${i}`)
    const fin = chiffresReseau(ids, MOIS, { banque: true, surBoutique: (id, chiffres) => arrivees.push([id, chiffres.ok]) })

    let maximum = 0
    while (arrivees.length < ids.length) {
      await new Promise((r) => setTimeout(r, 0))
      maximum = Math.max(maximum, enVol())
      const suivante = enAttente.find((e) => !e.fait)
      if (suivante) { suivante.fait = true; suivante.resoudre(reponse(0, 0)) }
    }
    await fin
    expect(maximum).toBeLessThanOrEqual(8)
    expect(maximum).toBeGreaterThan(1)
    expect(arrivees.map(([id]) => id).sort()).toEqual([...ids].sort())
    expect(arrivees.every(([, lue]) => lue)).toBe(true)
  })

  it('[TC-553-03] une agrégation qui échoue : cette boutique est illisible, les autres arrivent', async () => {
    getAggregateFromServer.mockImplementation(async (q) => {
      if (q.base.chemin === 'clients/s3/drafts') throw new Error('panne')
      return reponse(2, 1)
    })
    const arrivees = new Map()
    await chiffresReseau(['s1', 's2', 's3', 's4'], MOIS, { banque: true, surBoutique: (id, chiffres) => arrivees.set(id, chiffres) })
    expect(arrivees.get('s3')).toEqual({ ok: false })
    for (const id of ['s1', 's2', 's4']) expect(arrivees.get(id).ok).toBe(true)
  })

  it('[TC-553-05] (relecture I-1) une lecture abandonnée n’entame plus de boutique', async () => {
    const enAttente = []
    getAggregateFromServer.mockImplementation((q) => new Promise((resoudre) => enAttente.push({ q, resoudre })))
    let vivant = true
    const ids = Array.from({ length: 20 }, (_, i) => `s${i}`)
    const fin = chiffresReseau(ids, MOIS, { banque: false, estVivant: () => vivant, surBoutique: () => { vivant = false } })
    await new Promise((r) => setTimeout(r, 0))
    // Huit boutiques parties ; la première revient, la lecture est abandonnée.
    for (const e of [...enAttente]) e.resoudre(reponse(0, 0))
    await fin
    const boutiquesLues = new Set(getAggregateFromServer.mock.calls.map(([q]) => q.base.chemin.split('/')[1]))
    expect(boutiquesLues.size).toBe(8)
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
    await chiffresReseau(['s1', 's2'], MOIS, { banque: false, surBoutique: () => {} })
    expect(getAggregateFromServer).toHaveBeenCalledTimes(2)
  })
})

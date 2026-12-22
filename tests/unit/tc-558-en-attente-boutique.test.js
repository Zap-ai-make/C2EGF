/**
 * TC-558 — le crédit et les retraits non payés d'UNE boutique, agent par agent :
 * les règles de la fenêtre que le patron ouvre depuis une case de l'onglet
 * Boutiques, et la lecture qui les nourrit. Firestore simulé.
 *
 * Spec : docs/superpowers/specs/2026-12-21-credit-et-tableau-patron-design.md §1.
 *
 * ⚠ LE TOTAL DE LA FENÊTRE EST CELUI DE LA CASE. La case vient de la callable
 *   `listOutstandingDrafts` ; TC-558-11 passe le même jeu aux deux fonctions.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const getDocs = vi.fn()
const collection = vi.fn((_db, chemin) => ({ chemin }))
vi.mock('firebase/firestore', () => ({
  getDocs: (...a) => getDocs(...a),
  collection: (...a) => collection(...a),
}))
vi.mock('../../src/config/firebase.js', () => ({ db: {} }))

const { SEUILS_RETARD_MS, ageCourt, regrouperEnAttente } = await import('../../src/utils/enAttenteBoutique.js')
const { BORNES_BADGE_MS } = await import('../../src/utils/badgeRemboursement.js')
const { lireEnAttenteBoutique } = await import('../../src/services/enAttenteBoutiqueService.js')
const { aggregateOutstandingDrafts } = await import('../../functions/src/dealerMetrics/listOutstandingDrafts.js')

const MINUTE = 60_000
const HEURE = 60 * MINUTE
const MAINTENANT = Date.parse('2026-12-21T12:00:00.000Z')
const ilYa = (ms) => new Date(MAINTENANT - ms)

let n = 0
const ligne = (extra) => ({
  id: `d${++n}`,
  type: 'Dépôt',
  montant: 10000,
  clientId: `c${n}`,
  client: { prenom: 'Awa', nom: `NOM${n}` },
  code: `4500000${n}`,
  createdAt: ilYa(HEURE),
  ...extra,
})

beforeEach(() => {
  n = 0
  getDocs.mockReset()
  collection.mockClear()
})

describe('TC-558 — les règles de la fenêtre', () => {
  it('[TC-558-01] un dépôt compte pour son reste dû, pas pour son montant', () => {
    const r = regrouperEnAttente([ligne({ montant: 100000, remainingAmount: 40000 })], 'depot', MAINTENANT)
    expect(r.total).toBe(40000)
    expect(r.agents[0].reste).toBe(40000)
  })

  it('[TC-558-02] remboursement au siège, transfert d’argent et banque sont écartés', () => {
    const r = regrouperEnAttente([
      ligne({ type: 'Remb. siège' }),
      ligne({ type: 'Transfert argent' }),
      ligne({ type: 'Banque', sens: 'depot' }),
    ], 'depot', MAINTENANT)
    expect(r).toEqual({ agents: [], total: 0, illisibles: 0 })
  })

  it('[TC-558-03] le type se lit sans accent ni majuscule ; un retrait n’est pas un dépôt', () => {
    const r = regrouperEnAttente([
      ligne({ type: 'Depot' }), ligne({ type: ' dépôt ' }), ligne({ type: 'DÉPÔT' }), ligne({ type: 'Retrait' }),
    ], 'depot', MAINTENANT)
    expect(r.total).toBe(30000)
    expect(r.agents).toHaveLength(3)
  })

  it('[TC-558-04] le sens « retrait » ne compte que les retraits', () => {
    const r = regrouperEnAttente([ligne(), ligne({ type: 'Retrait', montant: 7000 })], 'retrait', MAINTENANT)
    expect(r.total).toBe(7000)
    expect(r.agents.map((a) => a.reste)).toEqual([7000])
  })

  it('[TC-558-05] un montant illisible se compte à part, jamais dans le total', () => {
    const r = regrouperEnAttente([ligne(), ligne({ montant: '12', remainingAmount: undefined })], 'depot', MAINTENANT)
    expect(r.total).toBe(10000)
    expect(r.illisibles).toBe(1)
    expect(r.agents).toHaveLength(1)
  })

  it('[TC-558-06] deux opérations du même agent : une ligne, leur somme, la plus vieille date', () => {
    const r = regrouperEnAttente([
      ligne({ clientId: 'k', montant: 5000, createdAt: ilYa(2 * HEURE) }),
      ligne({ clientId: 'k', montant: 3000, createdAt: ilYa(50 * HEURE) }),
    ], 'depot', MAINTENANT)
    expect(r.agents).toHaveLength(1)
    expect(r.agents[0]).toMatchObject({ cle: 'k', reste: 8000, operations: 2, depuisMs: 50 * HEURE })
  })

  it('[TC-558-07] sans fiche, l’agent se reconnaît à son code, puis à son nom, puis à l’opération seule', () => {
    const r = regrouperEnAttente([
      ligne({ clientId: undefined, code: '4511' }),
      ligne({ clientId: undefined, code: '4511' }),
      ligne({ clientId: undefined, code: '', client: { prenom: 'Issa', nom: 'ZONGO' } }),
      ligne({ clientId: undefined, code: '', client: { prenom: 'Issa', nom: 'ZONGO' } }),
      ligne({ id: 'seule', clientId: undefined, code: undefined, client: undefined }),
    ], 'depot', MAINTENANT)
    const parCle = Object.fromEntries(r.agents.map((a) => [a.cle, a.operations]))
    expect(parCle).toMatchObject({ 4511: 2, 'Issa ZONGO': 2 })
    expect(r.agents).toHaveLength(3)
  })

  it('[TC-558-08] la plus vieille d’abord, sans date à la fin, à égalité par nom', () => {
    const r = regrouperEnAttente([
      ligne({ client: { nom: 'BRAHIMA' }, createdAt: ilYa(HEURE) }),
      ligne({ client: { nom: 'ZONGO' }, createdAt: undefined, date: undefined }),
      ligne({ client: { nom: 'OUEDRAOGO' }, createdAt: ilYa(5 * HEURE) }),
      ligne({ client: { nom: 'ADAMA' }, createdAt: ilYa(HEURE) }),
    ], 'depot', MAINTENANT)
    expect(r.agents.map((a) => a.nom)).toEqual(['OUEDRAOGO', 'ADAMA', 'BRAHIMA', 'ZONGO'])
    expect(r.agents.at(-1).depuisMs).toBeNull()
  })

  // Chantier 6 (spec 2026-12-22 §1) : l'ancienneté tient dans une pastille.
  it('[TC-558-09] l’ancienneté en court', () => {
    expect(ageCourt(30_000)).toBe('1 min')
    expect(ageCourt(40 * MINUTE)).toBe('40 min')
    expect(ageCourt(5 * HEURE + 59 * MINUTE)).toBe('5 h')
    expect(ageCourt(26 * HEURE)).toBe('1 jour')
    expect(ageCourt(50 * HEURE)).toBe('2 jours')
    expect(ageCourt(null)).toBe('')
  })

  it('[TC-558-12] « en retard » : au-delà d’un jour pour le crédit, de 2 h pour un retrait non payé', () => {
    expect(SEUILS_RETARD_MS).toEqual({ depot: 24 * HEURE, retrait: BORNES_BADGE_MS[2] })
    expect(BORNES_BADGE_MS[2]).toBe(2 * HEURE)
  })

  it('[TC-558-11] le total de la fenêtre égale celui de la case (même jeu, mêmes règles que la callable)', () => {
    const jeu = [
      ligne({ montant: 100000, remainingAmount: 40000 }),
      ligne({ type: 'Depot', montant: 25000 }),
      ligne({ type: 'Remb. siège', montant: 999 }),
      ligne({ type: 'Transfert argent', montant: 999 }),
      ligne({ type: 'Banque', montant: 999 }),
      ligne({ type: 'Retrait', montant: 7000 }),
      ligne({ type: 'retrait', montant: 3000, remainingAmount: 1000 }),
      ligne({ montant: 'x' }),
    ].map((l) => ({ ...l, storeId: 's1' }))
    const caisse = aggregateOutstandingDrafts({ stores: [{ id: 's1', data: () => ({ name: 'S1' }) }], drafts: jeu })
    expect(regrouperEnAttente(jeu, 'depot', MAINTENANT).total).toBe(caisse.depots)
    expect(regrouperEnAttente(jeu, 'retrait', MAINTENANT).total).toBe(caisse.retraits)
  })
})

describe('TC-558 — la lecture', () => {
  it('[TC-558-10] les non terminées de la boutique, avec leur id ; « du cache » se dit', async () => {
    const doc = (id, data) => ({ id, data: () => data })
    getDocs.mockResolvedValueOnce({ docs: [doc('a', { type: 'Dépôt' })], metadata: { fromCache: false } })
    expect(await lireEnAttenteBoutique('s1')).toEqual({ lignes: [{ id: 'a', type: 'Dépôt' }], depuisServeur: true })
    expect(collection).toHaveBeenCalledWith({}, 'clients/s1/drafts')

    getDocs.mockResolvedValueOnce({ docs: [], metadata: { fromCache: true } })
    expect(await lireEnAttenteBoutique('s1')).toEqual({ lignes: [], depuisServeur: false })

    getDocs.mockRejectedValueOnce(new Error('permission-denied'))
    await expect(lireEnAttenteBoutique('s1')).rejects.toThrow('permission-denied')
  })
})

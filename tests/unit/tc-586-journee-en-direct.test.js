// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getBusinessDayBounds } from '../../src/utils/businessDate.js'

/**
 * TC-586 — la journée d'une boutique, suivie tant que sa page est ouverte
 * (spec 2026-12-28-patron-instantane §3). Reprend TR-05 et TR-06, qui tenaient
 * l'ancienne lecture unique (`lireJourneeBoutique`).
 */

const mocks = vi.hoisted(() => ({ ecoutes: [] }))
vi.mock('firebase/firestore', () => ({
  collection: (_db, chemin) => ({ chemin }),
  query: (base, ...c) => ({ ...base, c }),
  where: (f, op, v) => ({ f, op, v }),
  onSnapshot: (q, options, suivant, erreur) => {
    const ecoute = { ...q, options, suivant, erreur, fermee: false }
    mocks.ecoutes.push(ecoute)
    return () => { ecoute.fermee = true }
  },
}))
vi.mock('../../src/config/firebase', () => ({ db: {} }))

const { suivreJourneeBoutique, ATTENTE_SERVEUR_MS } = await import('../../src/services/journeeBoutiqueService.js')

const de = (nom) => mocks.ecoutes.filter((e) => e.chemin === `clients/s1/${nom}`).at(-1)
const recevoir = (nom, docs, cache = false) => de(nom).suivant({
  docs: docs.map(([id, data]) => ({ id, data: () => data })),
  metadata: { fromCache: cache },
})

let enLigne
let recus
let erreurs
let quitter
beforeEach(() => {
  vi.useFakeTimers()
  mocks.ecoutes.length = 0
  enLigne = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne)
  recus = []
  erreurs = []
  quitter = suivreJourneeBoutique('s1', '2026-12-15', { onNext: (r) => recus.push(r), onError: (e) => erreurs.push(e) })
})
afterEach(() => {
  quitter()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TC-586 — suivre la journée', () => {
  it('[TC-586-01] drafts et history de la boutique, sur la journée d’exploitation', () => {
    const { start, end } = getBusinessDayBounds('2026-12-15')
    expect(mocks.ecoutes.map((e) => e.chemin).sort()).toEqual(['clients/s1/drafts', 'clients/s1/history'])
    for (const e of mocks.ecoutes) {
      expect(e.c).toEqual([{ f: 'createdAt', op: '>=', v: start }, { f: 'createdAt', op: '<', v: end }])
    }
  })

  it('[TC-586-02] rien avant les deux réponses ; ensuite, chaque opération', () => {
    recevoir('drafts', [['d1', { type: 'Dépôt', montant: 5 }]])
    expect(recus).toEqual([])
    recevoir('history', [['h1', { type: 'Retrait', montant: 7 }]])
    expect(recus).toEqual([{
      nonTerminees: [{ id: 'd1', type: 'Dépôt', montant: 5 }],
      historique: [{ id: 'h1', type: 'Retrait', montant: 7 }],
      depuisServeur: true,
    }])
    recevoir('drafts', [])
    expect(recus.at(-1).nonTerminees).toEqual([])
  })

  // Le cache répond toujours avant le serveur : le montrer ferait clignoter
  // « Hors connexion » à chaque ouverture.
  it('[TC-586-03] le cache attend le serveur ; sans réponse, il est rendu et annoncé', () => {
    recevoir('drafts', [], true)
    recevoir('history', [['h1', { montant: 7 }]], true)
    expect(recus).toEqual([])
    vi.advanceTimersByTime(ATTENTE_SERVEUR_MS)
    expect(recus).toEqual([{ nonTerminees: [], historique: [{ id: 'h1', montant: 7 }], depuisServeur: false }])
  })

  it('[TC-586-04] téléphone hors ligne : le cache tout de suite', () => {
    enLigne = false
    recevoir('drafts', [], true)
    recevoir('history', [], true)
    expect(recus).toEqual([{ nonTerminees: [], historique: [], depuisServeur: false }])
  })

  it('[TC-586-05] la connexion tombe ensuite : la même journée, annoncée', () => {
    recevoir('drafts', [])
    recevoir('history', [['h1', { montant: 7 }]])
    recevoir('history', [['h1', { montant: 7 }]], true)
    expect(recus.map((r) => r.depuisServeur)).toEqual([true, false])
    expect(recus[1].historique).toEqual(recus[0].historique)
  })

  it('[TC-586-06] une erreur remonte ; quitter ferme les deux écoutes et le minuteur', () => {
    const refus = Object.assign(new Error('non'), { code: 'permission-denied' })
    de('history').erreur(refus)
    expect(erreurs).toEqual([refus])
    recevoir('drafts', [], true)
    quitter()
    expect(mocks.ecoutes.every((e) => e.fermee)).toBe(true)
    vi.advanceTimersByTime(ATTENTE_SERVEUR_MS)
    expect(recus).toEqual([])
  })
})

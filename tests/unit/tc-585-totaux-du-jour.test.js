// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * TC-585 — les totaux du jour, gardés et rafraîchis (spec
 * 2026-12-28-patron-instantane §3) : la part des non terminées vient de la
 * mémoire, la dernière valeur du jour s'affiche tout de suite, et rien n'est
 * relu tant que le réseau n'a pas bougé.
 */

const getAggregateFromServer = vi.fn()
vi.mock('firebase/firestore', () => ({
  getAggregateFromServer: (...a) => getAggregateFromServer(...a),
  sum: (champ) => ({ sum: champ }),
  count: () => ({ count: true }),
  collectionGroup: (_db, nom) => ({ groupe: nom }),
  query: (base, ...c) => ({ base, c }),
  where: (f, op, v) => ({ f, op, v }),
}))
vi.mock('../../src/config/firebase', () => ({ db: {} }))

const JOUR = '2026-12-28'
const MIDI = Date.parse('2026-12-28T12:00:00.000Z')
const filtres = (q) => Object.fromEntries(q.c.filter((w) => w.op === '==').map((w) => [w.f, w.v]))
// Validées : 10 dépôts pour 1 000 F. Non terminées, au serveur : 1 dépôt de 5 F.
const repondre = async (q) => {
  const { type, statut } = filtres(q)
  const depot = !statut && (!type || type === 'Dépôt')
  const [nombre, montant] = q.base.groupe === 'history' ? [10, 1000] : [1, 5]
  return { data: () => (depot ? { nombre, montant } : { nombre: 0, montant: 0 }) }
}
const groupes = () => getAggregateFromServer.mock.calls.map(([q]) => q.base.groupe)
const brouillon = (montant) => ({ type: 'Dépôt', montant, createdAt: new Date(MIDI) })

beforeEach(() => {
  getAggregateFromServer.mockReset()
  getAggregateFromServer.mockImplementation(repondre)
  localStorage.clear()
  vi.resetModules()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TC-585 — 27 agrégations au lieu de 54', () => {
  const lire = async (options) => (await import('../../src/services/chiffreAffairesService.js')).totauxReseau({ type: 'jour', cle: JOUR }, options)

  it('[TC-585-01] les non terminées en mémoire remplacent les agrégations `drafts`, lues après `history`', async () => {
    let dejaPosees
    const r = await lire({ nonTerminees: async () => { dejaPosees = groupes(); return [brouillon(70), brouillon(30)] } })
    expect(dejaPosees).toHaveLength(27)
    expect(new Set(groupes())).toEqual(new Set(['history']))
    expect(r).toEqual({ ca: 1100, depots: { nombre: 12, montant: 1100 }, retraits: { nombre: 0, montant: 0 }, incomplet: false })
  })

  it('[TC-585-02] sans elles (`null`, ou aucune source) : les 54, comme avant', async () => {
    const attendu = { ca: 1005, depots: { nombre: 11, montant: 1005 }, retraits: { nombre: 0, montant: 0 }, incomplet: false }
    expect(await lire({ nonTerminees: async () => null })).toEqual(attendu)
    expect(getAggregateFromServer).toHaveBeenCalledTimes(54)
    expect(await lire()).toEqual(attendu)
  })
})

describe('TC-585 — la dernière valeur du jour', () => {
  let totauxReseau
  let service
  let reserve
  const TOTAUX = { ca: 100, depots: { nombre: 1, montant: 100 }, retraits: { nombre: 0, montant: 0 }, incomplet: false }
  const charger = async () => {
    vi.resetModules()
    vi.doMock('../../src/services/chiffreAffairesService.js', () => ({ totauxReseau: (...a) => totauxReseau(...a) }))
    vi.doMock('../../src/services/reseauEnDirect.js', () => ({ nonTermineesAJour: async () => null }))
    reserve = await import('../../src/services/reservePatron.js')
    service = await import('../../src/services/totauxDuJour.js')
  }
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(MIDI)
    totauxReseau = vi.fn(async () => TOTAUX)
    await charger()
  })
  afterEach(() => {
    vi.doUnmock('../../src/services/chiffreAffairesService.js')
    vi.doUnmock('../../src/services/reseauEnDirect.js')
  })

  it('[TC-585-03] lue, gardée, et rendue à la réouverture avec son heure', async () => {
    expect(service.lireTotaux(JOUR)).toMatchObject({ totaux: null, luA: null, enCours: false, echec: null })
    await service.rafraichirTotaux(JOUR)
    expect(service.lireTotaux(JOUR)).toMatchObject({ totaux: TOTAUX, luA: MIDI, enCours: false, echec: null })
    await charger()
    vi.setSystemTime(MIDI + 3_600_000)
    expect(service.lireTotaux(JOUR)).toMatchObject({ totaux: TOTAUX, luA: MIDI, tenteA: null })
  })

  it('[TC-585-04] jamais les totaux d’hier sous « Aujourd’hui »', async () => {
    await service.rafraichirTotaux(JOUR)
    expect(service.lireTotaux('2026-12-29')).toMatchObject({ totaux: null, luA: null })
    await charger()
    expect(service.lireTotaux('2026-12-29').totaux).toBeNull()
  })

  it('[TC-585-05] une seule lecture à la fois, et chaque étape prévient', async () => {
    const vus = []
    service.abonnerTotaux(() => vus.push(service.lireTotaux(JOUR).enCours))
    await Promise.all([service.rafraichirTotaux(JOUR), service.rafraichirTotaux(JOUR)])
    expect(totauxReseau).toHaveBeenCalledTimes(1)
    expect(vus).toEqual([true, false])
  })

  it.each([
    ['une panne', async () => { throw new Error('réseau') }, 'echec'],
    ['une agrégation en échec', async () => ({ ca: null, depots: null, retraits: null, incomplet: false }), 'echec'],
    ['une réponse illisible', async () => ({ ca: null, depots: null, retraits: null, incomplet: true }), 'incomplet'],
  ])('[TC-585-06] %s garde la valeur précédente, et le dit', async (_nom, reponse, attendu) => {
    await service.rafraichirTotaux(JOUR)
    vi.setSystemTime(MIDI + 600_000)
    totauxReseau.mockImplementationOnce(reponse)
    await service.rafraichirTotaux(JOUR)
    expect(service.lireTotaux(JOUR)).toMatchObject({ totaux: TOTAUX, luA: MIDI, echec: attendu, enCours: false, tenteA: MIDI + 600_000 })
    await service.rafraichirTotaux(JOUR)
    expect(service.lireTotaux(JOUR)).toMatchObject({ echec: null, luA: MIDI + 600_000 })
  })

  it('[TC-585-07] la déconnexion efface tout, même une lecture encore en vol', async () => {
    let repondreEnRetard
    totauxReseau.mockImplementationOnce(() => new Promise((r) => { repondreEnRetard = r }))
    const enVol = service.rafraichirTotaux(JOUR)
    reserve.oublierPatron()
    repondreEnRetard(TOTAUX)
    await enVol
    expect(service.lireTotaux(JOUR).totaux).toBeNull()
    expect(reserve.lireReserve('totaux')).toBeNull()
  })

  // Un téléphone qui change d'antenne laisse parfois une requête sans réponse.
  it('[TC-585-09] une lecture pendue n’empêche pas la suivante, et ne l’écrase pas en retard', async () => {
    let repondreEnRetard
    totauxReseau.mockImplementationOnce(() => new Promise((r) => { repondreEnRetard = r }))
    const pendue = service.rafraichirTotaux(JOUR)
    vi.setSystemTime(MIDI + service.ATTENTE_MAX_MS - 1)
    expect(service.rafraichirTotaux(JOUR)).toBe(pendue)
    vi.setSystemTime(MIDI + service.ATTENTE_MAX_MS)
    await service.rafraichirTotaux(JOUR)
    expect(service.lireTotaux(JOUR).totaux).toEqual(TOTAUX)
    repondreEnRetard({ ...TOTAUX, ca: 1 })
    await pendue
    expect(service.lireTotaux(JOUR).totaux).toEqual(TOTAUX)
  })

  it.each([
    ['une lecture en vol', { tenteA: MIDI - 10_000, enCours: true }, { misAJour: MIDI, enDirect: true }, 20_000],
    ['une lecture pendue', { tenteA: MIDI - 40_000, enCours: true }, { misAJour: MIDI, enDirect: true }, 0],
    ['jamais lus', { tenteA: null, luA: null }, { misAJour: null, enDirect: false }, 0],
    ['réouverture, rien lu encore cette fois', { tenteA: null, luA: MIDI - 9e6 }, { misAJour: null, enDirect: false }, 0],
    ['rien n’a bougé', { tenteA: MIDI - 600_000, luA: MIDI - 600_000 }, { misAJour: MIDI - 700_000, enDirect: true }, null],
    ['une opération, dernière lecture ancienne', { tenteA: MIDI - 600_000, luA: MIDI - 600_000 }, { misAJour: MIDI, enDirect: true }, 0],
    ['une opération, dernière lecture il y a 30 s', { tenteA: MIDI - 30_000, luA: MIDI - 30_000 }, { misAJour: MIDI, enDirect: true }, 90_000],
    ['une opération arrivée pendant la dernière lecture', { tenteA: MIDI - 60_000 }, { misAJour: MIDI - 59_000, enDirect: true }, 60_000],
    ['pas en direct, dernière lecture ancienne', { tenteA: MIDI - 600_000, luA: MIDI - 600_000 }, { misAJour: null, enDirect: false }, 0],
    ['pas en direct, dernière lecture récente', { tenteA: MIDI - 30_000, luA: MIDI - 30_000 }, { misAJour: null, enDirect: false }, null],
  ])('[TC-585-08] quand relire : %s', (_nom, totaux, reseau, attendu) => {
    expect(service.delaiAvantRelecture(totaux, reseau, MIDI)).toBe(attendu)
  })
})

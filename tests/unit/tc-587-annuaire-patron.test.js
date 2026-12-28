// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * TC-587 — l'annuaire du patron, gardé d'un écran à l'autre (spec
 * 2026-12-28-patron-instantane §3) : revenir aux Clients montre la liste tout de
 * suite, au lieu de rouvrir l'écoute et de tout recomposer.
 */

const mocks = vi.hoisted(() => ({ ecoutes: [] }))
vi.mock('../../src/services/firestore.js', () => ({
  firestoreService: {
    subscribeToAllClients: (rappel) => {
      const ecoute = { rappel, fermee: false }
      mocks.ecoutes.push(ecoute)
      return () => { ecoute.fermee = true }
    },
  },
}))

const FICHES = [{ id: 'c1', nom: 'SANA' }, { id: 'c2', nom: 'KABORE' }]
let service
let reserve
const lecteurs = []
const lire = (rappel = () => {}) => {
  const quitter = service.abonnerAnnuaire(rappel)
  lecteurs.push(quitter)
  return quitter
}
beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  mocks.ecoutes.length = 0
  reserve = await import('../../src/services/reservePatron.js')
  service = await import('../../src/services/annuairePatron.js')
})
afterEach(() => {
  lecteurs.splice(0).forEach((quitter) => quitter())
  reserve.oublierPatron()
  vi.useRealTimers()
})

describe('TC-587 — l’annuaire du patron', () => {
  it('[TC-587-01] une seule écoute pour tous les lecteurs, et chacun est prévenu', () => {
    const prevenu = vi.fn()
    lire(prevenu)
    lire()
    expect(mocks.ecoutes).toHaveLength(1)
    expect(service.lireAnnuaire()).toEqual({ clients: [], pret: false, erreur: null })
    mocks.ecoutes[0].rappel(FICHES)
    expect(prevenu).toHaveBeenCalledTimes(1)
    expect(service.lireAnnuaire()).toEqual({ clients: FICHES, pret: true, erreur: null })
    expect(service.ficheEnMemoire('c2')).toBe(FICHES[1])
    expect(service.ficheEnMemoire('c9')).toBeNull()
  })

  it('[TC-587-02] quitter les Clients puis revenir : la liste est là, l’écoute n’a pas été rouverte', () => {
    lire()()
    mocks.ecoutes[0].rappel(FICHES)
    vi.advanceTimersByTime(service.GARDE_MS - 1)
    expect(mocks.ecoutes[0].fermee).toBe(false)
    lire()
    vi.advanceTimersByTime(service.GARDE_MS * 2)
    expect(mocks.ecoutes).toHaveLength(1)
    expect(service.lireAnnuaire().clients).toBe(FICHES)
  })

  it('[TC-587-03] longtemps sans lecteur : l’écoute se ferme, la liste reste pour le retour', () => {
    const quitter = lire()
    mocks.ecoutes[0].rappel(FICHES)
    quitter()
    vi.advanceTimersByTime(service.GARDE_MS)
    expect(mocks.ecoutes[0].fermee).toBe(true)
    lire()
    expect(mocks.ecoutes).toHaveLength(2)
    expect(service.lireAnnuaire()).toMatchObject({ clients: FICHES, pret: true })
  })

  it('[TC-587-04] un échec se dit, et une réponse suivante l’efface', () => {
    lire()
    mocks.ecoutes[0].rappel.onError(new Error('permission-denied'))
    expect(service.lireAnnuaire()).toMatchObject({ pret: true, erreur: 'permission-denied' })
    mocks.ecoutes[0].rappel(FICHES)
    expect(service.lireAnnuaire().erreur).toBeNull()
  })

  // Une écoute en échec ne se relève pas seule : gardée cinq minutes, elle
  // rendrait l'erreur à chaque retour.
  it('[TC-587-05] après un échec, le lecteur suivant rouvre', () => {
    const quitter = lire()
    mocks.ecoutes[0].rappel.onError(new Error('coupure'))
    quitter()
    lire()
    expect(mocks.ecoutes).toHaveLength(2)
    expect(mocks.ecoutes[0].fermee).toBe(true)
  })

  it('[TC-587-06] la déconnexion ferme l’écoute et oublie les fiches', () => {
    lire()
    mocks.ecoutes[0].rappel(FICHES)
    reserve.oublierPatron()
    expect(mocks.ecoutes[0].fermee).toBe(true)
    expect(service.lireAnnuaire()).toEqual({ clients: [], pret: false, erreur: null })
  })

  // Au repos après l'ouverture : l'onglet Clients s'ouvrira sur sa liste.
  it('[TC-587-07] préparée en avance : lue une fois, puis l’écoute se ferme comme après un lecteur', async () => {
    let prete = false
    const preparation = service.preparerAnnuaire().then(() => { prete = true })
    expect(mocks.ecoutes).toHaveLength(1)
    await Promise.resolve()
    expect(prete).toBe(false)
    mocks.ecoutes[0].rappel(FICHES)
    await preparation
    expect(service.lireAnnuaire()).toMatchObject({ clients: FICHES, pret: true })
    vi.advanceTimersByTime(service.GARDE_MS)
    expect(mocks.ecoutes[0].fermee).toBe(true)
  })

  it('[TC-587-08] préparer une liste déjà là ne rouvre rien', async () => {
    lire()
    mocks.ecoutes[0].rappel(FICHES)
    await service.preparerAnnuaire()
    expect(mocks.ecoutes).toHaveLength(1)
    vi.advanceTimersByTime(service.GARDE_MS)
    expect(mocks.ecoutes[0].fermee).toBe(false)
  })
})

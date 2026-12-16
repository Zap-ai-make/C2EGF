import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * TC-498 — L'appel du mode `credits`, tel qu'il part vers le serveur.
 *
 * Le service est simulé pour toute la suite (`tests/setup.js`) : ici, on le
 * rend à lui-même et on simule le SDK à sa place.
 *
 * ⚠ LE DÉLAI EST LE POINT. Sans `timeout`, le SDK attend 70 s : sur un réseau
 *   lent, la caissière finissait l'opération devant un écran muet, lu comme
 *   « aucun crédit ». À 8 s, l'appel tombe en échec et l'écran dit « non
 *   vérifiés » (relecture de la branche, point important n° 2).
 */

vi.unmock('../../src/services/creditsReseauService.js')

const appel = vi.fn()
const httpsCallable = vi.fn(() => appel)
vi.mock('firebase/functions', () => ({ httpsCallable: (...args) => httpsCallable(...args) }))
vi.mock('../../src/config/firebase', () => ({ functions: { nom: 'functions-de-test' } }))

const { chargerCreditsReseau } = await import('../../src/services/creditsReseauService.js')

beforeEach(() => {
  httpsCallable.mockClear()
  appel.mockReset()
})

describe('TC-498 — l’appel du mode crédits', () => {
  it('[TC-498-01] part vers listClientHistory, coupé à 8 secondes', async () => {
    appel.mockResolvedValue({ data: { success: true, credits: [], total: 0 } })
    await chargerCreditsReseau({ clientId: 'f1', codes: ['4082311'] })

    expect(httpsCallable).toHaveBeenCalledWith({ nom: 'functions-de-test' }, 'listClientHistory', { timeout: 8000 })
    expect(appel).toHaveBeenCalledWith({ mode: 'credits', clientId: 'f1', codes: ['4082311'] })
  })

  it('[TC-498-02] sans fiche, la clé `clientId` ne part pas (le serveur la refuserait vide)', async () => {
    appel.mockResolvedValue({ data: { success: true, credits: [], total: 0 } })
    await chargerCreditsReseau({ codes: ['4082311'] })

    expect(appel).toHaveBeenCalledWith({ mode: 'credits', codes: ['4082311'] })
  })

  it('[TC-498-03] rend les crédits et le total, sans `success`', async () => {
    const credits = [{ storeId: 'b', storeName: 'Tanghin', reste: 25000, nombre: 1, ici: false }]
    appel.mockResolvedValue({ data: { success: true, credits, total: 25000 } })

    await expect(chargerCreditsReseau({ clientId: 'f1', codes: [] })).resolves.toEqual({ credits, total: 25000 })
  })
})

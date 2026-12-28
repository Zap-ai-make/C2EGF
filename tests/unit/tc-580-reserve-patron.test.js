// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  garderReserve, garderSession, lireReserve, lireSession, oublierPatron, surOubli,
} from '../../src/services/reservePatron.js'

/**
 * TC-580 — la réserve du patron : sa session et ses derniers chiffres, gardés
 * sur le téléphone pour s'afficher avant toute réponse du réseau
 * (spec 2026-12-28-patron-instantane §1).
 */

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

const PROFIL = { name: 'Le Patron', role: 'system_manager', active: true, email: 'patron@exemple.test', lastLogin: { seconds: 1 } }

describe('TC-580 — la session gardée', () => {
  it('[TC-580-01] garde l’identifiant, le nom et le rôle, et rien d’autre', () => {
    garderSession('uid-1', PROFIL)
    expect(lireSession()).toEqual({ uid: 'uid-1', profil: { name: 'Le Patron', role: 'system_manager', active: true } })
    const brut = Object.values({ ...localStorage }).join()
    expect(brut).not.toContain('patron@exemple.test')
    expect(brut).not.toContain('lastLogin')
  })

  it('[TC-580-02] seul le gérant du réseau a une session gardée', () => {
    garderSession('uid-2', { name: 'Caisse', role: 'store_admin', active: true, storeId: 's1' })
    garderSession('uid-3', { name: 'Dealer', role: 'dealer', active: true })
    expect(lireSession()).toBeNull()
  })

  it('[TC-580-03] une session retouchée ou illisible ne vaut rien', () => {
    garderSession('uid-1', PROFIL)
    const cle = Object.keys({ ...localStorage })[0]
    for (const brut of ['{', 'null', '[]', '{"uid":"x"}', '{"uid":"x","profil":{"role":"dealer"}}', '{"uid":3,"profil":{"role":"system_manager"}}']) {
      localStorage.setItem(cle, brut)
      expect(lireSession()).toBeNull()
    }
  })
})

describe('TC-580 — les derniers chiffres', () => {
  it('[TC-580-04] ce qui est gardé se relit, dates comprises', () => {
    const date = new Date('2026-12-28T10:00:00.000Z')
    garderReserve('reseau', { misAJour: 12, caisses: [{ storeId: 's1', derniereActivite: date, stock: null }] })
    expect(lireReserve('reseau')).toEqual({ misAJour: 12, caisses: [{ storeId: 's1', derniereActivite: date, stock: null }] })
    expect(lireReserve('totaux')).toBeNull()
  })

  it('[TC-580-05] « Se déconnecter » efface tout, prévient la mémoire, et laisse le reste de l’appareil', () => {
    localStorage.setItem('autre_chose', 'intact')
    garderSession('uid-1', PROFIL)
    garderReserve('reseau', { misAJour: 1 })
    const memoire = vi.fn()
    surOubli(memoire)
    oublierPatron()
    expect(lireSession()).toBeNull()
    expect(lireReserve('reseau')).toBeNull()
    expect(memoire).toHaveBeenCalledTimes(1)
    expect({ ...localStorage }).toEqual({ autre_chose: 'intact' })
  })

  it('[TC-580-06] stockage bloqué ou plein : on fait sans, jamais une exception', () => {
    const refuser = () => { throw new DOMException('bloqué', 'SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuser)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuser)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuser)
    expect(() => garderSession('uid-1', PROFIL)).not.toThrow()
    expect(() => garderReserve('reseau', {})).not.toThrow()
    expect(lireSession()).toBeNull()
    expect(lireReserve('reseau')).toBeNull()
    expect(() => oublierPatron()).not.toThrow()
  })
})

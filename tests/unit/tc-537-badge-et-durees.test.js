import { describe, it, expect } from 'vitest'
import { LIBELLES_BADGE, LIBELLES_MODE, ORDRE_BADGES } from '../../src/utils/badgeRemboursement.js'
import { dureeLisible } from '../../src/utils/dureeLisible.js'
import { TRANCHES } from '../../functions/src/clients/statsClient.js'

/**
 * TC-537 — les libellés des badges et les durées lisibles
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §3, §10).
 */

describe('TC-537 — badges', () => {
  it('[TC-537-01] l’ordre des badges est celui du serveur, et chacun a son libellé', () => {
    expect(ORDRE_BADGES).toEqual(TRANCHES)
    expect(LIBELLES_BADGE).toEqual({
      tresBon: 'Très bon', bon: 'Bon', moyen: 'Moyen', mauvais: 'Mauvais', tresMauvais: 'Très mauvais',
    })
    expect(LIBELLES_MODE).toEqual({ Cash: 'Espèces', 'Orange Money': 'Orange Money' })
  })
})

describe('TC-537 — durées', () => {
  it('[TC-537-02] dureeLisible', () => {
    expect(dureeLisible(59_999)).toBe("moins d'1 min")
    expect(dureeLisible(60_000)).toBe('1 min')
    expect(dureeLisible(2_520_000)).toBe('42 min')
    expect(dureeLisible(2_579_999)).toBe('42 min')
    expect(dureeLisible(3_900_000)).toBe('1 h 05')
    expect(dureeLisible(7_200_000)).toBe('2 h')
    expect(dureeLisible(18_600_000)).toBe('5 h 10')
    expect(dureeLisible(273_600_000)).toBe('3 j 4 h')
    expect(dureeLisible(259_200_000)).toBe('3 j')
  })
})

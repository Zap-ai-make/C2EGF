import { describe, it, expect } from 'vitest'
import { BORNES_BADGE_MS, LIBELLES_BADGE, LIBELLES_MODE, ORDRE_BADGES, badgeDeMoyenne } from '../../src/utils/badgeRemboursement.js'
import { dureeLisible } from '../../src/utils/dureeLisible.js'
import { BORNES_MS, TRANCHES } from '../../functions/src/clients/statsClient.js'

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

  it('[TC-537-04] les bornes du badge côté écran sont celles du serveur', () => {
    // Le tableau réseau calcule la moyenne d'une boutique dans le navigateur
    // (spec 2026-12-19-tableau-reseau) : il lui faut les bornes, à l'identique.
    expect(BORNES_BADGE_MS).toEqual(BORNES_MS)
    expect(badgeDeMoyenne(1_800_000)).toBe('tresBon')
    expect(badgeDeMoyenne(1_800_001)).toBe('bon')
    expect(badgeDeMoyenne(14_400_000)).toBe('mauvais')
    expect(badgeDeMoyenne(14_400_001)).toBe('tresMauvais')
    expect(badgeDeMoyenne(null)).toBeNull()
    expect(badgeDeMoyenne(Number.NaN)).toBeNull()
  })
})

describe('TC-537 — durées', () => {
  it('[TC-537-02] dureeLisible', () => {
    expect(dureeLisible(59_999)).toBe("moins d'1 min")
    expect(dureeLisible(60_000)).toBe('1 min')
    expect(dureeLisible(2_520_000)).toBe('42 min')
    expect(dureeLisible(2_579_999)).toBe('43 min')
    expect(dureeLisible(3_900_000)).toBe('1 h 05')
    expect(dureeLisible(7_200_000)).toBe('2 h')
    expect(dureeLisible(18_600_000)).toBe('5 h 10')
    expect(dureeLisible(273_600_000)).toBe('3 j 4 h')
    expect(dureeLisible(259_200_000)).toBe('3 j')
  })

  it('[TC-537-03] arrondie à la minute supérieure, la durée ne contredit jamais le badge', () => {
    const MIN = 60_000
    expect(dureeLisible(30 * MIN)).toBe('30 min') // Très bon : la borne est comprise
    expect(dureeLisible(30 * MIN + 30_000)).toBe('31 min') // Bon
    expect(dureeLisible(59 * MIN + 30_000)).toBe('1 h') // Bon
    expect(dureeLisible(60 * MIN + 1)).toBe('1 h 01') // Moyen
    expect(dureeLisible(240 * MIN + 1)).toBe('4 h 01') // Très mauvais
    expect(dureeLisible(24 * 60 * MIN - 30_000)).toBe('1 j')
  })
})

import { describe, it, expect, vi } from 'vitest'
import { cleJour, cleMois } from '../../functions/src/clients/statsClient.js'

/**
 * TC-540 — le jour des statistiques est celui du fuseau de la boutique
 * (`STORE_TIME_ZONE`), pas celui d'UTC
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §7.2).
 *
 * Ouagadougou est à UTC+0 : TC-530-13 passerait aussi avec un calcul en UTC.
 * Ici, une instance réglée sur UTC+1 (Lagos), le jour où une autre boutique
 * que C2EGF prendra ce code.
 */

vi.mock('../../functions/src/config/storeProfile.js', async (importOriginal) => ({
  ...(await importOriginal()),
  STORE_TIME_ZONE: 'Africa/Lagos',
}))

describe('TC-540 — le fuseau de la boutique', () => {
  it('[TC-540-01] 23:30 UTC est déjà le lendemain à UTC+1, et le mois suivant le 31', () => {
    expect(cleJour(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12')
    expect(cleJour(new Date('2026-12-11T22:30:00Z'))).toBe('2026-12-11')
    expect(cleMois(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01')
  })
})

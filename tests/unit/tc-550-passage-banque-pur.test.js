import { describe, it, expect } from 'vitest'
import { marquePassage } from '../../functions/src/storeTransactions/banque.js'

/**
 * TC-550 — la marque d'un passage à la banque, en pur
 * (docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « La marque
 * `passageBanque` »). Le reste de TC-550 tourne sur l'émulateur
 * (tests/functions/tc-550-banque-passage.test.js).
 */

describe('TC-550 — la marque', () => {
  it('[TC-550-01] le jour et le mois de la caisse, et la nature en 1 / 0', () => {
    // Ouagadougou est en UTC : 23 h 30 reste le 19.
    const instant = new Date('2026-12-19T23:30:00Z')
    expect(marquePassage('depot', instant)).toEqual({ jour: '2026-12-19', mois: '2026-12', depot: 1 })
    expect(marquePassage('retrait', instant)).toEqual({ jour: '2026-12-19', mois: '2026-12', depot: 0 })
  })
})

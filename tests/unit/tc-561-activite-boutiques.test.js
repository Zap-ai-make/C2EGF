/**
 * TC-561 — qui a travaillé ces dernières 24 h, et le bilan du réseau sur ces
 * boutiques-là seulement (docs/superpowers/specs/2026-12-22-boutiques-actives-et-credit-lisible-design.md §2).
 *
 * Décision de l'utilisateur (2026-12-22) : « une boutique inactive ne compte
 * pas, on ne prend aucune de ses données » — ni stock, ni espèces, ni crédit,
 * ni retraits non payés.
 */
import { describe, it, expect } from 'vitest'
import { ACTIVITE_MS, aTravaille, bilanDesActives, rienDepuis } from '../../src/utils/activiteBoutiques.js'

const HEURE = 3_600_000
const JOUR = 24 * HEURE
const MAINTENANT = Date.parse('2026-12-22T10:00:00.000Z')
const ilYa = (ms) => new Date(MAINTENANT - ms)
const caisse = (storeId, age, stock = 1000, liquidite = 500) => ({
  storeId, name: storeId.toUpperCase(), stock, liquidite, derniereActivite: age === null ? null : ilYa(age),
})

const CAISSES = [
  caisse('a', HEURE, 1000, 500),
  caisse('b', 3 * JOUR, 9_000_000, 9_000_000),
  caisse('c', 20 * HEURE, 2000, null),
  caisse('d', null, 7_000_000, 7_000_000),
]
const DEHORS = {
  parBoutique: [
    { storeId: 'a', depots: 70000, retraits: 20000 },
    { storeId: 'b', depots: 900000, retraits: 800000 },
  ],
  depots: 970000, retraits: 820000, illisibles: 0, horsReseau: 0,
}

describe('TC-561 — qui a travaillé', () => {
  it('[TC-561-01] actives et inactives', () => {
    expect(CAISSES.map((c) => aTravaille(c, MAINTENANT))).toEqual([true, false, true, false])
    expect(ACTIVITE_MS).toBe(JOUR)
  })

  it('[TC-561-02] exactement 24 h compte encore ; une milliseconde de plus, non', () => {
    expect(aTravaille(caisse('x', JOUR), MAINTENANT)).toBe(true)
    expect(aTravaille(caisse('x', JOUR + 1), MAINTENANT)).toBe(false)
  })

  it('[TC-561-03] sans date, ou une date illisible : inactive, sans lever', () => {
    expect(aTravaille({ storeId: 'x' }, MAINTENANT)).toBe(false)
    expect(aTravaille({ storeId: 'x', derniereActivite: new Date('n’importe quoi') }, MAINTENANT)).toBe(false)
    expect(aTravaille(null, MAINTENANT)).toBe(false)
  })
})

describe('TC-561 — le bilan des actives', () => {
  it('[TC-561-04] aucune donnée d’une boutique inactive, crédit compris', () => {
    expect(bilanDesActives(CAISSES, DEHORS, MAINTENANT)).toEqual({
      comptees: 2,
      total: 4,
      sommeStock: 3000,
      sommeLiquidite: 500,
      illisibles: 1,
      depots: 70000,
      retraits: 20000,
    })
    const sansDehors = bilanDesActives(CAISSES, null, MAINTENANT)
    expect(sansDehors.depots).toBeNull()
    expect(sansDehors.retraits).toBeNull()
    expect(bilanDesActives([], DEHORS, MAINTENANT)).toMatchObject({ comptees: 0, total: 0, sommeStock: 0, depots: 0 })
  })

  it('[TC-561-05] depuis quand une boutique n’a rien fait', () => {
    expect(rienDepuis(ilYa(25 * HEURE), MAINTENANT)).toBe('Rien depuis 1 jour')
    expect(rienDepuis(ilYa(3.5 * JOUR), MAINTENANT)).toBe('Rien depuis 3 jours')
    expect(rienDepuis(ilYa(2 * HEURE), MAINTENANT)).toBe('Rien depuis 1 jour')
    expect(rienDepuis(null, MAINTENANT)).toBe('Aucun mouvement')
    expect(rienDepuis(new Date('x'), MAINTENANT)).toBe('Aucun mouvement')
  })
})

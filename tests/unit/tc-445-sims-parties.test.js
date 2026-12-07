/**
 * TC-445 — Les SIM parties d'une fiche, et le partage d'une SIM entre deux
 * fiches (spec docs/superpowers/specs/2026-12-07-sim-partie-oxygen-design.md).
 *
 * Comportement protégé : une SIM retirée ou déplacée depuis le début de la
 * liaison est « partie », en chiffres seuls, la plus récente d'abord, sauf si
 * elle est revenue sur la fiche ; deux fiches partagent une SIM quand un code
 * ou un numéro est sur les deux.
 */

import { describe, it, expect } from 'vitest'
import { partageUneSim, simPartieDe, simsPartiesDe } from '../../functions/src/oxygen/simsOxygen.js'

const T = Date.UTC(2026, 11, 6, 10, 0)
const H = 3_600_000

const AWA = {
  nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '2345678', numeroAgent: '70998877', orange: '2345678',
  sims: [
    { id: 'principale', codeAgent: '2345678', numeroAgent: '70998877' },
    { id: 's3', codeAgent: '', numeroAgent: '76445566' },
  ],
  identifiantsAgent: ['2345678', '70998877', '76445566'],
}

const partie = (codeAgent, numeroAgent, heureMs, action = 'deplacer') => ({ action, avant: { codeAgent, numeroAgent }, heureMs })

describe('TC-445 — partageUneSim', () => {
  it('[TC-445-01] un code ou un numéro en commun, y compris une vieille fiche tout dans orange', () => {
    expect(partageUneSim(AWA, { nom: 'X', codeAgent: '7654321', numeroAgent: '76 44 55 66' })).toBe(true)
    expect(partageUneSim(AWA, { nom: 'X', orange: '2345678' })).toBe(true)
    expect(partageUneSim(AWA, { nom: 'X', codeAgent: '1111111' })).toBe(false)
    expect(partageUneSim(AWA, null)).toBe(false)
  })
})

describe('TC-445 — simsPartiesDe', () => {
  it('[TC-445-02] une SIM déplacée depuis la fiche est partie, en chiffres seuls ; simPartieDe la retrouve par son code', () => {
    const parties = simsPartiesDe([partie('4082 311', '', T)], AWA, T - H)
    expect(parties).toEqual([{ code: '4082311', partieLe: T }])
    expect(simPartieDe(parties, '4082311')).toEqual({ code: '4082311', partieLe: T })
    expect(simPartieDe(parties, '2345678')).toBeNull()
  })

  it('[TC-445-03] une SIM partie puis revenue sur la fiche n’est plus partie', () => {
    expect(simsPartiesDe([partie('', '76445566', T, 'retirer')], AWA, T - H)).toEqual([])
  })

  it('[TC-445-04] une SIM partie avant le début de la liaison n’est pas rendue', () => {
    expect(simsPartiesDe([partie('4082311', '', T - 2 * H)], AWA, T - H)).toEqual([])
  })

  it('[TC-445-05] la même SIM partie deux fois garde la plus récente ; la plus récente d’abord ; une fiche supprimée (null) aussi', () => {
    const parties = simsPartiesDe([
      partie('4082311', '', T),
      partie('5550001', '06123456', T + 2 * H, 'retirer'),
      partie('4082311', '', T + H),
    ], null, T - H)
    expect(parties).toEqual([
      { code: '5550001', numero: '06123456', partieLe: T + 2 * H },
      { code: '4082311', partieLe: T + H },
    ])
  })
})

// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ecrireMemoire, lireMemoire } from '../../src/utils/memoireTableauReseau.js'
import { getStorageKey } from '../../src/config/clientIsolation.js'

/**
 * TC-555 — les chiffres du tableau réseau gardés sur le téléphone, période par
 * période (docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « Les
 * requêtes, leur coût, leur mémoire »). Une période déjà lue ne se relit pas ;
 * le stockage peut manquer, l'écran ne doit pas tomber.
 */

const LUE = { ok: true, paiement: { nombre: 1, sommeMs: 600_000, moyenneMs: 600_000, badge: 'tresBon' }, banque: null }

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('TC-555 — la mémoire', () => {
  it('[TC-555-01] écrire puis lire une période ; une autre période n’a rien', () => {
    ecrireMemoire('2026-12-19', { luLe: 1_000, chiffres: { a: LUE } }, '2026-12-19')
    expect(lireMemoire('2026-12-19')).toEqual({ luLe: 1_000, chiffres: { a: LUE } })
    expect(lireMemoire('2026-12')).toBeNull()
  })

  it('[TC-555-02] un jour passé est purgé, les six mois les plus récents restent', () => {
    ecrireMemoire('2026-12-19', { luLe: 1, chiffres: { a: LUE } }, '2026-12-19')
    for (const mois of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
      ecrireMemoire(mois, { luLe: 1, chiffres: { a: LUE } }, '2026-12-19')
    }
    ecrireMemoire('2026-12', { luLe: 2, chiffres: { a: LUE } }, '2026-12-20')
    expect(lireMemoire('2026-12-19')).toBeNull()
    expect(lireMemoire('2026-06')).toBeNull()
    for (const mois of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) expect(lireMemoire(mois)).not.toBeNull()
  })

  it('[TC-555-03] un stockage qui lance : rien en mémoire, et aucune exception', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqué') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('plein') })
    expect(lireMemoire('2026-12')).toBeNull()
    expect(() => ecrireMemoire('2026-12', { luLe: 1, chiffres: { a: LUE } }, '2026-12-19')).not.toThrow()
  })

  it('[TC-555-05] (relecture M-4) une mémoire abîmée ne fait pas tomber l’écran', () => {
    const CLE = getStorageKey('tableau_reseau_v1')
    // Une heure illisible : rien en mémoire.
    localStorage.setItem(CLE, JSON.stringify({ '2026-12': { luLe: 'hier', chiffres: { a: LUE } } }))
    expect(lireMemoire('2026-12')).toBeNull()
    // Une boutique sans forme : écartée, les autres restent.
    localStorage.setItem(CLE, JSON.stringify({ '2026-12': { luLe: 5, chiffres: { a: LUE, b: { ok: true }, c: 'x' } } }))
    expect(lireMemoire('2026-12')).toEqual({ luLe: 5, chiffres: { a: LUE } })
    // Du texte qui n'est pas du JSON : rien.
    localStorage.setItem(CLE, '{pas du json')
    expect(lireMemoire('2026-12')).toBeNull()
  })

  it('[TC-555-04] une boutique illisible n’est pas gardée', () => {
    ecrireMemoire('2026-12', { luLe: 1, chiffres: { a: LUE, b: { ok: false } } }, '2026-12-19')
    expect(lireMemoire('2026-12').chiffres).toEqual({ a: LUE })
  })
})

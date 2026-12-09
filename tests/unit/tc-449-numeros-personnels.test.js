/**
 * TC-449 — Retours de l'essai en production du 2026-12-09 (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 *
 * Comportement protégé : les numéros personnels ne se répètent pas d'une fiche
 * à l'autre, comparés sur leurs 8 derniers chiffres ; le message de doublon
 * dit « code agent » ou « numéro agent » selon ce qui est pris.
 */

import { describe, it, expect } from 'vitest'
import {
  cleNumeroPersonnel, messageFicheExistante, messageNumeroPersonnelPris, porteurNumeroPersonnel,
} from '../../src/utils/agentFields.js'

const AWA = { id: 'f1', nom: 'OUEDRAOGO', prenom: 'Awa', numeroPersonnel: '70 12 34 56', autresNumerosPersonnels: ['+226 76 44 55 66'], registeredStoreId: 'store-a' }
const ALI = { id: 'f2', nom: 'KONÉ', prenom: 'Ali', numeroPersonnel: '', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

describe('TC-449 — numéros personnels', () => {
  it('[TC-449-01] la clé : les 8 derniers chiffres, vide sous 8 chiffres', () => {
    expect(cleNumeroPersonnel('70 12 34 56')).toBe('70123456')
    expect(cleNumeroPersonnel('+226 70-12-34-56')).toBe('70123456')
    expect(cleNumeroPersonnel('00226 (70) 12 34 56')).toBe('70123456')
    expect(cleNumeroPersonnel('1234')).toBe('')
    expect(cleNumeroPersonnel(null)).toBe('')
  })

  it('[TC-449-02] le porteur : le premier numéro comme les autres, écrits autrement', () => {
    expect(porteurNumeroPersonnel([ALI, AWA], '70123456')).toBe(AWA)
    expect(porteurNumeroPersonnel([ALI, AWA], '76 44 55 66')).toBe(AWA)
    expect(porteurNumeroPersonnel([ALI, AWA], '61000000')).toBeNull()
    expect(porteurNumeroPersonnel([ALI, AWA], '')).toBeNull()
  })

  it('[TC-449-03] la fiche ouverte est exclue : ses propres numéros ne sont pas un doublon « ailleurs »', () => {
    expect(porteurNumeroPersonnel([ALI, AWA], '70123456', 'f1')).toBeNull()
  })

  it('[TC-449-05] une case qui porte deux numéros « A / B » : chacun compte, des deux côtés (relecture du plan 8, M-5)', () => {
    const DEUX = { id: 'f3', nom: 'SANOU', prenom: 'Issa', numeroPersonnel: '61 00 00 04 / 61000005' }
    expect(porteurNumeroPersonnel([DEUX], '61000004')).toBe(DEUX)
    expect(porteurNumeroPersonnel([DEUX], '61000005')).toBe(DEUX)
    expect(porteurNumeroPersonnel([AWA], '61000009 / 70123456')).toBe(AWA)
  })

  it('[TC-449-04] les messages : « Ce code agent », « Ce numéro agent », « Ce numéro personnel »', () => {
    expect(messageFicheExistante(AWA, 'store-a', 'code agent')).toBe(
      'Ce code agent est déjà celui de « OUEDRAOGO Awa », dans cette boutique. Ouvrir sa fiche plutôt que d\'en créer une seconde.',
    )
    expect(messageFicheExistante(ALI, 'store-a', 'numéro agent')).toMatch(/^Ce numéro agent est déjà celui de « KONÉ Ali », enregistré par C2EGF SIEGE\./)
    expect(messageNumeroPersonnelPris(AWA)).toBe('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
  })
})

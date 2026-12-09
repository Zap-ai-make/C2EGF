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
  cleNumeroIdentite, cleNumeroPersonnel, messageFicheExistante, messageNumeroIdentitePris, messageNumeroPersonnelPris,
  porteurNumeroIdentite, porteurNumeroPersonnel,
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

  it('[TC-449-06] un numéro personnel d’un seul chiffre répété n’est pas un numéro (plan 9, valeurs de remplissage)', () => {
    expect(cleNumeroPersonnel('00000000')).toBe('')
    expect(porteurNumeroPersonnel([{ id: 'f9', nom: 'X', prenom: 'Y', numeroPersonnel: '00 00 00 00' }], '00000000')).toBeNull()
  })
})

describe('TC-449 — numéros d’identité (plan 9)', () => {
  const ISSA = { id: 'f4', nom: 'SANOU', prenom: 'Issa', numeroIdentite: 'b 1234-5678' }

  it('[TC-449-07] la clé : majuscules, lettres et chiffres seuls ; les valeurs de remplissage ne comptent pas', () => {
    expect(cleNumeroIdentite('b 1234-5678')).toBe('B12345678')
    expect(cleNumeroIdentite('B12345678')).toBe('B12345678')
    for (const rien of ['', '0', 'N/A', '1234', '00000000', 'xxxxxx', 'Néant', 'NEANT', 'aucun', 'AUCUNE', 'Inconnu', 'none']) {
      expect(cleNumeroIdentite(rien)).toBe('')
    }
  })

  it('[TC-449-09] une valeur portée par trois fiches ou plus est du remplissage, pas une personne (relecture du plan 9, M-7)', () => {
    const fiche = (id, valeurs) => ({ id, nom: 'X', prenom: id, ...valeurs })
    const trois = [fiche('a', { numeroIdentite: 'PAS DE CNIB' }), fiche('b', { numeroIdentite: 'pas de cnib' }), fiche('c', { numeroIdentite: 'PASDECNIB' })]
    expect(porteurNumeroIdentite(trois, 'Pas de CNIB')).toBeNull()
    expect(porteurNumeroIdentite(trois.slice(0, 2), 'Pas de CNIB')).toBe(trois[0])
    const telephones = [fiche('a', { numeroPersonnel: '61000007' }), fiche('b', { numeroPersonnel: '61000007' }), fiche('c', { numeroPersonnel: '61 00 00 07' })]
    expect(porteurNumeroPersonnel(telephones, '61000007')).toBeNull()
    expect(porteurNumeroPersonnel(telephones.slice(1), '61000007')).toBe(telephones[1])
  })

  it('[TC-449-08] le porteur et son message ; la fiche ouverte exclue', () => {
    expect(porteurNumeroIdentite([AWA, ISSA], 'B12345678')).toBe(ISSA)
    expect(porteurNumeroIdentite([AWA, ISSA], 'B12345678', 'f4')).toBeNull()
    expect(porteurNumeroIdentite([AWA, ISSA], 'NEANT')).toBeNull()
    expect(messageNumeroIdentitePris(ISSA)).toBe('Ce numéro d’identité est déjà celui de « SANOU Issa ».')
  })
})

describe('TC-449 — messages', () => {
  it('[TC-449-04] les messages : « Ce code agent », « Ce numéro agent », « Ce numéro personnel »', () => {
    expect(messageFicheExistante(AWA, 'store-a', 'code agent')).toBe(
      'Ce code agent est déjà celui de « OUEDRAOGO Awa », dans cette boutique. Ouvrir sa fiche plutôt que d\'en créer une seconde.',
    )
    expect(messageFicheExistante(ALI, 'store-a', 'numéro agent')).toMatch(/^Ce numéro agent est déjà celui de « KONÉ Ali », enregistré par C2EGF SIEGE\./)
    expect(messageNumeroPersonnelPris(AWA)).toBe('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
  })
})

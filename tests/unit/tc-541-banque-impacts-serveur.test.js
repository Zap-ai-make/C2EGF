import { describe, expect, it } from 'vitest'
import { resolveProfile } from '../../config/clients/index.js'
import { generateStoreProfileFile } from '../../scripts/lib/generateStoreProfile.mjs'
import {
  TYPE_BANQUE,
  OPERATIONS_BANQUE,
  MESSAGE_GESTE_BANQUE,
  PAS_UNE_BANQUE,
  estBanque,
  impactSaisieBanque,
  impactEncaissementBanque,
  impactValidationBanque,
  impactModificationBanque,
  impactAnnulationBanque,
} from '../../functions/src/storeTransactions/banque.js'

/**
 * TC-541 — l'arithmétique d'une opération en banque, côté serveur
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « Les règles
 * d'impact »).
 *
 * Le sens inverse des agents : un dépôt en banque fait sortir des espèces et
 * rentrer du stock, un retrait l'inverse. En deux temps, la réserve qui part
 * bouge à la saisie, celle qui arrive à l'encaissement. Le + d'abord.
 */

const B = { Orange: { stock: 300_000, liquidite: 1_250_000 } }
const soldes = (stock, liquidite) => ({ Orange: { stock, liquidite } })

describe('TC-541 — constantes', () => {
  it('[TC-541-07] le type, les opérations, les messages', () => {
    expect(TYPE_BANQUE).toBe('Banque')
    expect(OPERATIONS_BANQUE).toEqual(['depot', 'retrait'])
    expect(MESSAGE_GESTE_BANQUE).toBe('Une ligne de banque se traite par ses propres boutons.')
    expect(PAS_UNE_BANQUE).toBe('Cette ligne n’est pas une opération en banque.')
    expect(estBanque({ type: 'Banque' })).toBe(true)
    expect(estBanque({ type: 'Dépôt' })).toBe(false)
    expect(estBanque(null)).toBe(false)
  })
})

describe('TC-541 — les jambes', () => {
  it('[TC-541-01] la saisie : le dépôt sort de l’espèce, le retrait du stock', () => {
    expect(impactSaisieBanque(B, 'Orange', { operation: 'depot', montant: 500_000 }).Orange).toEqual({ stock: 300_000, liquidite: 750_000 })
    expect(impactSaisieBanque(B, 'Orange', { operation: 'retrait', montant: 200_000 }).Orange).toEqual({ stock: 100_000, liquidite: 1_250_000 })
  })

  it('[TC-541-02] l’encaissement : le dépôt rentre au stock, le retrait à l’espèce', () => {
    expect(impactEncaissementBanque(B, 'Orange', { operation: 'depot' }, 200_000).Orange).toEqual({ stock: 500_000, liquidite: 1_250_000 })
    expect(impactEncaissementBanque(B, 'Orange', { operation: 'retrait' }, 200_000).Orange).toEqual({ stock: 300_000, liquidite: 1_450_000 })
  })

  it('[TC-541-03] « Valider » : les deux jambes d’un coup', () => {
    expect(impactValidationBanque(B, 'Orange', { operation: 'depot', montant: 500_000 }).Orange).toEqual({ stock: 800_000, liquidite: 750_000 })
    expect(impactValidationBanque(B, 'Orange', { operation: 'retrait', montant: 200_000 }).Orange).toEqual({ stock: 100_000, liquidite: 1_450_000 })
  })

  it('[TC-541-04] la réserve qui part doit contenir le montant', () => {
    expect(() => impactSaisieBanque(B, 'Orange', { operation: 'depot', montant: 2_000_000 })).toThrow(/insuffisant/i)
    expect(() => impactSaisieBanque(B, 'Orange', { operation: 'retrait', montant: 400_000 })).toThrow(/insuffisant/i)
    expect(() => impactValidationBanque(B, 'Orange', { operation: 'depot', montant: 2_000_000 })).toThrow(/insuffisant/i)
    expect(() => impactValidationBanque(B, 'Orange', { operation: 'retrait', montant: 400_000 })).toThrow(/insuffisant/i)
  })

  it('[TC-541-05] l’annulation défait toutes les jambes, encaissement compris', () => {
    const depot = { operation: 'depot', montant: 500_000, montantTraite: 200_000 }
    const apresDepot = impactEncaissementBanque(impactSaisieBanque(B, 'Orange', depot), 'Orange', depot, 200_000)
    expect(impactAnnulationBanque(apresDepot, 'Orange', depot).Orange).toEqual(B.Orange)

    const retrait = { operation: 'retrait', montant: 200_000, montantTraite: 50_000 }
    const apresRetrait = impactEncaissementBanque(impactSaisieBanque(B, 'Orange', retrait), 'Orange', retrait, 50_000)
    expect(impactAnnulationBanque(apresRetrait, 'Orange', retrait).Orange).toEqual(B.Orange)

    // Rien encaissé : seule la saisie revient.
    const saisi = impactSaisieBanque(B, 'Orange', { operation: 'depot', montant: 500_000 })
    expect(impactAnnulationBanque(saisi, 'Orange', { operation: 'depot', montant: 500_000, montantTraite: 0 }).Orange).toEqual(B.Orange)
    // Validée d'un coup : tout est encaissé.
    const valide = impactValidationBanque(B, 'Orange', { operation: 'retrait', montant: 200_000 })
    expect(impactAnnulationBanque(valide, 'Orange', { operation: 'retrait', montant: 200_000, montantTraite: 200_000 }).Orange).toEqual(B.Orange)
  })

  it('[TC-541-05b] annuler un dépôt encaissé quand le stock a été dépensé depuis : refus', () => {
    const depot = { operation: 'depot', montant: 500_000, montantTraite: 500_000 }
    expect(() => impactAnnulationBanque(soldes(100_000, 750_000), 'Orange', depot)).toThrow(/insuffisant/i)
  })

  it('[TC-541-06] la modification défait l’ancienne saisie et pose la nouvelle', () => {
    const avant = { operation: 'depot', montant: 500_000 }
    const apres = { operation: 'depot', montant: 300_000 }
    expect(impactModificationBanque(soldes(300_000, 750_000), 'Orange', avant, apres).Orange).toEqual({ stock: 300_000, liquidite: 950_000 })
    // Le + d'abord : monter le montant au-delà de ce qui reste refuse sur le net seulement.
    expect(impactModificationBanque(soldes(300_000, 750_000), 'Orange', avant, { operation: 'depot', montant: 1_250_000 }).Orange)
      .toEqual({ stock: 300_000, liquidite: 0 })
  })
})

describe('TC-541 — le drapeau de profil', () => {
  it('[TC-541-08] C2EGF allumé, pilote éteint, valeur non booléenne refusée', () => {
    expect(generateStoreProfileFile(resolveProfile('c2egf_burkina'))).toContain('export const BANK_OPERATIONS_ENABLED = true')
    expect(generateStoreProfileFile(resolveProfile('_pilot'))).toContain('export const BANK_OPERATIONS_ENABLED = false')
    const profil = resolveProfile('c2egf_burkina')
    expect(() => generateStoreProfileFile({ ...profil, bankOperations: { enabled: 'oui' } }))
      .toThrow('Profil invalide : bankOperations.enabled doit être un booléen.')
  })
})

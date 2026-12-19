import { describe, expect, it } from 'vitest'
import {
  TYPE_BANQUE,
  OPERATIONS_BANQUE,
  BANQUE_ACTIVE,
  estBanque,
  libelleBanque,
  evaluerBanque,
  preparerBanque,
  montantEncaissementPropose,
  verifierEncaissementBanque,
  consequenceAnnulationBanque,
  resumeBanque,
  effetBanqueSurLesSoldes,
} from '../../src/utils/banque.js'

/**
 * TC-545 — l'opération en banque, côté navigateur
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md).
 *
 * Ce que l'onglet permet, ce qui part au serveur, et les soldes provisoires de
 * la file : les mêmes jambes que le serveur (TC-541), dans le même ordre.
 */

const B = { Orange: { stock: 300_000, liquidite: 1_250_000 } }

describe('TC-545 — constantes', () => {
  it('[TC-545-00] le type, les natures, le drapeau de C2EGF', () => {
    expect(TYPE_BANQUE).toBe('Banque')
    expect(OPERATIONS_BANQUE).toEqual(['depot', 'retrait'])
    expect(BANQUE_ACTIVE).toBe(true)
    expect(estBanque({ type: 'Banque' })).toBe(true)
    expect(estBanque({ type: 'Dépôt' })).toBe(false)
  })
})

describe('TC-545 — l’onglet', () => {
  it('[TC-545-01] ce que l’onglet permet, et la première raison de son refus', () => {
    const remplir = 'Veuillez remplir tous les champs requis'
    expect(evaluerBanque({ operation: '', montant: '500000', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: false, raison: remplir })
    expect(evaluerBanque({ operation: 'depot', montant: '', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: false, raison: remplir })
    expect(evaluerBanque({ operation: 'depot', montant: '2000000', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: false, raison: 'Espèce insuffisante.' })
    expect(evaluerBanque({ operation: 'retrait', montant: '400000', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: false, raison: 'Stock insuffisant.' })
    expect(evaluerBanque({ operation: 'depot', montant: '500000', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: true, raison: '' })
    expect(evaluerBanque({ operation: 'depot', montant: '12,5', stock: 300_000, liquidite: 1_250_000 }).ok).toBe(false)
  })

  it('[TC-545-02] ce qui part au serveur : la nature et le montant, rien d’un agent', () => {
    const r = preparerBanque({ operation: 'depot', montant: '500000', stock: 300_000, liquidite: 1_250_000 })
    expect(r.ok).toBe(true)
    expect(r.transaction).toEqual({ operation: 'depot', montant: 500000 })
    expect(r.details).toEqual({ clientName: 'Banque', type: 'Dépôt', amount: (500000).toLocaleString('fr-FR') })
    expect(preparerBanque({ operation: 'retrait', montant: '400000', stock: 300_000, liquidite: 1_250_000 })).toEqual({ ok: false, raison: 'Stock insuffisant.' })
  })
})

describe('TC-545 — la ligne en attente', () => {
  it('[TC-545-03] libellé, montant proposé, plafond du reste', () => {
    expect(libelleBanque({ operation: 'depot' })).toBe('Dépôt')
    expect(libelleBanque({ operation: 'retrait' })).toBe('Retrait')
    const ligne = { type: 'Banque', operation: 'depot', montant: 500000, montantTraite: 200000, resteATraiter: 300000 }
    expect(montantEncaissementPropose(ligne)).toBe('300000')
    expect(montantEncaissementPropose({ ...ligne, resteATraiter: 0 })).toBe('')
    expect(verifierEncaissementBanque({ ligne, montant: '300000' })).toEqual({ ok: true, valeur: 300000 })
    expect(verifierEncaissementBanque({ ligne, montant: '400000' })).toMatchObject({ ok: false, motif: 'reste' })
    expect(verifierEncaissementBanque({ ligne, montant: 'x' })).toMatchObject({ ok: false, motif: 'montant' })
  })

  it('[TC-545-05] ce qu’une annulation fera, dit avant de confirmer', () => {
    const phrase = consequenceAnnulationBanque({ operation: 'depot', montant: 500000, montantTraite: 200000 })
    expect(phrase).toContain(`${(500000).toLocaleString('fr-FR')} FCFA`)
    expect(phrase).toContain(`${(200000).toLocaleString('fr-FR')} FCFA`)
    expect(consequenceAnnulationBanque({ operation: 'retrait', montant: 200000, montantTraite: 0 })).toContain(`${(200000).toLocaleString('fr-FR')} FCFA`)
    expect(resumeBanque({ type: 'Banque', operation: 'retrait', montant: 200000, montantTraite: '50000', id: 'x' }))
      .toEqual({ operation: 'retrait', montant: 200000, montantTraite: 50000 })
  })
})

describe('TC-545 — les soldes provisoires', () => {
  it('[TC-545-04] les mêmes jambes que le serveur', () => {
    const effet = (commande, avant = null) => effetBanqueSurLesSoldes(B, 'Orange', commande, avant)?.Orange
    // D1, R1 : validées d'un coup.
    expect(effet({ action: 'addBankOperation', transaction: { operation: 'depot', montant: 500_000 }, statut: 'Validée' })).toEqual({ stock: 800_000, liquidite: 750_000 })
    expect(effet({ action: 'addBankOperation', transaction: { operation: 'retrait', montant: 200_000 }, statut: 'Validée' })).toEqual({ stock: 100_000, liquidite: 1_450_000 })
    // D2, R2 : la saisie, puis l'encaissement.
    expect(effet({ action: 'addBankOperation', transaction: { operation: 'depot', montant: 500_000 }, statut: 'Non Terminées' })).toEqual({ stock: 300_000, liquidite: 750_000 })
    expect(effet({ action: 'settleBankOperation', draftId: 'd', amount: 200_000 }, { operation: 'depot', montant: 500_000, montantTraite: 0 })).toEqual({ stock: 500_000, liquidite: 1_250_000 })
    expect(effet({ action: 'settleBankOperation', draftId: 'd', amount: 200_000 }, { operation: 'retrait', montant: 200_000, montantTraite: 0 })).toEqual({ stock: 300_000, liquidite: 1_450_000 })
    // Modification : l'ancienne saisie revient, la nouvelle part.
    expect(effet({ action: 'updateBankOperation', draftId: 'd', updates: { montant: 300_000 } }, { operation: 'depot', montant: 500_000, montantTraite: 0 }))
      .toEqual({ stock: 300_000, liquidite: 1_450_000 })
    // A1 : annuler défait tout.
    expect(effet({ action: 'trashBankOperation', draftId: 'd' }, { operation: 'depot', montant: 500_000, montantTraite: 200_000 })).toEqual({ stock: 100_000, liquidite: 1_750_000 })
    // Sans la ligne, ou une commande inconnue : on ne sait pas.
    expect(effet({ action: 'settleBankOperation', draftId: 'd', amount: 1 })).toBeUndefined()
    expect(effet({ action: 'autre' })).toBeUndefined()
  })
})

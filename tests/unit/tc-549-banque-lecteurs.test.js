// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'

let completedTransactions = []
vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => ({ completedTransactions, chargerPeriode: vi.fn(), revenirAuJour: vi.fn() }),
}))

import { badgeCaisse, natureEnAttente, sommesEnAttente, totalCaisse } from '../../src/utils/caisse.js'
import { TYPES_HORS_CA } from '../../src/constants/chiffreAffaires.js'
import { calculerJournee } from '../../src/utils/journeeBoutique.js'
import { compteCommeVisite } from '../../src/utils/reseauStats.js'
import { agregerArgentDehors } from '../../src/utils/argentDehors.js'
import { lireLaCaisse } from '../../src/lib/ia/caisse.js'
import { useHistoriqueFilters } from '../../src/hooks/useHistoriqueFilters.js'
import { createExportData } from '../../src/utils/helpers.js'
import { parseHistoryImportRows } from '../../src/utils/excelUtils.js'

/**
 * TC-549 — la caisse compte le reste d'une opération en banque, les autres
 * lecteurs l'ignorent (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md,
 * « Les lecteurs à adapter », « Le total de la caisse »).
 */

const D = {
  id: 'D', storeId: 'store-a', type: 'Banque', operation: 'depot', reseau: 'Orange', montant: 500_000,
  montantTraite: 200_000, resteATraiter: 300_000, statut: 'Non Terminées', date: '19/12/2026 09:58',
}

describe('TC-549 — la caisse', () => {
  it('[TC-549-01] le reste d’une opération en banque se compte à part, ni dépôt ni retrait d’agent', () => {
    const somme = sommesEnAttente([D, { ...D, id: 'R', operation: 'retrait', montant: 100_000, montantTraite: 0, resteATraiter: 100_000 }])
    expect(somme).toMatchObject({ banqueARecevoir: 400_000, nbBanqueARecevoir: 2, depots: 0, retraits: 0, nbDepots: 0, nbRetraits: 0 })
    expect(natureEnAttente(D)).toBe('banque')
  })

  it('[TC-549-02] le total de la caisse ne bouge ni à la saisie ni à l’encaissement', () => {
    const T = (stock, liquidite, lignes) => totalCaisse({ stock, liquidite, ...sommesEnAttente(lignes) })
    const avant = T(300_000, 1_250_000, [])
    const saisi = { ...D, montantTraite: 0, resteATraiter: 500_000 }
    expect(T(300_000, 750_000, [saisi])).toBe(avant)
    expect(T(500_000, 750_000, [D])).toBe(avant)
    expect(T(800_000, 750_000, [])).toBe(avant)
    // L'assistant lit le même total.
    expect(lireLaCaisse({ soldes: { Orange: { stock: 500_000, liquidite: 750_000 } }, enAttente: [D] }).total_caisse).toBe(avant)
  })

  it('[TC-549-03] ni Crédit ni Créance sur une ligne de banque', () => {
    expect(badgeCaisse(D)).toBeNull()
  })
})

describe('TC-549 — les lecteurs qui l’ignorent', () => {
  it('[TC-549-04] hors du chiffre d’affaires et de la journée de la boutique', () => {
    expect(TYPES_HORS_CA).toContain('Banque')
    const validee = { ...D, id: 'V', statut: 'Validée', montantTraite: 500_000, resteATraiter: 0, createdAt: new Date('2026-12-19T09:58:00Z') }
    const journee = calculerJournee({ nonTerminees: [], historique: [validee], jour: '2026-12-19' })
    expect(journee).toMatchObject({ ca: 0, agentsServis: 0 })
    expect(journee.depots.nombre).toBe(0)
    expect(journee.autres.nombre).toBe(0)
  })

  it('[TC-549-05] ni visite d’agent, ni argent dehors', () => {
    expect(compteCommeVisite(D)).toBe(false)
    const dehors = agregerArgentDehors([D], [{ storeId: 'store-a', name: 'FADA' }])
    expect(dehors).toMatchObject({ illisibles: 0, horsReseau: 0 })
    expect(dehors.parBoutique?.[0]?.dehors ?? dehors.boutiques?.[0]?.dehors ?? 0).toBe(0)
  })

  it('[TC-549-06] dans l’historique, la ligne de banque reste dans l’onglet des transactions', () => {
    const validee = { ...D, id: 'V', statut: 'Validée', montantTraite: 500_000, resteATraiter: 0 }
    completedTransactions = [validee, { ...validee, id: 'S', statut: 'Supprimée', deletedAt: new Date('2026-12-19T11:00:00Z') }]
    const { result } = renderHook(() => useHistoriqueFilters())
    expect(result.current.filteredTransactions.map((t) => t.id)).toEqual(['V'])
    expect(result.current.filteredTransferts ?? []).toEqual([])
  })

  it('[TC-549-07] réimporter un export : la ligne de banque refuse le fichier, au lieu de devenir un geste d’agent', () => {
    const ligne = createExportData([{ ...D, statut: 'Validée' }])[0]
    expect(ligne).toMatchObject({ Client: 'Banque', Type: 'Dépôt', Code: '' })
    expect(() => parseHistoryImportRows([
      { Client: 'Awa', Type: 'Dépôt', Code: '45441020', 'Montant (FCFA)': '1000' },
      ligne,
    ], 42)).toThrow('Ligne 3 : une opération en banque ne s’importe pas.')
    // Un agent qui porte un code reste importable, même nommé « Banque ».
    expect(parseHistoryImportRows([{ Client: 'Banque', Type: 'Dépôt', Code: '45441020', 'Montant (FCFA)': '1000' }], 42))
      .toMatchObject([{ client: 'Banque', type: 'Dépôt', code: '45441020' }])
  })
})

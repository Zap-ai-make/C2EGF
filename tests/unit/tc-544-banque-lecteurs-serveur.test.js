import { describe, expect, it } from 'vitest'
import { aggregateOutstandingDrafts } from '../../functions/src/dealerMetrics/listOutstandingDrafts.js'
import { ligneDeDocument } from '../../functions/src/clients/historiqueClient.js'
import { mesureDeLigne } from '../../functions/src/clients/statsClient.js'

/**
 * TC-544 — les lecteurs serveur ignorent les opérations en banque
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « Les lecteurs
 * à adapter »). Une ligne de banque n'est ni un dépôt ni un retrait d'agent :
 * elle ne compte pas dans l'argent dehors du dealer, n'est la dette de personne
 * dans un historique, et n'a pas de durée de remboursement. Le cas Oxygen est
 * TC-377-BQ.
 */

const doc = (id, data) => ({ id, data: () => data })
const BANQUE = {
  storeId: 'store-a', type: 'Banque', operation: 'depot', montant: 500_000,
  montantTraite: 0, resteATraiter: 500_000, statut: 'Non Terminées', reseau: 'Orange',
}

describe('TC-544 — lecteurs serveur', () => {
  it('[TC-544-01] l’agrégat du dealer ignore la banque, sans la compter parmi les illisibles', () => {
    const resultat = aggregateOutstandingDrafts({
      stores: [doc('store-a', { name: 'FADA' })],
      drafts: [{ storeId: 'store-a', type: 'Dépôt', montant: 100_000 }, BANQUE, { ...BANQUE, operation: 'retrait' }],
    })
    expect(resultat).toMatchObject({ depots: 100_000, retraits: 0, dehors: 100_000, illisibles: 0, horsReseau: 0 })
  })

  it('[TC-544-02] dans un historique, une opération en banque n’a pas de reste dû', () => {
    const ligne = ligneDeDocument({
      id: 'b1', chemin: 'clients/store-a/drafts/b1', donnees: BANQUE, source: 'draft', nomsDeBoutique: new Map(),
    })
    expect(ligne.reste).toBe(0)
  })

  it('[TC-544-04] pas de durée de remboursement pour une opération en banque', () => {
    const validee = { ...BANQUE, statut: 'Validée', montantTraite: 500_000, resteATraiter: 0, clientId: 'agent-1', createdAt: new Date('2026-12-18T10:00:00Z') }
    expect(mesureDeLigne(validee, new Date('2026-12-18T11:00:00Z'))).toBeNull()
  })
})

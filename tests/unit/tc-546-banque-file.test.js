import { describe, it, expect, vi, beforeEach } from 'vitest'

const { runStoreTransactionCommand } = vi.hoisted(() => ({ runStoreTransactionCommand: vi.fn() }))
vi.mock('../../src/services/storeTransactionCommandService.js', () => ({ runStoreTransactionCommand }))
vi.mock('../../src/services/settlementService.js', () => ({ addTransactionPayment: vi.fn(), addTransactionRefund: vi.fn() }))
vi.mock('../../src/services/firestore.js', () => ({ firestoreService: {} }))

import { EN_ATTENTE, BANQUE } from '../../src/services/fileEnvoi.js'
import { executerEnvoi } from '../../src/services/envois.js'
import { appliquerFile, soldesProvisoires } from '../../src/utils/envoisEnAttente.js'
import { resumeBanque } from '../../src/utils/banque.js'
import { decrireOperation } from '../../src/components/EnvoisListe.jsx'

/**
 * TC-546 — l'opération en banque passe par la file d'envoi
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « Le hors
 * connexion »). Écrite d'abord sur l'appareil, elle s'affiche et compte dans
 * les soldes provisoires avant que le serveur l'ait reçue.
 */

const CREE_LE = Date.UTC(2026, 11, 19, 9, 0)
const op = (id, commande, autres = {}) => ({
  id, type: BANQUE, charge: { commande, reseau: 'Orange', ...autres.charge }, etat: EN_ATTENTE, creeLe: CREE_LE, tentatives: 0, erreur: null, ...autres.op,
})
const saisie = (id, operation = 'depot', montant = 500_000, statut = 'Non Terminées') =>
  op(id, { action: 'addBankOperation', transaction: { operation, montant }, statut })
const SOLDES = { Orange: { stock: 300_000, liquidite: 1_250_000 } }
const soldes = operations => soldesProvisoires(SOLDES, operations).soldes.Orange

beforeEach(() => runStoreTransactionCommand.mockReset())

describe('TC-546 — la saisie et l’encaissement', () => {
  it('[TC-546-01] saisie laissée en non terminée : une ligne en attente, l’espèce part', () => {
    const { nonTerminees } = appliquerFile([], [], [saisie('op-1')])
    expect(nonTerminees).toHaveLength(1)
    expect(nonTerminees[0]).toMatchObject({
      id: 'op-1', type: 'Banque', operation: 'depot', montant: 500_000, statut: 'Non Terminées',
      montantTraite: 0, resteATraiter: 500_000, tranches: [], reseau: 'Orange',
    })
    expect(nonTerminees[0].envoi).toBeTruthy()
    expect(nonTerminees[0]).not.toHaveProperty('clientId')
    expect(soldes([saisie('op-1')])).toEqual({ stock: 300_000, liquidite: 750_000 })
  })

  it('[TC-546-02] saisie validée d’un coup : droit dans l’historique, les deux jambes', () => {
    const { nonTerminees, historique } = appliquerFile([], [], [saisie('op-1', 'retrait', 200_000, 'Validée')])
    expect(nonTerminees).toHaveLength(0)
    expect(historique.find((l) => l.id === 'op-1')).toMatchObject({ type: 'Banque', operation: 'retrait', statut: 'Validée', montantTraite: 200_000, resteATraiter: 0 })
    expect(soldes([saisie('op-1', 'retrait', 200_000, 'Validée')])).toEqual({ stock: 100_000, liquidite: 1_450_000 })
  })

  it('[TC-546-03] la tranche qui solde fait passer la ligne à l’historique, sous le même id', () => {
    const ajout = saisie('op-1')
    const projetee = appliquerFile([], [], [ajout]).nonTerminees[0]
    const t1 = op('t-1', { action: 'settleBankOperation', draftId: 'op-1', amount: 200_000 }, { charge: { avant: resumeBanque(projetee) } })
    const t2 = op('t-2', { action: 'settleBankOperation', draftId: 'op-1', amount: 300_000 }, { charge: { avant: resumeBanque(projetee) } })
    const partielle = appliquerFile([], [], [ajout, t1]).nonTerminees[0]
    expect(partielle).toMatchObject({ montantTraite: 200_000, resteATraiter: 300_000 })
    const { nonTerminees, historique } = appliquerFile([], [], [ajout, t1, t2])
    expect(nonTerminees).toHaveLength(0)
    expect(historique.find((l) => l.id === 'op-1')).toMatchObject({ statut: 'Validée', montantTraite: 500_000, resteATraiter: 0 })
    expect(soldes([ajout, t1, t2])).toEqual({ stock: 800_000, liquidite: 750_000 })
  })

  it('[TC-546-04] la modification : le reste suit le nouveau montant, la nature ne change pas', () => {
    const serveur = { id: 'bq-1', type: 'Banque', operation: 'depot', montant: 500_000, montantTraite: 0, resteATraiter: 500_000, tranches: [], reseau: 'Orange', statut: 'Non Terminées' }
    const m = op('m-1', { action: 'updateBankOperation', draftId: 'bq-1', updates: { montant: 300_000, operation: 'retrait' } }, { charge: { avant: resumeBanque(serveur) } })
    expect(appliquerFile([serveur], [], [m]).nonTerminees[0]).toMatchObject({ montant: 300_000, resteATraiter: 300_000, operation: 'depot' })
    expect(soldes([m])).toEqual({ stock: 300_000, liquidite: 1_450_000 })
  })

  it('[TC-546-05] saisie puis annulation, toutes deux hors ligne : rien en attente, soldes de départ', () => {
    const ajout = saisie('op-1')
    const projetee = appliquerFile([], [], [ajout]).nonTerminees[0]
    const annule = op('banque-annulation-op-1', { action: 'trashBankOperation', draftId: 'op-1' }, { charge: { avant: resumeBanque(projetee) } })
    const { nonTerminees, historique } = appliquerFile([], [], [ajout, annule])
    expect(nonTerminees).toHaveLength(0)
    expect(historique.find((l) => l.id === 'banque-annulation-op-1')).toMatchObject({ type: 'Banque', statut: 'Supprimée', origin: 'draft' })
    expect(soldes([ajout, annule])).toEqual({ stock: 300_000, liquidite: 1_250_000 })
  })
})

describe('TC-546 — l’envoi et la liste', () => {
  it('[TC-546-06] la commande part telle quelle, avec son identifiant et son âge', async () => {
    runStoreTransactionCommand.mockResolvedValue({ id: 'op-1' })
    await executerEnvoi(saisie('op-1', 'depot', 500_000, 'Validée'), CREE_LE + 4000)
    expect(runStoreTransactionCommand).toHaveBeenCalledWith({
      action: 'addBankOperation', transaction: { operation: 'depot', montant: 500_000 }, statut: 'Validée', commandeId: 'op-1', ageMs: 4000,
    })
  })

  it('[TC-546-07] dit ce qui attend, dans les mots de la caissière', () => {
    const avant = { operation: 'retrait', montant: 200_000, montantTraite: 0 }
    expect(decrireOperation(saisie('op-1'))).toMatch(/^Dépôt en banque de 500\s000 FCFA$/)
    expect(decrireOperation(saisie('op-2', 'retrait', 200_000, 'Validée'))).toMatch(/^Retrait en banque de 200\s000 FCFA$/)
    expect(decrireOperation(op('t', { action: 'settleBankOperation', draftId: 'x', amount: 50_000 }, { charge: { avant } }))).toMatch(/^Encaissement en banque de 50\s000 FCFA$/)
    expect(decrireOperation(op('m', { action: 'updateBankOperation', draftId: 'x', updates: { montant: 150_000 } }, { charge: { avant } }))).toMatch(/^Correction : Retrait en banque de 150\s000 FCFA$/)
    expect(decrireOperation(op('a', { action: 'trashBankOperation', draftId: 'x' }, { charge: { avant } }))).toMatch(/^Annulation : Retrait en banque de 200\s000 FCFA$/)
  })
})

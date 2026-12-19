import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/**
 * TC-548 — les lignes de banque dans les non terminées et l'historique
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « La ligne en
 * attente », « L'historique »). Dans les colonnes existantes : Client « Banque »,
 * Type « Dépôt » ou « Retrait » dans les teintes d'agent, Code « - ».
 * « Encaisser » termine l'opération, sans choix de mode.
 */

let contextValue

vi.mock('../../src/context/ThemeContext.jsx', () => ({
  useTheme: () => ({
    themeClasses: { tableHeader: 'bg-gray-100 border-gray-300', tableBorder: 'border-gray-300', text: 'text-gray-900' },
  }),
}))
vi.mock('../../src/context/transactions.jsx', () => ({ useTransactions: () => contextValue }))
vi.mock('../../src/hooks/useSimpleNetworkData', () => ({ useSimpleNetworkData: () => ({ getStock: () => 0, getNetworkLiquidite: () => 0 }) }))

import TransactionTable from '../../src/components/transactions/TransactionTable.jsx'
import HistoriqueTable from '../../src/components/historique/HistoriqueTable.jsx'
import CorbeilleTable from '../../src/components/historique/CorbeilleTable.jsx'
import { createExportData, getAvailableActions, getTransactionStyles, matchesSearchTerm as matchesSearch, nomDeLigne, libelleDeLigne } from '../../src/utils/helpers.js'

const D = {
  id: 'D', type: 'Banque', operation: 'depot', reseau: 'Orange', montant: 500000, montantTraite: 200000, resteATraiter: 300000,
  tranches: [{ id: 't0', montant: 200000 }], statut: 'Non Terminées', date: '19/12/2026 09:58',
}
const AGENT = {
  id: 'A', type: 'Dépôt', clientId: 'agent-1', client: { nom: 'OUEDRAOGO', prenom: 'Salif' }, code: '45441020', reseau: 'Orange',
  montant: 75000, statut: 'Non Terminées', date: '19/12/2026 08:15',
}

beforeEach(() => {
  contextValue = {
    pendingTransactions: [D, AGENT],
    loading: false,
    getActionButtons: (t) => ({ ...getAvailableActions(t.type), ...(t.montantTraite > 0 ? { modifier: false } : {}) }),
    getTransactionStyles,
    addPaymentTranche: vi.fn(),
    addRefundTranche: vi.fn(),
    startEditTransaction: vi.fn(),
    trashTransaction: vi.fn().mockResolvedValue({ statut: 'en_attente' }),
    envoyerAuSiege: vi.fn(),
    traiterTransfertArgent: vi.fn(),
    encaisserBanque: vi.fn().mockResolvedValue({ statut: 'en_attente' }),
  }
})

// « Banque » est aussi le libellé de sa case de filtre : la rangée est le premier qui vit dans un <tr>.
const rangee = (texte) => screen.getAllByText(texte).map((element) => element.closest('tr')).find(Boolean)
const montant = () => within(screen.getByTestId('menu-reglement')).getByLabelText('Montant (FCFA)')

describe('TC-548 — la ligne en attente', () => {
  it('[TC-548-01] Client « Banque », Type « Dépôt » teinté, Code « - », Encaisser ; aucun geste d’agent', () => {
    const { unmount } = render(<TransactionTable />)
    const ligne = rangee('Banque')
    const cellules = within(ligne).getAllByRole('cell')
    expect(cellules[1]).toHaveTextContent('Banque')
    expect(cellules[2]).toHaveTextContent('Dépôt')
    expect(cellules[2].className).toContain(getTransactionStyles('Dépôt').textColor)
    expect(cellules[3]).toHaveTextContent('-')
    expect(ligne).not.toHaveTextContent('Crédit')
    expect(within(ligne).getByRole('button', { name: 'Encaisser' })).toBeInTheDocument()
    for (const geste of ['Payer par', 'Rembourser', 'Envoyer au siège']) expect(within(ligne).queryByRole('button', { name: geste })).toBeNull()
    // Un retrait en banque, teinte de retrait (tableau mémoïsé : on le remonte).
    unmount()
    contextValue = { ...contextValue, pendingTransactions: [{ ...D, operation: 'retrait' }] }
    render(<TransactionTable />)
    const retrait = within(rangee('Banque')).getAllByRole('cell')[2]
    expect(retrait).toHaveTextContent('Retrait')
    expect(retrait.className).toContain(getTransactionStyles('Retrait').textColor)
  })

  it('[TC-548-02] Encaisser : pré-rempli au reste, refus au-delà, puis l’encaissement part', async () => {
    render(<TransactionTable />)
    fireEvent.click(within(rangee('Banque')).getByRole('button', { name: 'Encaisser' }))
    expect(montant()).toHaveValue(300000)
    fireEvent.change(montant(), { target: { value: '400000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’encaissement' }))
    expect(within(screen.getByTestId('menu-reglement')).getByText(/Supérieur au reste/)).toBeInTheDocument()
    expect(contextValue.encaisserBanque).not.toHaveBeenCalled()
    fireEvent.change(montant(), { target: { value: '300000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’encaissement' }))
    await waitFor(() => expect(contextValue.encaisserBanque).toHaveBeenCalledWith('D', 300000))
    expect(contextValue.addPaymentTranche).not.toHaveBeenCalled()
  })

  it('[TC-548-10] passer d’un « Encaisser » à l’autre : le montant suit la ligne ouverte', async () => {
    const R = { ...D, id: 'R', operation: 'retrait', montant: 1000000, montantTraite: 0, resteATraiter: 1000000, tranches: [], date: '19/12/2026 10:31' }
    contextValue = { ...contextValue, pendingTransactions: [D, R] }
    render(<TransactionTable />)
    const lignes = screen.getAllByText('Banque').map((element) => element.closest('tr')).filter(Boolean)
    fireEvent.click(within(lignes[0]).getByRole('button', { name: 'Encaisser' }))
    expect(montant()).toHaveValue(300000)
    // Directement sur l'autre ligne, sans fermer le menu.
    fireEvent.click(within(lignes[1]).getByRole('button', { name: 'Encaisser' }))
    expect(within(screen.getByTestId('menu-reglement')).getByText(/Reste : 1\s000\s000 FCFA/)).toBeInTheDocument()
    expect(montant()).toHaveValue(1000000)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’encaissement' }))
    await waitFor(() => expect(contextValue.encaisserBanque).toHaveBeenCalledWith('R', 1000000))
  })

  it('[TC-548-03] après un encaissement : « Encaissé » et « Reste », plus de « Modifier »', () => {
    render(<TransactionTable />)
    const ligne = rangee('Banque')
    expect(ligne).toHaveTextContent(/Encaissé : 200\s000 FCFA/)
    expect(ligne).toHaveTextContent(/Reste : 300\s000 FCFA/)
    expect(within(ligne).queryByRole('button', { name: 'Modifier' })).toBeNull()
  })

  it('[TC-548-09] la case « Banque » : son nombre, son reste, son filtre ; « Tout » la compte', () => {
    render(<TransactionTable />)
    expect(screen.getByTestId('nombre-banque-non-terminees')).toHaveTextContent('1')
    expect(screen.getByTestId('total-banque-non-terminees')).toHaveTextContent(/300\s000/)
    expect(screen.getByTestId('nombre-tout-non-terminees')).toHaveTextContent('2')
    fireEvent.click(screen.getByTestId('case-banque-non-terminees'))
    expect(screen.queryByText('45441020')).toBeNull()
    expect(rangee('Banque')).toBeTruthy()
  })

  it('[TC-548-05] la ligne d’agent ne change pas : Encaisser par mode, badge Crédit', () => {
    render(<TransactionTable />)
    const agent = rangee('45441020')
    expect(agent).toHaveTextContent('Crédit')
    fireEvent.click(within(agent).getByRole('button', { name: 'Encaisser' }))
    expect(within(screen.getByTestId('menu-reglement')).getByText('Sélectionner méthode')).toBeInTheDocument()
  })

  it('[TC-548-07] annuler dit ce qui revient et ce qui sort, puis part par trashTransaction', async () => {
    render(<TransactionTable />)
    fireEvent.click(within(rangee('Banque')).getByRole('button', { name: 'Annuler' }))
    await screen.findByRole('button', { name: 'Annuler la transaction' })
    expect(document.body.textContent).toMatch(/Les 500\s000 FCFA versés reviendront à l’espèce ; les 200\s000 FCFA déjà encaissés sortiront du stock\./)
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la transaction' }))
    await waitFor(() => expect(contextValue.trashTransaction).toHaveBeenCalledWith('D'))
  })
})

describe('TC-548 — l’historique', () => {
  const V = { ...D, id: 'V', operation: 'retrait', montant: 200000, montantTraite: 200000, resteATraiter: 0, statut: 'Validée', date: '19/12/2026 10:05' }

  it('[TC-548-04] Client « Banque », Type « Retrait » ; ne se modifie pas, s’annule', async () => {
    render(<HistoriqueTable transactions={[V]} />)
    const ligne = rangee('Banque')
    expect(ligne).toHaveTextContent('Retrait')
    const modifier = within(ligne).getByTestId('modifier-historique')
    expect(modifier).toBeDisabled()
    expect(modifier).toHaveAttribute('title', 'Une opération en banque ne se modifie pas : annulez-la puis ressaisissez-la.')
    fireEvent.click(within(ligne).getByTestId('supprimer-historique'))
    await screen.findByRole('button', { name: 'Annuler la transaction' })
    expect(document.body.textContent).toMatch(/Les 200\s000 FCFA envoyés reviendront au stock ; les 200\s000 FCFA déjà encaissés sortiront de l’espèce\./)
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la transaction' }))
    await waitFor(() => expect(contextValue.trashTransaction).toHaveBeenCalledWith('V'))
  })

  it('[TC-548-06] la recherche « banque » la trouve ; nom et libellé lisibles partout', () => {
    expect(nomDeLigne(D)).toBe('Banque')
    expect(libelleDeLigne(D)).toBe('Dépôt')
    expect(libelleDeLigne({ ...D, operation: 'retrait' })).toBe('Retrait')
    expect(matchesSearch(D, 'banque')).toBe(true)
    expect(matchesSearch(AGENT, 'banque')).toBe(false)
    // L'export remis au gérant garde la ligne, sous les mots de l'écran.
    expect(createExportData([D])[0]).toMatchObject({ Client: 'Banque', Type: 'Dépôt' })
  })

  it('[TC-548-11] dans la corbeille, la ligne de banque garde la teinte de sa nature', () => {
    const S = { ...D, id: 'S', origin: 'draft', statut: 'Supprimée', deletedAt: new Date('2026-12-19T11:00:00Z') }
    const { unmount } = render(<CorbeilleTable transactions={[S]} />)
    const type = within(screen.getByTestId('ligne-corbeille')).getAllByRole('cell')[2]
    expect(type).toHaveTextContent('Dépôt')
    expect(type.className).toContain(getTransactionStyles('Dépôt').textColor)
    unmount()
    render(<CorbeilleTable transactions={[{ ...S, operation: 'retrait' }]} />)
    expect(within(screen.getByTestId('ligne-corbeille')).getAllByRole('cell')[2].className).toContain(getTransactionStyles('Retrait').textColor)
  })

  it('[TC-548-08] les boutons d’une ligne de banque', () => {
    expect(getAvailableActions('Banque')).toMatchObject({ modifier: true, encaisserBanque: true, encaisser: false, payerPar: false, rembourser: false, envoyerSiege: false, trancheTransfert: false })
    expect(getAvailableActions('Dépôt').encaisserBanque).toBe(false)
  })
})

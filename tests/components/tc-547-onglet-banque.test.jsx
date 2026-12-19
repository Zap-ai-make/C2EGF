import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * TC-547 — l'onglet « Banque » de la fenêtre « Enregistrer une transaction »
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « La fenêtre ») :
 * épuré, dans le design de l'onglet Agent — Montant, Nature, puis
 * « Non Terminées » et « Valider ». Aucun texte d'explication.
 */

let boutique
vi.mock('../../src/hooks/useClients', () => ({ useClients: () => ({ clients: [], addClient: vi.fn() }) }))
vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { uid: 'u1' }, userProfile: { role: 'store_admin', storeId: 'store-a' }, activeStore: boutique }),
}))
let transactions
vi.mock('../../src/context/transactions.jsx', () => ({ useTransactions: () => transactions }))
let stock = 300_000
let liquidite = 1_250_000
vi.mock('../../src/hooks/useSimpleNetworkData', () => ({
  useSimpleNetworkData: () => ({ getStock: () => stock, getNetworkLiquidite: () => liquidite }),
}))
let banqueActive = true
vi.mock('../../src/utils/banque.js', async (original) => ({
  ...(await original()),
  get BANQUE_ACTIVE() { return banqueActive },
}))
vi.mock('../../src/hooks/useIncomingCollaborationsCount', () => ({ useIncomingCollaborationsCount: () => 0 }))
vi.mock('../../src/components/transactions/TransactionTable', () => ({ default: () => null }))
vi.mock('../../src/components/transactions/DealerTransferForm', () => ({ default: () => null }))
vi.mock('../../src/components/transactions/CollaborationsPanel', () => ({ default: () => null }))
vi.mock('../../src/components/transactions/RavitaillementPanel', () => ({ default: () => null }))
vi.mock('../../src/components/transactions/TransactionForm', () => ({ default: () => <div data-testid="formulaire-agent" /> }))

import Transactions from '../../src/pages/Transactions.jsx'

const ouvrirPage = () => {
  render(<MemoryRouter initialEntries={['/transactions']}><Transactions /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /Enregistrer une transaction/ }))
}
const onglet = (nom) => screen.queryByRole('tab', { name: nom })
const ouvrirBanque = () => { ouvrirPage(); fireEvent.click(onglet('Banque')) }
const montant = () => screen.getByLabelText('Montant (FCFA) :')
const bouton = (nom) => screen.getByRole('button', { name: nom })
const remplir = (nature = 'Dépôt', valeur = '500000') => {
  fireEvent.change(montant(), { target: { value: valeur } })
  fireEvent.click(screen.getByRole('radio', { name: nature }))
}

beforeEach(() => {
  boutique = { id: 'store-a', name: 'Boutique A' }
  banqueActive = true
  stock = 300_000
  liquidite = 1_250_000
  transactions = {
    pendingTransactions: [],
    completedTransactions: [],
    editingTransaction: null,
    clearEditTransaction: vi.fn(),
    ajouterBanque: vi.fn(async () => ({ statut: 'envoyee' })),
    modifierBanque: vi.fn(async () => ({ statut: 'envoyee' })),
  }
})

describe('TC-547 — les onglets', () => {
  it('[TC-547-01] Agent et Banque, sans l’option des transferts ; Agent ouvert d’abord', () => {
    ouvrirPage()
    expect(onglet('Agent')).toHaveAttribute('aria-selected', 'true')
    expect(onglet('Banque')).toHaveAttribute('aria-selected', 'false')
    expect(onglet('Western Union · Ria · MoneyGram')).toBeNull()
    expect(screen.getByTestId('formulaire-agent')).toBeInTheDocument()
  })

  it('[TC-547-07] profil sans la banque : pas d’onglet Banque', () => {
    banqueActive = false
    ouvrirPage()
    expect(onglet('Banque')).toBeNull()
  })

  it('[TC-547-08] avec l’option des transferts, les trois onglets', () => {
    boutique = { ...boutique, transfertsArgent: true }
    ouvrirPage()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Agent', 'Western Union · Ria · MoneyGram', 'Banque'])
    // À 390 px le libellé des transferts passe sur deux lignes : chaque « · »
    // reste collé au mot qui le précède, jamais en tête de ligne.
    const transferts = onglet('Western Union · Ria · MoneyGram')
    expect(within(transferts).getByText('Western Union ·')).toHaveClass('whitespace-nowrap')
    expect(within(transferts).getByText('Ria ·')).toHaveClass('whitespace-nowrap')
  })
})

describe('TC-547 — l’onglet Banque', () => {
  it('[TC-547-02] épuré : Montant, Nature, Non Terminées, Valider ; rien d’un agent', () => {
    ouvrirBanque()
    expect(onglet('Banque')).toHaveAttribute('aria-selected', 'true')
    expect(montant()).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Dépôt' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Retrait' })).not.toBeChecked()
    expect(screen.queryByTestId('formulaire-agent')).toBeNull()
    expect(screen.queryByPlaceholderText(/code agent/i)).toBeNull()
    expect(screen.getByText('Veuillez remplir tous les champs requis')).toBeInTheDocument()
    expect(bouton('Non Terminées')).toBeDisabled()
    expect(bouton('Valider')).toBeDisabled()
  })

  it('[TC-547-03] dépôt 500 000 + Valider : confirmation, puis la saisie validée', async () => {
    ouvrirBanque()
    remplir('Dépôt', '500000')
    expect(bouton('Valider')).toBeEnabled()
    fireEvent.click(bouton('Valider'))
    const confirmation = screen.getByTestId('confirmation-banque')
    expect(confirmation).toHaveTextContent('Banque')
    expect(confirmation).toHaveTextContent('Dépôt')
    expect(confirmation).toHaveTextContent(/500\s000 FCFA/)
    expect(confirmation).toHaveTextContent('Validée')
    await act(async () => { fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirmer' })) })
    expect(transactions.ajouterBanque).toHaveBeenCalledWith({ operation: 'depot', montant: 500000 }, 'Validée')
    // La caisse reste ouverte, les champs se vident.
    expect(montant()).toHaveValue(null)
  })

  it('[TC-547-04] Non Terminées : la saisie en attente', async () => {
    ouvrirBanque()
    remplir('Retrait', '200000')
    fireEvent.click(bouton('Non Terminées'))
    const confirmation = screen.getByTestId('confirmation-banque')
    expect(confirmation).toHaveTextContent('Non Terminées')
    await act(async () => { fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirmer' })) })
    expect(transactions.ajouterBanque).toHaveBeenCalledWith({ operation: 'retrait', montant: 200000 }, 'Non Terminées')
  })

  it('[TC-547-05] la réserve qui part ne suffit pas : le bandeau le dit, le montant rougit, les boutons restent gris', () => {
    liquidite = 100_000
    ouvrirBanque()
    // Champ vide : le bandeau demande les champs, le montant ne rougit pas (comme l'onglet Agent).
    expect(montant()).not.toHaveClass('border-danger')
    remplir('Dépôt', '500000')
    expect(screen.getByText('Espèce insuffisante.')).toBeInTheDocument()
    expect(montant()).toHaveClass('border-danger')
    expect(bouton('Valider')).toBeDisabled()
    expect(bouton('Non Terminées')).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Retrait' }))
    fireEvent.change(montant(), { target: { value: '400000' } })
    expect(screen.getByText('Stock insuffisant.')).toBeInTheDocument()
    expect(montant()).toHaveClass('border-danger')
    fireEvent.change(montant(), { target: { value: '50000' } })
    expect(montant()).not.toHaveClass('border-danger')
    expect(montant()).toHaveClass('border-line')
  })

  it('[TC-547-06] en modification : onglet Banque imposé, nature figée, Sauvegarder', async () => {
    transactions.editingTransaction = { id: 'bq1', type: 'Banque', operation: 'depot', montant: 500_000, montantTraite: 0, resteATraiter: 500_000, statut: 'Non Terminées' }
    // La saisie a déjà sorti son montant de l'espèce : il compte dans ce qui est disponible.
    liquidite = 750_000
    render(<MemoryRouter initialEntries={['/transactions']}><Transactions /></MemoryRouter>)
    expect(onglet('Banque')).toHaveAttribute('aria-selected', 'true')
    expect(onglet('Agent')).toBeDisabled()
    expect(montant()).toHaveValue(500000)
    expect(screen.getByRole('radio', { name: 'Retrait' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Valider' })).toBeNull()
    fireEvent.change(montant(), { target: { value: '1250000' } })
    fireEvent.click(bouton('Sauvegarder'))
    await act(async () => { fireEvent.click(within(screen.getByTestId('confirmation-banque')).getByRole('button', { name: 'Confirmer' })) })
    expect(transactions.modifierBanque).toHaveBeenCalledWith('bq1', { montant: 1250000 })
  })
})

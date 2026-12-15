import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * TC-469 — La confirmation d'une transaction est une fenêtre dans la fenêtre
 * (audit du 14 décembre, UI-07).
 *
 * Un calque fait main, sans rôle ni nom, ouvert hors de la pile des fenêtres :
 * Échap y fermait « Enregistrer une transaction » tout entière (client, montant,
 * réseau perdus), le focus n'y entrait pas, et Tab parcourait les champs
 * cachés dessous. C'est le geste le plus fréquent de la caisse.
 */

let transactionsValue
vi.mock('../../src/context/transactions.jsx', () => ({ useTransactions: () => transactionsValue }))
vi.mock('../../src/hooks/useSimpleNetworkData.js', () => ({
  useSimpleNetworkData: () => ({
    validateAmount: () => ({ isValid: true, message: '' }),
    getStock: () => 500000,
    getLiquidite: () => 341515014,
    getFormattedStock: () => '500 000',
  }),
}))

import TransactionForm from '../../src/components/transactions/TransactionForm.jsx'
import Dialog from '../../src/components/ui/Dialog.jsx'

const CLIENTS = [{ id: 'c-1', nom: 'BANABA', prenom: 'Guafarou', orange: '45441020', numeroPersonnel: '76965827' }]

beforeEach(() => {
  transactionsValue = {
    addTransaction: vi.fn().mockResolvedValue(undefined),
    updateTransaction: vi.fn().mockResolvedValue(undefined),
    saveReopenedCorrection: vi.fn().mockResolvedValue(undefined),
    editingTransaction: null,
    clearEditTransaction: vi.fn(),
  }
})

/** La page : le formulaire dans la fenêtre « Enregistrer une transaction ». */
const ouvrirLaConfirmation = async (fermerLaSaisie = vi.fn()) => {
  render(<Dialog open onClose={fermerLaSaisie} title="Enregistrer une transaction"><TransactionForm clients={CLIENTS} onComplete={vi.fn()} /></Dialog>)
  fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: '45441020' } })
  fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
  const valider = screen.getByRole('button', { name: 'Valider' })
  valider.focus()
  fireEvent.click(valider)
  return { valider, confirmation: await screen.findByRole('dialog', { name: 'Confirmer la transaction' }) }
}

describe('TC-469 — la confirmation d’une transaction', () => {
  it('[TC-469-01] c’est une fenêtre nommée, et le focus y entre', async () => {
    const { confirmation } = await ouvrirLaConfirmation()
    await waitFor(() => expect(confirmation.contains(document.activeElement)).toBe(true))
  })

  it('[TC-469-02] Échap ferme la confirmation seule : la saisie reste, le focus revient sur Valider', async () => {
    const fermerLaSaisie = vi.fn()
    const { valider } = await ouvrirLaConfirmation(fermerLaSaisie)
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirmer la transaction' })).toBeNull())
    expect(fermerLaSaisie).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Enregistrer une transaction' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Saisir le montant')).toHaveValue(5000)
    expect(valider).toHaveFocus()
    expect(transactionsValue.addTransaction).not.toHaveBeenCalled()
  })

  it('[TC-469-03] Confirmer enregistre, comme avant', async () => {
    const { confirmation } = await ouvrirLaConfirmation()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(transactionsValue.addTransaction).toHaveBeenCalledTimes(1))
    expect(confirmation).not.toBeInTheDocument()
  })
})

// Relecture du lot E3.
describe('TC-469 — après Confirmer', () => {
  it('[TC-469-04] réussi : la saisie se vide et le focus revient au code agent, pour le client suivant (M-6)', async () => {
    await ouvrirLaConfirmation()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(screen.getByPlaceholderText(/code agent/i)).toHaveFocus())
  })

  it('[TC-469-05] refusé : la confirmation se ferme, l’erreur se lit devant, la saisie reste (M-7)', async () => {
    transactionsValue.addTransaction.mockRejectedValue(new Error('Stock Orange insuffisant.'))
    const { valider } = await ouvrirLaConfirmation()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Stock Orange insuffisant.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirmer la transaction' })).toBeNull())
    expect(screen.getByPlaceholderText('Saisir le montant')).toHaveValue(5000)
    expect(valider).toHaveFocus()
  })
})

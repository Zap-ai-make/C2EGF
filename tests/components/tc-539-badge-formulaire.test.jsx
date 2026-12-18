import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
// Simulé pour toute la suite dans `tests/setup.js` : on le pilote ici.
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'
import { oublierBadgesRemboursement, oublierCreditsReseau } from '../../src/hooks/useCreditsReseau.js'
import { getStorageKey } from '../../src/config/clientIsolation.js'
import { businessDateKey } from '../../src/utils/businessDate.js'

/**
 * TC-539 — le badge de remboursement dans le formulaire de transaction
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §10.2).
 *
 * Il revient dans la réponse des crédits du réseau, déjà appelée à chaque
 * client choisi : aucun appel de plus. Le poste le garde pour la journée et
 * dit au serveur de ne pas le relire. Rien ne l'attend.
 */

let transactionsValue

vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => transactionsValue,
}))
vi.mock('../../src/hooks/useSimpleNetworkData.js', () => ({
  useSimpleNetworkData: () => ({
    validateAmount: () => ({ isValid: true, message: '' }),
    getStock: () => 500000,
    getLiquidite: () => 500000,
    getFormattedStock: () => '500 000',
  }),
}))

import TransactionForm from '../../src/components/transactions/TransactionForm.jsx'

const CLIENTS = [
  { id: 'c-1', nom: 'BANABA', prenom: 'Guafarou', orange: '45441020' },
  { id: 'c-2', nom: 'OUEDRAOGO', prenom: 'Salif', orange: '50000001' },
]

let enLigne = true
const taper = (valeur) => fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: valeur } })
const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  enLigne = true
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => enLigne })
  oublierCreditsReseau()
  oublierBadgesRemboursement()
  vi.mocked(chargerCreditsReseau).mockReset()
  vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0 })
  transactionsValue = {
    addTransaction: vi.fn().mockResolvedValue(undefined),
    updateTransaction: vi.fn().mockResolvedValue(undefined),
    saveReopenedCorrection: vi.fn().mockResolvedValue(undefined),
    editingTransaction: null,
    clearEditTransaction: vi.fn(),
  }
})

afterEach(() => { enLigne = true })

describe('TC-539 — le badge à côté du client', () => {
  it('[TC-539-01] le badge arrive à côté du client', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0, badge: 'bon' })
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Bon'))
    expect(chargerCreditsReseau).toHaveBeenCalledWith({ clientId: 'c-1', codes: ['45441020'] })
  })

  it('[TC-539-02] le même client redésigné le même jour : sansBadge, badge gardé', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValueOnce({ credits: [], total: 0, badge: 'mauvais' })
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Mauvais'))

    // Une opération enregistrée oublie les crédits de la minute, pas le badge du jour.
    oublierCreditsReseau()
    taper('50000001')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(2))
    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(3))
    expect(chargerCreditsReseau).toHaveBeenLastCalledWith({ clientId: 'c-1', codes: ['45441020'], sansBadge: true })
    expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Mauvais')
  })

  it('[TC-539-03] hors connexion : le badge du jour reste, aucun appel', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0, badge: 'tresBon' })
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Très bon'))

    oublierCreditsReseau()
    enLigne = false
    act(() => { window.dispatchEvent(new Event('offline')) })
    taper('50000001')
    taper('45441020')
    await attendre(500)
    expect(chargerCreditsReseau).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Très bon')
  })

  it('[TC-539-04] badge null : rien n’est affiché', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0, badge: null })
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    await attendre(50)
    expect(screen.queryByTestId('badge-remboursement')).toBeNull()
  })

  it('[TC-539-05] le formulaire reste utilisable pendant l’attente', async () => {
    vi.mocked(chargerCreditsReseau).mockImplementation(() => new Promise(() => {}))
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
    expect(screen.getByRole('button', { name: 'Valider' })).toBeEnabled()
    expect(screen.queryByTestId('badge-remboursement')).toBeNull()
  })
})

describe('TC-539 — le badge du jour gardé sur le poste', () => {
  const CLE = getStorageKey('badges_remboursement_v1')

  it('[TC-539-06] rechargée hors connexion, l’appli retrouve le badge du jour', async () => {
    // Ce que le poste a gardé avant que l'appli soit tuée en arrière-plan.
    localStorage.setItem(CLE, JSON.stringify({ jour: businessDateKey(), parClient: { 'c-1': 'moyen' } }))
    enLigne = false
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Moyen'))
    expect(chargerCreditsReseau).not.toHaveBeenCalled()
  })

  it('[TC-539-07] un badge reçu est gardé sur le poste ; celui d’un autre jour est ignoré', async () => {
    localStorage.setItem(CLE, JSON.stringify({ jour: '2000-01-01', parClient: { 'c-1': 'moyen' } }))
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0, badge: 'bon' })
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Bon'))
    expect(chargerCreditsReseau).toHaveBeenCalledWith({ clientId: 'c-1', codes: ['45441020'] })
    expect(JSON.parse(localStorage.getItem(CLE))).toEqual({ jour: businessDateKey(), parClient: { 'c-1': 'bon' } })
  })
})

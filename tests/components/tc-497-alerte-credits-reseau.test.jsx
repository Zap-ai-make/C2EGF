import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
// Simulé pour toute la suite dans `tests/setup.js` : on le pilote ici.
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'
import { oublierCreditsReseau } from '../../src/hooks/useCreditsReseau.js'

/**
 * TC-497 — L'alerte « crédit en cours dans le réseau » au comptoir.
 *
 * Spec 2026-12-15-credits-reseau. Une alerte, jamais un blocage : la caissière
 * voit, sous la fiche du client désigné, la boutique où il doit de l'argent et
 * combien. Hors ligne ou en échec, l'écran le DIT, pour que l'absence d'alerte
 * ne se lise pas comme « aucun crédit ».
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
  { id: 'c-1', nom: 'BANABA', prenom: 'Guafarou', orange: '45441020', numeroPersonnel: '76965827' },
  { id: 'c-2', nom: 'OUEDRAOGO', prenom: 'Salif', orange: '50000001' },
]

const CREDITS = {
  credits: [
    { storeId: 'b', storeName: 'Tanghin', reste: 25000, nombre: 1, ici: false },
    { storeId: 'a', storeName: 'Gounghin', reste: 10000, nombre: 2, ici: true },
  ],
  total: 35000,
}

let enLigne = true

const taper = (valeur) => fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: valeur } })
const alerte = () => screen.getByTestId('credits-reseau')
const attendre = (ms) => new Promise((r) => setTimeout(r, ms))
const montant = (texte) => new RegExp(texte.replace(/ /g, '\\s'))

beforeEach(() => {
  enLigne = true
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => enLigne })
  oublierCreditsReseau()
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

describe('TC-497 — l’alerte sous la fiche', () => {
  it('[TC-497-01] un client qui doit ailleurs : chaque boutique, son reste, « ici » pour la nôtre', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue(CREDITS)
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')

    await waitFor(() => expect(within(alerte()).getByText('Crédit en cours dans le réseau')).toBeInTheDocument())
    expect(alerte()).toHaveAttribute('role', 'status')
    const zone = within(alerte())
    expect(zone.getByText('Tanghin')).toBeInTheDocument()
    expect(zone.getByText(montant('25 000 FCFA'))).toBeInTheDocument()
    expect(zone.getByText('Gounghin (ici)')).toBeInTheDocument()
    expect(zone.getByText(/2 dépôts/)).toBeInTheDocument()
    expect(zone.getByText('Total')).toBeInTheDocument()
    expect(zone.getByText(montant('35 000 FCFA'))).toBeInTheDocument()
    expect(chargerCreditsReseau).toHaveBeenCalledWith({ clientId: 'c-1', codes: ['45441020'] })
  })

  it('[TC-497-02] aucun crédit : rien ne s’affiche', async () => {
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')

    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    await attendre(50)
    expect(alerte()).toBeEmptyDOMElement()
  })

  // Décision de l'utilisateur (2026-12-16) : hors ligne, l'écran reste comme
  // avant, sans alerte ni message.
  it('[TC-497-03] hors ligne : rien ne s’affiche, et aucun appel', async () => {
    enLigne = false
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')

    await attendre(500)
    expect(alerte()).toBeEmptyDOMElement()
    expect(chargerCreditsReseau).not.toHaveBeenCalled()
  })

  it('[TC-497-04] le serveur refuse : l’écran le dit, et la saisie continue', async () => {
    vi.mocked(chargerCreditsReseau).mockRejectedValue(new Error('Données invalides.'))
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')

    await waitFor(() => expect(within(alerte()).getByText('Les crédits de ce client n’ont pas pu être vérifiés.')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
    expect(screen.getByRole('button', { name: 'Valider' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Non Terminées' })).toBeEnabled()
  })

  it('[TC-497-05] le même client redésigné dans la minute : un seul appel', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue(CREDITS)
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(within(alerte()).getByText('Tanghin')).toBeInTheDocument())

    taper('')
    taper('45441020')
    await attendre(500)
    expect(within(alerte()).getByText('Tanghin')).toBeInTheDocument()
    expect(chargerCreditsReseau).toHaveBeenCalledTimes(1)
  })

  it('[TC-497-06] un nom tapé, ou une transaction en modification : aucun appel', async () => {
    const { unmount } = render(<TransactionForm clients={CLIENTS} />)
    taper('BANA')
    await attendre(500)
    expect(chargerCreditsReseau).not.toHaveBeenCalled()
    unmount()

    transactionsValue.editingTransaction = { id: 't1', client: CLIENTS[0], montant: 5000, reseau: 'Orange', type: 'Dépôt' }
    render(<TransactionForm clients={CLIENTS} />)
    await attendre(500)
    expect(chargerCreditsReseau).not.toHaveBeenCalled()
  })

  it('[TC-497-07] deux clients coup sur coup : seule l’alerte du second reste', async () => {
    let rendrePremier
    vi.mocked(chargerCreditsReseau).mockImplementation(({ clientId }) => (clientId === 'c-1'
      ? new Promise((resolve) => { rendrePremier = resolve })
      : Promise.resolve({ credits: [{ storeId: 'g', storeName: 'Gounghin', reste: 5000, nombre: 1, ici: false }], total: 5000 })))

    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    taper('50000001')
    await waitFor(() => expect(within(alerte()).getByText('Gounghin')).toBeInTheDocument())

    await act(async () => { rendrePremier(CREDITS) })
    expect(within(alerte()).queryByText('Tanghin')).not.toBeInTheDocument()
    expect(within(alerte()).getByText('Gounghin')).toBeInTheDocument()
  })
})

describe('TC-497 — la vérification qui tarde', () => {
  it('[TC-497-08] au-delà d’une seconde et demie, l’écran dit qu’il vérifie', async () => {
    vi.mocked(chargerCreditsReseau).mockImplementation(() => new Promise(() => {}))
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')

    await waitFor(
      () => expect(within(alerte()).getByText('Vérification des crédits de ce client…')).toBeInTheDocument(),
      { timeout: 2500 },
    )
  })
})

describe('TC-497 — après une opération enregistrée', () => {
  it('[TC-497-09] la réponse gardée est oubliée : le même client redésigné refait un appel', async () => {
    render(<TransactionForm clients={CLIENTS} />)
    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Non Terminées' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmer' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(transactionsValue.addTransaction).toHaveBeenCalled())
    // Le formulaire se vide APRÈS l'enregistrement : retaper avant ferait
    // effacer la nouvelle saisie par ce vidage.
    await waitFor(() => expect(screen.getByPlaceholderText(/code agent/i)).toHaveValue(''))

    taper('45441020')
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(2))
  })
})

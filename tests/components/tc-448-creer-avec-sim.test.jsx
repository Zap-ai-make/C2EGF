import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/**
 * TC-448 — À la création d'une fiche, « Déplacer la SIM dans cette fiche »
 * (spec docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * ajout du 2026-12-07 et retours de l'essai du 2026-12-09).
 *
 * Comportement protégé : le message dit « code agent » ou « numéro agent » et
 * montre la SIM trouvée ; un clic prend la SIM tout de suite (message, cases
 * remplies) et la caissière continue de remplir ; « Enregistrer » envoie la
 * fiche avec `simDe`, dans les trois écrans qui créent une fiche. Un numéro
 * personnel d'une autre fiche bloque l'enregistrement. En modification, pas de
 * bouton.
 */

const clientActions = vi.hoisted(() => ({ addClient: vi.fn() }))
const FICHES = vi.hoisted(() => [
  {
    id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
    registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE',
    sims: [
      { id: 'principale', codeAgent: '4082157', numeroAgent: '07123456' },
      { id: 's2', codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'PAUL' },
    ],
  },
  // Une SIM seule : la prendre supprime la fiche.
  { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' },
  { id: 'f3', nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '5550001', numeroPersonnel: '70 12 34 56', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' },
])

vi.mock('../../src/hooks/useClients', () => ({
  useClients: () => ({ clients: FICHES, addClient: clientActions.addClient, editClient: vi.fn() }),
}))
vi.mock('../../src/components/ClientsTable', () => ({
  default: ({ onAddClient }) => <button type="button" onClick={onAddClient}>Ajouter un client</button>,
}))
vi.mock('../../src/hooks/useNetworkCards.js', () => ({
  useNetworkCards: () => ({
    cardsData: {}, getStock: () => 500000, getLiquidite: () => 500000, getNetworkLiquidite: () => 500000,
    formatAmount: (n) => Number(n).toLocaleString('fr-FR'),
  }),
}))
vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => ({
    addTransaction: vi.fn(), updateTransaction: vi.fn(), saveReopenedCorrection: vi.fn(), editingTransaction: null, clearEditTransaction: vi.fn(),
  }),
}))

import ClientForm from '../../src/components/ClientForm.jsx'
import Clients from '../../src/pages/Clients.jsx'
import Formulaire from '../../src/pages/Formulaire.jsx'
import TransactionForm from '../../src/components/transactions/TransactionForm.jsx'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'

const BOUTON = 'Déplacer la SIM dans cette fiche'

const avecContextes = (enfant) => (
  <AuthContext.Provider value={{ userProfile: { storeId: 'store-b' } }}>
    <ClientsContext.Provider value={{ clients: FICHES }}>{enfant}</ClientsContext.Provider>
  </AuthContext.Provider>
)

const afficher = ({ onSubmit = vi.fn(async () => {}), initialData = null } = {}) => render(avecContextes(
  <ClientForm onSubmit={onSubmit} initialData={initialData} onOuvrirFiche={vi.fn()} />,
))

const taper = (libelle, valeur, dans = screen) => fireEvent.change(dans.getByLabelText(libelle), { target: { value: valeur } })
const nommer = (dans = screen) => {
  taper(/^Nom \*/, 'SANOU', dans)
  taper(/^Prénom \*/, 'Issa', dans)
}
const enregistrer = (dans = screen) => fireEvent.click(dans.getByRole('button', { name: 'Enregistrer' }))

beforeEach(() => {
  clientActions.addClient.mockReset()
})
afterEach(cleanup)

describe('TC-448 — le message et le bouton dans ClientForm', () => {
  it('[TC-448-01] un code d’une autre fiche : « Ce code agent… », la SIM trouvée, et le bouton', () => {
    afficher()
    taper('Code agent', '4082311')
    const alerte = screen.getByRole('alert')
    expect(alerte).toHaveTextContent('Ce code agent est déjà celui de « TRAORÉ Moussa »')
    expect(alerte).toHaveTextContent('Code 4082311')
    expect(alerte).toHaveTextContent('Tanghin')
    expect(alerte).not.toHaveTextContent('Code 4082157')
    expect(within(alerte).getByRole('button', { name: BOUTON })).toBeInTheDocument()
    expect(screen.queryByText(/sera supprimée/)).not.toBeInTheDocument()
  })

  it('[TC-448-02] un numéro agent d’une autre fiche : « Ce numéro agent… »', () => {
    afficher()
    taper('Numéro agent', '07 12 34 56')
    expect(screen.getByRole('alert')).toHaveTextContent('Ce numéro agent est déjà celui de « TRAORÉ Moussa »')
  })

  it('[TC-448-03] la dernière SIM de l’autre fiche : « La fiche de KONÉ Ali sera supprimée. »', () => {
    afficher()
    taper('Code agent', '3981120')
    expect(screen.getByText('La fiche de KONÉ Ali sera supprimée.')).toBeInTheDocument()
  })

  it('[TC-448-04] en modification d’une fiche : pas de bouton', () => {
    afficher({ initialData: { id: 'f9', nom: 'SANOU', prenom: 'Issa' } })
    taper('Code agent', '4082311')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: BOUTON })).not.toBeInTheDocument()
  })
})

describe('TC-448 — prendre la SIM, puis continuer de remplir', () => {
  it('[TC-448-05] un clic prend la SIM : message, cases remplies, rien d’envoyé ; Enregistrer envoie simDe', async () => {
    const onSubmit = vi.fn(async () => {})
    afficher({ onSubmit })
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))

    expect(screen.getByTestId('sim-deplacee')).toHaveTextContent('SIM 4082311 déplacée depuis la fiche de TRAORÉ Moussa.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Localité')).toHaveValue('Tanghin')
    expect(screen.getByLabelText("Nom de l'agent commercial")).toHaveValue('PAUL')
    expect(onSubmit).not.toHaveBeenCalled()

    nommer()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
    enregistrer()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU', prenom: 'Issa', localite: 'Tanghin' }),
      { simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    ))
  })

  it('[TC-448-06] la SIM prise par son numéro : son code remplit aussi sa case ; une localité tapée reste', () => {
    afficher()
    taper('Localité', 'Kossodo')
    taper('Numéro agent', '07123456')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(screen.getByLabelText('Code agent')).toHaveValue('4082157')
    expect(screen.getByLabelText('Numéro agent')).toHaveValue('07123456')
    expect(screen.getByLabelText('Localité')).toHaveValue('Kossodo')
  })

  it('[TC-448-07] changer le code après la prise l’annule : l’alerte revient, Enregistrer se rebloque', () => {
    afficher()
    nommer()
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    taper('Code agent', '3981120')
    expect(screen.queryByTestId('sim-deplacee')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('KONÉ Ali')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-448-08] refusé à l’enregistrement : le message du refus, le formulaire reste', async () => {
    afficher({ onSubmit: vi.fn().mockRejectedValue(new Error('Cette SIM n’est plus sur la fiche.')) })
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    nommer()
    enregistrer()
    expect(await screen.findByText('Cette SIM n’est plus sur la fiche.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Nom \*/)).toHaveValue('SANOU')
  })
})

describe('TC-448 — les numéros personnels ne se répètent pas', () => {
  it('[TC-448-09] un numéro personnel d’une autre fiche, écrit autrement : alerte, Enregistrer bloqué', () => {
    afficher()
    nommer()
    taper('Numéro personnel 2', '+226 70-12-34-56')
    expect(screen.getByRole('alert')).toHaveTextContent('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
    expect(screen.getByLabelText('Numéro personnel 2')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-448-10] la SIM prise et un numéro personnel pris : Enregistrer reste bloqué', () => {
    afficher()
    nommer()
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    taper('Numéro personnel', '70123456')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })
})

describe('TC-448 — les trois écrans qui créent une fiche', () => {
  it('[TC-448-11] Clients : addClient reçoit simDe, la fenêtre se ferme', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'f-neuve' })
    render(<MemoryRouter>{avecContextes(<Clients />)}</MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un client' }))
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    nommer()
    enregistrer()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(clientActions.addClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }), { simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    )
  })

  it('[TC-448-12] Formulaire : addClient reçoit simDe, puis retour à la liste', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'f-neuve' })
    render(
      <MemoryRouter initialEntries={['/formulaire']}>
        <Routes>
          <Route path="/formulaire" element={avecContextes(<Formulaire />)} />
          <Route path="/clients" element={<p>La liste</p>} />
        </Routes>
      </MemoryRouter>,
    )
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    nommer()
    enregistrer()
    expect(await screen.findByText('La liste')).toBeInTheDocument()
    expect(clientActions.addClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }), { simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    )
  })

  it('[TC-448-13] Transaction : onAddClient reçoit simDe, la fenêtre se ferme', async () => {
    const onAddClient = vi.fn(async (donnees) => ({ id: 'f-neuve', ...donnees, codeAgent: '4082311', orange: '4082311' }))
    render(avecContextes(<TransactionForm clients={FICHES} onAddClient={onAddClient} />))
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: '87654321' } })
    fireEvent.click(await screen.findByRole('button', { name: /Enregistrer ce client/ }, { timeout: 3000 }))
    const fiche = screen.getByRole('dialog', { name: 'Enregistrer un client' })
    taper('Numéro agent', '', within(fiche))
    taper('Code agent', '4082311', within(fiche))
    fireEvent.click(within(fiche).getByRole('button', { name: BOUTON }))
    nommer(within(fiche))
    enregistrer(within(fiche))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enregistrer un client' })).not.toBeInTheDocument())
    expect(onAddClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }), { simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    )
  })
})

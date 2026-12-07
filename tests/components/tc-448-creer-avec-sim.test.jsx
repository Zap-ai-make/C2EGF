import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/**
 * TC-448 — « Créer la fiche avec cette SIM » à la création d'une fiche (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * ajout du 2026-12-07).
 *
 * Comportement protégé : en création, une SIM tapée qui est sur une autre
 * fiche se prend d'un clic ; le nom et le prénom sont contrôlés comme à
 * l'enregistrement ; le message de la SIM déplacée se voit avant que la
 * fenêtre se ferme, dans les trois écrans qui créent une fiche. En
 * modification, rien ne change.
 */

const clientActions = vi.hoisted(() => ({ addClient: vi.fn() }))
const FICHES = vi.hoisted(() => [
  {
    id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
    registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE',
    sims: [
      { id: 'principale', codeAgent: '4082157', numeroAgent: '07123456' },
      { id: 's2', codeAgent: '4082311', numeroAgent: '' },
    ],
  },
  // Une SIM seule : la prendre supprime la fiche.
  { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' },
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

const BOUTON = 'Créer la fiche avec cette SIM'

const avecContextes = (enfant) => (
  <AuthContext.Provider value={{ userProfile: { storeId: 'store-b' } }}>
    <ClientsContext.Provider value={{ clients: FICHES }}>{enfant}</ClientsContext.Provider>
  </AuthContext.Provider>
)

const afficher = ({ onSubmit = vi.fn(), initialData = null } = {}) => render(avecContextes(
  <ClientForm onSubmit={onSubmit} initialData={initialData} onOuvrirFiche={vi.fn()} />,
))

const taper = (libelle, valeur, dans = screen) => fireEvent.change(dans.getByLabelText(libelle), { target: { value: valeur } })
const remplir = (code, dans = screen) => {
  taper(/^Nom \*/, 'SANOU', dans)
  taper(/^Prénom \*/, 'Issa', dans)
  taper('Code agent', code, dans)
}

beforeEach(() => {
  clientActions.addClient.mockReset()
})
afterEach(cleanup)

describe('TC-448 — le bouton dans ClientForm', () => {
  it('[TC-448-01] le code d’une autre fiche : un clic envoie la fiche avec simDe, et le message de la SIM déplacée apparaît', async () => {
    const onSubmit = vi.fn(async (_donnees, options) => { await options.avantFermeture() })
    afficher({ onSubmit })
    remplir('4082311')
    taper('Localité', 'Kossodo')

    expect(screen.queryByText(/sera supprimée/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))

    expect(await screen.findByTestId('sim-deplacee')).toHaveTextContent('SIM 4082311 déplacée depuis la fiche de TRAORÉ Moussa.')
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU', prenom: 'Issa', localite: 'Kossodo' }),
      expect.objectContaining({ simDe: { sourceId: 'f1', sourceSimId: 's2' }, avantFermeture: expect.any(Function) }),
    )
  })

  it('[TC-448-02] la dernière SIM de l’autre fiche : « La fiche de KONÉ Ali sera supprimée. »', () => {
    afficher()
    remplir('3981120')
    expect(screen.getByText('La fiche de KONÉ Ali sera supprimée.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: BOUTON })).toBeInTheDocument()
  })

  it('[TC-448-03] sans prénom : rien ne part, et le formulaire dit pourquoi', async () => {
    const onSubmit = vi.fn()
    afficher({ onSubmit })
    taper(/^Nom \*/, 'SANOU')
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(await screen.findByText('Le nom et le prénom sont obligatoires')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('[TC-448-04] en modification d’une fiche : pas de bouton', () => {
    afficher({ initialData: { id: 'f9', nom: 'SANOU', prenom: 'Issa' } })
    taper('Code agent', '4082311')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: BOUTON })).not.toBeInTheDocument()
  })

  it('[TC-448-05] refusé : le message du refus, pas d’animation, le bouton reste', async () => {
    afficher({ onSubmit: vi.fn().mockRejectedValue(new Error('Cette SIM n’est plus sur la fiche.')) })
    remplir('4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(await screen.findByText('Cette SIM n’est plus sur la fiche.')).toBeInTheDocument()
    expect(screen.queryByTestId('sim-deplacee')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: BOUTON })).toBeEnabled()
  })

  it('[TC-448-09] pendant la création, « Ouvrir sa fiche » ne part pas sur la fiche qui perd la SIM (relecture du plan 7, M-6)', () => {
    afficher({ onSubmit: vi.fn(() => new Promise(() => {})) })
    remplir('4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(screen.getByRole('button', { name: 'Ouvrir sa fiche pour la modifier' })).toBeDisabled()
  })

  it('[TC-448-10] un écran qui reste ouvert après la création retrouve un formulaire vide, sans le message (M-6)', async () => {
    afficher({ onSubmit: vi.fn(async (_donnees, options) => { await options.avantFermeture() }) })
    remplir('4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(await screen.findByTestId('sim-deplacee')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('sim-deplacee')).not.toBeInTheDocument(), { timeout: 3000 })
    expect(screen.getByLabelText('Code agent')).toHaveValue('')
  })
})

describe('TC-448 — les trois écrans qui créent une fiche', () => {
  it('[TC-448-06] Clients : addClient reçoit simDe ; la fenêtre montre la SIM déplacée, puis se ferme', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'f-neuve' })
    render(<MemoryRouter>{avecContextes(<Clients />)}</MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un client' }))
    remplir('4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))

    expect(await screen.findByTestId('sim-deplacee')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(clientActions.addClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }),
      expect.objectContaining({ simDe: { sourceId: 'f1', sourceSimId: 's2' } }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 3000 })
  })

  it('[TC-448-07] Formulaire : addClient reçoit simDe, puis retour à la liste', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'f-neuve' })
    render(
      <MemoryRouter initialEntries={['/formulaire']}>
        <Routes>
          <Route path="/formulaire" element={avecContextes(<Formulaire />)} />
          <Route path="/clients" element={<p>La liste</p>} />
        </Routes>
      </MemoryRouter>,
    )
    remplir('4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(await screen.findByText('La liste', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(clientActions.addClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }),
      expect.objectContaining({ simDe: { sourceId: 'f1', sourceSimId: 's2' } }),
    )
  })

  it('[TC-448-08] Transaction : onAddClient reçoit simDe, la fiche rendue devient la cliente, la fenêtre se ferme', async () => {
    const onAddClient = vi.fn(async (donnees) => ({ id: 'f-neuve', ...donnees, codeAgent: '4082311', orange: '4082311' }))
    render(avecContextes(<TransactionForm clients={FICHES} onAddClient={onAddClient} />))
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: '87654321' } })
    fireEvent.click(await screen.findByRole('button', { name: /Enregistrer ce client/ }, { timeout: 3000 }))
    const fiche = screen.getByRole('dialog', { name: 'Enregistrer un client' })
    taper(/^Nom \*/, 'SANOU', within(fiche))
    taper(/^Prénom \*/, 'Issa', within(fiche))
    taper('Numéro agent', '', within(fiche))
    taper('Code agent', '4082311', within(fiche))
    fireEvent.click(within(fiche).getByRole('button', { name: BOUTON }))

    expect(await screen.findByTestId('sim-deplacee')).toBeInTheDocument()
    expect(onAddClient).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'SANOU' }),
      expect.objectContaining({ simDe: { sourceId: 'f1', sourceSimId: 's2' } }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enregistrer un client' })).not.toBeInTheDocument(), { timeout: 3000 })
  })
})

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
const transactions = vi.hoisted(() => ({ addTransaction: vi.fn() }))
const table = vi.hoisted(() => ({ onImportClients: null }))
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
  default: ({ onAddClient, onImportClients }) => {
    table.onImportClients = onImportClients
    return <button type="button" onClick={onAddClient}>Ajouter un client</button>
  },
}))
vi.mock('../../src/hooks/useNetworkCards.js', () => ({
  useNetworkCards: () => ({
    cardsData: {}, getStock: () => 500000, getLiquidite: () => 500000, getNetworkLiquidite: () => 500000,
    formatAmount: (n) => Number(n).toLocaleString('fr-FR'),
  }),
}))
vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => ({
    addTransaction: transactions.addTransaction, updateTransaction: vi.fn(), saveReopenedCorrection: vi.fn(), editingTransaction: null, clearEditTransaction: vi.fn(),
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

const afficher = ({ onSubmit = vi.fn(async () => {}), initialData = null, onOuvrirFiche = vi.fn() } = {}) => render(avecContextes(
  <ClientForm onSubmit={onSubmit} initialData={initialData} onOuvrirFiche={onOuvrirFiche} />,
))

const taper = (libelle, valeur, dans = screen) => fireEvent.change(dans.getByLabelText(libelle), { target: { value: valeur } })
const nommer = (dans = screen) => {
  taper(/^Nom \*/, 'SANOU', dans)
  taper(/^Prénom \*/, 'Issa', dans)
}
const enregistrer = (dans = screen) => fireEvent.click(dans.getByRole('button', { name: 'Enregistrer' }))

beforeEach(() => {
  clientActions.addClient.mockReset()
  transactions.addTransaction.mockReset().mockResolvedValue(undefined)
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
    // La localité et le commercial venus de la SIM s'en vont avec elle (relecture du plan 8, M-9).
    expect(screen.getByLabelText('Localité')).toHaveValue('')
    expect(screen.getByLabelText("Nom de l'agent commercial")).toHaveValue('')
  })

  it('[TC-448-08] refusé à l’enregistrement : le message du refus, la prise annulée, l’alerte revient (M-1)', async () => {
    afficher({ onSubmit: vi.fn().mockRejectedValue(new Error('Cette SIM n’est plus sur la fiche.')) })
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    nommer()
    enregistrer()
    expect(await screen.findByText('Cette SIM n’est plus sur la fiche.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Nom \*/)).toHaveValue('SANOU')
    expect(screen.queryByTestId('sim-deplacee')).not.toBeInTheDocument()
    expect(screen.getByText(/^Ce code agent est déjà celui de « TRAORÉ Moussa »/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: BOUTON })).toBeInTheDocument()
  })

  it('[TC-448-14] la prise annulée par un code libre : Enregistrer envoie la fiche SANS simDe', async () => {
    const onSubmit = vi.fn(async () => {})
    afficher({ onSubmit })
    nommer()
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    taper('Numéro agent', '')
    taper('Code agent', '1234567')
    enregistrer()
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]).toHaveLength(1)
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ codeAgent: '1234567' })
  })

  it('[TC-448-15] la dernière SIM de l’autre fiche, prise : « …sera supprimée à l’enregistrement. »', () => {
    afficher()
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    // La fiche d'Ali disparaîtra : le déplacement se confirme (réponse 4 du 15 décembre).
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer et supprimer la fiche' }))
    expect(screen.getByText('La fiche de KONÉ Ali sera supprimée à l’enregistrement.')).toBeInTheDocument()
  })
})

// Réponse 4 de l'utilisateur (15 décembre) : à la création aussi, « Déplacer la
// SIM dans cette fiche » se confirme quand l'autre fiche va disparaître —
// la même règle que la décision n° 1 du 14 décembre.
describe('TC-448 — la confirmation à la création', () => {
  it('[TC-448-25] la dernière SIM de l’autre fiche : le clic demande confirmation, ne prend rien, le focus va sur « Annuler le déplacement »', () => {
    afficher()
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(screen.getByRole('group', { name: 'Confirmer le déplacement' })).toHaveAccessibleDescription('La fiche de KONÉ Ali sera supprimée. Déplacer quand même ?')
    expect(screen.getByRole('button', { name: 'Annuler le déplacement' })).toHaveFocus()
    expect(screen.queryByText(/sera supprimée à l’enregistrement/)).toBeNull()
  })

  it('[TC-448-26] « Annuler le déplacement », ou Échap : rien n’est pris, le focus revient au bouton', () => {
    afficher()
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    fireEvent.click(screen.getByRole('button', { name: 'Annuler le déplacement' }))
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
    expect(screen.getByRole('button', { name: BOUTON })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Annuler le déplacement' }), { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
    expect(screen.getByRole('button', { name: BOUTON })).toHaveFocus()
    expect(screen.queryByText(/sera supprimée à l’enregistrement/)).toBeNull()
  })

  it('[TC-448-27] une SIM qui n’est pas la dernière se prend d’un clic, sans question', () => {
    afficher()
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
  })

  // Relecture du lot E4, mineur 3 : un chiffre effacé puis retapé ne rouvre pas
  // la question, qui prendrait le focus en pleine frappe.
  it('[TC-448-28] le code changé puis retapé : la question ne revient pas, le focus reste dans le champ', () => {
    afficher()
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    const champ = screen.getByLabelText('Code agent')
    champ.focus()
    taper('Code agent', '398112')
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
    taper('Code agent', '3981120')
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
    expect(screen.getByRole('button', { name: BOUTON })).toBeInTheDocument()
    expect(champ).toHaveFocus()
  })

  // Relecture du lot E4, mineur 8 : Échap dans la vraie fenêtre « Ajouter un
  // client » annule la question sans fermer la fenêtre.
  it('[TC-448-29] dans la fenêtre « Ajouter un client », Échap annule la question et la fenêtre reste ouverte', () => {
    render(<MemoryRouter>{avecContextes(<Clients />)}</MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un client' }))
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Annuler le déplacement' }), { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Confirmer le déplacement' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Ajouter un client' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: BOUTON })).toHaveFocus()
  })

  // Relecture du lot E4 (non tranché) : dans la zone d'alerte, la question
  // serait relue avec toute l'alerte, puis encore une fois avec le focus.
  it('[TC-448-30] la question n’est pas dans la zone d’alerte : elle n’est lue qu’une fois', () => {
    afficher()
    taper('Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: BOUTON }))
    const groupe = screen.getByRole('group', { name: 'Confirmer le déplacement' })
    expect(groupe.closest('[role="alert"]')).toBeNull()
    expect(screen.getByLabelText('Code agent')).not.toHaveAccessibleDescription(/Déplacer quand même/)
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

  it('[TC-448-16] le même numéro dans deux cases de la fiche : pas un doublon « ailleurs »', () => {
    afficher()
    nommer()
    taper('Numéro personnel', '61 00 00 01')
    taper('Numéro personnel 2', '61000001')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
  })

  it('[TC-448-17] sans « Ouvrir sa fiche » (page Formulaire) : le texte de repli (M-6)', () => {
    afficher({ onOuvrirFiche: null })
    taper('Numéro personnel', '70123456')
    expect(screen.getByRole('alert')).toHaveTextContent('Ouvrir sa fiche depuis la liste des clients pour la modifier.')
  })

  it('[TC-448-18] pendant l’enregistrement, la fiche qu’on crée n’est pas « un autre » porteur de son numéro (M-2)', () => {
    const onSubmit = vi.fn(() => new Promise(() => {}))
    const enfant = <ClientForm onSubmit={onSubmit} onOuvrirFiche={vi.fn()} />
    const avec = (clients) => (
      <AuthContext.Provider value={{ userProfile: { storeId: 'store-b' } }}>
        <ClientsContext.Provider value={{ clients }}>{enfant}</ClientsContext.Provider>
      </AuthContext.Provider>
    )
    const { rerender } = render(avec(FICHES))
    nommer()
    taper('Numéro personnel', '61000002')
    enregistrer()
    // La fiche en attente arrive dans la liste avant que l'envoi ne rende la main.
    rerender(avec([{ id: 'f-neuve', nom: 'SANOU', prenom: 'Issa', numeroPersonnel: '61000002' }, ...FICHES]))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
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

  const ouvrirLaCreation = async () => {
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: '87654321' } })
    fireEvent.click(await screen.findByRole('button', { name: /Enregistrer ce client/ }, { timeout: 3000 }))
    return screen.getByRole('dialog', { name: 'Enregistrer un client' })
  }

  it('[TC-448-19] Transaction, code d’une autre fiche : « Ouvrir sa fiche » prend la SIM TAPÉE, pas la principale (relecture du plan 8, I-1)', async () => {
    render(avecContextes(<TransactionForm clients={FICHES} onAddClient={vi.fn()} />))
    const fiche = await ouvrirLaCreation()
    taper('Numéro agent', '', within(fiche))
    taper('Code agent', '4082311', within(fiche))
    fireEvent.click(within(fiche).getByRole('button', { name: 'Ouvrir sa fiche pour la modifier' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enregistrer un client' })).not.toBeInTheDocument())

    fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Non Terminées' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(transactions.addTransaction).toHaveBeenCalled())
    expect(transactions.addTransaction.mock.calls[0][0]).toMatchObject({ clientId: 'f1', code: '4082311' })
  })

  it('[TC-448-20] Transaction, numéro personnel d’une autre fiche : pas de « Ouvrir sa fiche » qui choisirait sa SIM principale (I-1) — « C’est elle » à la place (plan 9)', async () => {
    render(avecContextes(<TransactionForm clients={FICHES} onAddClient={vi.fn()} />))
    const fiche = await ouvrirLaCreation()
    taper('Numéro personnel', '70123456', within(fiche))
    const alerte = within(fiche).getByRole('alert')
    expect(alerte).toHaveTextContent('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
    expect(within(alerte).queryByRole('button', { name: 'Ouvrir sa fiche pour la modifier' })).not.toBeInTheDocument()
    expect(within(alerte).getByRole('button', { name: 'C’est elle : ajouter la SIM à sa fiche' })).toBeInTheDocument()
  })
})

describe('TC-448 — la page Clients, une personne déjà connue (relecture du plan 9, M-2 et M-10)', () => {
  it('[TC-448-24] la fenêtre dit « Ajouter une SIM à sa fiche » ; après l’ajout, la page dit à quelle fiche', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'f3', nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '6660001', simId: 'n1' })
    render(<MemoryRouter>{avecContextes(<Clients />)}</MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un client' }))
    taper('Numéro personnel', '70123456')
    fireEvent.click(screen.getByRole('button', { name: 'C’est elle : ajouter la SIM à sa fiche' }))
    expect(screen.getByRole('dialog', { name: 'Ajouter une SIM à sa fiche' })).toBeInTheDocument()
    taper('Code agent', '6660001')
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la SIM' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('status')).toHaveTextContent('SIM ajoutée à la fiche de OUEDRAOGO Awa')
  })
})

describe('TC-448 — l’import des clients (relecture du plan 8, M-4)', () => {
  const monterClients = () => render(<MemoryRouter>{avecContextes(<Clients />)}</MemoryRouter>)

  it('[TC-448-21] deux lignes au même numéro personnel : la seconde n’est pas importée, et le message dit pourquoi', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'x' })
    monterClients()
    await expect(table.onImportClients([
      { nom: 'SANOU', prenom: 'Issa', numeroPersonnel: '61000003' },
      { nom: 'KABORE', prenom: 'Ali', numeroPersonnel: '61 00 00 03' },
    ])).rejects.toThrow('1 client(s) non importé(s) : Numéro personnel en double dans le fichier : 61 00 00 03.')
    expect(clientActions.addClient).toHaveBeenCalledTimes(1)
  })

  it('[TC-448-23] deux lignes au même numéro d’identité : la seconde n’est pas importée (plan 9)', async () => {
    clientActions.addClient.mockResolvedValue({ id: 'x' })
    monterClients()
    await expect(table.onImportClients([
      { nom: 'SANOU', prenom: 'Issa', numeroIdentite: 'B7654321' },
      { nom: 'KABORE', prenom: 'Ali', numeroIdentite: 'b 7654321' },
    ])).rejects.toThrow('1 client(s) non importé(s) : Numéro d’identité en double dans le fichier : b 7654321.')
    expect(clientActions.addClient).toHaveBeenCalledTimes(1)
  })

  it('[TC-448-22] une ligne refusée par addClient : sa raison est dans le message', async () => {
    clientActions.addClient.mockRejectedValue(new Error('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».'))
    monterClients()
    await expect(table.onImportClients([{ nom: 'SANOU', prenom: 'Issa', numeroPersonnel: '70123456' }]))
      .rejects.toThrow('1 client(s) non importé(s) : Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
  })
})

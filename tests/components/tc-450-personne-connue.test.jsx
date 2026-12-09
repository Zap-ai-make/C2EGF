import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'

/**
 * TC-450 — Une personne déjà connue : ajouter la SIM à sa fiche (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * section du 2026-12-09, plan 9).
 *
 * Comportement protégé : le numéro personnel ou le numéro d'identité d'une
 * fiche existante fait proposer « C'est elle : ajouter la SIM à sa fiche » ;
 * le formulaire passe alors à « Nouvelle SIM pour X », sans les champs de la
 * personne ; « Ajouter la SIM » envoie `dansLaFiche` (et `simDe` si la SIM a
 * été prise ailleurs). Pas de nom ni de prénom comme indice.
 */

const transactions = vi.hoisted(() => ({ addTransaction: vi.fn() }))
const FICHES = vi.hoisted(() => [
  {
    id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
    numeroPersonnel: '76000001', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE',
    sims: [
      { id: 'principale', codeAgent: '4082157', numeroAgent: '07123456' },
      { id: 's2', codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'PAUL' },
    ],
  },
  {
    id: 'f3', nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '5550001', numeroPersonnel: '70 12 34 56', numeroIdentite: 'B12345678',
    localite: 'Tanghin', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE',
  },
])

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
import TransactionForm from '../../src/components/transactions/TransactionForm.jsx'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'

const CEST_ELLE = 'C’est elle : ajouter la SIM à sa fiche'

const avecContextes = (enfant, clients = FICHES) => (
  <AuthContext.Provider value={{ userProfile: { storeId: 'store-b' } }}>
    <ClientsContext.Provider value={{ clients }}>{enfant}</ClientsContext.Provider>
  </AuthContext.Provider>
)
const afficher = ({ onSubmit = vi.fn(async () => {}), initialData = null } = {}) => render(avecContextes(
  <ClientForm onSubmit={onSubmit} initialData={initialData} onOuvrirFiche={vi.fn()} />,
))
const taper = (libelle, valeur, dans = screen) => fireEvent.change(dans.getByLabelText(libelle), { target: { value: valeur } })

beforeEach(() => {
  transactions.addTransaction.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('TC-450 — reconnaître la personne', () => {
  it('[TC-450-01] son numéro d’identité, écrit autrement : alerte, Enregistrer bloqué, « C’est elle »', () => {
    afficher()
    taper(/^Nom \*/, 'SANOU')
    taper(/^Prénom \*/, 'Issa')
    taper("Numéro d'identité", 'b 1234-5678')
    const alerte = screen.getByRole('alert')
    expect(alerte).toHaveTextContent('Ce numéro d’identité est déjà celui de « OUEDRAOGO Awa ».')
    expect(screen.getByLabelText("Numéro d'identité")).toHaveAttribute('aria-invalid', 'true')
    expect(within(alerte).getByRole('button', { name: CEST_ELLE })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-450-02] un nom et un prénom identiques ne sont pas un indice', () => {
    afficher()
    taper(/^Nom \*/, 'OUEDRAOGO')
    taper(/^Prénom \*/, 'Awa')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('[TC-450-03] en modification d’une fiche : pas de « C’est elle »', () => {
    afficher({ initialData: { id: 'f9', nom: 'SANOU', prenom: 'Issa' } })
    taper('Numéro personnel', '70123456')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CEST_ELLE })).not.toBeInTheDocument()
  })
})

describe('TC-450 — « Nouvelle SIM pour X »', () => {
  const versAwa = () => {
    taper(/^Nom \*/, 'SANOU')
    taper(/^Prénom \*/, 'Issa')
    taper('Numéro personnel', '70123456')
    fireEvent.click(screen.getByRole('button', { name: CEST_ELLE }))
  }

  it('[TC-450-04] le formulaire bascule : la personne se cache, la SIM reste ; « Ajouter la SIM » envoie dansLaFiche', async () => {
    const onSubmit = vi.fn(async () => {})
    afficher({ onSubmit })
    versAwa()
    expect(screen.getByText('Nouvelle SIM pour OUEDRAOGO Awa')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Nom \*/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Numéro personnel')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    taper('Code agent', '6660001')
    taper('Localité', 'Kossodo')
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la SIM' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      { codeAgent: '6660001', numeroAgent: '', localite: 'Kossodo', agentCommercial: '' },
      { dansLaFiche: 'f3' },
    ))
  })

  it('[TC-450-05] la SIM prise à une autre fiche : dansLaFiche ET simDe (elle y sera déplacée)', async () => {
    const onSubmit = vi.fn(async () => {})
    afficher({ onSubmit })
    versAwa()
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer la SIM dans cette fiche' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la SIM' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ codeAgent: '4082311' }),
      { dansLaFiche: 'f3', simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    ))
  })

  it('[TC-450-06] une SIM déjà sur sa fiche : l’alerte, sans « Déplacer » ni « sera supprimée », et rien ne part', () => {
    afficher()
    versAwa()
    taper('Code agent', '5550001')
    const alerte = screen.getByRole('alert')
    expect(alerte).toHaveTextContent('Ce code agent est déjà celui de « OUEDRAOGO Awa »')
    // Relecture du plan 9 : I-1 (faux avertissement), M-10 (on ne crée rien ici).
    expect(alerte).not.toHaveTextContent('sera supprimée')
    expect(alerte).not.toHaveTextContent('en créer une seconde')
    expect(screen.queryByRole('button', { name: 'Déplacer la SIM dans cette fiche' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajouter la SIM' })).toBeDisabled()
  })

  it('[TC-450-10] le focus suit : sur « Nouvelle SIM pour X » après « C’est elle », sur « C’est elle » après « Annuler » (I-2)', () => {
    afficher()
    versAwa()
    expect(document.activeElement).toHaveTextContent('Nouvelle SIM pour OUEDRAOGO Awa')
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: CEST_ELLE }))
  })

  it('[TC-450-11] « Déplacer » depuis une AUTRE fiche, puis « C’est elle » : la prise reste, dansLaFiche ET simDe (I-3)', async () => {
    const onSubmit = vi.fn(async () => {})
    afficher({ onSubmit })
    taper(/^Nom \*/, 'SANOU')
    taper(/^Prénom \*/, 'Issa')
    taper('Code agent', '4082311')
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer la SIM dans cette fiche' }))
    taper('Numéro personnel', '70123456')
    fireEvent.click(screen.getByRole('button', { name: CEST_ELLE }))
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la SIM' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ codeAgent: '4082311' }),
      { dansLaFiche: 'f3', simDe: { sourceId: 'f1', sourceSimId: 's2' } },
    ))
  })

  it('[TC-450-12] « Déplacer » depuis SA fiche, puis « C’est elle » : la prise est annulée, l’alerte revient, rien ne part (I-3)', () => {
    afficher()
    taper('Code agent', '5550001')
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer la SIM dans cette fiche' }))
    taper('Numéro personnel', '70123456')
    fireEvent.click(screen.getByRole('button', { name: CEST_ELLE }))
    expect(screen.queryByTestId('sim-deplacee')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Ce code agent est déjà celui de « OUEDRAOGO Awa »')
    expect(screen.getByLabelText('Localité')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Ajouter la SIM' })).toBeDisabled()
  })

  it('[TC-450-13] sa fiche disparaît entre-temps : retour à la création, avec le message (M-1)', async () => {
    const enfant = <ClientForm onSubmit={vi.fn()} onOuvrirFiche={vi.fn()} />
    const { rerender } = render(avecContextes(enfant))
    versAwa()
    rerender(avecContextes(enfant, FICHES.filter((f) => f.id !== 'f3')))
    expect(screen.queryByText('Nouvelle SIM pour OUEDRAOGO Awa')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Nom \*/)).toHaveValue('SANOU')
    expect(await screen.findByText('La fiche de OUEDRAOGO Awa n’existe plus.')).toBeInTheDocument()
  })

  it('[TC-450-14] l’identité désigne une fiche, le numéro personnel une autre : les deux dites, pas de « C’est elle » (M-4)', () => {
    afficher()
    taper("Numéro d'identité", 'B12345678')
    taper('Numéro personnel', '76000001')
    const alerte = screen.getByRole('alert')
    expect(alerte).toHaveTextContent('Ce numéro d’identité est déjà celui de « OUEDRAOGO Awa ».')
    expect(alerte).toHaveTextContent('Ce numéro personnel est déjà celui de « TRAORÉ Moussa ».')
    expect(within(alerte).queryByRole('button', { name: CEST_ELLE })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-450-07] sans code ni numéro agent : rien ne part, et le formulaire dit pourquoi', async () => {
    const onSubmit = vi.fn()
    afficher({ onSubmit })
    versAwa()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter la SIM' }))
    expect(await screen.findByText('Une SIM a besoin d’un code ou d’un numéro agent.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('[TC-450-08] « Annuler » revient à la création, la personne telle qu’elle était', () => {
    afficher()
    versAwa()
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.getByLabelText(/^Nom \*/)).toHaveValue('SANOU')
    expect(screen.getByRole('alert')).toHaveTextContent('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
  })

  it('[TC-450-09] Transaction : l’opération part sur la nouvelle SIM de la personne', async () => {
    const onAddClient = vi.fn(async (sim, options) => ({ id: options.dansLaFiche, nom: 'OUEDRAOGO', prenom: 'Awa', ...sim, orange: sim.numeroAgent, simId: 'n1' }))
    render(avecContextes(<TransactionForm clients={FICHES} onAddClient={onAddClient} />))
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: '87654321' } })
    fireEvent.click(await screen.findByRole('button', { name: /Enregistrer ce client/ }, { timeout: 3000 }))
    const fiche = screen.getByRole('dialog', { name: 'Enregistrer un client' })
    taper('Numéro personnel', '70123456', within(fiche))
    fireEvent.click(within(fiche).getByRole('button', { name: CEST_ELLE }))
    // La fenêtre change de titre au passage (« Ajouter une SIM à sa fiche ») : on attend qu'elle se ferme.
    expect(screen.getByRole('dialog', { name: 'Ajouter une SIM à sa fiche' })).toBeInTheDocument()
    fireEvent.click(within(fiche).getByRole('button', { name: 'Ajouter la SIM' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onAddClient).toHaveBeenCalledWith(expect.objectContaining({ numeroAgent: '87654321' }), { dansLaFiche: 'f3' })
    // Le nom comme partout ailleurs : NOM Prénom (relecture du plan 9, M-3).
    expect(await screen.findByText('SIM ajoutée à la fiche de OUEDRAOGO Awa')).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Saisir le montant'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Dépôt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Non Terminées' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(transactions.addTransaction).toHaveBeenCalled())
    expect(transactions.addTransaction.mock.calls[0][0]).toMatchObject({ clientId: 'f3', code: '87654321' })
  })
})

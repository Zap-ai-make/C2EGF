import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

/**
 * TC-475 — « Modifier la fiche », puis « Retour à la liste » : la liste
 * retrouvée telle qu'on l'a laissée (audit du 14 décembre, UI-09, M-2).
 *
 * Le formulaire remplaçait la liste : le focus restait sur un bouton disparu,
 * et le retour remontait une liste neuve — recherche et page perdues.
 */

const FICHES = [
  { id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', orange: '4082157', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' },
  { id: 'f2', nom: 'KONÉ', prenom: 'Ali', codeAgent: '3981120', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' },
]

vi.mock('../../src/hooks/useExcelOperations', () => ({
  useExcelOperations: () => ({ isImporting: false, fileInputRef: { current: null }, handleExport: vi.fn(), handleImportClick: vi.fn(), handleFileImport: vi.fn() }),
}))
vi.mock('../../src/components/clients/HistoriqueClientPanel', () => ({ default: () => null }))

import Clients from '../../src/pages/Clients.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { ThemeProvider } from '../../src/context/ThemeContext.jsx'
import { lignesSim } from '../../src/utils/simsFiche.js'

const monter = () => render(
  <ThemeProvider>
    <AuthContext.Provider value={{ activeStore: { id: 'store-b', name: 'C2EGF 10YAAR' }, userProfile: { storeId: 'store-b' } }}>
      <ClientsContext.Provider value={{ clients: FICHES, lignes: lignesSim(FICHES), addClient: vi.fn(), editClient: vi.fn(), commandeSim: vi.fn() }}>
        <Clients />
      </ClientsContext.Provider>
    </AuthContext.Provider>
  </ThemeProvider>,
)

const recherche = () => screen.getByPlaceholderText(/Rechercher nom/)

describe('TC-475 — modifier une fiche, puis revenir', () => {
  it('[TC-475-01] le focus entre dans le formulaire ; au retour, la recherche reste et le focus revient sur « Détails »', async () => {
    monter()
    fireEvent.change(recherche(), { target: { value: 'KONÉ' } })
    const ligne = screen.getAllByRole('row').find((r) => r.textContent.includes('KONÉ'))
    fireEvent.click(within(ligne).getByRole('button', { name: 'Détails' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier la fiche' }))

    const edition = await screen.findByRole('region', { name: 'Modifier la fiche' })
    await waitFor(() => expect(edition).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    expect(recherche()).toHaveValue('KONÉ')
    const revenue = screen.getAllByRole('row').find((r) => r.textContent.includes('KONÉ'))
    await waitFor(() => expect(within(revenue).getByRole('button', { name: 'Détails' })).toHaveFocus())
  })

  // Relecture du lot E4, mineur 1. Venue d'une SIM, la page est déjà centrée
  // sur elle : le focus de la section ne doit pas la ramener en haut. Venue de
  // la fiche, le focus garde son défilement ordinaire vers le formulaire.
  const ouvrir = async (bouton) => {
    const ligne = screen.getAllByRole('row').find((r) => r.textContent.includes('KONÉ'))
    fireEvent.click(within(ligne).getByRole('button', { name: 'Détails' }))
    fireEvent.click(await screen.findByRole('button', { name: bouton }))
    const edition = await screen.findByRole('region', { name: 'Modifier la fiche' })
    await waitFor(() => expect(edition).toHaveFocus())
    return edition
  }
  const appelsSur = (focus, element) => focus.mock.calls.filter((_, i) => focus.mock.contexts[i] === element)

  it('[TC-475-02] « Modifier » sur une SIM : le focus de la section ne défait pas le défilement vers la SIM', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      monter()
      const edition = await ouvrir(/^Modifier la SIM/)
      expect(appelsSur(focus, edition)).toEqual([[{ preventScroll: true }]])
    } finally {
      focus.mockRestore()
    }
  })

  it('[TC-475-03] « Modifier la fiche » : la section vient à l’écran comme d’ordinaire', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      monter()
      const edition = await ouvrir('Modifier la fiche')
      expect(appelsSur(focus, edition)).toEqual([[{ preventScroll: false }]])
    } finally {
      focus.mockRestore()
    }
  })
})

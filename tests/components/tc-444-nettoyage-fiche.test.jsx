import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

/**
 * TC-444 — Ce qui est déjà dans Détails n'est plus répété ailleurs (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md) :
 * « Modifier » quitte le tableau des clients, le code de liaison Oxygen quitte
 * l'historique.
 */

vi.mock('../../src/services/liaisonOxygenService.js', () => ({ genererCodeLiaison: vi.fn(), LIAISON_OXYGEN_ACTIVE: true }))
const useHistoriqueClient = vi.fn(() => ({
  enCours: [], lignes: [], totaux: null, etat: 'pret', erreur: null, encore: false, chargerPlus: vi.fn(), reessayer: vi.fn(),
}))
vi.mock('../../src/hooks/useHistoriqueClient.js', () => ({ useHistoriqueClient }))
vi.mock('../../src/services/simService.js', () => ({ executerCommandeSim: vi.fn() }))
vi.mock('../../src/hooks/useExcelOperations', () => ({
  useExcelOperations: () => ({ isImporting: false, fileInputRef: { current: null }, handleExport: vi.fn(), handleImportClick: vi.fn(), handleFileImport: vi.fn() }),
}))

const { default: ClientsTable } = await import('../../src/components/ClientsTable.jsx')
const { default: HistoriqueClientPanel } = await import('../../src/components/clients/HistoriqueClientPanel.jsx')
const { default: DetailsFichePanel } = await import('../../src/components/clients/DetailsFichePanel.jsx')
const { AuthContext } = await import('../../src/context/AuthContext.jsx')
const { ThemeProvider } = await import('../../src/context/ThemeContext.jsx')
const { lignesSim } = await import('../../src/utils/simsFiche.js')

const AWA = {
  id: 'f2', nom: 'ZONGO', prenom: 'Awa', codeAgent: '4100587', numeroAgent: '', orange: '4100587',
  registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '20/11/2026',
}
const AUTH = { activeStore: { id: 'store-b', name: 'C2EGF 10YAAR' }, userProfile: { storeId: 'store-b' } }

describe('TC-444 — nettoyage de la fiche', () => {
  it('[TC-444-01] le tableau des clients de la caisse : Détails et Supprimer, pas Modifier ; Détails › Modifier la fiche ouvre toujours le formulaire', () => {
    const onEdit = vi.fn()
    render(
      <ThemeProvider>
        <AuthContext.Provider value={AUTH}>
          <ClientsTable clients={lignesSim([AWA])} fiches={[AWA]} onEdit={onEdit} onRetirer={vi.fn(async () => {})} onImportClients={vi.fn()} onAddClient={vi.fn()} />
        </AuthContext.Provider>
      </ThemeProvider>,
    )
    const ligne = screen.getAllByRole('row').find((r) => r.textContent.includes('ZONGO'))
    expect(within(ligne).getByRole('button', { name: 'Détails' })).toBeInTheDocument()
    expect(within(ligne).getByRole('button', { name: 'Supprimer' })).toBeInTheDocument()
    expect(within(ligne).queryByRole('button', { name: 'Modifier' })).toBeNull()

    fireEvent.click(within(ligne).getByRole('button', { name: 'Détails' }))
    fireEvent.click(screen.getByRole('button', { name: 'Modifier la fiche' }))
    expect(onEdit).toHaveBeenCalledWith(AWA, null)
  })

  it('[TC-444-02] l’historique d’un agent ne porte plus le code de liaison ; Détails le porte', () => {
    const { unmount } = render(<HistoriqueClientPanel client={AWA} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Code de liaison Oxygen/ })).toBeNull()
    unmount()
    render(<DetailsFichePanel fiche={AWA} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Code de liaison Oxygen/ })).toBeInTheDocument()
  })
})

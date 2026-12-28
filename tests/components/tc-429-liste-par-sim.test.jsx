import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * TC-429 — la liste des clients, une ligne par SIM
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « L'écran »).
 *
 * Comportement protégé :
 *   - une ligne par SIM, chacune avec sa boutique et sa localité ;
 *   - ni numéro d'identité ni numéro personnel au tableau ;
 *   - un repère « N SIM » sur les lignes d'une même personne ;
 *   - Supprimer retire CETTE SIM, et seule la boutique qui l'a enregistrée le
 *     peut ; sur la dernière SIM, le dialogue annonce la suppression de la fiche ;
 *   - le patron de C2EGF a Détails et Supprimer, pas Modifier.
 */

const { executerCommandeSim, ecouterTout } = vi.hoisted(() => ({ executerCommandeSim: vi.fn(), ecouterTout: vi.fn() }))
vi.mock('../../src/services/simService.js', () => ({ executerCommandeSim }))
vi.mock('../../src/services/firestore.js', () => ({ firestoreService: { subscribeToAllClients: ecouterTout } }))
vi.mock('../../src/hooks/useExcelOperations', () => ({
  useExcelOperations: () => ({ isImporting: false, fileInputRef: { current: null }, handleExport: vi.fn(), handleImportClick: vi.fn(), handleFileImport: vi.fn() }),
}))
vi.mock('../../src/components/clients/HistoriqueClientPanel', () => ({ default: () => null }))

import ClientsTable from '../../src/components/ClientsTable.jsx'
import PatronClients from '../../src/pages/admin/PatronClients.jsx'
import RetirerSimDialog from '../../src/components/clients/RetirerSimDialog.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'
import { oublierPatron } from '../../src/services/reservePatron.js'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { ThemeProvider } from '../../src/context/ThemeContext.jsx'
import { appliquerGeste, lignesSim } from '../../src/utils/simsFiche.js'
import { TABLE_HEADERS } from '../../src/constants'

const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  numeroIdentite: 'B12345678', numeroPersonnel: '70112233',
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const B = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }
const ajout = (simId, codeAgent, localite) => ({ action: 'ajouter', simId, sim: { codeAgent, numeroAgent: '', localite, agentCommercial: 'P' }, dateAjout: '01/12/2026' })
const FICHE = { id: 'f1', ...appliquerGeste(appliquerGeste(MOUSSA, ajout('s2', '4082311', 'Tanghin'), { boutique: B }).fiche, ajout('s3', '4090012', 'Pissy'), { boutique: { storeId: 'store-c', storeName: 'C2EGF SIEGE' } }).fiche }
const AWA = { id: 'f2', nom: 'ZONGO', prenom: 'Awa', codeAgent: '4100587', numeroAgent: '', orange: '4100587', localite: 'Gounghin', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '20/11/2026' }
const FICHES = [FICHE, AWA]
const LIGNES = lignesSim(FICHES)

const AUTH = { activeStore: { id: 'store-b', name: 'C2EGF 10YAAR' }, userProfile: { storeId: 'store-b' } }

const monterCaisse = (props = {}) => render(
  <ThemeProvider>
    <AuthContext.Provider value={AUTH}>
      <ClientsTable clients={LIGNES} fiches={FICHES} onEdit={vi.fn()} onRetirer={vi.fn(async () => {})} onImportClients={vi.fn()} onAddClient={vi.fn()} {...props} />
    </AuthContext.Provider>
  </ThemeProvider>,
)

const lignesDuCorps = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

beforeEach(() => {
  // L'annuaire du patron se garde d'un écran à l'autre (TC-587).
  oublierPatron()
  executerCommandeSim.mockReset()
  executerCommandeSim.mockResolvedValue({ success: true })
})

describe('TC-429 — la liste de la caisse', () => {
  it('[TC-429-01] une fiche à trois SIM donne trois lignes, chacune avec sa localité et sa boutique', () => {
    monterCaisse()
    const lignes = lignesDuCorps()
    expect(lignes).toHaveLength(4)
    expect(lignes[0].textContent).toContain('C2EGF SANKARIARE')
    expect(lignes[0].textContent).toContain('Sankaryaré')
    expect(lignes[1].textContent).toContain('C2EGF 10YAAR')
    expect(lignes[1].textContent).toContain('4082311')
    expect(lignes[1].textContent).toContain('Tanghin')
    expect(lignes[2].textContent).toContain('Pissy')
  })

  it('[TC-429-02] les colonnes Numéro d\'identité et Numéro personnel ont disparu', () => {
    monterCaisse()
    expect(TABLE_HEADERS.map((h) => h.key)).not.toContain('numeroIdentite')
    expect(TABLE_HEADERS.map((h) => h.key)).not.toContain('numeroPersonnel')
    expect(screen.queryByText('B12345678')).toBeNull()
    expect(screen.queryByText('70112233')).toBeNull()
  })

  it('[TC-429-03] la pastille « 3 SIM » apparaît sur les trois lignes, pas sur une fiche à une SIM', () => {
    monterCaisse()
    const lignes = lignesDuCorps()
    expect(lignes.slice(0, 3).every((l) => l.textContent.includes('3 SIM'))).toBe(true)
    expect(lignes[3].textContent).not.toContain('SIM')
  })

  it('[TC-429-04] Supprimer est actif sur les SIM de la boutique courante, grisé sur les autres', () => {
    monterCaisse()
    const supprimer = (ligne) => within(ligne).getByRole('button', { name: 'Supprimer' })
    const [l1, l2, l3, l4] = lignesDuCorps()
    expect(supprimer(l1)).toBeDisabled()
    expect(supprimer(l1)).toHaveAttribute('title', 'Seule la boutique qui a enregistré cette SIM peut la supprimer')
    // La raison est lisible sans la souris (audit du 14 décembre, UI-09, M-12).
    expect(supprimer(l1)).toHaveAccessibleDescription('Seule la boutique qui a enregistré cette SIM peut la supprimer')
    expect(supprimer(l2)).toBeEnabled()
    expect(supprimer(l3)).toBeDisabled()
    expect(supprimer(l4)).toBeEnabled()
  })

  it('[TC-429-05] confirmer Supprimer retire CETTE SIM ; sur la dernière, le dialogue annonce la suppression de la fiche', async () => {
    const onRetirer = vi.fn(async () => {})
    monterCaisse({ onRetirer })
    fireEvent.click(within(lignesDuCorps()[1]).getByRole('button', { name: 'Supprimer' }))
    const dialogue = await screen.findByTestId('retirer-sim-dialog')
    expect(dialogue.textContent).toContain('Supprimer la SIM 4082311 de TRAORÉ Moussa ?')
    expect(dialogue.textContent).not.toContain('La fiche sera supprimée.')
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(onRetirer).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1', simId: 's2' })))
    await waitFor(() => expect(screen.queryByTestId('retirer-sim-dialog')).toBeNull())

    fireEvent.click(within(lignesDuCorps()[3]).getByRole('button', { name: 'Supprimer' }))
    expect((await screen.findByTestId('retirer-sim-dialog')).textContent).toContain('La fiche sera supprimée.')
  })

  it('[TC-429-07] Détails sur une ligne ouvre la fiche entière, et Retirer y vise la SIM choisie', async () => {
    const onRetirer = vi.fn(async () => {})
    monterCaisse({ onRetirer })
    fireEvent.click(within(lignesDuCorps()[2]).getByRole('button', { name: 'Détails' }))
    const panneau = await screen.findByTestId('details-fiche-panel')
    const cartes = within(panneau).getAllByTestId('carte-sim')
    expect(cartes).toHaveLength(3)
    fireEvent.click(within(cartes[1]).getByRole('button', { name: 'Supprimer la SIM 4082311' }))
    const dialogue = await screen.findByTestId('retirer-sim-dialog')
    expect(dialogue.textContent).toContain('Supprimer la SIM 4082311 de TRAORÉ Moussa ?')
  })

  it('[TC-429-08] la dernière SIM se supprime par la boutique de la FICHE, même ajoutée par une autre', () => {
    const seuleS2 = { id: 'f3', ...appliquerGeste(appliquerGeste(MOUSSA, ajout('s2', '4082311', 'Tanghin'), { boutique: B }).fiche, { action: 'retirer', simId: 'principale' }).fiche }
    const [ligne] = lignesSim([seuleS2])
    expect(ligne.registeredStoreName).toBe('C2EGF 10YAAR')
    monterCaisse({ clients: [ligne], fiches: [seuleS2] })
    expect(within(lignesDuCorps()[0]).getByRole('button', { name: 'Supprimer' })).toBeDisabled()
  })

  it('[TC-429-06] chercher un code n\'affiche que la ligne de cette SIM', async () => {
    monterCaisse()
    fireEvent.change(screen.getByRole('textbox', { name: 'Rechercher un client' }), { target: { value: '4090012' } })
    await waitFor(() => expect(lignesDuCorps()).toHaveLength(1))
    expect(lignesDuCorps()[0].textContent).toContain('Pissy')
  })
})

describe('TC-429 — l\'écran du patron', () => {
  const monterPatron = () => {
    ecouterTout.mockImplementation((cb) => { cb(FICHES); return () => {} })
    return render(<MemoryRouter><PatronClients /></MemoryRouter>)
  }

  it('[TC-429-10] une ligne par SIM, Détails et Supprimer présents sans Modifier ; autant de cellules que d\'en-têtes', async () => {
    monterPatron()
    await waitFor(() => expect(lignesDuCorps()).toHaveLength(4))
    const entetes = within(screen.getAllByRole('rowgroup')[0]).getAllByRole('columnheader')
    expect(entetes.at(-1).textContent).toBe('Actions')
    const premiere = lignesDuCorps()[0]
    expect(within(premiere).getAllByRole('cell')).toHaveLength(entetes.length)
    expect(within(premiere).getByRole('button', { name: 'Détails' })).toBeInTheDocument()
    expect(within(premiere).getByRole('button', { name: 'Supprimer' })).toBeEnabled()
    expect(within(premiere).queryByRole('button', { name: 'Modifier' })).toBeNull()
  })

  it('[TC-429-11] le patron retire une SIM d\'une autre boutique, en direct', async () => {
    monterPatron()
    await waitFor(() => expect(lignesDuCorps()).toHaveLength(4))
    fireEvent.click(within(lignesDuCorps()[2]).getByRole('button', { name: 'Supprimer' }))
    const dialogue = await screen.findByTestId('retirer-sim-dialog')
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(executerCommandeSim).toHaveBeenCalledWith({
      commandeId: expect.any(String), action: 'retirer', clientId: 'f1', simId: 's3',
    }))
  })

  // Audit du 14 décembre, UI-08 : `genererCodeLiaison` refuse le patron ; le
  // bouton ne pouvait qu'échouer, et recevait le focus à l'ouverture.
  it('[TC-429-12] les Détails du patron n’ont pas de bouton « Code de liaison Oxygen »', async () => {
    monterPatron()
    await waitFor(() => expect(lignesDuCorps()).toHaveLength(4))
    fireEvent.click(within(lignesDuCorps()[0]).getByRole('button', { name: 'Détails' }))
    const panneau = await screen.findByTestId('details-fiche-panel')
    expect(within(panneau).queryByRole('button', { name: 'Code de liaison Oxygen' })).toBeNull()
  })

  it('[TC-429-13] celles de la caisse le gardent', async () => {
    monterCaisse({})
    fireEvent.click(within(lignesDuCorps()[0]).getByRole('button', { name: 'Détails' }))
    const panneau = await screen.findByTestId('details-fiche-panel')
    expect(within(panneau).getByRole('button', { name: 'Code de liaison Oxygen' })).toBeInTheDocument()
  })
})

// Audit du 14 décembre, UI-09 (M-1 de l'interface).
describe('TC-429 — retirer une SIM, la suite', () => {
  it('[TC-429-14] l’erreur d’une SIM ne reste pas affichée pour la suivante', async () => {
    const [premiere, seconde] = lignesSim([FICHE])
    const refuser = vi.fn(async () => { throw new Error('Refus pour la première.') })
    const { rerender } = render(<RetirerSimDialog ligne={premiere} onConfirmer={refuser} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
    expect(await screen.findByText('Refus pour la première.')).toBeInTheDocument()
    rerender(<RetirerSimDialog ligne={seconde} onConfirmer={refuser} onClose={vi.fn()} />)
    expect(screen.queryByText('Refus pour la première.')).toBeNull()
  })

  it('[TC-429-15] réussi depuis les Détails : le panneau, resté ouvert, le dit', async () => {
    monterCaisse({})
    fireEvent.click(within(lignesDuCorps()[2]).getByRole('button', { name: 'Détails' }))
    const panneau = await screen.findByTestId('details-fiche-panel')
    fireEvent.click(within(within(panneau).getAllByTestId('carte-sim')[1]).getByRole('button', { name: 'Supprimer la SIM 4082311' }))
    fireEvent.click(within(await screen.findByTestId('retirer-sim-dialog')).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(within(panneau).getByRole('status')).toHaveTextContent('SIM 4082311 supprimée.'))
  })

  // Relecture du lot E4, mineur 4 : « Ajouter une SIM » ferme les Détails le
  // temps de la saisie ; rouverts, ils ne redisent pas l'ancien retrait.
  it('[TC-429-16] après « Ajouter une SIM », les Détails rouverts n’annoncent plus la SIM supprimée avant', async () => {
    render(
      <ThemeProvider>
        <AuthContext.Provider value={AUTH}>
          <ClientsContext.Provider value={{ clients: FICHES, commandeSim: vi.fn() }}>
            <ClientsTable clients={LIGNES} fiches={FICHES} onEdit={vi.fn()} onRetirer={vi.fn(async () => {})} onImportClients={vi.fn()} onAddClient={vi.fn()} />
          </ClientsContext.Provider>
        </AuthContext.Provider>
      </ThemeProvider>,
    )
    fireEvent.click(within(lignesDuCorps()[2]).getByRole('button', { name: 'Détails' }))
    const panneau = await screen.findByTestId('details-fiche-panel')
    fireEvent.click(within(within(panneau).getAllByTestId('carte-sim')[1]).getByRole('button', { name: 'Supprimer la SIM 4082311' }))
    fireEvent.click(within(await screen.findByTestId('retirer-sim-dialog')).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(within(panneau).getByRole('status')).toHaveTextContent('SIM 4082311 supprimée.'))

    fireEvent.click(within(panneau).getByRole('button', { name: /Ajouter une SIM/ }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Ajouter une SIM' })).getByRole('button', { name: 'Annuler' }))
    const rouvert = await screen.findByTestId('details-fiche-panel')
    expect(within(rouvert).getByRole('status')).toBeEmptyDOMElement()
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

/**
 * TC-442 — Détails › « + Ajouter une SIM » ouvre une petite fenêtre, et une
 * SIM portée par une autre fiche s'y déplace d'un clic (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 */

const { executerCommandeSim } = vi.hoisted(() => ({ executerCommandeSim: vi.fn() }))
vi.mock('../../src/services/simService.js', () => ({ executerCommandeSim }))
vi.mock('../../src/hooks/useExcelOperations', () => ({
  useExcelOperations: () => ({ isImporting: false, fileInputRef: { current: null }, handleExport: vi.fn(), handleImportClick: vi.fn(), handleFileImport: vi.fn() }),
}))
vi.mock('../../src/components/clients/HistoriqueClientPanel', () => ({ default: () => null }))

import ClientsTable from '../../src/components/ClientsTable.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { ThemeProvider } from '../../src/context/ThemeContext.jsx'
import { appliquerGeste, lignesSim } from '../../src/utils/simsFiche.js'

const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const B = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }
const ajout = (simId, codeAgent, localite) => ({ action: 'ajouter', simId, sim: { codeAgent, numeroAgent: '', localite, agentCommercial: 'P' }, dateAjout: '01/12/2026' })
const FICHE_MOUSSA = { id: 'f1', ...appliquerGeste(appliquerGeste(MOUSSA, ajout('s2', '4082311', 'Tanghin'), { boutique: B }).fiche, ajout('s3', '4090012', 'Pissy'), { boutique: B }).fiche }
const AWA = { id: 'f2', nom: 'ZONGO', prenom: 'Awa', codeAgent: '4100587', numeroAgent: '', orange: '4100587', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '20/11/2026' }
const ALI = { id: 'f3', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SIEGE' }
const FICHES = [FICHE_MOUSSA, AWA, ALI]

const AUTH = { activeStore: { id: 'store-b', name: 'C2EGF 10YAAR' }, userProfile: { storeId: 'store-b' } }
let commandeSim

const monter = () => render(
  <ThemeProvider>
    <AuthContext.Provider value={AUTH}>
      <ClientsContext.Provider value={{ clients: FICHES, commandeSim }}>
        <ClientsTable clients={lignesSim(FICHES)} fiches={FICHES} onEdit={vi.fn()} onRetirer={vi.fn(async () => {})} onImportClients={vi.fn()} onAddClient={vi.fn()} />
      </ClientsContext.Provider>
    </AuthContext.Provider>
  </ThemeProvider>,
)

/** Ouvre Détails sur la ligne qui contient `texte`, puis « + Ajouter une SIM ». */
const ouvrirAjout = (texte) => {
  const ligne = screen.getAllByRole('row').find((r) => r.textContent.includes(texte))
  fireEvent.click(within(ligne).getByRole('button', { name: 'Détails' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Ajouter une SIM' }))
  return screen.getByTestId('ajouter-sim-dialog')
}
const taper = (fenetre, libelle, valeur) => fireEvent.change(within(fenetre).getByLabelText(libelle), { target: { value: valeur } })

beforeEach(() => {
  commandeSim = vi.fn(async () => ({ simId: 'n1' }))
})

describe('TC-442 — Ajouter une SIM, Déplacer vers cette fiche', () => {
  it('[TC-442-01] Détails › + Ajouter une SIM ouvre la fenêtre « Ajouter une SIM », pas le formulaire', () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    expect(within(fenetre).getByText('Ajouter une SIM')).toBeInTheDocument()
    expect(within(fenetre).getByText('ZONGO Awa')).toBeInTheDocument()
    expect(screen.queryByTestId('details-fiche-panel')).toBeNull()
  })

  it('[TC-442-02] Ajouter envoie ajouter avec les quatre champs, puis ferme', async () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '4200001')
    taper(fenetre, 'Localité', 'Pissy')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(screen.queryByTestId('ajouter-sim-dialog')).toBeNull())
    expect(commandeSim).toHaveBeenCalledWith({
      action: 'ajouter', clientId: 'f2', sim: { codeAgent: '4200001', numeroAgent: '', localite: 'Pissy', agentCommercial: '' },
    })
  })

  it('[TC-442-03] un code d’une autre fiche : alerte, « Déplacer vers cette fiche », « La fiche de KONÉ Ali sera supprimée. » ; Ajouter bloqué', () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '3981120')
    expect(within(fenetre).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(fenetre).getByText('La fiche de KONÉ Ali sera supprimée.')).toBeInTheDocument()
    expect(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' })).toBeEnabled()
    expect(within(fenetre).getByRole('button', { name: 'Ajouter' })).toBeDisabled()
  })

  it('[TC-442-04] un code d’une autre SIM de la fiche ouverte : alerte sans bouton Déplacer', () => {
    monter()
    const fenetre = ouvrirAjout('Sankaryaré')
    taper(fenetre, 'Code agent', '4090012')
    expect(within(fenetre).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de TRAORÉ Moussa.')
    expect(within(fenetre).queryByRole('button', { name: 'Déplacer vers cette fiche' })).toBeNull()
  })

  it('[TC-442-05] Déplacer envoie deplacer avec la localité tapée, montre la SIM déplacée, animée, et ferme après 600 ms', async () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '4082311')
    taper(fenetre, 'Localité', 'Kossodo')
    expect(within(fenetre).queryByText(/sera supprimée/)).toBeNull()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))

    const deplacee = await within(fenetre).findByText('SIM 4082311 déplacée depuis la fiche de TRAORÉ Moussa.')
    expect(deplacee.className).toContain('motion-safe:animate-migration-sim')
    expect(commandeSim).toHaveBeenCalledWith({
      action: 'deplacer', clientId: 'f2', sourceId: 'f1', sourceSimId: 's2', sim: { localite: 'Kossodo', agentCommercial: '' },
    })
    expect(screen.getByTestId('ajouter-sim-dialog')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('ajouter-sim-dialog')).toBeNull(), { timeout: 2000 })
  })

  it('[TC-442-06] un refus du déplacement s’affiche, la fenêtre reste ouverte', async () => {
    commandeSim = vi.fn(async () => { throw Object.assign(new Error('Cette SIM n’est plus sur la fiche.'), { code: 'SIM_INCONNUE' }) })
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '4082311')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    expect(await within(fenetre).findByText('Cette SIM n’est plus sur la fiche.')).toBeInTheDocument()
    expect(screen.getByTestId('ajouter-sim-dialog')).toBeInTheDocument()
    expect(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' })).toBeEnabled()
  })

  it('[TC-442-07] un refus du premier porteur ne reste pas sous le bouton du second', async () => {
    commandeSim = vi.fn(async () => { throw Object.assign(new Error('Refus pour TRAORÉ.'), { code: 'SIM_DEJA_PRISE' }) })
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '4082311')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    expect(await within(fenetre).findByText('Refus pour TRAORÉ.')).toBeInTheDocument()
    taper(fenetre, 'Code agent', '3981120')
    expect(within(fenetre).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(fenetre).queryByText('Refus pour TRAORÉ.')).toBeNull()
  })

  it('[TC-442-08] la SIM déplacée s’annonce (role status) et prend le focus, le bouton cliqué ayant disparu', async () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '4082311')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    const statut = await within(fenetre).findByRole('status')
    expect(statut).toHaveTextContent('SIM 4082311 déplacée depuis la fiche de TRAORÉ Moussa.')
    expect(document.activeElement).toBe(statut)
  })
})

// Décision de l'utilisateur du 14 décembre (audit, point 1) : quand l'autre
// fiche va disparaître, le déplacement se confirme. Dans ce cas seulement.
describe('TC-442 — la confirmation quand l’autre fiche disparaît', () => {
  const versLaDerniere = () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '3981120')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    return fenetre
  }

  it('[TC-442-09] le premier clic demande confirmation, sans rien envoyer ; le focus va sur « Annuler le déplacement »', () => {
    const fenetre = versLaDerniere()
    expect(commandeSim).not.toHaveBeenCalled()
    expect(within(fenetre).getByText('La fiche de KONÉ Ali sera supprimée. Déplacer quand même ?')).toBeInTheDocument()
    expect(within(fenetre).getByRole('button', { name: 'Annuler le déplacement' })).toHaveFocus()
    expect(within(fenetre).getByRole('button', { name: 'Déplacer et supprimer la fiche' })).toBeEnabled()
  })

  it('[TC-442-10] confirmé : le déplacement part', async () => {
    const fenetre = versLaDerniere()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer et supprimer la fiche' }))
    expect(await within(fenetre).findByText('SIM 3981120 déplacée depuis la fiche de KONÉ Ali.')).toBeInTheDocument()
    expect(commandeSim).toHaveBeenCalledWith({
      action: 'deplacer', clientId: 'f2', sourceId: 'f3', sourceSimId: 'principale', sim: { localite: '', agentCommercial: '' },
    })
  })

  it('[TC-442-11] « Annuler le déplacement » : rien ne part, le focus revient sur « Déplacer vers cette fiche »', () => {
    const fenetre = versLaDerniere()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Annuler le déplacement' }))
    expect(commandeSim).not.toHaveBeenCalled()
    expect(within(fenetre).queryByText(/Déplacer quand même/)).toBeNull()
    expect(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' })).toHaveFocus()
  })
})

// Relecture du lot E3, M-4.
describe('TC-442 — la confirmation, au clavier et au lecteur d’écran', () => {
  const versLaDerniere = () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '3981120')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    return fenetre
  }

  it('[TC-442-12] la question est la description du groupe : le lecteur d’écran la lit', () => {
    const fenetre = versLaDerniere()
    expect(within(fenetre).getByRole('group', { name: 'Confirmer le déplacement' }))
      .toHaveAccessibleDescription('La fiche de KONÉ Ali sera supprimée. Déplacer quand même ?')
  })

  it('[TC-442-13] Échap annule le déplacement seul : la fenêtre et le code restent', () => {
    const fenetre = versLaDerniere()
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(screen.getByTestId('ajouter-sim-dialog')).toBeInTheDocument()
    expect(within(fenetre).queryByText(/Déplacer quand même/)).toBeNull()
    expect(within(fenetre).getByLabelText('Code agent')).toHaveValue('3981120')
    expect(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' })).toHaveFocus()
  })

  it('[TC-442-14] une erreur d’avant ne reste pas sous la nouvelle confirmation', async () => {
    commandeSim = vi.fn(async () => { throw Object.assign(new Error('Cette SIM n’est plus sur la fiche.'), { code: 'SIM_INCONNUE' }) })
    const fenetre = versLaDerniere()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer et supprimer la fiche' }))
    expect(await within(fenetre).findByText('Cette SIM n’est plus sur la fiche.')).toBeInTheDocument()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    expect(within(fenetre).queryByText('Cette SIM n’est plus sur la fiche.')).toBeNull()
  })
})

// Audit du 14 décembre, UI-09 (M-10) : un refus se dit dans la couleur de
// l'échec (`danger`), pas dans celle de l'argent qui sort (`outflow`).
describe('TC-442 — la couleur d’un refus', () => {
  it('[TC-442-15] l’alerte de doublon et son champ sont en `danger`', () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '3981120')
    expect(within(fenetre).getByRole('alert').className).toContain('text-danger')
    expect(within(fenetre).getByLabelText('Code agent').className).toContain('border-danger')
    expect(fenetre.innerHTML).not.toContain('outflow')
  })
})

// Audit du 14 décembre, UI-09 (M-3) : l'alerte était sous les champs, reliée à aucun.
describe('TC-442 — l’alerte, reliée aux champs', () => {
  it('[TC-442-16] le code en doublon est invalide et décrit par l’alerte', () => {
    monter()
    const fenetre = ouvrirAjout('ZONGO')
    taper(fenetre, 'Code agent', '3981120')
    const champ = within(fenetre).getByLabelText('Code agent')
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveAccessibleDescription('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(fenetre).getByLabelText('Localité')).not.toHaveAttribute('aria-invalid')
  })
})

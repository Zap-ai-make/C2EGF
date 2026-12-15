import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

/**
 * TC-430 — Détails : la personne et toutes ses SIM
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Détails »).
 *
 * Comportement protégé :
 *   - la personne : nom, prénom, identité, jusqu'à trois numéros personnels ;
 *   - une carte par SIM, chacune avec SA localité, SON commercial, SA boutique ;
 *   - la première SIM porte « principale » ;
 *   - le code de liaison Oxygen, et sur plusieurs SIM « Ce code ouvre les N SIM
 *     de cette fiche. » ;
 *   - Retirer grisé pour une SIM d'une autre boutique ; Ajouter et Modifier
 *     ouvrent la fiche entière.
 */

vi.mock('../../src/services/liaisonOxygenService.js', () => ({ LIAISON_OXYGEN_ACTIVE: true, genererCodeLiaison: vi.fn() }))
vi.mock('../../src/components/clients/CodeLiaisonOxygen', () => ({ default: ({ clientId }) => <div data-testid="code-liaison">{clientId}</div> }))

import DetailsFichePanel from '../../src/components/clients/DetailsFichePanel.jsx'
import { appliquerGeste } from '../../src/utils/simsFiche.js'

const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  numeroIdentite: 'B12345678', numeroPersonnel: '70112233', autresNumerosPersonnels: ['76445566', '65000000'],
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const ajout = (simId, codeAgent, localite, agentCommercial) => ({ action: 'ajouter', simId, sim: { codeAgent, numeroAgent: '', localite, agentCommercial }, dateAjout: '12/11/2026' })
const FICHE = {
  id: 'f1',
  ...appliquerGeste(
    appliquerGeste(MOUSSA, ajout('s2', '4082311', 'Tanghin', 'OUÉDRAOGO Paul'), { boutique: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' } }).fiche,
    ajout('s3', '4090012', 'Pissy', 'SAWADOGO Inès'),
    { boutique: { storeId: 'store-c', storeName: 'C2EGF SIEGE' } },
  ).fiche,
}

const monter = (props = {}) => render(
  <DetailsFichePanel fiche={FICHE} onClose={vi.fn()} onModifier={vi.fn()} onAjouterSim={vi.fn()} onRetirer={vi.fn()} peutRetirer={(sim) => sim.registeredStoreId === 'store-b'} {...props} />,
)

const cartes = () => screen.getAllByTestId('carte-sim')

describe('TC-430 — Détails', () => {
  it('[TC-430-01] montre la personne, ses trois numéros et ses trois SIM avec leurs informations propres', () => {
    monter()
    const personne = screen.getByTestId('details-personne')
    for (const valeur of ['TRAORÉ', 'Moussa', 'B12345678', '70112233', '76445566', '65000000']) {
      expect(personne.textContent).toContain(valeur)
    }
    expect(cartes()).toHaveLength(3)
    expect(cartes()[2].textContent).toContain('4090012')
    expect(cartes()[2].textContent).toContain('Pissy')
    expect(cartes()[2].textContent).toContain('SAWADOGO Inès')
    expect(cartes()[2].textContent).toContain('C2EGF SIEGE')
    expect(cartes()[2].textContent).toContain('12/11/2026')
    expect(screen.getByRole('heading', { name: 'Ses SIM (3)' })).toBeInTheDocument()
  })

  it('[TC-430-02] la première SIM porte « principale », les autres non', () => {
    monter()
    expect(within(cartes()[0]).getByText('principale')).toBeInTheDocument()
    expect(within(cartes()[1]).queryByText('principale')).toBeNull()
  })

  it('[TC-430-03] une fiche à une SIM (sans sims) s\'affiche avec une seule carte, sans la phrase des SIM', () => {
    monter({ fiche: { id: 'f9', ...MOUSSA } })
    expect(cartes()).toHaveLength(1)
    expect(screen.queryByText(/Ce code ouvre les/)).toBeNull()
    expect(screen.getByTestId('code-liaison').textContent).toBe('f9')
  })

  it('[TC-430-04] « Ce code ouvre les 3 SIM de cette fiche. » sur une fiche à plusieurs SIM', () => {
    monter()
    expect(screen.getByText('Ce code ouvre les 3 SIM de cette fiche.')).toBeInTheDocument()
  })

  it('[TC-430-05] Retirer est grisé pour une SIM d\'une autre boutique, et retire la sienne', () => {
    const onRetirer = vi.fn()
    monter({ onRetirer })
    // Le numéro de la SIM dans le nom, et la raison lisible (audit du 14 décembre, UI-09, M-12).
    expect(within(cartes()[0]).getByRole('button', { name: 'Supprimer la SIM 4082157' })).toBeDisabled()
    expect(within(cartes()[0]).getByText('Seule la boutique qui a enregistré cette SIM, ou le patron de C2EGF, peut la supprimer.')).toBeInTheDocument()
    expect(within(cartes()[1]).queryByText(/Seule la boutique/)).toBeNull()
    fireEvent.click(within(cartes()[1]).getByRole('button', { name: 'Supprimer la SIM 4082311' }))
    expect(onRetirer).toHaveBeenCalledWith(expect.objectContaining({ id: 's2', codeAgent: '4082311' }))
  })

  it('[TC-430-06] Modifier une SIM et Modifier la fiche ouvrent la fiche entière ; Ajouter une SIM, sa fenêtre (spec 2026-12-06)', () => {
    const onModifier = vi.fn()
    const onAjouterSim = vi.fn()
    monter({ onModifier, onAjouterSim })
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    expect(onAjouterSim).toHaveBeenCalledTimes(1)
    expect(onModifier).not.toHaveBeenCalled()
    fireEvent.click(within(cartes()[2]).getByRole('button', { name: 'Modifier la SIM 4090012' }))
    expect(onModifier).toHaveBeenLastCalledWith('s3')
    fireEvent.click(screen.getByRole('button', { name: 'Modifier la fiche' }))
    expect(onModifier).toHaveBeenLastCalledWith(null)
  })

  it('[TC-430-07] sans onModifier ni onAjouterSim (écran patron), ni Modifier ni Ajouter', () => {
    monter({ onModifier: undefined, onAjouterSim: undefined })
    expect(screen.queryByRole('button', { name: 'Ajouter une SIM' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Modifier la fiche' })).toBeNull()
    expect(within(cartes()[0]).queryByRole('button', { name: /^Modifier/ })).toBeNull()
  })

  it('[TC-430-20] `codeLiaison={false}` : pas de code de liaison (le patron, UI-08)', () => {
    monter({ codeLiaison: false })
    expect(screen.queryByTestId('code-liaison')).toBeNull()
  })

  it('[TC-430-21] par défaut, le code de liaison est là', () => {
    monter()
    expect(screen.getByTestId('code-liaison')).toBeInTheDocument()
  })
})

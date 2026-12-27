import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

/**
 * TC-443 — « Modifier la fiche » propose aussi de déplacer une SIM ajoutée qui
 * est sur la fiche d'une autre personne (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 * Une SIM existante modifiée vers un code pris garde l'alerte seule.
 */

const { editClient, commandeSim } = vi.hoisted(() => ({ editClient: vi.fn(), commandeSim: vi.fn() }))
let FICHES = []
vi.mock('../../src/hooks/useClients', () => ({ useClients: () => ({ clients: FICHES, editClient, commandeSim }) }))

import ModifierFiche from '../../src/components/clients/ModifierFiche.jsx'
import { MAX_SIMS, appliquerGeste } from '../../src/utils/simsFiche.js'

const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const FICHE = { id: 'f1', ...appliquerGeste(MOUSSA, { action: 'ajouter', simId: 's2', sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' }, dateAjout: '02/06/2026' }, { boutique: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' } }).fiche }
const ALI = { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

beforeEach(() => {
  FICHES = [FICHE, ALI]
  editClient.mockReset().mockResolvedValue(undefined)
  commandeSim.mockReset().mockResolvedValue({ simId: 'n1' })
})

const monter = () => render(<ModifierFiche fiche={FICHE} focus={null} onFermer={vi.fn()} />)
const groupes = () => screen.getAllByTestId('groupe-sim')
const taper = (conteneur, libelle, valeur) => fireEvent.change(within(conteneur).getByLabelText(libelle), { target: { value: valeur } })

describe('TC-443 — déplacer depuis Modifier la fiche', () => {
  it('[TC-443-01] une SIM ajoutée au code d’une autre fiche propose Déplacer ; le clic envoie deplacer, le groupe devient « SIM … déplacée … », Enregistrer se débloque', async () => {
    monter()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    const nouvelle = groupes()[2]
    taper(nouvelle, 'Code agent', '3981120')
    taper(nouvelle, 'Localité', 'Gounghin')
    expect(within(nouvelle).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(nouvelle).getByText('La fiche de KONÉ Ali sera supprimée.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()

    fireEvent.click(within(nouvelle).getByRole('button', { name: 'Déplacer vers cette fiche' }))
    // La fiche d'Ali va disparaître : le déplacement se confirme (audit du 14 décembre).
    expect(commandeSim).not.toHaveBeenCalled()
    fireEvent.click(within(nouvelle).getByRole('button', { name: 'Déplacer et supprimer la fiche' }))
    expect(await screen.findByText('SIM 3981120 déplacée depuis la fiche de KONÉ Ali.')).toBeInTheDocument()
    expect(commandeSim).toHaveBeenCalledWith({
      action: 'deplacer', clientId: 'f1', sourceId: 'f2', sourceSimId: 'principale', sim: { localite: 'Gounghin', agentCommercial: '' },
    })
    expect(groupes()).toHaveLength(2)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled())
  })

  it('[TC-443-02] une SIM existante modifiée vers un code pris garde l’alerte, sans bouton', () => {
    monter()
    taper(groupes()[1], 'Code agent', '3981120')
    expect(within(groupes()[1]).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(screen.queryByRole('button', { name: 'Déplacer vers cette fiche' })).toBeNull()
  })

  it('[TC-443-03] une fiche à treize SIM qui en reçoit une par déplacement est pleine : « + Ajouter une SIM » reste grisé', async () => {
    let presquePleine = FICHE
    for (let n = 3; n <= MAX_SIMS - 1; n += 1) {
      presquePleine = appliquerGeste(presquePleine, { action: 'ajouter', simId: `s${n}`, dateAjout: '01/12/2026', sim: { codeAgent: `5090${String(n).padStart(3, '0')}` } }, { boutique: { storeId: 'store-b', storeName: 'B' } }).fiche
    }
    const fiche = { id: 'f1', ...presquePleine }
    FICHES = [fiche, ALI]
    render(<ModifierFiche fiche={fiche} focus={null} onFermer={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes().at(-1), 'Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer vers cette fiche' }))
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer et supprimer la fiche' }))
    await screen.findByText('SIM 3981120 déplacée depuis la fiche de KONÉ Ali.')
    expect(screen.getByRole('button', { name: 'Ajouter une SIM' })).toBeDisabled()
  })

  it('[TC-443-04] fiche sans code : la case remplie part en « ajouter », même après une SIM déplacée ici (relecture du plan 7, M-2)', async () => {
    const VIDE = { id: 'v', nom: 'SANOU', prenom: 'Issa', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' }
    FICHES = [VIDE, ALI]
    const { rerender } = render(<ModifierFiche fiche={VIDE} focus={null} onFermer={vi.fn()} />)
    taper(groupes()[0], 'Code agent', '2222222')

    // Une SIM déplacée ici entre-temps : la fiche porte [n1], « principale » n'existe plus.
    const apres = appliquerGeste(VIDE, { action: 'ajouter', simId: 'n1', sim: { codeAgent: '1111111' }, dateAjout: '07/12/2026' }, { boutique: { storeId: 'store-b', storeName: 'B' } }).fiche
    FICHES = [apres, ALI]
    rerender(<ModifierFiche fiche={apres} focus={null} onFermer={vi.fn()} />)

    expect(screen.queryByText('Cette SIM n’est plus sur la fiche.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(commandeSim).toHaveBeenCalledWith({
      action: 'ajouter', clientId: 'v', sim: { codeAgent: '2222222', numeroAgent: '', localite: '', agentCommercial: '' },
    }))
  })
})

describe('TC-443 — les numéros personnels ne se répètent pas (retours de l’essai du 2026-12-09)', () => {
  const AWA = { id: 'f3', nom: 'OUEDRAOGO', prenom: 'Awa', numeroPersonnel: '70 12 34 56', registeredStoreId: 'store-b' }

  it('[TC-443-05] un numéro personnel changé vers celui d’une autre fiche : alerte, Enregistrer bloqué', () => {
    FICHES = [FICHE, ALI, AWA]
    monter()
    fireEvent.change(screen.getByLabelText('Numéro personnel 2'), { target: { value: '+226 70123456' } })
    expect(screen.getByText('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')).toBeInTheDocument()
    expect(screen.getByLabelText('Numéro personnel 2')).toHaveAttribute('aria-invalid', 'true')
    // Relié au champ, pas seulement affiché (relecture du plan 8, M-8).
    expect(screen.getByLabelText('Numéro personnel 2')).toHaveAccessibleDescription('Ce numéro personnel est déjà celui de « OUEDRAOGO Awa ».')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-443-07] un numéro d’identité changé vers celui d’une autre fiche : alerte, Enregistrer bloqué (plan 9)', () => {
    FICHES = [FICHE, ALI, { ...AWA, numeroIdentite: 'B12345678' }]
    monter()
    fireEvent.change(screen.getByLabelText("Numéro d'identité"), { target: { value: 'b 1234 5678' } })
    expect(screen.getByLabelText("Numéro d'identité")).toHaveAccessibleDescription('Ce numéro d’identité est déjà celui de « OUEDRAOGO Awa ».')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-443-06] un doublon déjà en base, non touché : la fiche s’enregistre quand même', async () => {
    const DOUBLE = { ...FICHE, numeroPersonnel: '70123456' }
    FICHES = [DOUBLE, ALI, AWA]
    render(<ModifierFiche fiche={DOUBLE} focus={null} onFermer={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/^Nom/), { target: { value: 'TRAORE' } })
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(editClient).toHaveBeenCalledWith('f1', { nom: 'TRAORE' }))
  })
})

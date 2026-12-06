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
import { appliquerGeste } from '../../src/utils/simsFiche.js'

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
    fireEvent.click(screen.getByRole('button', { name: '+ Ajouter une SIM' }))
    const nouvelle = groupes()[2]
    taper(nouvelle, 'Code agent', '3981120')
    taper(nouvelle, 'Localité', 'Gounghin')
    expect(within(nouvelle).getByRole('alert')).toHaveTextContent('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(nouvelle).getByText('La fiche de KONÉ Ali sera supprimée.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()

    fireEvent.click(within(nouvelle).getByRole('button', { name: 'Déplacer vers cette fiche' }))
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

  it('[TC-443-03] une fiche à neuf SIM qui en reçoit une par déplacement est pleine : « + Ajouter une SIM » reste grisé', async () => {
    let neuf = FICHE
    for (let n = 3; n <= 9; n += 1) {
      neuf = appliquerGeste(neuf, { action: 'ajouter', simId: `s${n}`, dateAjout: '01/12/2026', sim: { codeAgent: `50900${n}` } }, { boutique: { storeId: 'store-b', storeName: 'B' } }).fiche
    }
    const fiche = { id: 'f1', ...neuf }
    FICHES = [fiche, ALI]
    render(<ModifierFiche fiche={fiche} focus={null} onFermer={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '+ Ajouter une SIM' }))
    taper(groupes().at(-1), 'Code agent', '3981120')
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer vers cette fiche' }))
    await screen.findByText('SIM 3981120 déplacée depuis la fiche de KONÉ Ali.')
    expect(screen.getByRole('button', { name: '+ Ajouter une SIM' })).toBeDisabled()
  })
})

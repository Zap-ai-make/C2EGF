import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/**
 * TC-577 — La personne à prévenir et le commercial à l'écran : la caissière les
 *   tape, les corrige, les lit à côté de ce qu'Oxygen a envoyé ; et la mention
 *   « saisie » du badge.
 *
 * Contrat : liaison-agent v11 §14.3 et §14.5. Décisions de l'utilisateur du
 * 2026-12-28 : la mention « saisie » dans la liste et la fiche, pas dans le
 * formulaire de transaction. Noms et numéros fictifs.
 */

const { editClient, commandeSim } = vi.hoisted(() => ({ editClient: vi.fn(), commandeSim: vi.fn() }))
let FICHES = []
vi.mock('../../src/hooks/useClients', () => ({ useClients: () => ({ clients: FICHES, editClient, commandeSim }) }))
vi.mock('../../src/services/liaisonOxygenService.js', () => ({ LIAISON_OXYGEN_ACTIVE: true, genererCodeLiaison: vi.fn() }))
vi.mock('../../src/components/clients/CodeLiaisonOxygen', () => ({ default: () => null }))

import ClientForm from '../../src/components/ClientForm.jsx'
import ModifierFiche from '../../src/components/clients/ModifierFiche.jsx'
import DetailsFichePanel from '../../src/components/clients/DetailsFichePanel.jsx'
import BadgeVerification from '../../src/components/clients/BadgeVerification.jsx'
import TableRow from '../../src/components/TableRow.jsx'
import ClientInfoDisplay from '../../src/components/transactions/ClientInfoDisplay.jsx'

const NOM = 'Personne à prévenir'
const NUMERO = 'Numéro de la personne à prévenir'
const ZONGO = { nom: 'ZONGO ADAMA', numero: '70556677' }
const T = Date.UTC(2026, 11, 28, 10)
const FICHE = {
  id: 'f1', nom: 'TRAORE', prenom: 'Awa', numeroIdentite: 'B12345678', codeAgent: '1234567', numeroAgent: '',
  agentCommercial: 'ILBOUDO Paul', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '01/12/2026',
}
const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: T, recuLe: T,
}
const OUI = { statut: 'verifie', base: 'pieceEtFiche' }
const NON = (raison) => ({ statut: 'nonVerifie', raison, base: 'pieceEtFiche' })
const taper = (libelle, valeur) => fireEvent.change(screen.getByLabelText(libelle), { target: { value: valeur } })

beforeEach(() => {
  FICHES = []
  editClient.mockReset().mockResolvedValue(undefined)
  commandeSim.mockReset().mockResolvedValue({ simId: 'x' })
})

describe('TC-577 — à la création', () => {
  const creer = async (remplir) => {
    const onSubmit = vi.fn(async () => {})
    const { container } = render(<ClientForm onSubmit={onSubmit} />)
    taper(/^Nom \*/, 'TRAORE')
    taper(/^Prénom/, 'Awa')
    remplir()
    fireEvent.submit(container.querySelector('form'))
    return onSubmit
  }

  it('[TC-577-01] la personne part avec la fiche, le numéro en 8 chiffres', async () => {
    const onSubmit = await creer(() => { taper(NOM, 'Zongo Adama'); taper(NUMERO, '+226 70 55 66 77') })
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].personneAPrevenir).toEqual({ nom: 'Zongo Adama', numero: '70556677' })
  })

  it('[TC-577-02] facultative : vide, la clé ne part pas', async () => {
    const onSubmit = await creer(() => {})
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('personneAPrevenir')
  })

  it('[TC-577-03] à moitié remplie : rien ne part, la phrase le dit', async () => {
    const onSubmit = await creer(() => taper(NOM, 'Zongo Adama'))
    expect(await screen.findByText('Personne à prévenir : le nom et le numéro, les deux.')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('[TC-577-04] pas dans la création depuis une transaction', () => {
    render(<ClientForm onSubmit={vi.fn()} pourUneTransaction />)
    expect(screen.queryByLabelText(NOM)).toBeNull()
    expect(screen.queryByLabelText(NUMERO)).toBeNull()
  })
})

describe('TC-577 — modifier la fiche', () => {
  const monter = (fiche) => {
    FICHES = [fiche]
    const onFermer = vi.fn()
    render(<ModifierFiche fiche={fiche} onFermer={onFermer} />)
    return onFermer
  }
  const enregistrer = () => fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

  it('[TC-577-10] ajoutée : elle part seule', async () => {
    const onFermer = monter(FICHE)
    taper(NOM, 'ZONGO ADAMA')
    taper(NUMERO, '70 55 66 77')
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).toHaveBeenCalledWith('f1', { personneAPrevenir: ZONGO })
  })

  it('[TC-577-11] pré-remplie ; inchangée, elle ne part pas', async () => {
    const onFermer = monter({ ...FICHE, personneAPrevenir: ZONGO })
    expect(screen.getByLabelText(NOM).value).toBe('ZONGO ADAMA')
    expect(screen.getByLabelText(NUMERO).value).toBe('70556677')
    taper('Prénom', 'Awa Mariam')
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).toHaveBeenCalledWith('f1', { prenom: 'Awa Mariam' })
  })

  it('[TC-577-12] vidée : elle est retirée de la fiche', async () => {
    const onFermer = monter({ ...FICHE, personneAPrevenir: ZONGO })
    taper(NOM, '')
    taper(NUMERO, '')
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).toHaveBeenCalledWith('f1', { personneAPrevenir: null })
  })

  it('[TC-577-13] mal formée : rien ne part, pas même une SIM changée', async () => {
    const onFermer = monter(FICHE)
    taper('Localité', 'Pissy')
    taper(NOM, 'ZONGO ADAMA')
    taper(NUMERO, '7055')
    enregistrer()
    expect((await screen.findByRole('alert')).textContent).toBe('Personne à prévenir : le numéro doit avoir 8 chiffres.')
    expect(editClient).not.toHaveBeenCalled()
    expect(commandeSim).not.toHaveBeenCalled()
    expect(onFermer).not.toHaveBeenCalled()
  })
})

describe('TC-577 — la fiche et son bloc Oxygen', () => {
  const monter = (fiche, verification, declare = { prevenir: ZONGO, commercial: 'Ilboudo' }) => render(
    <DetailsFichePanel
      fiche={{ ...FICHE, personneAPrevenir: ZONGO, ...fiche, oxygen: { lecture: LECTURE, declare, positions: {} } }}
      verification={verification}
      onClose={vi.fn()}
    />,
  )
  const bloc = () => within(screen.getByTestId('bloc-oxygen'))

  it('[TC-577-20] la personne à prévenir se lit dans « La personne »', () => {
    monter({}, OUI)
    const personne = within(screen.getByTestId('details-personne'))
    expect(personne.getByText('Personne à prévenir')).toBeTruthy()
    expect(personne.getByText('ZONGO ADAMA')).toBeTruthy()
    expect(personne.getByText('70556677')).toBeTruthy()
  })

  it('[TC-577-21] ce qu’Oxygen a envoyé ; rien à côté quand ça concorde', () => {
    monter({}, OUI)
    expect(bloc().getByText('ZONGO ADAMA · 70556677')).toBeTruthy()
    expect(bloc().getByText('Ilboudo')).toBeTruthy()
    expect(bloc().queryByText(/^Fiche : /)).toBeNull()
  })

  it('[TC-577-22] la valeur de la fiche à côté quand elle diffère', () => {
    monter({ personneAPrevenir: { nom: 'KONE ALI', numero: '76001122' }, agentCommercial: 'SAWADOGO' }, NON('prevenirDifferent'))
    expect(bloc().getByText('Fiche : KONE ALI · 76001122')).toBeTruthy()
    expect(bloc().getByText('Fiche : SAWADOGO')).toBeTruthy()
    expect(bloc().getByText('La personne à prévenir ne correspond pas à la fiche.')).toBeTruthy()
  })

  it('[TC-577-23] manquante sur la fiche : « Fiche : — » et ce qu’il faut faire', () => {
    monter({ personneAPrevenir: undefined }, NON('prevenirAbsent'))
    expect(bloc().getByText('Fiche : —')).toBeTruthy()
    expect(bloc().getByText('La fiche n\'a pas de personne à prévenir : recopiez celle de la carte.')).toBeTruthy()
  })

  it('[TC-577-24] une lecture d’avant la v11 : aucune ligne vide, et il faut scanner à nouveau', () => {
    monter({}, NON('prevenirAbsent'), {})
    expect(bloc().queryByText('Personne à prévenir')).toBeNull()
    expect(bloc().queryByText('Commercial')).toBeNull()
    expect(bloc().getByText('La personne à prévenir n\'a pas été lue : il doit scanner la carte à nouveau.')).toBeTruthy()
  })
})

describe('TC-577 — la mention « saisie »', () => {
  const SAISIE = { ...OUI, saisie: true }
  const ligne = { ...FICHE, simId: 'principale', nbSims: 1 }

  it('[TC-577-30] dans la liste et en tête de la fiche', () => {
    const { unmount } = render(<table><tbody><TableRow client={ligne} index={0} verification={SAISIE} /></tbody></table>)
    expect(screen.getByTestId('badge-verification').textContent).toBe('Vérifié · saisie')
    unmount()
    render(<DetailsFichePanel fiche={FICHE} verification={SAISIE} onClose={vi.fn()} />)
    expect(screen.getAllByTestId('badge-verification')[0].textContent).toBe('Vérifié · saisie')
  })

  it('[TC-577-31] pas dans le formulaire de transaction ; ni pour un scan', () => {
    const { unmount } = render(<ClientInfoDisplay client={FICHE} verification={SAISIE} />)
    expect(screen.getByTestId('badge-verification').textContent).toBe('Vérifié')
    unmount()
    render(<BadgeVerification verification={OUI} avecSaisie />)
    expect(screen.getByTestId('badge-verification').textContent).toBe('Vérifié')
  })
})

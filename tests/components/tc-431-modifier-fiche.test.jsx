import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

/**
 * TC-431 — Modifier ouvre la fiche entière ; trois numéros personnels
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Modifier »).
 *
 * Comportement protégé :
 *   - la personne s'enregistre seule, par écriture directe, sans champ de SIM ;
 *   - chaque SIM changée part en `modifier` avec ses seuls champs changés ;
 *   - une SIM ajoutée part en `ajouter` ; quatorze SIM au plus ;
 *   - une SIM déjà portée ailleurs est signalée pendant la saisie et bloque
 *     l'enregistrement ;
 *   - trois numéros personnels, pas de quatrième case ; à la création aussi.
 */

const { editClient, commandeSim } = vi.hoisted(() => ({ editClient: vi.fn(), commandeSim: vi.fn() }))
let FICHES = []
vi.mock('../../src/hooks/useClients', () => ({ useClients: () => ({ clients: FICHES, editClient, commandeSim }) }))

import ModifierFiche from '../../src/components/clients/ModifierFiche.jsx'
import ClientForm from '../../src/components/ClientForm.jsx'
import { MAX_SIMS, appliquerGeste } from '../../src/utils/simsFiche.js'

const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  numeroIdentite: 'B12345678', numeroPersonnel: '70112233',
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const FICHE = { id: 'f1', ...appliquerGeste(MOUSSA, { action: 'ajouter', simId: 's2', sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' }, dateAjout: '02/06/2026' }, { boutique: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' } }).fiche }
const ALI = { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

beforeEach(() => {
  FICHES = [FICHE, ALI]
  editClient.mockReset().mockResolvedValue(undefined)
  commandeSim.mockReset().mockResolvedValue({ simId: 'x' })
})

const monter = (props = {}) => render(<ModifierFiche fiche={FICHE} focus={null} onFermer={vi.fn()} {...props} />)
const groupes = () => screen.getAllByTestId('groupe-sim')
const enregistrer = () => fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
const taper = (conteneur, libelle, valeur) => fireEvent.change(within(conteneur).getByLabelText(libelle), { target: { value: valeur } })

describe('TC-431 — Modifier la fiche', () => {
  it('[TC-431-01] enregistrer un nom changé écrit la personne seule, sans champ de SIM', async () => {
    const onFermer = vi.fn()
    monter({ onFermer })
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    // Seul le champ changé part : réécrire les autres défairait ce qu'une autre
    // caisse y a corrigé entre-temps (revue finale, I1).
    expect(editClient).toHaveBeenCalledWith('f1', { nom: 'TRAORE' })
    expect(commandeSim).not.toHaveBeenCalled()
  })

  it('[TC-431-12] une correction faite ailleurs pendant l\'édition n\'est pas défaite', async () => {
    const onFermer = vi.fn()
    const { rerender } = monter({ onFermer })
    // Une autre caisse change la localité de la SIM 2 et le numéro d'identité ;
    // l'annuaire livre la fiche à jour pendant que le formulaire est ouvert.
    const changee = { ...FICHE, numeroIdentite: 'B99999999', sims: FICHE.sims.map((s) => (s.id === 's2' ? { ...s, localite: 'Kossodo' } : s)) }
    FICHES = [changee, ALI]
    rerender(<ModifierFiche fiche={changee} focus={null} onFermer={onFermer} />)
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).toHaveBeenCalledWith('f1', { nom: 'TRAORE' })
    expect(commandeSim).not.toHaveBeenCalled()
  })

  it('[TC-431-02] changer la localité de la SIM 2 envoie modifier pour s2 avec ce seul champ', async () => {
    monter()
    taper(groupes()[1], 'Localité', 'Kossodo')
    enregistrer()
    await waitFor(() => expect(commandeSim).toHaveBeenCalledWith({ action: 'modifier', clientId: 'f1', simId: 's2', sim: { localite: 'Kossodo' } }))
    expect(editClient).not.toHaveBeenCalled()
  })

  it('[TC-431-03] un groupe ajouté part en ajouter', async () => {
    monter()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    expect(groupes()).toHaveLength(3)
    taper(groupes()[2], 'Code agent', '4090012')
    taper(groupes()[2], 'Localité', 'Pissy')
    enregistrer()
    await waitFor(() => expect(commandeSim).toHaveBeenCalledWith({
      action: 'ajouter', clientId: 'f1', sim: { codeAgent: '4090012', numeroAgent: '', localite: 'Pissy', agentCommercial: '' },
    }))
  })

  it('[TC-431-04] le bouton d\'ajout est grisé à quatorze SIM, pas avant', () => {
    const ajouter = (fiche, n) => appliquerGeste(fiche, { action: 'ajouter', simId: `s${n}`, sim: { codeAgent: `40900${String(n).padStart(2, '0')}` }, dateAjout: '01/12/2026' }, { boutique: { storeId: 'b', storeName: 'B' } }).fiche
    let fiche = MOUSSA
    for (let n = 2; n < MAX_SIMS; n += 1) fiche = ajouter(fiche, n)
    const { unmount } = monter({ fiche: { id: 'f1', ...fiche } })
    expect(screen.getByRole('button', { name: 'Ajouter une SIM' })).toBeEnabled()
    unmount()
    monter({ fiche: { id: 'f1', ...ajouter(fiche, MAX_SIMS) } })
    expect(screen.getByRole('button', { name: 'Ajouter une SIM' })).toBeDisabled()
  })

  it('[TC-431-05] un code déjà porté ailleurs est signalé et bloque Enregistrer', () => {
    monter()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes()[2], 'Code agent', '3981120')
    expect(within(groupes()[2]).getByRole('alert').textContent).toBe('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-431-06] une valeur déjà sur une autre SIM de la même fiche est signalée aussi', () => {
    monter()
    taper(groupes()[1], 'Numéro agent', '07123456')
    expect(within(groupes()[1]).getByRole('alert').textContent).toBe('Cette SIM est déjà sur la fiche de TRAORÉ Moussa.')
  })

  it('[TC-431-07] trois cases de numéros personnels, pas de quatrième ; un numéro mal formé est signalé', async () => {
    monter()
    expect(screen.getAllByLabelText(/Numéro personnel/)).toHaveLength(3)
    fireEvent.change(screen.getByLabelText('Numéro personnel 2'), { target: { value: '76445566' } })
    fireEvent.change(screen.getByLabelText('Numéro personnel 3'), { target: { value: 'abc' } })
    expect(screen.getByText('Numéro personnel invalide.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Numéro personnel 3'), { target: { value: '65000000' } })
    enregistrer()
    await waitFor(() => expect(editClient).toHaveBeenCalledWith('f1', expect.objectContaining({ autresNumerosPersonnels: ['76445566', '65000000'] })))
  })

  it('[TC-431-13] un code mal formé ou une SIM sans identifiant est signalé sous le groupe et bloque Enregistrer', () => {
    // Revue finale, I3 : le serveur les refuserait, après la fermeture du formulaire.
    monter()
    taper(groupes()[1], 'Code agent', 'AG-1')
    expect(within(groupes()[1]).getByRole('alert').textContent).toBe('Code et numéro agent : des chiffres seulement.')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    taper(groupes()[1], 'Code agent', '4082311')

    taper(groupes()[0], 'Code agent', '')
    taper(groupes()[0], 'Numéro agent', '')
    expect(within(groupes()[0]).getByRole('alert').textContent).toBe('Une SIM a besoin d’un code ou d’un numéro agent.')
    taper(groupes()[0], 'Code agent', '4082157')

    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes()[2], 'Localité', 'Pissy')
    expect(within(groupes()[2]).getByRole('alert').textContent).toBe('Une SIM a besoin d’un code ou d’un numéro agent.')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('[TC-431-14] un vieux code mal formé qu\'on ne touche pas ne bloque rien', async () => {
    const vieille = { id: 'f9', ...MOUSSA, codeAgent: 'AG-4082157', orange: 'AG-4082157' }
    FICHES = [vieille]
    const onFermer = vi.fn()
    monter({ fiche: vieille, onFermer })
    taper(groupes()[0], 'Localité', 'Kossodo')
    expect(within(groupes()[0]).queryByRole('alert')).toBeNull()
    enregistrer()
    await waitFor(() => expect(commandeSim).toHaveBeenCalledWith({ action: 'modifier', clientId: 'f9', simId: 'principale', sim: { localite: 'Kossodo' } }))
  })

  it('[TC-431-08] focus="nouvelle" ouvre directement un groupe vide', () => {
    monter({ focus: 'nouvelle' })
    expect(groupes()).toHaveLength(3)
    expect(within(groupes()[2]).getByLabelText('Code agent')).toHaveValue('')
  })

  it('[TC-431-09] un refus du serveur reste affiché, la fiche reste ouverte', async () => {
    commandeSim.mockRejectedValue(Object.assign(new Error('Ce code/numéro agent est déjà celui de « X Y ».'), { code: 'SIM_DEJA_PRISE' }))
    const onFermer = vi.fn()
    monter({ onFermer })
    taper(groupes()[1], 'Localité', 'Kossodo')
    enregistrer()
    expect(await screen.findByText('Ce code/numéro agent est déjà celui de « X Y ».')).toBeInTheDocument()
    expect(onFermer).not.toHaveBeenCalled()
  })
})

describe('TC-431 — la création, numéros mal formés', () => {
  it('[TC-431-11] un 2e numéro mal formé est refusé avant l\'envoi (revue finale, I4)', async () => {
    const onSubmit = vi.fn(async () => {})
    render(<ClientForm onSubmit={onSubmit} embedded />)
    fireEvent.change(screen.getByLabelText(/^Nom\s*\*/), { target: { value: 'SANOU' } })
    fireEvent.change(screen.getByLabelText(/^Prénom/), { target: { value: 'Issa' } })
    fireEvent.change(screen.getByLabelText('Numéro personnel 2'), { target: { value: '7644556' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Numéro personnel 2 invalide.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('TC-431 — la création', () => {
  it('[TC-431-10] le 2e numéro part dans autresNumerosPersonnels ; vide, la clé est absente', async () => {
    const onSubmit = vi.fn(async () => {})
    render(<ClientForm onSubmit={onSubmit} embedded />)
    fireEvent.change(screen.getByLabelText(/^Nom\s*\*/), { target: { value: 'SANOU' } })
    fireEvent.change(screen.getByLabelText(/^Prénom/), { target: { value: 'Issa' } })
    fireEvent.change(screen.getByLabelText('Numéro personnel 2'), { target: { value: '76445566' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0].autresNumerosPersonnels).toEqual(['76445566'])

    onSubmit.mockClear()
    fireEvent.change(screen.getByLabelText(/^Nom\s*\*/), { target: { value: 'SANOU' } })
    fireEvent.change(screen.getByLabelText(/^Prénom/), { target: { value: 'Awa' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('autresNumerosPersonnels')
  })
})

// Audit du 14 décembre, BUG-14 : la caissière n'attend jamais le réseau. Les SIM
// partent par la file ; la personne, écrite en direct, demande la connexion.
describe('TC-431 — hors ligne', () => {
  const reseau = (enLigne) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => enLigne })
  beforeEach(() => reseau(true))

  it('[TC-431-15] en ligne, les SIM partent avant la personne', async () => {
    const onFermer = vi.fn()
    monter({ onFermer })
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    taper(groupes()[1], 'Localité', 'Kossodo')
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(commandeSim.mock.invocationCallOrder[0]).toBeLessThan(editClient.mock.invocationCallOrder[0])
  })

  it('[TC-431-16] hors ligne, nom et SIM changés : la SIM part, la personne attend, la fenêtre le dit et reste ouverte', async () => {
    reseau(false)
    const onFermer = vi.fn()
    monter({ onFermer })
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    taper(groupes()[1], 'Localité', 'Kossodo')
    enregistrer()
    expect(await screen.findByText(/Nom et numéros : connexion nécessaire\./)).toBeInTheDocument()
    expect(commandeSim).toHaveBeenCalledWith({ action: 'modifier', clientId: 'f1', simId: 's2', sim: { localite: 'Kossodo' } })
    expect(editClient).not.toHaveBeenCalled()
    expect(onFermer).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
  })

  it('[TC-431-17] revenu en ligne, « Enregistrer » écrit la personne sans renvoyer la SIM', async () => {
    reseau(false)
    const onFermer = vi.fn()
    monter({ onFermer })
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    taper(groupes()[1], 'Localité', 'Kossodo')
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes()[2], 'Code agent', '4099001')
    enregistrer()
    await screen.findByText(/Nom et numéros : connexion nécessaire\./)
    expect(commandeSim).toHaveBeenCalledTimes(2)

    reseau(true)
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).toHaveBeenCalledWith('f1', { nom: 'TRAORE' })
    expect(commandeSim).toHaveBeenCalledTimes(2)
  })

  it('[TC-431-18] hors ligne, la SIM seule : elle part et la fenêtre se ferme', async () => {
    reseau(false)
    const onFermer = vi.fn()
    monter({ onFermer })
    taper(groupes()[1], 'Localité', 'Kossodo')
    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(editClient).not.toHaveBeenCalled()
  })
})

describe('TC-431 — hors ligne, la personne seule', () => {
  it('[TC-431-19] hors ligne, le nom seul : rien ne part, la fenêtre le dit sans parler des SIM', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    monter()
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    enregistrer()
    expect(await screen.findByText('Nom et numéros : connexion nécessaire.')).toBeInTheDocument()
    expect(editClient).not.toHaveBeenCalled()
    expect(commandeSim).not.toHaveBeenCalled()
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
  })
})

// Relecture du lot E3. La fenêtre restée ouverte après l'envoi des SIM doit
// montrer ce qui est parti, sous l'identifiant que la file lui a donné : la
// liste en mémoire applique déjà le geste en attente.
describe('TC-431 — après l’envoi des SIM, la fenêtre restée ouverte', () => {
  const reseau = (enLigne) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => enLigne })
  const VIDE = { id: 'v', nom: 'SANOU', prenom: 'Issa', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' }
  const ajoutee = (fiche, simId, codeAgent) => ({
    ...appliquerGeste(fiche, { action: 'ajouter', simId, sim: { codeAgent, numeroAgent: '', localite: '', agentCommercial: '' }, dateAjout: '15/12/2026' }, { boutique: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' } }).fiche,
    id: fiche.id,
  })
  beforeEach(() => reseau(true))

  it('[TC-431-20] fiche sans SIM : la carte prend l’identifiant de la SIM partie ; ni doublon d’elle-même, ni second « ajouter »', async () => {
    reseau(false)
    FICHES = [VIDE, ALI]
    commandeSim.mockResolvedValue({ simId: 'n-1' })
    const { rerender } = render(<ModifierFiche fiche={VIDE} focus={null} onFermer={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'SANOUX' } })
    taper(groupes()[0], 'Code agent', '2222222')
    enregistrer()
    await screen.findByText('SIM enregistrées. Nom et numéros : connexion nécessaire.')

    const apres = ajoutee(VIDE, 'n-1', '2222222')
    FICHES = [apres, ALI]
    rerender(<ModifierFiche fiche={apres} focus={null} onFermer={vi.fn()} />)
    expect(within(groupes()[0]).queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()

    taper(groupes()[0], 'Code agent', '2222223')
    reseau(true)
    enregistrer()
    await waitFor(() => expect(editClient).toHaveBeenCalledWith('v', { nom: 'SANOUX' }))
    expect(commandeSim).toHaveBeenCalledTimes(2)
    expect(commandeSim).toHaveBeenLastCalledWith({ action: 'modifier', clientId: 'v', simId: 'n-1', sim: { codeAgent: '2222223' } })
  })

  it('[TC-431-21] en ligne, la personne refusée : le message dit que les SIM sont parties, et la SIM ajoutée reste à l’écran', async () => {
    editClient.mockRejectedValue(new Error('La fiche n’a pas pu être enregistrée.'))
    commandeSim.mockResolvedValue({ simId: 'n-2' })
    monter()
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'TRAORE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes()[2], 'Code agent', '4099001')
    enregistrer()
    expect(await screen.findByText('SIM enregistrées. La fiche n’a pas pu être enregistrée.')).toBeInTheDocument()
    expect(groupes()).toHaveLength(3)
    expect(within(groupes()[2]).getByLabelText('Code agent')).toHaveValue('4099001')
  })

  it('[TC-431-22] une SIM refusée au milieu : celles déjà parties ne repartent pas', async () => {
    commandeSim.mockResolvedValueOnce({ simId: 's2' }).mockRejectedValueOnce(new Error('Stockage indisponible.')).mockResolvedValue({ simId: 'n-3' })
    const onFermer = vi.fn()
    monter({ onFermer })
    taper(groupes()[1], 'Localité', 'Kossodo')
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une SIM' }))
    taper(groupes()[2], 'Code agent', '4099001')
    enregistrer()
    await screen.findByText('SIM enregistrées. Stockage indisponible.')

    enregistrer()
    await waitFor(() => expect(onFermer).toHaveBeenCalled())
    expect(commandeSim).toHaveBeenCalledTimes(3)
    expect(commandeSim.mock.calls[2][0]).toMatchObject({ action: 'ajouter', sim: { codeAgent: '4099001' } })
  })
})

// Audit du 14 décembre, UI-09 (M-3).
describe('TC-431 — l’alerte d’une SIM, reliée à ses champs', () => {
  it('[TC-431-23] le code en doublon est invalide et décrit par l’alerte de son groupe', () => {
    monter()
    taper(groupes()[1], 'Code agent', '3981120')
    const champ = within(groupes()[1]).getByLabelText('Code agent')
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveAccessibleDescription('Cette SIM est déjà sur la fiche de KONÉ Ali.')
    expect(within(groupes()[0]).getByLabelText('Code agent')).not.toHaveAttribute('aria-invalid')
  })
})

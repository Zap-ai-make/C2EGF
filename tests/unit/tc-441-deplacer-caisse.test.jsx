import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { useContext } from 'react'

/**
 * TC-441 — Déplacer une SIM depuis la caisse (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 *
 * Comportement protégé : le geste est essayé sur l'appareil avec la jumelle du
 * serveur, part par la file avec un identifiant de SIM tiré ici, se voit tout
 * de suite sur les deux fiches, et se décrit dans la liste des envois. Un
 * geste en file dont une fiche manque est laissé au serveur.
 */

const { executerCommandeSim } = vi.hoisted(() => ({ executerCommandeSim: vi.fn() }))
vi.mock('../../src/services/simService.js', () => ({ executerCommandeSim }))
vi.mock('../../src/services/storeTransactionCommandService.js', () => ({ runStoreTransactionCommand: vi.fn() }))
vi.mock('../../src/services/settlementService.js', () => ({ addTransactionPayment: vi.fn(), addTransactionRefund: vi.fn() }))

const service = vi.hoisted(() => ({
  subscribeToClients: vi.fn(),
  migrateLocalStorageData: vi.fn(async () => true),
  nouvelIdClient: vi.fn(() => 'f-neuve'),
  addClient: vi.fn(async (donnees) => ({ id: 'f-serveur', ...donnees })),
}))
vi.mock('../../src/services/firestore.js', () => ({ firestoreService: service, normaliserChampsAgent: () => ({}) }))
vi.mock('../../src/services/firestore', () => ({ firestoreService: service, normaliserChampsAgent: () => ({}) }))

import { CLIENT, EN_ATTENTE, SIM } from '../../src/services/fileEnvoi.js'
import { appliquerSimsEnAttente } from '../../src/utils/envoisEnAttente.js'
import { decrireOperation } from '../../src/components/EnvoisListe.jsx'
import { ClientsContext, ClientsProvider } from '../../src/context/ClientsContext.jsx'
import { AuthContext } from '../../src/context/AuthContext.jsx'
import { EnvoisContext } from '../../src/context/envoisContexte.js'

const BOUTIQUE = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }
const MOUSSA = {
  id: 'f1', nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const ALI = { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', numeroPersonnel: '70 12 34 56', numeroIdentite: 'B12345678', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

const AUTH = {
  currentUser: { uid: 'u-b', email: 'caisse@c2egf.test' },
  userProfile: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' },
  activeStore: { id: 'store-b', name: 'C2EGF 10YAAR' },
  loading: false,
}

const monter = (envois) => {
  service.subscribeToClients.mockImplementation((cb) => { cb([MOUSSA, ALI]); return () => {} })
  let valeur
  function Lecteur() {
    valeur = useContext(ClientsContext)
    return null
  }
  render(
    <AuthContext.Provider value={AUTH}>
      <EnvoisContext.Provider value={envois}>
        <ClientsProvider><Lecteur /></ClientsProvider>
      </EnvoisContext.Provider>
    </AuthContext.Provider>,
  )
  return () => valeur
}

const deplacement = (over = {}) => ({
  action: 'deplacer', clientId: 'f2', simId: 'n1', sourceId: 'f1', sourceSimId: 'principale', sim: {}, dateAjout: '06/12/2026', ...over,
})
const op = (id, commande) => ({
  id, type: SIM, charge: { commande, boutique: BOUTIQUE, nomClient: 'KONÉ Ali', code: '4082157' }, etat: EN_ATTENTE, creeLe: 1000, tentatives: 0, erreur: null,
})

beforeEach(() => {
  service.addClient.mockClear()
  executerCommandeSim.mockReset()
  executerCommandeSim.mockResolvedValue({ success: true })
})

describe('TC-441 — déplacer depuis la caisse', () => {
  it('[TC-441-01] déplacer met en file une commande deplacer avec un simId neuf, et les deux fiches changent tout de suite', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))

    const { simId } = await lire().commandeSim({ action: 'deplacer', clientId: 'f2', sourceId: 'f1', sourceSimId: 'principale', sim: { localite: 'Kossodo' } })
    expect(simId).toMatch(/.{8,}/)
    expect(soumettre).toHaveBeenCalledWith(SIM, {
      commande: {
        action: 'deplacer', clientId: 'f2', simId, sourceId: 'f1', sourceSimId: 'principale',
        sim: { localite: 'Kossodo' }, dateAjout: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/),
      },
      boutique: BOUTIQUE,
      nomClient: 'KONÉ Ali',
      code: '4082157',
    })

    const fiches = appliquerSimsEnAttente([MOUSSA, ALI], [op('o1', deplacement())])
    expect(fiches.map((f) => f.id)).toEqual(['f2'])
    expect(fiches[0].sims.map((s) => s.id)).toEqual(['principale', 'n1'])
    expect(fiches[0].sims[1]).toMatchObject({ codeAgent: '4082157', numeroAgent: '07123456', registeredStoreName: 'C2EGF 10YAAR' })
  })

  it('[TC-441-02] la SIM n’est plus sur la source : refus avant la file, rien en file', async () => {
    const soumettre = vi.fn()
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().commandeSim({ action: 'deplacer', clientId: 'f2', sourceId: 'f1', sourceSimId: 'nulle-part', sim: {} }))
      .rejects.toMatchObject({ code: 'SIM_INCONNUE' })
    await expect(lire().commandeSim({ action: 'deplacer', clientId: 'f2', sourceId: 'f-disparue', sourceSimId: 'principale', sim: {} }))
      .rejects.toMatchObject({ code: 'SIM_INCONNUE', message: 'Cette SIM n’est plus sur la fiche.' })
    await expect(lire().commandeSim({ action: 'deplacer', clientId: 'f-disparue', sourceId: 'f1', sourceSimId: 'principale', sim: {} }))
      .rejects.toMatchObject({ code: 'CLIENT_NOT_FOUND' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-441-03] appliquerSimsEnAttente : un deplacer dont la source ou la cible manque est sauté, la liste reste entière', () => {
    expect(appliquerSimsEnAttente([ALI], [op('o1', deplacement())])).toEqual([ALI])
    expect(appliquerSimsEnAttente([MOUSSA], [op('o1', deplacement())])).toEqual([MOUSSA])
  })

  it('[TC-441-05] créer une fiche avec la SIM d’une autre : la fiche part sans code, PUIS le déplacement vers elle ; la fiche rendue porte la SIM', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))

    const cree = await lire().addClient(
      { nom: 'SANOU', prenom: 'Issa', codeAgent: '4082157', numeroAgent: '', localite: 'Kossodo', agentCommercial: '' },
      { simDe: { sourceId: 'f1', sourceSimId: 'principale' } },
    )

    expect(soumettre.mock.calls.map(([type]) => type)).toEqual([CLIENT, SIM])
    const [[, fiche, { id }], [, geste]] = soumettre.mock.calls
    expect(id).toBe('f-neuve')
    expect(fiche.donnees).toMatchObject({ nom: 'SANOU', prenom: 'Issa', codeAgent: '', numeroAgent: '', localite: 'Kossodo' })
    expect(geste.commande).toMatchObject({
      action: 'deplacer', clientId: 'f-neuve', sourceId: 'f1', sourceSimId: 'principale', sim: { localite: 'Kossodo', agentCommercial: '' },
    })
    expect(geste).toMatchObject({ nomClient: 'SANOU Issa', code: '4082157' })

    // Une LIGNE, comme celles que la saisie choisit : la transaction la recopie
    // telle quelle (relecture du plan 7, M-1), donc ni `sims` ni `identifiantsAgent`.
    expect(cree).toMatchObject({ id: 'f-neuve', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157', localite: 'Kossodo', enAttente: true })
    expect(cree).not.toHaveProperty('sims')
    expect(cree).not.toHaveProperty('identifiantsAgent')
  })

  it('[TC-441-07] sans file : le déplacement refusé sur l’appareil ne crée pas la fiche (relecture du plan 7, M-3)', async () => {
    const lire = monter({ disponible: false, operations: [], soumettre: vi.fn() })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().addClient(
      { nom: 'SANOU', prenom: 'Issa', codeAgent: '4082157', numeroAgent: '' },
      { simDe: { sourceId: 'f1', sourceSimId: 'nulle-part' } },
    )).rejects.toMatchObject({ code: 'SIM_INCONNUE' })
    expect(service.addClient).not.toHaveBeenCalled()
  })

  it('[TC-441-08] simDe ne porte que la SIM : un clientId glissé dedans ne détourne pas le déplacement (M-5)', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await lire().addClient({ nom: 'SANOU', prenom: 'Issa' }, { simDe: { sourceId: 'f1', sourceSimId: 'principale', clientId: 'f2', action: 'retirer' } })
    expect(soumettre.mock.calls[1][1].commande).toMatchObject({ action: 'deplacer', clientId: 'f-neuve' })
  })

  it('[TC-441-09] hors connexion : la fiche en attente porte la SIM déplacée, la source ne l’a plus', async () => {
    const operations = [
      { id: 'f-neuve', type: CLIENT, charge: { donnees: { nom: 'SANOU', prenom: 'Issa', codeAgent: '', numeroAgent: '' } }, etat: EN_ATTENTE, creeLe: 1000, tentatives: 0, erreur: null },
      op('o2', deplacement({ clientId: 'f-neuve', sourceSimId: 'principale' })),
    ]
    const lire = monter({ disponible: true, operations, soumettre: vi.fn() })
    await waitFor(() => expect(lire().clients.map((c) => c.id)).toEqual(['f-neuve', 'f2']))
    expect(lire().clients[0]).toMatchObject({ codeAgent: '4082157', numeroAgent: '07123456' })
    expect(lire().clients[0].sims).toHaveLength(1)
  })

  it('[TC-441-06] le déplacement refusé sur l’appareil : rien ne part, ni la fiche ni la SIM', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().addClient(
      { nom: 'SANOU', prenom: 'Issa', codeAgent: '4082157', numeroAgent: '' },
      { simDe: { sourceId: 'f1', sourceSimId: 'nulle-part' } },
    )).rejects.toMatchObject({ code: 'SIM_INCONNUE' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-441-10] un numéro personnel d’une autre fiche, même parmi les autres numéros : refusé avant la file (retours du 2026-12-09)', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().addClient({ nom: 'SANOU', prenom: 'Issa', numeroPersonnel: '', autresNumerosPersonnels: ['+226 70123456'] }))
      .rejects.toMatchObject({ code: 'NUMERO_PERSONNEL_PRIS', message: 'Ce numéro personnel est déjà celui de « KONÉ Ali ».' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-441-11] dansLaFiche : la SIM est AJOUTÉE à la fiche de la personne, aucune fiche créée ; la ligne de la nouvelle SIM rendue (plan 9)', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    // Le numéro personnel est celui d'Ali : c'est elle, pas un doublon.
    const ligne = await lire().addClient(
      { nom: '', prenom: '', numeroPersonnel: '70 12 34 56', codeAgent: '5550001', numeroAgent: '', localite: 'Kossodo', agentCommercial: '' },
      { dansLaFiche: 'f2' },
    )
    expect(soumettre).toHaveBeenCalledTimes(1)
    const [type, charge] = soumettre.mock.calls[0]
    expect(type).toBe(SIM)
    expect(charge.commande).toMatchObject({
      action: 'ajouter', clientId: 'f2', sim: { codeAgent: '5550001', numeroAgent: '', localite: 'Kossodo', agentCommercial: '' },
    })
    expect(ligne).toMatchObject({ id: 'f2', simId: charge.commande.simId, codeAgent: '5550001', orange: '5550001', nom: 'KONÉ' })
    expect(ligne).not.toHaveProperty('sims')
  })

  it('[TC-441-12] dansLaFiche avec simDe : la SIM prise à une autre fiche y est DÉPLACÉE', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    const ligne = await lire().addClient(
      { codeAgent: '4082157', numeroAgent: '07123456', localite: 'Kossodo', agentCommercial: '' },
      { dansLaFiche: 'f2', simDe: { sourceId: 'f1', sourceSimId: 'principale' } },
    )
    expect(soumettre.mock.calls.map(([t]) => t)).toEqual([SIM])
    expect(soumettre.mock.calls[0][1].commande).toMatchObject({
      action: 'deplacer', clientId: 'f2', sourceId: 'f1', sourceSimId: 'principale', sim: { localite: 'Kossodo', agentCommercial: '' },
    })
    expect(ligne).toMatchObject({ id: 'f2', orange: '4082157' })
  })

  it('[TC-441-14] dansLaFiche avec une SIM prise à cette MÊME fiche : refusé avant la file (relecture du plan 9, I-3)', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().addClient(
      { codeAgent: '4082157', numeroAgent: '07123456', localite: '', agentCommercial: '' },
      { dansLaFiche: 'f1', simDe: { sourceId: 'f1', sourceSimId: 'principale' } },
    )).rejects.toMatchObject({ code: 'SIM_DEJA_SUR_LA_FICHE', message: 'Cette SIM est déjà sur sa fiche.' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-441-13] un numéro d’identité d’une autre fiche, écrit autrement : refusé avant la file (plan 9)', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().addClient({ nom: 'SANOU', prenom: 'Issa', numeroIdentite: 'b 1234-5678' }))
      .rejects.toMatchObject({ code: 'NUMERO_IDENTITE_PRIS', message: 'Ce numéro d’identité est déjà celui de « KONÉ Ali ».' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-441-04] la liste des envois dit « SIM 76445566 déplacée — OUEDRAOGO Issa »', () => {
    expect(decrireOperation({ type: SIM, charge: { commande: { action: 'deplacer' }, nomClient: 'OUEDRAOGO Issa', code: '76445566' } }))
      .toBe('SIM 76445566 déplacée — OUEDRAOGO Issa')
  })
})

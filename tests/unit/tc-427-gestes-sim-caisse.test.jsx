import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { useContext, useEffect } from 'react'

/**
 * TC-427 — un geste sur une SIM, depuis la caisse
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Les gestes »).
 *
 * Il part par la file d'envoi vers `commandeSim`, comme les autres commandes,
 * et s'affiche avant d'être envoyé : la caisse n'attend jamais le réseau. Un
 * code déjà porté ailleurs est arrêté sur l'appareil, avant toute soumission.
 */

const { executerCommandeSim } = vi.hoisted(() => ({ executerCommandeSim: vi.fn() }))
vi.mock('../../src/services/simService.js', () => ({ executerCommandeSim }))
vi.mock('../../src/services/storeTransactionCommandService.js', () => ({ runStoreTransactionCommand: vi.fn() }))
vi.mock('../../src/services/settlementService.js', () => ({ addTransactionPayment: vi.fn(), addTransactionRefund: vi.fn() }))

const service = vi.hoisted(() => ({
  fiches: [],
  subscribeToClients: vi.fn(),
  migrateLocalStorageData: vi.fn(async () => true),
}))
vi.mock('../../src/services/firestore.js', () => ({ firestoreService: service, normaliserChampsAgent: () => ({}) }))
vi.mock('../../src/services/firestore', () => ({ firestoreService: service, normaliserChampsAgent: () => ({}) }))

import { EN_ATTENTE, REFUSEE, SIM } from '../../src/services/fileEnvoi.js'
import { executerEnvoi } from '../../src/services/envois.js'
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
const ALI = { id: 'f2', nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

const op = (id, commande, etat = EN_ATTENTE) => ({
  id, type: SIM, charge: { commande, boutique: BOUTIQUE, nomClient: 'TRAORÉ Moussa', code: commande.sim?.codeAgent ?? '' }, etat, creeLe: 1000, tentatives: 0, erreur: null,
})
const ajout = (simId, codeAgent) => ({ action: 'ajouter', clientId: 'f1', simId, sim: { codeAgent, numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' }, dateAjout: '04/12/2026' })

beforeEach(() => {
  executerCommandeSim.mockReset()
  executerCommandeSim.mockResolvedValue({ success: true })
})

describe('TC-427 — l\'envoi au serveur', () => {
  it('[TC-427-01] executerEnvoi route une opération SIM vers commandeSim avec commandeId et âge', async () => {
    const commande = { action: 'retirer', clientId: 'f1', simId: 's2' }
    await executerEnvoi({ id: 'op1', type: SIM, charge: { commande, boutique: BOUTIQUE }, creeLe: 1000 }, 4000)
    expect(executerCommandeSim).toHaveBeenCalledWith({ action: 'retirer', clientId: 'f1', simId: 's2', commandeId: 'op1', ageMs: 3000 })
  })

  it('[TC-427-02] la liste des envois décrit le geste', () => {
    expect(decrireOperation(op('o', ajout('s2', '4082311')))).toBe('SIM 4082311 ajoutée — TRAORÉ Moussa')
    expect(decrireOperation({ type: SIM, charge: { commande: { action: 'retirer' }, nomClient: 'TRAORÉ Moussa', code: '4082157' } }))
      .toBe('SIM 4082157 retirée — TRAORÉ Moussa')
  })
})

describe('TC-427 — ce que la file montre avant l\'envoi', () => {
  it('[TC-427-10] la SIM ajoutée apparaît avant l\'envoi, avec la boutique de la caisse', () => {
    const [fiche] = appliquerSimsEnAttente([MOUSSA], [op('o1', ajout('s2', '4082311'))])
    expect(fiche.id).toBe('f1')
    expect(fiche.sims.map((s) => s.id)).toEqual(['principale', 's2'])
    expect(fiche.sims[1].registeredStoreName).toBe('C2EGF 10YAAR')
  })

  it('[TC-427-11] une opération refusée et un geste impossible sont ignorés', () => {
    const fiches = appliquerSimsEnAttente([MOUSSA, ALI], [
      op('o1', ajout('s2', '4082311'), REFUSEE),
      op('o2', { action: 'modifier', clientId: 'f1', simId: 'nulle-part', sim: { localite: 'X' } }),
      op('o3', { action: 'retirer', clientId: 'f-inconnue', simId: 'principale' }),
    ])
    expect(fiches).toEqual([MOUSSA, ALI])
  })

  it('[TC-427-12] la fiche dont la dernière SIM est retirée disparaît, l\'ordre est gardé', () => {
    const fiches = appliquerSimsEnAttente([MOUSSA, ALI], [op('o1', { action: 'retirer', clientId: 'f1', simId: 'principale' })])
    expect(fiches.map((f) => f.id)).toEqual(['f2'])
  })

  it('[TC-427-13] sans geste en attente, la liste est rendue telle quelle', () => {
    const fiches = [MOUSSA]
    expect(appliquerSimsEnAttente(fiches, [])).toBe(fiches)
  })
})

describe('TC-427 — le contexte des clients', () => {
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
      useEffect(() => {})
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

  it('[TC-427-20] lignes : une ligne par SIM, gestes en attente compris', async () => {
    const lire = monter({ disponible: true, operations: [op('o1', ajout('s2', '4082311'))], soumettre: vi.fn() })
    await waitFor(() => expect(lire().lignes).toHaveLength(3))
    expect(lire().lignes.map((l) => l.cle)).toEqual(['f1:principale', 'f1:s2', 'f2:principale'])
    expect(lire().clients).toHaveLength(2)
  })

  it('[TC-427-21] un code porté par une autre fiche est arrêté avant toute soumission', async () => {
    const soumettre = vi.fn()
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().commandeSim({ action: 'ajouter', clientId: 'f1', sim: { codeAgent: '398 1120', numeroAgent: '', localite: '', agentCommercial: '' } }))
      .rejects.toMatchObject({ code: 'SIM_DEJA_PRISE', message: expect.stringContaining('KONÉ Ali') })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-427-25] un geste que le serveur refuserait est refusé sur l\'appareil, avant la file', async () => {
    // Revue finale, I3 : parti en file, il serait refusé plus tard, après que
    // la caissière a cru l'enregistrer.
    const soumettre = vi.fn()
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await expect(lire().commandeSim({ action: 'ajouter', clientId: 'f1', sim: { codeAgent: 'AG-1', numeroAgent: '', localite: '', agentCommercial: '' } }))
      .rejects.toMatchObject({ code: 'SIM_INVALIDE', message: 'Code et numéro agent : des chiffres seulement.' })
    await expect(lire().commandeSim({ action: 'modifier', clientId: 'f1', simId: 'principale', sim: { codeAgent: '', numeroAgent: '' } }))
      .rejects.toMatchObject({ code: 'SIM_SANS_IDENTIFIANT' })
    await expect(lire().commandeSim({ action: 'retirer', clientId: 'f1', simId: 'nulle-part' }))
      .rejects.toMatchObject({ code: 'SIM_INCONNUE' })
    await expect(lire().commandeSim({ action: 'retirer', clientId: 'f-disparue', simId: 'principale' }))
      .rejects.toMatchObject({ code: 'CLIENT_NOT_FOUND' })
    expect(soumettre).not.toHaveBeenCalled()
  })

  it('[TC-427-22] un ajout valide part par la file, avec un identifiant de SIM tiré sur l\'appareil', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    const { simId } = await lire().commandeSim({ action: 'ajouter', clientId: 'f1', sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' } })
    expect(simId).toMatch(/.{8,}/)
    expect(soumettre).toHaveBeenCalledWith(SIM, {
      commande: { action: 'ajouter', clientId: 'f1', simId, sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' }, dateAjout: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/) },
      boutique: BOUTIQUE,
      nomClient: 'TRAORÉ Moussa',
      code: '4082311',
    })
  })

  it('[TC-427-23] retirer part avec le code de la SIM visée pour la liste des envois', async () => {
    const soumettre = vi.fn(async () => {})
    const lire = monter({ disponible: true, operations: [], soumettre })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await lire().commandeSim({ action: 'retirer', clientId: 'f1', simId: 'principale' })
    expect(soumettre).toHaveBeenCalledWith(SIM, {
      commande: { action: 'retirer', clientId: 'f1', simId: 'principale' }, boutique: BOUTIQUE, nomClient: 'TRAORÉ Moussa', code: '4082157',
    })
  })

  it('[TC-427-24] sans file disponible, le geste part en direct avec son propre commandeId', async () => {
    const lire = monter({ disponible: false, operations: [] })
    await waitFor(() => expect(lire().clients).toHaveLength(2))
    await lire().commandeSim({ action: 'retirer', clientId: 'f1', simId: 'principale' })
    expect(executerCommandeSim).toHaveBeenCalledWith(expect.objectContaining({ action: 'retirer', clientId: 'f1', simId: 'principale', commandeId: expect.any(String) }))
  })
})

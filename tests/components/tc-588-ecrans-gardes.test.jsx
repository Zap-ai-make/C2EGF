import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

/**
 * TC-588 — les autres écrans du patron se rouvrent sur ce qu'ils montraient
 * (spec 2026-12-28-patron-instantane §3) : le tableau de bord, la journée d'une
 * boutique, sa carte paiement et banque, la liste des clients et l'historique
 * d'un client. Partout la même règle : l'heure des chiffres gardés se dit, et le
 * serveur a le dernier mot.
 */

const reseau = vi.hoisted(() => ({ boite: null }))
vi.mock('../../src/services/reseauEnDirect.js', async () => {
  reseau.boite = (await import('./doubles/reseauEnDirect.js')).reseauPose()
  return reseau.boite.module
})
const totauxReseau = vi.fn()
vi.mock('../../src/services/chiffreAffairesService.js', () => ({ totauxReseau: (...a) => totauxReseau(...a) }))
let suivi
const quitterSuivi = vi.fn()
vi.mock('../../src/services/journeeBoutiqueService.js', () => ({
  suivreJourneeBoutique: (storeId, jour, rappels) => { suivi = { storeId, jour, ...rappels }; return quitterSuivi },
}))
const chiffresBoutique = vi.fn()
vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresBoutique: (...a) => chiffresBoutique(...a) }))
const lireBoutiquesActives = vi.fn()
vi.mock('../../src/services/boutiquesActives.js', () => ({ lireBoutiquesActives: (...a) => lireBoutiquesActives(...a) }))
const subscribeToAllClients = vi.fn()
const subscribeToClient = vi.fn()
vi.mock('../../src/services/firestore.js', () => ({
  firestoreService: {
    subscribeToAllClients: (...a) => subscribeToAllClients(...a),
    subscribeToClient: (...a) => subscribeToClient(...a),
  },
}))
const chargerHistoriqueClient = vi.fn()
vi.mock('../../src/services/clientHistoryService.js', () => ({
  chargerHistoriqueClient: (...a) => chargerHistoriqueClient(...a),
  CODE_CURSEUR_PERIME: 'INVALID_HISTORY_CURSOR',
}))

const { RESEAU_VIDE } = await import('./doubles/reseauEnDirect.js')
const { oublierPatron } = await import('../../src/services/reservePatron.js')
const { businessDateKey } = await import('../../src/utils/businessDate.js')
const { useHistoriqueClient } = await import('../../src/hooks/useHistoriqueClient.js')
const { default: PatronTableauDeBord } = await import('../../src/pages/admin/PatronTableauDeBord.jsx')
const { default: PatronJourneeBoutique } = await import('../../src/pages/admin/PatronJourneeBoutique.jsx')
const { default: PaiementBanqueBoutique } = await import('../../src/components/patron/PaiementBanqueBoutique.jsx')
const { default: PatronClients } = await import('../../src/pages/admin/PatronClients.jsx')
const { default: PatronHistoriqueClient } = await import('../../src/pages/admin/PatronHistoriqueClient.jsx')

const MINUTE = 60_000
const MAINTENANT = Date.parse('2026-12-28T14:30:00.000Z')
const espaces = (t) => t.replace(/\s+/g, ' ').trim()
const page = () => espaces(document.body.textContent)
const fraicheur = () => espaces(screen.getByTestId('fraicheur').textContent)
const ouvrir = (chemin) => render(
  <MemoryRouter initialEntries={[chemin]}>
    <Routes>
      <Route path="/admin" element={<PatronClients />} />
      <Route path="/admin/clients/:clientId/historique" element={<PatronHistoriqueClient />} />
      <Route path="/admin/tableau-de-bord" element={<PatronTableauDeBord />} />
      <Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} />
    </Routes>
  </MemoryRouter>,
)
const passer = (ms) => vi.setSystemTime(Date.now() + ms)
const enAttente = () => {
  let repondre
  let echouer
  const promesse = new Promise((r, e) => { repondre = r; echouer = e })
  return { promesse, repondre: (v) => act(async () => repondre(v)), echouer: (v) => act(async () => echouer(v)) }
}
const caisses = {
  caisses: [{ storeId: 's1', name: 'FADA', stock: 1, liquidite: 1, derniereActivite: new Date(MAINTENANT - MINUTE) }],
  total: 1, sommeStock: 1, sommeLiquidite: 1, illisibles: 0, depuisCache: false,
}

let enLigne
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MAINTENANT)
  localStorage.clear()
  oublierPatron()
  enLigne = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne)
  for (const f of [totauxReseau, chiffresBoutique, lireBoutiquesActives, subscribeToAllClients, subscribeToClient, chargerHistoriqueClient, quitterSuivi]) f.mockReset()
  reseau.boite.etat = { ...RESEAU_VIDE, caisses, luA: MAINTENANT, misAJour: MAINTENANT, enDirect: true }
  chiffresBoutique.mockReturnValue(new Promise(() => {}))
  totauxReseau.mockReturnValue(new Promise(() => {}))
  subscribeToAllClients.mockReturnValue(() => {})
  subscribeToClient.mockReturnValue(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TC-588 — le tableau de bord', () => {
  const totaux = (ca) => ({ ca, depots: { nombre: 3, montant: ca }, retraits: { nombre: 0, montant: 0 }, incomplet: false })

  it('[TC-588-01] rouvert : les derniers totaux et leur heure, puis les nouveaux', async () => {
    totauxReseau.mockResolvedValueOnce(totaux(111000))
    const { unmount } = ouvrir('/admin/tableau-de-bord')
    await waitFor(() => expect(page()).toContain('111 000 F'))
    expect(fraicheur()).toBe('Chiffres de 14 h 30')
    unmount()

    passer(10 * MINUTE)
    reseau.boite.etat = { ...reseau.boite.etat, misAJour: Date.now() }
    const lecture = enAttente()
    totauxReseau.mockReturnValueOnce(lecture.promesse)
    ouvrir('/admin/tableau-de-bord')
    expect(page()).toContain('111 000 F')
    expect(screen.queryByText('Lecture en cours…')).toBeNull()
    expect(fraicheur()).toBe('Chiffres de 14 h 30 · mise à jour…')
    await lecture.repondre(totaux(222000))
    expect(page()).toContain('222 000 F')
    expect(fraicheur()).toBe('Chiffres de 14 h 40')
  })

  it('[TC-588-02] une relecture en échec garde les totaux, le dit, et se relance', async () => {
    totauxReseau.mockResolvedValueOnce(totaux(111000))
    const { unmount } = ouvrir('/admin/tableau-de-bord')
    await waitFor(() => expect(page()).toContain('111 000 F'))
    unmount()
    passer(10 * MINUTE)
    reseau.boite.etat = { ...reseau.boite.etat, misAJour: Date.now() }
    totauxReseau.mockRejectedValueOnce(new Error('panne'))
    ouvrir('/admin/tableau-de-bord')
    await waitFor(() => expect(fraicheur()).toContain('Mise à jour impossible : chiffres de 14 h 30'))
    expect(page()).toContain('111 000 F')
    totauxReseau.mockResolvedValueOnce(totaux(333000))
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(page()).toContain('333 000 F'))
  })

  it('[TC-588-03] hors connexion : les derniers totaux du jour, annoncés', async () => {
    totauxReseau.mockResolvedValueOnce(totaux(111000))
    const { unmount } = ouvrir('/admin/tableau-de-bord')
    await waitFor(() => expect(page()).toContain('111 000 F'))
    unmount()
    enLigne = false
    ouvrir('/admin/tableau-de-bord')
    expect(page()).toContain('111 000 F')
    expect(fraicheur()).toBe('Hors connexion : chiffres de 14 h 30')
    expect(totauxReseau).toHaveBeenCalledTimes(1)
  })

  it('[TC-588-04] la liste des boutiques et leur compte viennent du réseau déjà lu', () => {
    ouvrir('/admin/tableau-de-bord')
    expect(screen.getByRole('link', { name: /FADA/ })).toBeInTheDocument()
    expect(espaces(screen.getByTestId('totaux-comptees').textContent)).toBe('1/1 boutique')
    expect(lireBoutiquesActives).not.toHaveBeenCalled()
  })
})

describe('TC-588 — la journée d’une boutique', () => {
  const depot = (id, montant) => ({ id, type: 'Dépôt', montant, statut: 'Validée', clientId: 'k1', client: { nom: 'SANA', prenom: 'Awa' }, date: '28/12/2026 10:00', createdAt: new Date('2026-12-28T10:00:00.000Z') })
  const recevoir = (historique, depuisServeur = true) => act(() => suivi.onNext({ nonTerminees: [], historique, depuisServeur }))

  it('[TC-588-05] chaque opération se voit, sans « Actualiser »', () => {
    ouvrir('/admin/tableau-de-bord/s1')
    expect(screen.getByText('Lecture en cours…')).toBeInTheDocument()
    expect(suivi).toMatchObject({ storeId: 's1', jour: businessDateKey() })
    recevoir([depot('h1', 40000)])
    expect(page()).toContain('40 000 F')
    recevoir([depot('h1', 40000), depot('h2', 5000)])
    expect(page()).toContain('45 000 F')
    expect(fraicheur()).toBe('En direct')
  })

  it('[TC-588-06] rouverte : la journée gardée et son heure ; un cache partiel ne la remplace pas', () => {
    const { unmount } = ouvrir('/admin/tableau-de-bord/s1')
    recevoir([depot('h1', 40000)])
    unmount()
    expect(quitterSuivi).toHaveBeenCalled()

    passer(5 * MINUTE)
    ouvrir('/admin/tableau-de-bord/s1')
    expect(page()).toContain('40 000 F')
    expect(fraicheur()).toBe('Chiffres de 14 h 30 · mise à jour…')
    recevoir([], false)
    expect(page()).toContain('40 000 F')
    expect(fraicheur()).toBe('Hors connexion : chiffres de 14 h 30')
    recevoir([depot('h1', 40000), depot('h2', 9000)])
    expect(page()).toContain('49 000 F')
  })

  it('[TC-588-07] un échec garde la journée, le dit, et se relance', () => {
    const { unmount } = ouvrir('/admin/tableau-de-bord/s1')
    recevoir([depot('h1', 40000)])
    unmount()
    ouvrir('/admin/tableau-de-bord/s1')
    const premier = suivi
    act(() => suivi.onError(new Error('non')))
    expect(page()).toContain('40 000 F')
    expect(fraicheur()).toContain('Mise à jour impossible : chiffres de 14 h 30')
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(suivi).not.toBe(premier)
  })

  it('[TC-588-08] la journée gardée d’une autre boutique, ou d’hier, ne s’affiche jamais', () => {
    const { unmount } = ouvrir('/admin/tableau-de-bord/s1')
    recevoir([depot('h1', 40000)])
    unmount()
    passer(24 * 60 * MINUTE)
    ouvrir('/admin/tableau-de-bord/s1')
    expect(screen.getByText('Lecture en cours…')).toBeInTheDocument()
    expect(page()).not.toContain('40 000 F')
  })
})

describe('TC-588 — la carte paiement et banque', () => {
  const lu = (moyenneMs) => ({ ok: true, paiement: { nombre: 1, sommeMs: moyenneMs, moyenneMs, badge: 'bon' }, banque: { passages: 0, depots: 0, retraits: 0 } })
  const carte = () => render(<PaiementBanqueBoutique storeId="s1" jour="2026-12-28" banque />)

  it('[TC-588-09] rouverte : la dernière valeur et son heure, puis la nouvelle', async () => {
    chiffresBoutique.mockResolvedValueOnce(lu(45 * MINUTE))
    const { unmount } = carte()
    await screen.findByText('45 min')
    unmount()
    passer(5 * MINUTE)
    const lecture = enAttente()
    chiffresBoutique.mockReturnValueOnce(lecture.promesse)
    carte()
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(fraicheur()).toBe('Chiffres de 14 h 30 · mise à jour…')
    await lecture.repondre(lu(20 * MINUTE))
    expect(screen.getByText('20 min')).toBeInTheDocument()
    expect(screen.queryByTestId('fraicheur')).toBeNull()
  })
})

describe('TC-588 — les clients', () => {
  const FICHE = { id: 'c1', nom: 'OUEDRAOGO', prenom: 'Salif', codeAgent: '6412887' }
  const pageHistorique = (ids) => ({
    enCours: [], lignes: ids.map((id) => ({ id, montant: 1000, type: 'Dépôt', typePlie: 'depot', statut: 'Validée', storeName: 'FADA', createdAt: new Date(MAINTENANT) })),
    totaux: { operations: ids.length, parBoutique: [] }, statistiques: null, curseurSuivant: null, encore: false,
  })

  it('[TC-588-10] revenir à la liste, puis ouvrir une fiche : aucune attente', () => {
    const { unmount } = ouvrir('/admin')
    act(() => subscribeToAllClients.mock.calls[0][0]([FICHE]))
    expect(screen.getByText('OUEDRAOGO')).toBeInTheDocument()
    unmount()

    const retour = ouvrir('/admin')
    expect(screen.getByText('OUEDRAOGO')).toBeInTheDocument()
    expect(subscribeToAllClients).toHaveBeenCalledTimes(1)
    retour.unmount()

    chargerHistoriqueClient.mockReturnValue(new Promise(() => {}))
    ouvrir('/admin/clients/c1/historique')
    expect(screen.getByText('OUEDRAOGO Salif')).toBeInTheDocument()
  })

  it('[TC-588-11] l’historique rouvert : la première page gardée, puis la nouvelle', async () => {
    chargerHistoriqueClient.mockResolvedValueOnce(pageHistorique(['a']))
    const premier = renderHook(() => useHistoriqueClient('c1', { garder: true }))
    await waitFor(() => expect(premier.result.current.etat).toBe('pret'))
    premier.unmount()

    const lecture = enAttente()
    chargerHistoriqueClient.mockReturnValueOnce(lecture.promesse)
    const { result } = renderHook(() => useHistoriqueClient('c1', { garder: true }))
    expect(result.current).toMatchObject({ etat: 'pret', gardee: { luA: MAINTENANT, echec: false } })
    expect(result.current.lignes.map((l) => l.id)).toEqual(['a'])
    await lecture.repondre(pageHistorique(['b', 'a']))
    expect(result.current.lignes.map((l) => l.id)).toEqual(['b', 'a'])
    expect(result.current.gardee).toBeNull()
  })

  it('[TC-588-12] la relecture échoue : l’historique gardé reste, l’échec se dit, « Réessayer » relit', async () => {
    chargerHistoriqueClient.mockResolvedValueOnce(pageHistorique(['a']))
    const premier = renderHook(() => useHistoriqueClient('c1', { garder: true }))
    await waitFor(() => expect(premier.result.current.etat).toBe('pret'))
    premier.unmount()
    chargerHistoriqueClient.mockRejectedValueOnce(new Error('réseau'))
    const { result } = renderHook(() => useHistoriqueClient('c1', { garder: true }))
    await waitFor(() => expect(result.current.gardee).toEqual({ luA: MAINTENANT, echec: true }))
    expect(result.current).toMatchObject({ etat: 'pret' })
    expect(result.current.lignes).toHaveLength(1)
    chargerHistoriqueClient.mockResolvedValueOnce(pageHistorique(['b']))
    await act(() => result.current.reessayer())
    expect(result.current.lignes.map((l) => l.id)).toEqual(['b'])
    expect(result.current.gardee).toBeNull()
  })

  it('[TC-588-13] sans `garder` (le panneau des boutiques) : tout repart de zéro, comme avant', async () => {
    chargerHistoriqueClient.mockResolvedValueOnce(pageHistorique(['a']))
    const premier = renderHook(() => useHistoriqueClient('c1'))
    await waitFor(() => expect(premier.result.current.etat).toBe('pret'))
    premier.unmount()
    chargerHistoriqueClient.mockReturnValueOnce(new Promise(() => {}))
    const { result } = renderHook(() => useHistoriqueClient('c1'))
    expect(result.current).toMatchObject({ etat: 'chargement', lignes: [] })
  })
})

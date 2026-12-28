/**
 * TC-486 — L'onglet Tableau de bord du gérant : totaux du réseau, liste des
 * boutiques, et la journée d'une boutique ouverte.
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §5.3, §6.4, §7.
 *
 * ⚠ Un échec ou une lecture en vol ne s'affiche JAMAIS « 0 F » : le gérant
 *   lirait que son réseau n'a pas travaillé (principe de PatronBoutiques).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

vi.mock('../../src/services/chiffreAffairesService.js', () => ({ totauxReseau: vi.fn() }))
// La journée est suivie en direct (TC-586) ; ici, chaque ouverture ou relance du
// suivi est une lecture simulée.
const { lireJourneeBoutique, listNetworkCaisses } = vi.hoisted(() => ({ lireJourneeBoutique: vi.fn(), listNetworkCaisses: vi.fn() }))
vi.mock('../../src/services/journeeBoutiqueService.js', () => ({
  suivreJourneeBoutique: (storeId, jour, { onNext, onError }) => {
    lireJourneeBoutique(storeId, jour).then(onNext, onError)
    return () => {}
  },
}))
vi.mock('../../src/services/boutiquesActives.js', () => ({ lireBoutiquesActives: vi.fn() }))
// La carte paiement et banque d'une boutique (TC-560) lit ses chiffres à part :
// ici, ils restent en lecture.
vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresBoutique: vi.fn(() => new Promise(() => {})) }))
// Les caisses donnent la pastille « 2/3 boutiques » (chantier 6, spec 2026-12-22).
vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauDepuis({
  caisses: () => listNetworkCaisses(),
  dehors: () => new Promise(() => {}),
}))

import { totauxReseau } from '../../src/services/chiffreAffairesService.js'
import { lireBoutiquesActives } from '../../src/services/boutiquesActives.js'
import { oublierPatron } from '../../src/services/reservePatron.js'
import { businessDateKey } from '../../src/utils/businessDate.js'
import PatronTableauDeBord from '../../src/pages/admin/PatronTableauDeBord.jsx'
import PatronJourneeBoutique from '../../src/pages/admin/PatronJourneeBoutique.jsx'

const texte = (el) => el.textContent.replace(/\s/g, ' ')
const feuille = (attendu) => (_, el) => el?.children.length === 0 && texte(el) === attendu

function Lieu() {
  return <div data-testid="lieu">{useLocation().pathname}</div>
}

const afficher = (chemin) => render(
  <MemoryRouter initialEntries={[chemin]}>
    <Routes>
      <Route path="/admin/tableau-de-bord" element={<PatronTableauDeBord />} />
      <Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} />
    </Routes>
    <Lieu />
  </MemoryRouter>,
)

const TOTAUX = {
  ca: 48260000,
  depots: { nombre: 612, montant: 28010000 },
  retraits: { nombre: 431, montant: 20250000 },
  incomplet: false,
}
const INDISPONIBLE = { ca: null, depots: null, retraits: null, incomplet: false }
const BOUTIQUES = [
  { id: 'ouaga', data: () => ({ name: 'C2EGF OUAGA' }) },
  { id: 'koupela', data: () => ({ name: 'C2EGF KOUPELA' }) },
]

const HEURE = 3_600_000
const CAISSES = {
  caisses: [
    { storeId: 'ouaga', name: 'C2EGF OUAGA', derniereActivite: new Date(Date.now() - HEURE) },
    { storeId: 'koupela', name: 'C2EGF KOUPELA', derniereActivite: new Date(Date.now() - 2 * HEURE) },
    { storeId: 'kaya', name: 'C2EGF KAYA', derniereActivite: new Date(Date.now() - 72 * HEURE) },
  ],
  total: 3,
}
const espaces = (t) => t.replace(/\s+/g, ' ').trim()

beforeEach(() => {
  listNetworkCaisses.mockResolvedValue(CAISSES)
  // Les derniers chiffres se gardent d'une ouverture à l'autre (TC-588) : chaque
  // cas est une première ouverture.
  oublierPatron()
  localStorage.clear()
  lireBoutiquesActives.mockResolvedValue(BOUTIQUES)
  totauxReseau.mockResolvedValue(TOTAUX)
  lireJourneeBoutique.mockResolvedValue({ nonTerminees: [], historique: [] })
})
afterEach(() => vi.restoreAllMocks())

describe('TC-486 — les totaux du réseau', () => {
  // Chantier 5 (spec 2026-12-21-credit-et-tableau-patron §2) : une carte épurée,
  // toujours aujourd'hui, le nombre de dépôts et de retraits sous leur montant.
  it('[TG-01] aujourd’hui : chiffre d’affaires, dépôts et retraits, avec leur nombre', async () => {
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText(feuille('48 260 000 F'))).toBeInTheDocument()
    const carte = screen.getByRole('region', { name: 'Totaux du réseau' })
    expect(within(carte).getByRole('heading', { name: "Aujourd'hui" })).toBeInTheDocument()
    expect(within(carte).getByText("Chiffre d'affaires")).toBeInTheDocument()
    expect(within(carte).getByText(feuille('28 010 000 F'))).toBeInTheDocument()
    expect(within(carte).getByText('612 dépôts')).toBeInTheDocument()
    expect(within(carte).getByText(feuille('20 250 000 F'))).toBeInTheDocument()
    expect(within(carte).getByText('431 retraits')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Aujourd'hui" })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Choisir un mois' })).toBeNull()
    expect(screen.queryByText(/opérations/)).toBeNull()
    expect(totauxReseau).toHaveBeenCalledWith({ type: 'jour', cle: businessDateKey() }, { nonTerminees: expect.any(Function) })
  })

  it('[TG-02] un dépôt, aucun retrait : au singulier, comme en français', async () => {
    totauxReseau.mockResolvedValue({
      ca: 5000, depots: { nombre: 1, montant: 5000 }, retraits: { nombre: 0, montant: 0 }, incomplet: false,
    })
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText('1 dépôt')).toBeInTheDocument()
    expect(screen.getByText('0 retrait')).toBeInTheDocument()
  })

  it('[TG-03] en vol, en échec, incomplet : jamais « 0 F »', async () => {
    totauxReseau.mockReturnValue(new Promise(() => {}))
    const { unmount } = afficher('/admin/tableau-de-bord')
    expect(screen.getByText('Lecture en cours…')).toBeInTheDocument()
    expect(screen.queryByText(feuille('0 F'))).not.toBeInTheDocument()
    unmount()

    oublierPatron()
    totauxReseau.mockResolvedValue(INDISPONIBLE)
    const deuxieme = afficher('/admin/tableau-de-bord')
    expect(await screen.findByText('Chiffre indisponible')).toBeInTheDocument()
    expect(screen.queryByText(feuille('0 F'))).not.toBeInTheDocument()
    totauxReseau.mockResolvedValue(TOTAUX)
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText(feuille('48 260 000 F'))).toBeInTheDocument()
    deuxieme.unmount()

    oublierPatron()
    totauxReseau.mockResolvedValue({ ...INDISPONIBLE, incomplet: true })
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText('Total incomplet')).toBeInTheDocument()
  })

  it('[TG-04] hors connexion : le dire, sans lire', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText('Hors connexion : les totaux reviendront avec le réseau.')).toBeInTheDocument()
    expect(totauxReseau).not.toHaveBeenCalled()
    expect(screen.getByText('tout le réseau')).toBeInTheDocument()
  })

  // Chantier 6 (spec 2026-12-22-boutiques-actives §3) : combien de boutiques ont
  // travaillé ces dernières 24 h, à la place de « tout le réseau ».
  it('[TG-12] « 2/3 boutiques » : celles qui ont bougé ces dernières 24 h', async () => {
    listNetworkCaisses.mockReturnValueOnce(new Promise(() => {}))
    const { unmount } = afficher('/admin/tableau-de-bord')
    expect(espaces((await screen.findByTestId('totaux-comptees')).textContent)).toBe('…')
    unmount()

    afficher('/admin/tableau-de-bord')
    const carte = screen.getByRole('region', { name: 'Totaux du réseau' })
    await waitFor(() => expect(espaces(within(carte).getByTestId('totaux-comptees').textContent)).toBe('2/3 boutiques'))
    expect(within(carte).queryByText('tout le réseau')).toBeNull()
  })

  // Relecture finale du chantier 6, I-1 : des soldes venus du cache ne disent
  // pas qui a travaillé ces dernières 24 h.
  it('[TG-14] soldes du cache : « tout le réseau », jamais « 0/3 boutiques »', async () => {
    listNetworkCaisses.mockResolvedValue({ ...CAISSES, depuisCache: true })
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText(feuille('48 260 000 F'))).toBeInTheDocument()
    expect(await screen.findByText('tout le réseau')).toBeInTheDocument()
    expect(screen.queryByTestId('totaux-comptees')).toBeNull()
  })

  it('[TG-13] les caisses illisibles : « tout le réseau », et le chiffre d’affaires reste', async () => {
    listNetworkCaisses.mockRejectedValue(new Error('panne'))
    afficher('/admin/tableau-de-bord')
    expect(await screen.findByText(feuille('48 260 000 F'))).toBeInTheDocument()
    expect(await screen.findByText('tout le réseau')).toBeInTheDocument()
    expect(screen.queryByTestId('totaux-comptees')).toBeNull()
  })

  it('[TG-05] chercher une boutique, puis l’ouvrir', async () => {
    afficher('/admin/tableau-de-bord')
    await screen.findByRole('link', { name: /C2EGF OUAGA/ })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Chercher une boutique' }), { target: { value: 'koup' } })
    expect(screen.queryByRole('link', { name: /C2EGF OUAGA/ })).not.toBeInTheDocument()
    const lien = screen.getByRole('link', { name: /C2EGF KOUPELA/ })
    expect(lien).toHaveAttribute('href', '/admin/tableau-de-bord/koupela')
  })
})

describe('TC-486 — une boutique ouverte', () => {
  it('[TG-06] la journée de la boutique, avec le retour', async () => {
    afficher('/admin/tableau-de-bord/ouaga')
    expect(await screen.findByRole('heading', { level: 1, name: 'C2EGF OUAGA' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Toutes les boutiques' })).toHaveAttribute('href', '/admin/tableau-de-bord')
    expect(screen.getByText("Aucune opération aujourd'hui pour l'instant.")).toBeInTheDocument()
    expect(lireJourneeBoutique).toHaveBeenCalledWith('ouaga', businessDateKey())
  })

  it('[TG-07] une boutique absente des actives : introuvable, sans lecture', async () => {
    afficher('/admin/tableau-de-bord/disparue')
    expect(await screen.findByText('Boutique introuvable')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Toutes les boutiques' })).toBeInTheDocument()
    expect(lireJourneeBoutique).not.toHaveBeenCalled()
  })

  it('[TG-08] une lecture en échec se dit, et se relance', async () => {
    lireJourneeBoutique.mockRejectedValueOnce(new Error('réseau'))
    afficher('/admin/tableau-de-bord/ouaga')
    expect(await screen.findByText('Chiffre indisponible')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText("Aucune opération aujourd'hui pour l'instant.")).toBeInTheDocument()
    expect(lireJourneeBoutique).toHaveBeenCalledTimes(2)
  })

  const operation = {
    id: 'h1', type: 'Dépôt', montant: 100000, statut: 'Validée', clientId: 'c1',
    client: { prenom: 'Assiata', nom: 'SOUDRE' }, date: '15/12/2026', createdAt: new Date(),
  }

  it('[TG-09] des chiffres venus du cache de l’appareil le disent', async () => {
    lireJourneeBoutique.mockResolvedValue({ nonTerminees: [], historique: [operation], depuisServeur: false })
    afficher('/admin/tableau-de-bord/ouaga')
    expect(await screen.findByText('Hors connexion : chiffres gardés sur cet appareil.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'C2EGF OUAGA' })).toBeInTheDocument()
  })

  it('[TG-10] hors connexion sans rien en cache : jamais une journée à zéro', async () => {
    lireJourneeBoutique.mockResolvedValue({ nonTerminees: [], historique: [], depuisServeur: false })
    afficher('/admin/tableau-de-bord/ouaga')
    expect(await screen.findByText('Hors connexion : la journée de cette boutique n’a pas pu être lue.')).toBeInTheDocument()
    expect(screen.queryByText("Aucune opération aujourd'hui pour l'instant.")).not.toBeInTheDocument()
    expect(screen.queryByText(feuille('0 F'))).not.toBeInTheDocument()
  })

  it('[TG-11] « Actualiser » relit la journée de la boutique', async () => {
    lireJourneeBoutique.mockResolvedValue({ nonTerminees: [], historique: [operation], depuisServeur: true })
    afficher('/admin/tableau-de-bord/ouaga')
    await screen.findByRole('heading', { level: 1, name: 'C2EGF OUAGA' })
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(lireJourneeBoutique).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('heading', { level: 1, name: 'C2EGF OUAGA' })).toBeInTheDocument()
  })
})

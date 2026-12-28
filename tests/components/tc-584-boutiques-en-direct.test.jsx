import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

/**
 * TC-584 — l'onglet Boutiques du patron, en direct (spec
 * 2026-12-28-patron-instantane §2) : les derniers chiffres à l'ouverture avec
 * leur heure, puis chaque opération se voit sans recharger ; la fenêtre
 * « Crédit » s'ouvre sur ce qui est déjà lu.
 */

const reseau = vi.hoisted(() => ({ boite: null }))
const relancer = vi.fn()
vi.mock('../../src/services/reseauEnDirect.js', async () => {
  reseau.boite = (await import('./doubles/reseauEnDirect.js')).reseauPose({ relancer: () => relancer() })
  return reseau.boite.module
})
const lireEnAttenteBoutique = vi.fn()
vi.mock('../../src/services/enAttenteBoutiqueService.js', () => ({
  lireEnAttenteBoutique: (...a) => lireEnAttenteBoutique(...a),
}))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn(), userProfile: { name: 'Patron' } }) }))

const { RESEAU_VIDE } = await import('./doubles/reseauEnDirect.js')
const { default: PatronBoutiques } = await import('../../src/pages/admin/PatronBoutiques.jsx')
const { default: Fraicheur } = await import('../../src/components/patron/Fraicheur.jsx')
const { default: AdminLayout } = await import('../../src/layouts/AdminLayout.jsx')
const { momentDesChiffres } = await import('../../src/utils/momentDesChiffres.js')
const { formatCurrency } = await import('../../src/utils/formatCurrency.js')

const HEURE = 3_600_000
const MAINTENANT = new Date('2026-12-28T14:30:00.000Z')
const espaces = (t) => t.replace(/\s+/g, ' ').trim()
const argent = (n) => espaces(formatCurrency(n))
const texteDe = (testId) => espaces(screen.getByTestId(testId).textContent)

const caisses = (stock) => ({
  caisses: [{ storeId: 's1', name: 'FADA', stock, liquidite: 500, derniereActivite: new Date(MAINTENANT - HEURE) }],
  total: 1, sommeStock: stock, sommeLiquidite: 500, illisibles: 0, depuisCache: false,
})
const dehors = (depots) => ({ parBoutique: [{ storeId: 's1', depots, retraits: 0 }], depots, retraits: 0, illisibles: 0, horsReseau: 0 })
const credit = (id, nom, montant) => ({
  id, storeId: 's1', type: 'Dépôt', montant, clientId: id, client: { prenom: nom, nom: '' }, createdAt: new Date(MAINTENANT - 2 * HEURE),
})
const poser = (champs) => act(() => reseau.boite.poser(champs))

let enLigne
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MAINTENANT)
  enLigne = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne)
  relancer.mockReset()
  lireEnAttenteBoutique.mockReset()
  reseau.boite.etat = RESEAU_VIDE
  reseau.boite.lignes = null
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TC-584 — de quand datent les chiffres', () => {
  it('[TC-584-01] aujourd’hui, hier, plus tôt : jamais une heure seule pour un autre jour', () => {
    const a = (iso) => espaces(momentDesChiffres(Date.parse(iso), MAINTENANT))
    expect(a('2026-12-28T14:05:00Z')).toBe('de 14 h 05')
    expect(a('2026-12-27T23:59:00Z')).toBe('d’hier, 23 h 59')
    expect(a('2026-12-24T09:00:00Z')).toBe('du 24 décembre, 9 h 00')
  })

  const A = Date.parse('2026-12-28T14:05:00Z')
  it.each([
    ['en direct', { enDirect: true, misAJour: A }, true, 'En direct'],
    ['en attendant le serveur', { enDirect: false, misAJour: A }, true, 'Chiffres de 14 h 05 · mise à jour…'],
    ['téléphone hors ligne', { enDirect: true, misAJour: A }, false, 'Hors connexion : chiffres de 14 h 05'],
    ['serveur muet', { enDirect: false, misAJour: A, sansServeur: true }, true, 'Hors connexion : chiffres de 14 h 05'],
    ['lecture refusée', { enDirect: false, misAJour: A, echec: true }, true, 'Mise à jour impossible : chiffres de 14 h 05'],
  ])('[TC-584-02] %s', (_nom, props, reseauPresent, attendu) => {
    enLigne = reseauPresent
    render(<Fraicheur {...props} />)
    expect(texteDe('fraicheur')).toBe(attendu)
  })

  it('[TC-584-03] aucun chiffre encore : aucune heure', () => {
    render(<Fraicheur enDirect={false} misAJour={null} />)
    expect(screen.queryByTestId('fraicheur')).toBeNull()
  })
})

describe('TC-584 — l’onglet Boutiques', () => {
  it('[TC-584-04] à l’ouverture : les derniers chiffres et leur heure, sans « Chargement… »', () => {
    reseau.boite.etat = { ...RESEAU_VIDE, caisses: caisses(1000), dehors: dehors(70), luA: +MAINTENANT, misAJour: MAINTENANT - 25 * 60_000 }
    render(<PatronBoutiques />)
    expect(screen.queryByText('Chargement…')).toBeNull()
    expect(texteDe('bilan-stock')).toBe(argent(1000))
    expect(texteDe('credit-s1')).toBe(argent(70))
    expect(texteDe('fraicheur')).toBe('Chiffres de 14 h 05 · mise à jour…')
  })

  it('[TC-584-05] une opération en boutique se voit sans recharger, dans la carte et dans le bilan', () => {
    render(<PatronBoutiques />)
    poser({ caisses: caisses(1000), dehors: dehors(70), luA: +MAINTENANT, misAJour: +MAINTENANT, enDirect: true })
    expect(texteDe('fraicheur')).toBe('En direct')
    poser({ caisses: caisses(1750), dehors: dehors(90) })
    expect(espaces(screen.getByTestId('boutique-s1').textContent)).toContain(argent(1750))
    expect(texteDe('bilan-stock')).toBe(argent(1750))
    expect(texteDe('credit-s1')).toBe(argent(90))
    expect(texteDe('bilan-credit')).toBe(argent(90))
  })

  it('[TC-584-06] une lecture refusée garde les chiffres, le dit, et se relance', () => {
    reseau.boite.etat = { ...RESEAU_VIDE, caisses: caisses(1000), dehors: dehors(70), luA: +MAINTENANT, misAJour: +MAINTENANT, echec: true }
    render(<PatronBoutiques />)
    expect(texteDe('bilan-stock')).toBe(argent(1000))
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(relancer).toHaveBeenCalledTimes(1)
  })
})

describe('TC-584 — la fenêtre « Crédit »', () => {
  const ouvrir = () => {
    render(<PatronBoutiques />)
    poser({ caisses: caisses(1000), dehors: dehors(70), luA: +MAINTENANT, misAJour: +MAINTENANT, enDirect: true })
    fireEvent.click(screen.getByRole('button', { name: 'Voir le crédit de FADA' }))
    return screen.getByRole('dialog')
  }

  it('[TC-584-07] elle s’ouvre sur ce qui est déjà lu, sans attente ni lecture, et bouge avec la boutique', () => {
    reseau.boite.lignes = { s1: [credit('k1', 'Hamado', 50), credit('k2', 'Salif', 20)] }
    const fenetre = ouvrir()
    expect(within(fenetre).queryByText('Lecture en cours…')).toBeNull()
    expect(within(fenetre).getByText('2 agents doivent à la boutique')).toBeInTheDocument()
    expect(texteDe('fenetre-total')).toBe(argent(70))
    expect(lireEnAttenteBoutique).not.toHaveBeenCalled()

    act(() => reseau.boite.poserLignes({ s1: [credit('k2', 'Salif', 20)] }))
    expect(within(fenetre).getByText('1 agent doit à la boutique')).toBeInTheDocument()
    expect(texteDe('fenetre-total')).toBe(argent(20))
  })

  it('[TC-584-08] rien en attente se dit d’une liste complète, même la connexion perdue ensuite', () => {
    reseau.boite.lignes = {}
    const fenetre = ouvrir()
    expect(within(fenetre).getByText('Rien en attente')).toBeInTheDocument()
    poser({ enDirect: false, sansServeur: true })
    expect(within(fenetre).getByText('Rien en attente')).toBeInTheDocument()
    expect(within(fenetre).getByRole('alert')).toHaveTextContent('Hors connexion : liste gardée sur cet appareil.')
  })

  it('[TC-584-09] le direct n’a pas encore répondu : la boutique est lue seule, puis le direct prend la suite', async () => {
    lireEnAttenteBoutique.mockResolvedValue({ lignes: [credit('k1', 'Hamado', 50)], depuisServeur: true })
    const fenetre = ouvrir()
    expect(lireEnAttenteBoutique).toHaveBeenCalledWith('s1')
    expect(await within(fenetre).findByText('1 agent doit à la boutique')).toBeInTheDocument()
    act(() => reseau.boite.poserLignes({ s1: [credit('k1', 'Hamado', 50), credit('k2', 'Salif', 20)] }))
    expect(within(fenetre).getByText('2 agents doivent à la boutique')).toBeInTheDocument()
  })
})

describe('TC-584 — la coquille du patron', () => {
  it('[TC-584-10] elle garde le réseau en direct d’un onglet à l’autre', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes><Route element={<AdminLayout />}><Route path="/admin" element={<p>Clients</p>} /></Route></Routes>
      </MemoryRouter>,
    )
    expect(reseau.boite.lecteurs()).toBe(1)
    cleanup()
    expect(reseau.boite.lecteurs()).toBe(0)
  })
})

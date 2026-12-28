import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { lazy, useEffect, useState } from 'react'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom'

/**
 * TC-589 — l'espace du patron se tient comme une app (spec
 * 2026-12-28-patron-instantane §4) : ses onglets restent en place, la coquille
 * est là dès l'ouverture, et rien de ce qu'un onglet caché savait n'est cru sur
 * parole à son retour.
 */

const reseau = vi.hoisted(() => ({ boite: null }))
vi.mock('../../src/services/reseauEnDirect.js', async () => {
  reseau.boite = (await import('./doubles/reseauEnDirect.js')).reseauPose()
  return reseau.boite.module
})
const lireEnAttenteBoutique = vi.fn()
vi.mock('../../src/services/enAttenteBoutiqueService.js', () => ({
  lireEnAttenteBoutique: (...a) => lireEnAttenteBoutique(...a),
}))
vi.mock('../../src/services/boutiquesService.js', () => ({ creerBoutique: vi.fn() }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn(), userProfile: { name: 'Patron' } }) }))

const { default: AdminLayout } = await import('../../src/layouts/AdminLayout.jsx')
const { REPOS_MS } = await import('../../src/components/patron/OngletsGardes.jsx')
const { default: PatronBoutiques } = await import('../../src/pages/admin/PatronBoutiques.jsx')
const { useEnLigne } = await import('../../src/hooks/useEnLigne.js')
const { useMaintenant } = await import('../../src/hooks/useMaintenant.js')
const { usePeriodeReseau } = await import('../../src/hooks/usePeriodeReseau.js')

const MIDI = new Date('2026-12-28T12:00:00.000Z')
const journal = []

function Page({ nom }) {
  const [texte, setTexte] = useState('')
  useEffect(() => {
    journal.push(`ouvre ${nom}`)
    return () => journal.push(`ferme ${nom}`)
  }, [nom])
  return (
    <div data-testid={`page-${nom}`} style={{ overflowY: 'auto' }}>
      <input aria-label={`saisie ${nom}`} value={texte} onChange={(e) => setTexte(e.target.value)} />
    </div>
  )
}

const ONGLETS = [
  { path: '/admin/boutiques', element: <Page nom="boutiques" /> },
  { path: '/admin/tableau-de-bord', element: <Page nom="tableau" /> },
  { path: '/admin', element: <Page nom="clients" /> },
]
const monter = (onglets = ONGLETS, depart = '/admin/boutiques') => render(
  <MemoryRouter initialEntries={[depart]}>
    <Routes>
      <Route element={<AdminLayout onglets={onglets} />}>
        {onglets.map(({ path }) => <Route key={path} path={path} element={null} />)}
        <Route path="/admin/clients/:id/historique" element={<Link to="/admin">Retour</Link>} />
      </Route>
      <Route path="/ailleurs" element={<p>Ailleurs</p>} />
    </Routes>
    <Link to="/admin/clients/c1/historique">Ouvrir un client</Link>
    <Link to="/ailleurs">Partir</Link>
  </MemoryRouter>,
)
const onglet = (nom) => screen.getByRole('link', { name: nom })
const aller = (nom) => act(() => { fireEvent.click(onglet(nom)) })
const attendre = (ms) => act(() => vi.advanceTimersByTimeAsync(ms))

let enLigne
beforeEach(() => {
  vi.useFakeTimers({ now: MIDI })
  journal.length = 0
  enLigne = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne)
  lireEnAttenteBoutique.mockReset().mockReturnValue(new Promise(() => {}))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TC-589 — les onglets restent en place', () => {
  it('[TC-589-01] la saisie d’un onglet est retrouvée, et un onglet caché n’écoute plus rien', () => {
    monter()
    fireEvent.change(screen.getByLabelText('saisie boutiques'), { target: { value: 'FADA' } })
    const noeud = screen.getByTestId('page-boutiques')
    expect(noeud).toBeVisible()

    aller('Tableau de bord')
    expect(screen.getByTestId('page-tableau')).toBeVisible()
    expect(noeud).not.toBeVisible()
    expect(journal).toEqual(['ouvre boutiques', 'ferme boutiques', 'ouvre tableau'])

    aller('Boutiques')
    expect(screen.getByTestId('page-boutiques')).toBe(noeud)
    expect(noeud).toBeVisible()
    expect(screen.getByLabelText('saisie boutiques')).toHaveValue('FADA')
    expect(screen.getByTestId('page-tableau')).not.toBeVisible()
  })

  it('[TC-589-02] à l’ouverture, seul l’onglet demandé se dessine ; les autres se préparent au repos, sans rien lire', async () => {
    monter()
    expect(screen.queryByTestId('page-tableau')).toBeNull()
    await attendre(REPOS_MS)
    expect(screen.getByTestId('page-tableau')).not.toBeVisible()
    expect(screen.getByTestId('page-clients')).not.toBeVisible()
    expect(journal).toEqual(['ouvre boutiques'])
  })

  it('[TC-589-03] un onglet qui a des données à préparer attend qu’elles soient là', async () => {
    let pret
    const preparer = vi.fn(() => new Promise((r) => { pret = r }))
    monter(ONGLETS.map((o) => (o.path === '/admin' ? { ...o, preparer } : o)))
    expect(preparer).not.toHaveBeenCalled()
    await attendre(REPOS_MS)
    expect(preparer).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('page-tableau')).toBeInTheDocument()
    expect(screen.queryByTestId('page-clients')).toBeNull()
    pret()
    await attendre(0)
    expect(screen.getByTestId('page-clients')).not.toBeVisible()
  })

  it('[TC-589-04] ouvrir un client puis revenir : la liste est où on l’avait laissée', () => {
    monter(ONGLETS, '/admin')
    fireEvent.change(screen.getByLabelText('saisie clients'), { target: { value: 'SANA' } })
    aller('Ouvrir un client')
    expect(screen.getByTestId('page-clients')).not.toBeVisible()
    aller('Retour')
    expect(screen.getByTestId('page-clients')).toBeVisible()
    expect(screen.getByLabelText('saisie clients')).toHaveValue('SANA')
    expect(screen.queryByText('Retour')).toBeNull()
  })

  it('[TC-589-05] toucher l’onglet déjà ouvert ramène en haut de sa page, sans toucher aux autres', () => {
    monter()
    aller('Tableau de bord')
    const [boutiques, tableau] = ['page-boutiques', 'page-tableau'].map((id) => screen.getByTestId(id))
    boutiques.scrollTop = 900
    tableau.scrollTop = 400
    aller('Tableau de bord')
    expect(tableau.scrollTop).toBe(0)
    aller('Boutiques')
    expect(boutiques.scrollTop).toBe(900)
  })

  it('[TC-589-06] la coquille est là pendant que la page se charge', async () => {
    let livrer
    const Lente = lazy(() => new Promise((r) => { livrer = () => r({ default: () => <p>Prête</p> }) }))
    monter(ONGLETS.map((o, i) => (i === 0 ? { ...o, element: <Lente /> } : o)))
    expect(screen.getByRole('navigation', { name: 'Navigation patron' })).toBeVisible()
    expect(screen.getByText('Patron')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
    await act(async () => livrer())
    expect(screen.getByText('Prête')).toBeVisible()
  })
})

describe('TC-589 — l’écran du téléphone', () => {
  it('[TC-589-07] bords de l’écran et défilement réglés tant que l’espace est ouvert, rendus en partant', () => {
    const viewport = document.createElement('meta')
    viewport.name = 'viewport'
    viewport.content = 'width=device-width, initial-scale=1.0'
    document.head.append(viewport)
    try {
      monter()
      expect(document.documentElement).toHaveClass('espace-patron')
      expect(viewport.content).toBe('width=device-width, initial-scale=1.0, viewport-fit=cover')
      act(() => { fireEvent.click(screen.getByText('Partir')) })
      expect(screen.getByText('Ailleurs')).toBeVisible()
      expect(document.documentElement).not.toHaveClass('espace-patron')
      expect(viewport.content).toBe('width=device-width, initial-scale=1.0')
    } finally {
      viewport.remove()
    }
  })
})

describe('TC-589 — au retour sur un onglet', () => {
  function Temoin() {
    const [periode] = usePeriodeReseau()
    return <p data-testid="temoin">{`${periode.cle} ${useMaintenant().toISOString().slice(0, 16)} ${useEnLigne() ? 'en ligne' : 'hors ligne'}`}</p>
  }

  it('[TC-589-08] minuit passé ou connexion perdue pendant qu’il était caché : il le sait tout de suite', () => {
    monter(ONGLETS.map((o, i) => (i === 0 ? { ...o, element: <Temoin /> } : o)))
    expect(screen.getByTestId('temoin')).toHaveTextContent('2026-12-28 2026-12-28T12:00 en ligne')
    aller('Tableau de bord')
    vi.setSystemTime(new Date('2026-12-29T07:30:00.000Z'))
    enLigne = false
    aller('Boutiques')
    expect(screen.getByTestId('temoin')).toHaveTextContent('2026-12-29 2026-12-29T07:30 hors ligne')
  })

  it('[TC-589-09] une fenêtre ouverte se ferme quand on quitte l’onglet, et ne rouvre pas au retour', () => {
    act(() => reseau.boite.poser({
      caisses: {
        caisses: [{ storeId: 's1', name: 'FADA', stock: 1, liquidite: 1, derniereActivite: MIDI }],
        total: 1, sommeStock: 1, sommeLiquidite: 1, illisibles: 0, depuisCache: false,
      },
      luA: MIDI.getTime(),
    }))
    monter(ONGLETS.map((o, i) => (i === 0 ? { ...o, element: <PatronBoutiques /> } : o)))
    fireEvent.click(screen.getByTestId('ouvrir-credit-s1'))
    expect(screen.getByRole('dialog')).toBeVisible()
    // Le bouton « retour » du téléphone : la navigation change sous la fenêtre.
    act(() => { fireEvent.click(screen.getByRole('link', { name: 'Tableau de bord', hidden: true })) })
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
    expect(screen.getByTestId('page-tableau')).toBeVisible()
    expect(document.querySelector('[inert]')).toBeNull()
    aller('Boutiques')
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })
})

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { StrictMode, useState } from 'react'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'

/**
 * TC-591 — le bouton « retour » du téléphone ferme la fenêtre ouverte (crédit,
 * fiche client…) au lieu de quitter l'écran, dans l'espace du patron seulement.
 *
 * L'historique est celui du navigateur, pas un double : c'est lui qui décide où
 * mène le retour.
 */

vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauPose().module)
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn(), userProfile: { name: 'Patron' } }) }))

const { default: AdminLayout } = await import('../../src/layouts/AdminLayout.jsx')
const { default: Dialog } = await import('../../src/components/ui/Dialog.jsx')

/** Une fiche et, par-dessus, la confirmation qu'elle ouvre. */
function Ecran() {
  const [fiche, setFiche] = useState(null)
  const [confirme, setConfirme] = useState(false)
  const toutFermer = () => { setConfirme(false); setFiche(null) }
  return (
    <div>
      <p>Écran des boutiques</p>
      <button type="button" onClick={() => setFiche('A')}>Ouvrir A</button>
      <Dialog open={fiche === 'A'} onClose={() => setFiche(null)} title="Fiche A">
        <button type="button" onClick={() => setConfirme(true)}>Supprimer</button>
        <button type="button" onClick={() => setFiche('B')}>Passer à B</button>
      </Dialog>
      <Dialog open={fiche === 'B'} onClose={() => setFiche(null)} title="Fiche B">contenu</Dialog>
      <Dialog open={confirme} onClose={() => setConfirme(false)} title="Confirmer">
        <button type="button" onClick={toutFermer}>Oui</button>
      </Dialog>
    </div>
  )
}

const App = ({ coquille = <AdminLayout /> }) => (
  <BrowserRouter>
    <Routes>
      <Route path="/avant" element={<p>Écran d’avant</p>} />
      <Route element={coquille}>
        <Route path="/admin/boutiques" element={<Ecran />} />
      </Route>
    </Routes>
  </BrowserRouter>
)

// jsdom, comme un navigateur, ne parcourt l'historique qu'après coup, en plusieurs
// étapes qui s'enchaînent : on laisse passer autant de tours, pas une durée fixe, trop
// courte sur une machine occupée.
const respirer = () => act(async () => {
  for (let tour = 0; tour < 10; tour += 1) await new Promise((fin) => { setTimeout(fin, 5) })
})
const toucher = async (nom) => { fireEvent.click(screen.getByRole('button', { name: nom })); await respirer() }
const retour = async () => { window.history.back(); await respirer() }
const fenetre = (nom) => screen.queryByRole('dialog', { name: nom })
const surLEcran = () => screen.queryByText('Écran des boutiques') !== null

const monter = async (ui = <App />) => {
  window.history.pushState(null, '', '/avant')
  window.history.pushState(null, '', '/admin/boutiques')
  render(ui)
  await respirer()
}

beforeEach(() => { window.history.pushState(null, '', '/') })
afterEach(cleanup)

describe('TC-591 — le retour du téléphone ferme la fenêtre ouverte', () => {
  it('[TC-591-01] il ferme la fenêtre et laisse l’écran ; le suivant quitte l’écran', async () => {
    await monter()
    await toucher('Ouvrir A')
    expect(fenetre('Fiche A')).toBeInTheDocument()

    await retour()
    expect(fenetre('Fiche A')).toBeNull()
    expect(surLEcran()).toBe(true)
    expect(window.location.pathname).toBe('/admin/boutiques')

    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-02] fermée par « Fermer », elle ne laisse pas un retour qui ne fait rien', async () => {
    await monter()
    for (let i = 0; i < 3; i += 1) {
      await toucher('Ouvrir A')
      await toucher('Fermer')
    }
    expect(surLEcran()).toBe(true)
    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-03] deux fenêtres empilées : une par retour, celle du dessus d’abord', async () => {
    await monter()
    await toucher('Ouvrir A')
    await toucher('Supprimer')
    expect(fenetre('Confirmer')).toBeInTheDocument()

    await retour()
    expect(fenetre('Confirmer')).toBeNull()
    expect(fenetre('Fiche A')).toBeInTheDocument()

    await retour()
    expect(fenetre('Fiche A')).toBeNull()
    expect(surLEcran()).toBe(true)
  })

  it('[TC-591-04] deux fenêtres fermées d’un seul geste : le retour suivant quitte l’écran', async () => {
    await monter()
    await toucher('Ouvrir A')
    await toucher('Supprimer')
    await toucher('Oui')
    expect(fenetre('Fiche A')).toBeNull()
    expect(surLEcran()).toBe(true)
    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-05] une fenêtre en remplace une autre : le retour ferme la nouvelle', async () => {
    await monter()
    await toucher('Ouvrir A')
    await toucher('Passer à B')
    expect(fenetre('Fiche B')).toBeInTheDocument()
    await retour()
    expect(fenetre('Fiche B')).toBeNull()
    expect(surLEcran()).toBe(true)
    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-06] rouverte aussitôt fermée, avant que l’historique ait bougé, elle reste ouverte', async () => {
    await monter()
    await toucher('Ouvrir A')
    const onglet = window.history.length
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))
    await act(() => new Promise((fin) => { setTimeout(fin, 0) }))
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir A' }))
    await respirer()
    expect(fenetre('Fiche A')).toBeInTheDocument()
    expect(window.history.length).toBe(onglet)
    await retour()
    expect(fenetre('Fiche A')).toBeNull()
    expect(surLEcran()).toBe(true)
  })

  it('[TC-591-07] l’app rechargée fenêtre ouverte : elle rouvre sans, et sans retour perdu', async () => {
    window.history.pushState(null, '', '/avant')
    window.history.pushState({ idx: 0 }, '', '/admin/boutiques')
    window.history.pushState({ idx: 0, fenetres: 1 }, '', '/admin/boutiques')
    render(<App />)
    await respirer()
    expect(surLEcran()).toBe(true)
    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-08] React monte tout deux fois en développement : une seule étape par fenêtre', async () => {
    await monter(<StrictMode><App /></StrictMode>)
    await toucher('Ouvrir A')
    await retour()
    expect(fenetre('Fiche A')).toBeNull()
    expect(surLEcran()).toBe(true)
    await retour()
    expect(screen.getByText('Écran d’avant')).toBeInTheDocument()
  })

  it('[TC-591-09] hors de l’espace du patron, une fenêtre ne touche pas à l’historique', async () => {
    await monter(<App coquille={undefined} />)
    cleanup()
    render(<Ecran />)
    const [longueur, etat] = [window.history.length, window.history.state]
    await toucher('Ouvrir A')
    expect(fenetre('Fiche A')).toBeInTheDocument()
    expect(window.history.length).toBe(longueur)
    expect(window.history.state).toEqual(etat)
  })
})

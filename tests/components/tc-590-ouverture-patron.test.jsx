import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { lazy, Suspense } from 'react'
import { render, screen, cleanup } from '@testing-library/react'

/**
 * TC-590 — le premier affichage du patron est son écran, pas « Chargement… »
 * (spec 2026-12-28-patron-instantane §4). Une page paresseuse s'affiche sinon en
 * deux temps, et React laisse 300 ms entre les deux, même quand elle est déjà là.
 */

vi.mock('../../src/pages/admin/PatronBoutiques.jsx', () => ({ default: () => <p>Les boutiques</p> }))

let ouverture
let reserve
beforeEach(async () => {
  vi.resetModules()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  reserve = await import('../../src/services/reservePatron.js')
  ouverture = await import('../../src/pages/admin/ouverturePatron.js')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const afficher = () => {
  const Page = lazy(ouverture.importerBoutiques)
  render(<Suspense fallback={<p>Chargement…</p>}><Page /></Suspense>)
}

describe('TC-590 — l’ouverture du patron', () => {
  it('[TC-590-01] patron reconnu : son écran est prêt au premier affichage', async () => {
    reserve.garderSession('patron', { name: 'Patron', role: 'system_manager' })
    await ouverture.ecranDOuverture()
    afficher()
    expect(screen.queryByText('Chargement…')).toBeNull()
    expect(screen.getByText('Les boutiques')).toBeInTheDocument()
  })

  it('[TC-590-02] tout autre utilisateur : rien n’est attendu ni chargé en avance', () => {
    expect(ouverture.ecranDOuverture()).toBeNull()
  })

  it('[TC-590-05] l’icône ouvre « / » : le patron est déjà à la bonne adresse, sans page vide ni redirection', async () => {
    reserve.garderSession('patron', { name: 'Patron', role: 'system_manager' })
    await ouverture.ecranDOuverture()
    expect(window.location.pathname).toBe('/admin/boutiques')
  })

  it('[TC-590-06] une autre adresse reste la sienne, et n’attend pas l’écran d’ouverture', () => {
    reserve.garderSession('patron', { name: 'Patron', role: 'system_manager' })
    window.history.replaceState(null, '', '/admin/tableau-de-bord/s1')
    expect(ouverture.ecranDOuverture()).toBeNull()
    expect(window.location.pathname).toBe('/admin/tableau-de-bord/s1')
  })

  it('[TC-590-07] un visiteur sans session reste sur « / »', () => {
    ouverture.ecranDOuverture()
    expect(window.location.pathname).toBe('/')
  })

  it('[TC-590-03] sans préparation, la page se charge comme n’importe quelle autre', async () => {
    afficher()
    expect(screen.getByText('Chargement…')).toBeInTheDocument()
    expect(await screen.findByText('Les boutiques')).toBeInTheDocument()
  })

  it('[TC-590-04] un écran qui ne vient pas, ou qui échoue, ne retient pas l’application', async () => {
    reserve.garderSession('patron', { name: 'Patron', role: 'system_manager' })
    await ouverture.ecranDOuverture(() => Promise.reject(new Error('coupure')))
    vi.useFakeTimers()
    let libre = false
    const attente = ouverture.ecranDOuverture(() => new Promise(() => {})).then(() => { libre = true })
    await vi.advanceTimersByTimeAsync(ouverture.ATTENTE_MAX_MS - 1)
    expect(libre).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await attente
    expect(libre).toBe(true)
  })
})

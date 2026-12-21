/**
 * TC-554 — la liste des boutiques du tableau de bord du patron : un nom par
 * ligne, qui ouvre la journée de la boutique. Refaite au chantier 5
 * (docs/superpowers/specs/2026-12-21-credit-et-tableau-patron-design.md §2 ;
 * maquette https://claude.ai/artifact/Yaj7UTQd6fpa6Jji9cjGXj) : la moyenne des
 * paiements de retrait et les passages à la banque ont quitté le tableau de
 * bord pour la page de chaque boutique (TC-560), à la demande de l'utilisateur.
 *
 * La liste ne lit rien : les boutiques viennent de l'écoute déjà ouverte.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, renderHook, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { businessDateKey } from '../../src/utils/businessDate.js'
import { usePeriodeReseau } from '../../src/hooks/usePeriodeReseau.js'
import BoutiquesReseau from '../../src/components/patron/BoutiquesReseau.jsx'

const BOUTIQUES = [
  { id: 'niaogho', nom: 'C2EGF NIAOGHO' },
  { id: 'bobo', nom: 'C2EGF BOBO-DIOULASSO' },
  { id: 'koupela', nom: 'C2EGF KOUPELA' },
]

const afficher = (filtre = '') => render(
  <MemoryRouter>
    <BoutiquesReseau boutiques={BOUTIQUES} filtre={filtre} />
  </MemoryRouter>,
)

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('TC-554 — la liste des boutiques', () => {
  it('[TC-554-01] une ligne par boutique, par nom, chacune vers sa journée', () => {
    afficher()
    const liens = screen.getAllByRole('link')
    expect(liens.map((l) => l.textContent)).toEqual(['C2EGF BOBO-DIOULASSO', 'C2EGF KOUPELA', 'C2EGF NIAOGHO'])
    expect(liens.map((l) => l.getAttribute('href'))).toEqual([
      '/admin/tableau-de-bord/bobo', '/admin/tableau-de-bord/koupela', '/admin/tableau-de-bord/niaogho',
    ])
    expect(liens[0]).toHaveClass('min-h-14')
  })

  it('[TC-554-02] la recherche ignore les accents ; sans résultat, elle le dit', () => {
    const { unmount } = afficher('koupéla')
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['C2EGF KOUPELA'])
    unmount()

    afficher('zorgho')
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.getByText('« zorgho » ne correspond à aucune boutique.')).toBeInTheDocument()
  })

  it('[TC-554-03] plus de colonnes paiement et banque, ni « Tout le réseau », « Classer », « Actualiser »', () => {
    afficher()
    for (const texte of ['Moyenne des paiements de retrait', 'Banque', 'Tout le réseau', 'Classer']) {
      expect(screen.queryByText(texte)).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /Actualiser/ })).toBeNull()
  })
})

describe('TC-554 — la période', () => {
  it('[TC-554-12] à minuit, « Aujourd’hui » prend la clé du jour suivant ; un mois choisi ne bouge pas', () => {
    vi.useFakeTimers({ now: new Date('2026-12-19T23:59:59.000Z') })
    const { result } = renderHook(() => usePeriodeReseau())
    expect(result.current[0]).toEqual({ type: 'jour', cle: businessDateKey(new Date('2026-12-19T23:59:59.000Z')) })
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(result.current[0]).toEqual({ type: 'jour', cle: businessDateKey(new Date('2026-12-20T00:00:01.000Z')) })
    act(() => { result.current[1]({ type: 'mois', cle: '2026-11' }) })
    act(() => { vi.advanceTimersByTime(24 * 3_600_000) })
    expect(result.current[0]).toEqual({ type: 'mois', cle: '2026-11' })
  })
})

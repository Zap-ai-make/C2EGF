/**
 * TC-483 — L'écran de la caissière : la journée calculée sur ce que le
 * téléphone a déjà (`useTransactions()`), sans aucune lecture Firestore, et
 * qui repart à zéro à minuit d'exploitation.
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §6.3, §7.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'

vi.mock('firebase/firestore', () => {
  const espion = () => vi.fn(() => { throw new Error('lecture Firestore interdite sur cet écran') })
  return {
    getDocs: espion(), getDoc: espion(), onSnapshot: espion(), getAggregateFromServer: espion(),
    collection: vi.fn(), collectionGroup: vi.fn(), doc: vi.fn(), query: vi.fn(), where: vi.fn(),
  }
})
vi.mock('../../src/context/transactions.jsx', () => ({ useTransactions: vi.fn() }))
vi.mock('../../src/context/envoisContexte.js', () => ({ useEnvois: vi.fn(() => null) }))

import { getDocs, onSnapshot, getAggregateFromServer } from 'firebase/firestore'
import { useTransactions } from '../../src/context/transactions.jsx'
import { useEnvois } from '../../src/context/envoisContexte.js'
import { SAISIE, REGLEMENT, REFUSEE } from '../../src/services/fileEnvoi.js'
import Dashboard from '../../src/pages/Dashboard.jsx'

const texte = (el) => el.textContent.replace(/\s/g, ' ')
const feuille = (attendu) => (_, el) => el?.children.length === 0 && texte(el) === attendu

const ligne = (o) => ({
  type: 'Dépôt', montant: 100000, statut: 'Validée', clientId: 'c1',
  client: { prenom: 'Assiata', nom: 'SOUDRE' }, date: '15/12/2026 10:12',
  createdAt: { toMillis: () => Date.parse('2026-12-15T10:12:00Z') }, ...o,
})

const memoire = (pendingTransactions, completedTransactions) =>
  useTransactions.mockReturnValue({ pendingTransactions, completedTransactions })

describe('TC-483 — la journée de la caissière', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T14:20:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('[TC-01] non terminées et validées du jour comptent ; une non terminée de la veille non', () => {
    memoire(
      [
        ligne({ id: 'd1', type: 'Retrait', montant: 80000, statut: 'Non Terminées' }),
        ligne({ id: 'd0', montant: 999000, statut: 'Non Terminées', date: '14/12/2026 17:00', createdAt: { toMillis: () => Date.parse('2026-12-14T17:00:00Z') } }),
      ],
      [ligne({ id: 'h1', montant: 100000 })],
    )
    render(<Dashboard />)
    expect(screen.getByText(feuille('180 000 F'))).toBeInTheDocument()
    expect(screen.getByText(feuille('100 000 F'))).toBeInTheDocument()
    expect(screen.getByText(feuille('80 000 F'))).toBeInTheDocument()
  })

  it('[TC-02] la validation d\'une non terminée ne change pas les chiffres', () => {
    const commun = { montant: 150000, createdAt: { toMillis: () => Date.parse('2026-12-15T09:00:00Z') }, date: '15/12/2026 09:00' }
    memoire([ligne({ id: 'd1', statut: 'Non Terminées', ...commun })], [])
    const { rerender } = render(<Dashboard />)
    expect(screen.getAllByText(feuille('150 000 F')).length).toBeGreaterThan(0)
    const avant = screen.getByRole('region', { name: 'La journée' }).textContent

    memoire([], [ligne({ id: 'h9', statut: 'Encaissé par Cash', ...commun })])
    rerender(<Dashboard />)
    expect(screen.getByRole('region', { name: 'La journée' }).textContent).toBe(avant)
  })

  it('[TC-03] à minuit, l\'écran resté ouvert repart à zéro', () => {
    vi.setSystemTime(new Date('2026-12-15T23:59:00Z'))
    memoire([], [ligne({ id: 'h1' })])
    render(<Dashboard />)
    expect(screen.queryByText("Aucune opération aujourd'hui pour l'instant.")).not.toBeInTheDocument()

    act(() => { vi.advanceTimersByTime(2 * 60_000) })
    expect(screen.getByText("Aucune opération aujourd'hui pour l'instant.")).toBeInTheDocument()
  })

  it('[TC-04] aucune lecture Firestore', () => {
    memoire([], [ligne({ id: 'h1' })])
    render(<Dashboard />)
    expect(getDocs).not.toHaveBeenCalled()
    expect(onSnapshot).not.toHaveBeenCalled()
    expect(getAggregateFromServer).not.toHaveBeenCalled()
  })

  it('[TC-05] le titre de la page', () => {
    memoire([], [])
    render(<Dashboard />)
    expect(screen.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeInTheDocument()
  })
  it('[TC-06] une saisie refusée par le serveur ne compte pas ; une ligne au règlement refusé, si', () => {
    useEnvois.mockReturnValue({ operations: [
      { id: 'file-9', type: SAISIE, etat: REFUSEE },
      { id: 'op-2', type: REGLEMENT, etat: REFUSEE, charge: { draftId: 'd1' } },
    ] })
    memoire(
      [ligne({ id: 'file-9', montant: 70000, statut: 'Non Terminées' }), ligne({ id: 'd1', type: 'Retrait', montant: 30000, statut: 'Non Terminées', clientId: 'c2' })],
      [ligne({ id: 'h1', montant: 100000 })],
    )
    render(<Dashboard />)
    expect(screen.getByText(feuille('130 000 F'))).toBeInTheDocument()
  })

  it('[TC-07] un historique arrêté se dit : les chiffres n’ont plus les validées', () => {
    useTransactions.mockReturnValue({ pendingTransactions: [], completedTransactions: [], historiqueArrete: true })
    render(<Dashboard />)
    expect(screen.getByRole('alert')).toHaveTextContent('L’historique ne se met plus à jour. Rechargez la page.')
  })
})

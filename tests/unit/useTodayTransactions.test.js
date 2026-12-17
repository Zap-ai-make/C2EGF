// @vitest-environment jsdom
/**
 * TC-012 — useTodayTransactions : filtrage statut 'Annulée'
 *
 * Comportement protege apres MASTER-SEC-003 :
 *   useTodayTransactions(allTransactions) ne doit PAS retourner de transaction
 *   dont statut === 'Annulée', meme si la date correspond a aujourd'hui.
 *   Ce filtrage empeche les transactions annulees d'apparaitre dans les
 *   agregations dashboard (topClient, compteurs du jour).
 *
 * Fichier source : src/hooks/useTodayTransactions.js
 * Dependance : src/utils/helpers.js (parsefrenchDate) — non mockee
 *
 * Horloge figee : vi.setSystemTime(new Date('2026-06-17T10:00:00.000Z'))
 *   => "aujourd'hui" = Wed Jun 17 2026
 *
 * Cas couverts :
 *   TC-012-1 : statut 'Annulée' du jour => exclu
 *   TC-012-2 : statut 'Validée' du jour => inclus
 *   TC-012-3 : statut 'Remboursée' du jour => inclus
 *   TC-012-4 : statut 'Non Terminées' du jour => inclus
 *   TC-012-5 : mix Validée + Annulée + Remboursée => seules Validée et Remboursée incluses
 *   TC-012-6 : tableau vide => retourne []
 *   TC-012-7 : Annulée hier => exclue (filtre date, pas statut)
 *
 * Interdictions :
 *   - Aucun mock de parsefrenchDate ni de Date directement.
 *   - Aucune modification de src/.
 *   - Aucun acces Firebase, aucun acces reseau.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'

import {
  transactionTopToday,
  transactionLowToday,
  transactionAnnuleeToday,
  transactionRembToday,
  transactionPendingToday,
} from '../fixtures/dashboard.js'

import { useTodayTransactions } from '../../src/hooks/useTodayTransactions.js'

// ---------------------------------------------------------------------------
// Horloge figee a 2026-06-17T10:00:00.000Z pour tous les tests de ce fichier
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-17T10:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// TC-012 — useTodayTransactions direct
// ---------------------------------------------------------------------------

describe('TC-012 -- useTodayTransactions : filtrage statut Annulee', () => {

  it('[TC-012-0] se réévalue au passage de minuit métier sans changement de liste', () => {
    vi.setSystemTime(new Date('2026-06-30T23:59:59.000Z'))
    const transaction = {
      id: 'txn-next-day',
      date: '01/07/2026 00:00',
      statut: 'Validée',
    }
    const { result } = renderHook(() => useTodayTransactions([transaction]))
    expect(result.current).toEqual([])

    act(() => vi.advanceTimersByTime(1100))

    expect(result.current.map(item => item.id)).toEqual(['txn-next-day'])
  })

  // -------------------------------------------------------------------------
  // [TC-012-1] Transaction statut 'Annulée' du jour doit etre exclue
  //
  // transactionAnnuleeToday.date = '17/06/2026 11:00' => correspond a aujourd'hui
  // transactionAnnuleeToday.statut = 'Annulée'
  // Avant correction : incluse (regression). Apres correction : exclue.
  // -------------------------------------------------------------------------

  it("[TC-012-1] transaction 'Annulée' du jour est exclue de todayTransactions", () => {
    const allTransactions = [transactionAnnuleeToday]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    expect(result.current).toHaveLength(0)
  })

  it("[TC-012-1b] l'ID de la transaction 'Annulée' n'apparait pas dans todayTransactions", () => {
    const allTransactions = [transactionAnnuleeToday, transactionTopToday]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    const ids = result.current.map(t => t.id)
    expect(ids).not.toContain('txn-annulee-today-001')
  })

  // -------------------------------------------------------------------------
  // [TC-012-2] Transaction statut 'Validée' du jour doit etre incluse
  // -------------------------------------------------------------------------

  it("[TC-012-2] transaction 'Validée' du jour est incluse dans todayTransactions", () => {
    const allTransactions = [transactionTopToday]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    expect(result.current).toHaveLength(1)
    expect(result.current[0].id).toBe('txn-top-today-001')
  })

  // -------------------------------------------------------------------------
  // [TC-012-3] Transaction statut 'Remboursée' du jour doit etre incluse
  //
  // 'Remboursée' n'est pas 'Annulée' => le filtre ne doit pas l'exclure.
  // -------------------------------------------------------------------------

  it("[TC-012-3] transaction 'Remboursée' du jour est incluse dans todayTransactions", () => {
    const allTransactions = [transactionRembToday]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    expect(result.current).toHaveLength(1)
    expect(result.current[0].id).toBe('txn-remb-today-001')
  })

  // -------------------------------------------------------------------------
  // [TC-012-4] Transaction statut 'Non Terminées' du jour doit etre incluse
  //
  // Les transactions en attente du jour sont incluses dans le dashboard.
  // -------------------------------------------------------------------------

  it("[TC-012-4] transaction 'Non Terminées' du jour est incluse dans todayTransactions", () => {
    const allTransactions = [transactionPendingToday]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    expect(result.current).toHaveLength(1)
    expect(result.current[0].id).toBe('txn-pending-today-001')
  })

  // -------------------------------------------------------------------------
  // [TC-012-5] Mix Validée + Annulée + Remboursée du jour
  //
  // Seules les transactions non-'Annulée' doivent apparaitre.
  // transactionTopToday (Validée) + transactionAnnuleeToday (Annulée)
  //   + transactionRembToday (Remboursée) + transactionLowToday (Validée)
  // Attendu : 3 transactions (les 3 non-'Annulée').
  // -------------------------------------------------------------------------

  it('[TC-012-5a] mix du jour -- retourne 3 transactions (excluant la 1 Annulée)', () => {
    const allTransactions = [
      transactionTopToday,
      transactionAnnuleeToday,
      transactionRembToday,
      transactionLowToday,
    ]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    expect(result.current).toHaveLength(3)
  })

  it("[TC-012-5b] mix du jour -- transaction 'Annulée' absente du resultat", () => {
    const allTransactions = [
      transactionTopToday,
      transactionAnnuleeToday,
      transactionRembToday,
      transactionLowToday,
    ]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    const ids = result.current.map(t => t.id)
    expect(ids).not.toContain('txn-annulee-today-001')
  })

  it("[TC-012-5c] mix du jour -- transaction 'Validée' presente dans le resultat", () => {
    const allTransactions = [
      transactionTopToday,
      transactionAnnuleeToday,
      transactionRembToday,
      transactionLowToday,
    ]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    const ids = result.current.map(t => t.id)
    expect(ids).toContain('txn-top-today-001')
    expect(ids).toContain('txn-low-today-001')
  })

  it("[TC-012-5d] mix du jour -- transaction 'Remboursée' presente dans le resultat", () => {
    const allTransactions = [
      transactionTopToday,
      transactionAnnuleeToday,
      transactionRembToday,
      transactionLowToday,
    ]

    const { result } = renderHook(() => useTodayTransactions(allTransactions))

    const ids = result.current.map(t => t.id)
    expect(ids).toContain('txn-remb-today-001')
  })

  // -------------------------------------------------------------------------
  // [TC-012-6] Tableau vide => retourne []
  // -------------------------------------------------------------------------

  it('[TC-012-6] tableau vide -- retourne []', () => {
    const { result } = renderHook(() => useTodayTransactions([]))

    expect(result.current).toEqual([])
  })

  // -------------------------------------------------------------------------
  // [TC-012-7] Transaction 'Annulée' d'hier => exclue par le filtre date
  //
  // Cette exclusion existait deja avant MASTER-SEC-003 (filtre date).
  // Le statut ne change pas ce comportement.
  // -------------------------------------------------------------------------

  it("[TC-012-7] transaction 'Annulée' d'hier -- exclue (filtre date, pas statut seul)", () => {
    // transactionYesterday est Validée d'hier => exclue par date
    // On cree un objet inline Annulée d'hier pour verifier la combinaison
    const annuleeYesterday = {
      id: 'txn-annulee-yesterday-001',
      date: '16/06/2026 15:00',
      montant: 4000,
      type: 'Dépôt',
      statut: 'Annulée',
      storeId: 'store-a',
      reseau: 'Orange',
      client: { nom: 'Test', prenom: 'Annule' },
    }

    const { result } = renderHook(() => useTodayTransactions([annuleeYesterday]))

    expect(result.current).toHaveLength(0)
  })

})

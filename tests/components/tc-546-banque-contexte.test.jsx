import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act } from '@testing-library/react'
import React from 'react'

const service = {}
const { runStoreTransactionCommand } = vi.hoisted(() => ({ runStoreTransactionCommand: vi.fn() }))

vi.mock('../../src/services/firestore', () => ({
  firestoreService: new Proxy({}, { get: (_, nom) => (...args) => service[nom](...args) }),
}))
vi.mock('../../src/services/settlementService', () => ({ addTransactionPayment: vi.fn(), addTransactionRefund: vi.fn() }))
vi.mock('../../src/services/storeTransactionCommandService.js', () => ({ runStoreTransactionCommand }))
vi.mock('../../src/context/AuthContext', () => ({ AuthContext: React.createContext(null) }))
vi.mock('../../src/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), toasts: [], removeToast: () => {} }) }))

import { TransactionsProvider, useTransactions } from '../../src/context/transactions.jsx'
import { AuthContext } from '../../src/context/AuthContext'
import { EnvoisContext } from '../../src/context/envoisContexte.js'
import { EN_ATTENTE, ENVOYEE, BANQUE } from '../../src/services/fileEnvoi.js'
import { fauxHistorique } from '../fixtures/fauxHistorique.js'

/**
 * TC-546 (contexte) — les gestes de la banque dans le contexte des transactions
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md). Ils partent
 * par la file sous leur propre commande ; l'annulation ne passe JAMAIS par
 * `trashDraft` ou `trashHistory`, qui la refuseraient (TC-543).
 */

const AUTH = {
  currentUser: { uid: 'u1', email: 'b1@c2egf.test' },
  userProfile: { role: 'store_admin', storeId: 'store-a', name: 'Awa' },
  activeStore: { id: 'store-a', name: 'Boutique A' },
  loading: false,
}

const fileSimulee = () => ({
  disponible: true,
  soumettre: vi.fn(async () => ({ statut: EN_ATTENTE })),
  retirer: vi.fn(),
  operations: [],
  enAttente: [],
  refusees: [],
})

let tx
function Lecteur() {
  tx = useTransactions()
  return null
}

function monter(envois) {
  const arbre = (
    <AuthContext.Provider value={AUTH}>
      <TransactionsProvider>
        <Lecteur />
      </TransactionsProvider>
    </AuthContext.Provider>
  )
  render(envois ? <EnvoisContext.Provider value={envois}>{arbre}</EnvoisContext.Provider> : arbre)
}

const enAttente = { id: 'bq1', type: 'Banque', operation: 'depot', reseau: 'Orange', montant: 500_000, montantTraite: 0, resteATraiter: 500_000, tranches: [], statut: 'Non Terminées' }
const validee = { id: 'bq2', type: 'Banque', operation: 'retrait', reseau: 'Orange', montant: 200_000, montantTraite: 200_000, resteATraiter: 0, tranches: [], statut: 'Validée', validatedAt: new Date(1) }
const AVANT_BQ1 = { operation: 'depot', montant: 500_000, montantTraite: 0 }

beforeEach(() => {
  for (const nom of Object.keys(service)) delete service[nom]
  const { api } = fauxHistorique([])
  Object.assign(service, api, {
    migrateLocalStorageData: vi.fn(),
    subscribeToDrafts: (cb) => { cb([enAttente]); return () => {} },
    subscribeToHistory: (cb) => { cb([validee]); return () => {} },
    trashDraft: vi.fn(),
    trashHistory: vi.fn(),
  })
  runStoreTransactionCommand.mockReset()
  runStoreTransactionCommand.mockResolvedValue({})
  tx = undefined
})

const pret = async () => {
  await waitFor(() => expect(tx?.pendingTransactions?.length).toBeGreaterThan(0))
  await waitFor(() => expect(tx.completedTransactions.length).toBeGreaterThan(0))
}

describe('TC-546 — les gestes de la banque dans le contexte', () => {
  it('[TC-546-08] saisie, encaissement et modification partent par la file sous leur commande', async () => {
    const envois = fileSimulee()
    monter(envois)
    await pret()
    let issue
    await act(async () => { issue = await tx.ajouterBanque({ operation: 'depot', montant: 500_000 }, 'Validée') })
    expect(issue).toEqual({ statut: EN_ATTENTE })
    expect(envois.soumettre).toHaveBeenCalledWith(BANQUE, {
      commande: { action: 'addBankOperation', transaction: { operation: 'depot', montant: 500_000 }, statut: 'Validée' }, reseau: 'Orange',
    })

    await act(async () => { await tx.encaisserBanque('bq1', 200_000) })
    expect(envois.soumettre).toHaveBeenCalledWith(BANQUE, {
      commande: { action: 'settleBankOperation', draftId: 'bq1', amount: 200_000 }, reseau: 'Orange', avant: AVANT_BQ1,
    })

    await act(async () => { await tx.modifierBanque('bq1', { montant: 400_000 }) })
    expect(envois.soumettre).toHaveBeenCalledWith(BANQUE, {
      commande: { action: 'updateBankOperation', draftId: 'bq1', updates: { montant: 400_000 } }, reseau: 'Orange', avant: AVANT_BQ1,
    })
  })

  it('[TC-546-09] sans file, la commande part directement', async () => {
    monter()
    await pret()
    let issue
    await act(async () => { issue = await tx.ajouterBanque({ operation: 'retrait', montant: 100_000 }, 'Non Terminées') })
    expect(issue).toEqual({ statut: ENVOYEE })
    expect(runStoreTransactionCommand).toHaveBeenCalledWith({ action: 'addBankOperation', transaction: { operation: 'retrait', montant: 100_000 }, statut: 'Non Terminées' })
  })

  it('[TC-546-10] « Annuler » vise trashBankOperation, en attente comme validée', async () => {
    const envois = fileSimulee()
    monter(envois)
    await pret()
    await act(async () => { await tx.trashTransaction('bq1') })
    await act(async () => { await tx.trashTransaction('bq2') })
    expect(envois.soumettre).toHaveBeenCalledWith(
      BANQUE,
      { commande: { action: 'trashBankOperation', draftId: 'bq1' }, reseau: 'Orange', avant: AVANT_BQ1 },
      { id: 'banque-annulation-bq1' },
    )
    expect(envois.soumettre).toHaveBeenCalledWith(
      BANQUE,
      { commande: { action: 'trashBankOperation', historyId: 'bq2' }, reseau: 'Orange', avant: { operation: 'retrait', montant: 200_000, montantTraite: 200_000 } },
      { id: 'banque-annulation-bq2' },
    )
    expect(service.trashDraft).not.toHaveBeenCalled()
    expect(service.trashHistory).not.toHaveBeenCalled()
  })

  it('[TC-546-11] une ligne de banque encaissée en partie ne se modifie plus ; l’annulation reste', async () => {
    monter(fileSimulee())
    await pret()
    const entamee = tx.getActionButtons({ ...enAttente, montantTraite: 200_000, resteATraiter: 300_000 })
    expect(entamee.modifier).toBe(false)
    expect(entamee.annuler).not.toBe(false)
  })
})

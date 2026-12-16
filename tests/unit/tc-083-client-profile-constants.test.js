/**
 * TC-083 — Caractérisation : les constantes front dérivent du profil client actif.
 *
 * NETWORK_OPTIONS / TRANSACTION_TYPES / PAYMENT_METHODS ne sont pas codées en dur :
 * elles dérivent de config/clients (profil sélectionné par VITE_CLIENT_ID). Ce test
 * VERROUILLE les valeurs du client de CE dépôt — C2EGF BURKINA — pour qu'aucune
 * modification du profil ne passe inaperçue.
 *
 * Si ce test échoue en résolvant le profil pilote ('_pilot'), c'est que
 * l'environnement de test ne charge pas VITE_CLIENT_ID=c2egf_burkina : le fichier
 * .env local est absent ou incomplet (il est gitignoré — voir .env.example).
 *
 * C2EGF est configuré comme TAOFIC sur les 4 axes : 1 réseau (Orange), pas de
 * Crédit, 2 méthodes de règlement, dealer mono-réseau. Ce qui les distingue est
 * la marque, pas les options.
 */

import { describe, it, expect } from 'vitest'
import { NETWORK_OPTIONS, TRANSACTION_TYPES, PAYMENT_METHODS } from '../../src/utils/constants.js'
import { DEALER_NETWORK } from '../../src/constants/dealerConstants.js'
import { activeProfile } from '../../src/config/activeClientProfile.js'
import { resolveProfile } from '../../config/clients/index.js'

describe('TC-083 — Constantes dérivées du profil client actif', () => {
  it('le profil actif en test est bien C2EGF (VITE_CLIENT_ID via .env)', () => {
    expect(activeProfile.id).toBe('c2egf_burkina')
  })

  it('NETWORK_OPTIONS = profil C2EGF (un seul réseau)', () => {
    expect(NETWORK_OPTIONS).toEqual(['Orange'])
  })

  it('TRANSACTION_TYPES = profil C2EGF (Dépôt/Retrait, sans Crédit)', () => {
    expect(TRANSACTION_TYPES).toEqual([
      { value: 'Dépôt', label: 'Dépôt' },
      { value: 'Retrait', label: 'Retrait' },
    ])
  })

  it('PAYMENT_METHODS = profil C2EGF (Orange Money, Cash)', () => {
    expect(PAYMENT_METHODS).toEqual(['Orange Money', 'Cash'])
  })

  it('DEALER_NETWORK = profil C2EGF (Orange, mono-réseau)', () => {
    expect(DEALER_NETWORK).toBe('Orange')
  })

  it('le démarrage C2EGF expose uniquement le parcours simplifié des caissières', () => {
    expect(activeProfile.storeWorkspace).toEqual({
      // Le tableau de bord est revenu dans la rangée, mais la caissière
      // continue d'ouvrir l'application sur Transactions.
      landing: 'transactions',
      navigation: {
        dashboard: true,
        standaloneClientForm: false,
        dealerRequests: false,
        internalDebts: false,
      },
      transactions: {
        dealerOperations: false,
        collaborations: false,
      },
      history: {
        dealer: true,
        dealerLabel: 'Ravitaillement',
        collaborations: false,
        internalDebts: false,
        // Toute la boutique opère sous un compte unique : les deux colonnes
        // d'opérateur répétaient le même nom sur chaque ligne.
        operatorColumns: false,
      },
    })
  })

  it('le pilote conserve l’espace boutique complet pour les autres instances', () => {
    expect(resolveProfile('_pilot').storeWorkspace).toEqual({
      landing: 'dashboard',
      navigation: {
        dashboard: true,
        standaloneClientForm: true,
        dealerRequests: true,
        internalDebts: true,
      },
      transactions: {
        dealerOperations: true,
        collaborations: true,
      },
      history: {
        dealer: true,
        dealerLabel: 'Dealer',
        collaborations: true,
        internalDebts: true,
        operatorColumns: true,
      },
    })
  })
})

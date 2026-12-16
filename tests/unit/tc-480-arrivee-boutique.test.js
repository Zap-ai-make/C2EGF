/**
 * TC-480 — L'arrivée de la boutique : `storeWorkspace.landing`.
 *
 * Voir le tableau de bord et y arriver sont deux décisions distinctes. Chez
 * C2EGF, la caissière travaille dans Transactions du matin au soir : le
 * tableau de bord revient dans la rangée, l'arrivée reste sur Transactions.
 *
 * Un invariant garde le drapeau : on n'arrive JAMAIS sur une page absente de
 * la navigation. Une arrivée « dashboard » avec un tableau de bord masqué
 * retombe sur Transactions.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

async function arriveeAvec({ landing, dashboard }) {
  vi.resetModules()
  vi.doMock('../../src/constants/storeWorkspace.js', () => ({
    STORE_LANDING: landing,
    STORE_NAVIGATION_VISIBILITY: {
      dashboard,
      standaloneClientForm: true,
      dealerRequests: true,
      internalDebts: true,
    },
    STORE_TRANSACTION_VISIBILITY: { dealerOperations: true, collaborations: true },
    STORE_HISTORY_CONFIG: {
      dealer: true, dealerLabel: 'Dealer', collaborations: true, internalDebts: true, operatorColumns: true,
    },
  }))
  const { getDefaultRouteForRole } = await import('../../src/utils/roleRouting.js')
  const { AUTH_ROLES } = await import('../../src/constants/authMessages')
  return getDefaultRouteForRole(AUTH_ROLES.STORE_ADMIN)
}

afterEach(() => {
  vi.doUnmock('../../src/constants/storeWorkspace.js')
  vi.resetModules()
})

describe('TC-480 — arrivée de la boutique', () => {
  it('[AR-01] pilote : arrivée sur le tableau de bord, à sa propre adresse', async () => {
    expect(await arriveeAvec({ landing: 'dashboard', dashboard: true })).toBe('/tableau-de-bord')
  })

  it('[AR-02] C2EGF : tableau de bord visible, arrivée sur Transactions', async () => {
    expect(await arriveeAvec({ landing: 'transactions', dashboard: true })).toBe('/transactions')
  })

  it('[AR-03] tableau de bord masqué : jamais d’arrivée dessus', async () => {
    expect(await arriveeAvec({ landing: 'dashboard', dashboard: false })).toBe('/transactions')
  })

  it('[AR-04] profil réel : l’entrée « Tableau de bord » mène à /tableau-de-bord', async () => {
    const { STORE_NAV_ITEMS, DASHBOARD_PATH } = await import('../../src/constants/navigation.js')
    expect(DASHBOARD_PATH).toBe('/tableau-de-bord')
    expect(STORE_NAV_ITEMS.find((item) => item.name === 'Tableau de bord')?.path).toBe(DASHBOARD_PATH)
  })
})

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

/**
 * TC-563 — l'onglet Boutiques ne compte que les boutiques qui ont travaillé ces
 * dernières 24 h : « 3/4 boutiques », aucune donnée d'une inactive dans le
 * bilan, les inactives en bas sous « Sans mouvement depuis 24 h »
 * (docs/superpowers/specs/2026-12-22-boutiques-actives-et-credit-lisible-design.md §2 ;
 * maquette https://claude.ai/artifact/1dhrP2kMLEfyQZ9ggTsKxu).
 */

const listNetworkCaisses = vi.fn()
const listArgentDehors = vi.fn()
vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauDepuis({
  caisses: () => listNetworkCaisses(),
  dehors: () => listArgentDehors(),
}))

const { default: PatronBoutiques } = await import('../../src/pages/admin/PatronBoutiques.jsx')
const { formatCurrency } = await import('../../src/utils/formatCurrency.js')

const HEURE = 3_600_000
const JOUR = 24 * HEURE
const caisse = (i, age) => ({
  storeId: 's' + i, name: 'BOUTIQUE ' + i, stock: 1000 * i, liquidite: 500 * i,
  derniereActivite: new Date(Date.now() - age),
})
const avecCaisses = (caisses) => listNetworkCaisses.mockResolvedValue({
  caisses, total: caisses.length, sommeStock: 0, sommeLiquidite: 0, illisibles: 0,
})
const DEHORS = {
  parBoutique: [
    { storeId: 's1', name: 'BOUTIQUE 1', depots: 70000, retraits: 20000, dehors: 50000 },
    { storeId: 's4', name: 'BOUTIQUE 4', depots: 900000, retraits: 800000, dehors: 100000 },
  ],
  depots: 970000, retraits: 820000, dehors: 150000, illisibles: 0, horsReseau: 0,
}

beforeEach(() => {
  listNetworkCaisses.mockReset()
  listArgentDehors.mockReset()
  avecCaisses([caisse(1, HEURE), caisse(2, 2 * HEURE), caisse(3, 5 * HEURE), caisse(4, 3 * JOUR + HEURE)])
  listArgentDehors.mockResolvedValue(DEHORS)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const espaces = (t) => t.replace(/\s+/g, ' ').trim()
const montant = (testId) => espaces(screen.getByTestId(testId).textContent)
const argent = (n) => espaces(formatCurrency(n))

describe('TC-563 — le bilan des boutiques actives', () => {
  it('[TC-563-01] « 3/4 boutiques », et aucune donnée de l’inactive, crédit compris', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(espaces(screen.getByTestId('bilan-comptees').textContent)).toBe('3/4 boutiques')
    expect(montant('bilan-stock')).toBe(argent(6000))
    expect(montant('bilan-especes')).toBe(argent(3000))
    expect(await screen.findByText(argent(70000), { selector: '[data-testid="bilan-credit"]', normalizer: espaces })).toBeInTheDocument()
    expect(montant('bilan-retraits')).toBe(argent(20000))
  })

  it('[TC-563-05] l’explication tient en une ligne, sans « ne sont pas comptées »', async () => {
    render(<PatronBoutiques />)
    const bilan = await screen.findByTestId('bilan-reseau')
    await screen.findByTestId('bilan-comptees')
    expect(within(bilan).getByText('Comptées : les boutiques qui ont travaillé ces dernières 24 h')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/ne sont pas comptées/)
  })
})

describe('TC-563 — les boutiques sans mouvement', () => {
  it('[TC-563-02] en bas, sous leur rubrique, grisées, avec « Rien depuis 3 jours »', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const rubrique = screen.getByRole('heading', { name: 'Sans mouvement depuis 24 h (1)' })
    const derniereActive = screen.getByTestId('boutique-s3')
    const inactive = screen.getByTestId('boutique-s4')
    expect(derniereActive.compareDocumentPosition(rubrique) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(rubrique.compareDocumentPosition(inactive) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(inactive).getByText('Rien depuis 3 jours')).toBeInTheDocument()
    expect(inactive).toHaveClass('border-dashed')
    expect(within(derniereActive).queryByText(/Rien depuis/)).toBeNull()
  })

  it('[TC-563-03] la recherche filtre les deux groupes ; sans inactive trouvée, la rubrique disparaît', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const chercher = screen.getByRole('searchbox', { name: 'Filtrer les boutiques' })
    fireEvent.change(chercher, { target: { value: 'BOUTIQUE 4' } })
    expect(screen.getByTestId('boutique-s4')).toBeInTheDocument()
    expect(screen.queryByTestId('boutique-s1')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sans mouvement depuis 24 h (1)' })).toBeInTheDocument()

    fireEvent.change(chercher, { target: { value: 'BOUTIQUE 2' } })
    expect(screen.getByTestId('boutique-s2')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Sans mouvement/ })).toBeNull()
  })

  it('[TC-563-04] l’heure de référence est celle de la lecture : deux heures plus tard, rien ne change de groupe', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T10:00:00.000Z'))
    avecCaisses([caisse(1, HEURE), caisse(2, 23 * HEURE)])
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s2')
    expect(espaces(screen.getByTestId('bilan-comptees').textContent)).toBe('2/2 boutiques')

    vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrer les boutiques' }), { target: { value: 'BOUTIQUE' } })
    expect(espaces(screen.getByTestId('bilan-comptees').textContent)).toBe('2/2 boutiques')
    expect(screen.queryByRole('heading', { name: /Sans mouvement/ })).toBeNull()
  })
})

// Relecture finale du chantier 6, I-1 : jamais un « 0 FCFA » qui ment.
describe('TC-563 — hors connexion, et personne n’a travaillé', () => {
  const sansZero = () => {
    for (const id of ['bilan-stock', 'bilan-especes']) expect(montant(id)).not.toBe(argent(0))
  }

  it('[TC-563-06] soldes du cache : la règle des 24 h ne s’applique pas, toutes comptent, et l’écran le dit', async () => {
    listNetworkCaisses.mockResolvedValue({
      caisses: [caisse(1, 3 * JOUR), caisse(2, 4 * JOUR)], total: 2, sommeStock: 0, sommeLiquidite: 0, illisibles: 0, depuisCache: true,
    })
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s2')
    expect(screen.getByTestId('bilan-hors-connexion')).toHaveTextContent('Hors connexion : soldes gardés sur cet appareil, toutes les boutiques comptées.')
    expect(screen.queryByTestId('bilan-comptees')).toBeNull()
    expect(montant('bilan-stock')).toBe(argent(3000))
    expect(screen.queryByRole('heading', { name: /Sans mouvement/ })).toBeNull()
  })

  it('[TC-563-07] cache sans soldes : « Inconnu », jamais « 0 FCFA »', async () => {
    const sansSolde = (i) => ({ storeId: 's' + i, name: 'BOUTIQUE ' + i, stock: null, liquidite: null, derniereActivite: null })
    listNetworkCaisses.mockResolvedValue({
      caisses: [sansSolde(1), sansSolde(2)], total: 2, sommeStock: 0, sommeLiquidite: 0, illisibles: 2, depuisCache: true,
    })
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s2')
    expect(montant('bilan-stock')).toBe('Inconnu')
    expect(montant('bilan-especes')).toBe('Inconnu')
  })

  it('[TC-563-08] en ligne, aucune boutique n’a travaillé : « — » et la phrase, jamais « 0 FCFA »', async () => {
    avecCaisses([caisse(1, 3 * JOUR), caisse(2, 5 * JOUR)])
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s2')
    expect(espaces(screen.getByTestId('bilan-comptees').textContent)).toBe('0/2 boutiques')
    expect(screen.getByText('Aucune boutique n’a travaillé ces dernières 24 h.')).toBeInTheDocument()
    sansZero()
    expect(montant('bilan-stock')).toBe('—')
    expect(await screen.findByText('—', { selector: '[data-testid="bilan-credit"]' })).toBeInTheDocument()
  })
})

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

/**
 * TC-556 — l'onglet Boutiques d'un patron âgé sur téléphone : la carte « Bilan
 * du réseau », la recherche et « Nouvelle boutique » sur une ligne, des cartes
 * sans tri ni date (docs/superpowers/specs/2026-12-21-disposition-patron-design.md ;
 * maquette https://claude.ai/artifact/65NJW7zBaNHYxaJ4ETxpQd).
 *
 * Aucune lecture de plus : le bilan reprend les deux sommes que l'écran lit déjà.
 */

const listNetworkCaisses = vi.fn()
const listArgentDehors = vi.fn()
vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauDepuis({
  caisses: () => listNetworkCaisses(),
  dehors: () => listArgentDehors(),
}))

const { default: PatronBoutiques } = await import('../../src/pages/admin/PatronBoutiques.jsx')
const { formatCurrency } = await import('../../src/utils/formatCurrency.js')

const JOUR = 24 * 3_600_000
// Actives par défaut (chantier 6, spec 2026-12-22) : le bilan ne compte que les
// boutiques qui ont bougé ces dernières 24 h (TC-563 en tient le détail).
const caisse = (i, extra = {}) => ({
  storeId: 's' + i, name: 'BOUTIQUE ' + i, stock: 1000 * i, liquidite: 500 * i,
  derniereActivite: new Date(Date.now() - 3_600_000), ...extra,
})
// Une caisse illisible l'est vraiment : le bilan se calcule sur les caisses.
const illisible = (i) => caisse(i, { stock: null, liquidite: null })
const CAISSES = {
  caisses: [caisse(3), caisse(1), caisse(2)], total: 3,
  sommeStock: 6000, sommeLiquidite: 3000, illisibles: 0,
}
const DEHORS = {
  parBoutique: [{ storeId: 's1', name: 'BOUTIQUE 1', depots: 70000, retraits: 20000, dehors: 50000 }],
  depots: 70000, retraits: 20000, dehors: 50000, illisibles: 0, horsReseau: 0,
}

beforeEach(() => {
  listNetworkCaisses.mockReset()
  listArgentDehors.mockReset()
  listNetworkCaisses.mockResolvedValue(CAISSES)
  listArgentDehors.mockResolvedValue(DEHORS)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const montant = (testId) => screen.getByTestId(testId).textContent.replace(/\s/g, ' ')
const attendu = (n) => formatCurrency(n).replace(/\s/g, ' ')

describe('TC-556 — le bilan du réseau', () => {
  it('[TC-556-01] le titre, le nombre de boutiques et les quatre chiffres du réseau', async () => {
    render(<PatronBoutiques />)
    const bilan = await screen.findByTestId('bilan-reseau')
    expect(within(bilan).getByText('Bilan du réseau')).toBeInTheDocument()
    expect((await within(bilan).findByTestId('bilan-comptees')).textContent.replace(/\s+/g, ' ').trim()).toBe('3/3 boutiques')
    for (const libelle of ['Stock Orange', 'Espèces', 'Crédit', 'Retraits non payés']) {
      expect(within(bilan).getByText(libelle)).toBeInTheDocument()
    }
    expect(montant('bilan-stock')).toBe(attendu(6000))
    expect(montant('bilan-especes')).toBe(attendu(3000))
    expect(await screen.findByText(attendu(70000), { selector: '[data-testid="bilan-credit"]', normalizer: (t) => t.replace(/\s/g, ' ') })).toBeInTheDocument()
    expect(montant('bilan-retraits')).toBe(attendu(20000))
  })

  it('[TC-556-02] chercher réduit les cartes, jamais les montants du bilan', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const avant = screen.getByTestId('bilan-reseau').textContent
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrer les boutiques' }), { target: { value: 'BOUTIQUE 2' } })
    expect(screen.queryByTestId('boutique-s1')).toBeNull()
    expect(screen.getByTestId('boutique-s2')).toBeInTheDocument()
    expect(screen.getByTestId('bilan-reseau').textContent).toBe(avant)
  })

  it('[TC-556-03] lecture en cours, échec : « … », « Indisponible », jamais un zéro', async () => {
    listNetworkCaisses.mockReturnValue(new Promise(() => {}))
    listArgentDehors.mockReturnValue(new Promise(() => {}))
    const { unmount } = render(<PatronBoutiques />)
    expect(montant('bilan-stock')).toBe('…')
    expect(montant('bilan-especes')).toBe('…')
    expect(montant('bilan-credit')).toBe('…')
    unmount()

    listNetworkCaisses.mockResolvedValue(CAISSES)
    listArgentDehors.mockRejectedValue(new Error('panne'))
    const second = render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(await screen.findByText('Indisponible', { selector: '[data-testid="bilan-credit"]' })).toBeInTheDocument()
    expect(montant('bilan-retraits')).toBe('Indisponible')
    expect(screen.getByTestId('credit-s1')).toHaveTextContent('—')
    second.unmount()

    listNetworkCaisses.mockRejectedValue(new Error('Service temporairement indisponible.'))
    render(<PatronBoutiques />)
    expect(await screen.findByRole('button', { name: /réessayer/i })).toBeInTheDocument()
    expect(screen.queryByTestId('bilan-reseau')).toBeNull()
  })

  it('[TC-556-08] un bilan incomplet le dit, sous les chiffres', async () => {
    listNetworkCaisses.mockResolvedValue({ ...CAISSES, caisses: [caisse(3), caisse(1), illisible(2)] })
    listArgentDehors.mockResolvedValue({ ...DEHORS, illisibles: 2 })
    render(<PatronBoutiques />)
    const reserves = await screen.findByTestId('bilan-reserves')
    expect(reserves).toHaveTextContent(/1 caisse illisible/)
    expect(reserves).toHaveTextContent(/2 opérations n’ont pas pu être lues/)
  })
})

describe('TC-556 — la ligne de recherche et les cartes', () => {
  it('[TC-556-04] plus de tri : les cartes sont toujours par nom', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(screen.queryByRole('combobox', { name: 'Trier les boutiques' })).toBeNull()
    expect(screen.getAllByTestId(/^boutique-s\d$/).map((l) => l.dataset.testid)).toEqual(['boutique-s1', 'boutique-s2', 'boutique-s3'])
  })

  it('[TC-556-05] la recherche et « Nouvelle boutique » sur la même ligne', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const ligne = screen.getByTestId('ligne-recherche')
    expect(within(ligne).getByRole('searchbox', { name: 'Filtrer les boutiques' })).toBeInTheDocument()
    expect(within(ligne).getByRole('button', { name: /Nouvelle boutique/ })).toBeInTheDocument()
  })

  it('[TC-556-06] « Flotte … · Dealer … » sans date ni « Orange » ; « Nouveau numéro » pendant 7 jours', async () => {
    const numeros = (modifiesLe) => ({ flotte: '70112233', dealer: '76445566', ...(modifiesLe ? { modifiesLe } : {}) })
    listNetworkCaisses.mockResolvedValue({
      ...CAISSES,
      caisses: [
        caisse(1, { numeros: numeros(new Date(Date.now() - (7 * JOUR - 3_600_000))) }),
        caisse(2, { numeros: numeros(new Date(Date.now() - (7 * JOUR + 3_600_000))) }),
        caisse(3, { numeros: numeros(null) }),
      ],
    })
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    for (const id of ['s1', 's2', 's3']) {
      expect(screen.getByTestId(`numeros-${id}`).textContent.replace(/\s+/g, ' ').trim()).toBe('Flotte 70 11 22 33 · Dealer 76 44 55 66')
    }
    expect(screen.getByTestId('numero-nouveau-s1')).toHaveTextContent('Nouveau numéro')
    expect(screen.queryByTestId('numero-nouveau-s2')).toBeNull()
    expect(screen.queryByTestId('numero-nouveau-s3')).toBeNull()
    expect(document.body.textContent).not.toMatch(/changés|Dealer Orange/)
  })

  it('[TC-556-07] les quatre cases d’une carte, avec les mots du bilan', async () => {
    render(<PatronBoutiques />)
    const carte = await screen.findByTestId('boutique-s1')
    for (const libelle of ['Stock Orange', 'Espèces', 'Crédit', 'Retraits non payés']) {
      expect(within(carte).getByText(libelle)).toBeInTheDocument()
    }
  })

  it('[TC-556-09] hors connexion : « Nouvelle boutique » grisé, « Connexion requise », la ligne tient', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const ligne = screen.getByTestId('ligne-recherche')
    const bouton = within(ligne).getByRole('button', { name: /Nouvelle boutique/ })
    expect(bouton).toBeDisabled()
    // (relecture I-1) La mention passe SOUS le bouton, en 14 px : à côté, elle
    // écrasait le champ de recherche à une loupe dans un carré (mesuré à 390 px).
    const mention = within(ligne).getByText('Connexion requise')
    expect(mention).toHaveClass('text-sm')
    expect(bouton.parentElement).toHaveClass('flex-col')
    expect(bouton.compareDocumentPosition(mention) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('[TC-556-11] (relecture I-3) la recherche reste à l’écran quand on fait défiler les boutiques', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(screen.getByTestId('ligne-recherche')).toHaveClass('sticky', '-top-3')
  })
})

describe('TC-556 — un bilan incomplet ne passe pas pour complet (relecture I-2)', () => {
  it('[TC-556-10] toutes les caisses illisibles : « Inconnu », jamais « 0 FCFA » ; en partie : le montant porte « incomplet »', async () => {
    listNetworkCaisses.mockResolvedValue({ ...CAISSES, caisses: [illisible(1), illisible(2), illisible(3)] })
    const { unmount } = render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(montant('bilan-stock')).toBe('Inconnu')
    expect(montant('bilan-especes')).toBe('Inconnu')
    expect(screen.getByTestId('bilan-reseau')).not.toHaveTextContent(/^.*Stock Orange\s*0\sFCFA/)
    unmount()

    listNetworkCaisses.mockResolvedValue({ ...CAISSES, caisses: [caisse(3), caisse(1), illisible(2)] })
    listArgentDehors.mockResolvedValue({ ...DEHORS, illisibles: 2 })
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(montant('bilan-stock')).toBe(attendu(4000))
    expect(screen.getByTestId('bilan-stock-incomplet')).toHaveTextContent('incomplet')
    expect(screen.getByTestId('bilan-especes-incomplet')).toHaveTextContent('incomplet')
    expect(await screen.findByTestId('bilan-credit-incomplet')).toHaveTextContent('incomplet')
    expect(screen.getByTestId('bilan-retraits-incomplet')).toHaveTextContent('incomplet')
    expect(screen.getByTestId('bilan-reserves')).toHaveClass('text-warn')
  })

  it('[TC-556-12] un bilan complet ne porte aucune mention « incomplet »', async () => {
    render(<PatronBoutiques />)
    await screen.findByText(attendu(70000), { selector: '[data-testid="bilan-credit"]', normalizer: (t) => t.replace(/\s/g, ' ') })
    expect(screen.queryByTestId('bilan-stock-incomplet')).toBeNull()
    expect(screen.queryByTestId('bilan-credit-incomplet')).toBeNull()
  })
})

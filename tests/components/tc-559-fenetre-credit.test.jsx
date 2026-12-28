import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

/**
 * TC-559 — l'onglet Boutiques : toucher « Crédit » ou « Retraits non payés »
 * ouvre, par le bas, la liste des agents de CETTE boutique ; un rond vert
 * appelle sa flotte (docs/superpowers/specs/2026-12-21-credit-et-tableau-patron-design.md §1 ;
 * maquette https://claude.ai/artifact/Yaj7UTQd6fpa6Jji9cjGXj).
 *
 * Les règles et la lecture sont tenues par TC-558 ; ici, l'écran.
 */

const listNetworkCaisses = vi.fn()
const listArgentDehors = vi.fn()
vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauDepuis({
  caisses: () => listNetworkCaisses(),
  dehors: () => listArgentDehors(),
}))
const lireEnAttenteBoutique = vi.fn()
vi.mock('../../src/services/enAttenteBoutiqueService.js', () => ({
  lireEnAttenteBoutique: (...a) => lireEnAttenteBoutique(...a),
}))

const { default: PatronBoutiques } = await import('../../src/pages/admin/PatronBoutiques.jsx')
const { default: Dialog } = await import('../../src/components/ui/Dialog.jsx')
const { formatCurrency } = await import('../../src/utils/formatCurrency.js')

const HEURE = 3_600_000
const ilYa = (ms) => new Date(Date.now() - ms)
const caisse = (i, extra = {}) => ({ storeId: 's' + i, name: 'BOUTIQUE ' + i, stock: 1000 * i, liquidite: 500 * i, ...extra })
const avecCaisses = (caisses) => listNetworkCaisses.mockResolvedValue({
  caisses, total: caisses.length, sommeStock: 0, sommeLiquidite: 0, illisibles: 0,
})
const DEHORS = {
  parBoutique: [{ storeId: 's1', name: 'BOUTIQUE 1', depots: 375000, retraits: 80000, dehors: 295000 }],
  depots: 375000, retraits: 80000, dehors: 295000, illisibles: 0, horsReseau: 0,
}
const op = (id, type, montant, clientId, prenom, nom, code, age) => ({
  id, type, montant, clientId, client: { prenom, nom }, code, createdAt: ilYa(age),
})
const LIGNES = [
  op('d2', 'Dépôt', 50000, 'k1', 'Hamado', 'KABORE', '45441020', 3 * HEURE),
  op('d3', 'Dépôt', 125000, 'k2', 'Salif', 'OUEDRAOGO', '45117788', 5 * HEURE),
  op('d1', 'Dépôt', 200000, 'k1', 'Hamado', 'KABORE', '45441020', 50 * HEURE),
  op('d4', 'Retrait', 80000, 'k3', 'Fatimata', 'SANA', '45229031', 3 * HEURE),
]
const lu = (lignes, depuisServeur = true) => ({ lignes, depuisServeur })

beforeEach(() => {
  listNetworkCaisses.mockReset()
  listArgentDehors.mockReset()
  lireEnAttenteBoutique.mockReset()
  avecCaisses([caisse(1, { numeros: { flotte: '70112233', dealer: '76445566', modifiesLe: null } }), caisse(2)])
  listArgentDehors.mockResolvedValue(DEHORS)
  lireEnAttenteBoutique.mockResolvedValue(lu(LIGNES))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const espaces = (t) => t.replace(/\s+/g, ' ').trim()
const argent = (n) => espaces(formatCurrency(n))
const ouvrir = async (nom) => {
  fireEvent.click(await screen.findByRole('button', { name: nom }))
  return screen.findByRole('dialog')
}

describe('TC-559 — la fenêtre du crédit', () => {
  it('[TC-559-01] rien n’est lu tant que le patron ne touche pas une case', async () => {
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    expect(screen.getByRole('button', { name: 'Voir le crédit de BOUTIQUE 1' })).toBeInTheDocument()
    expect(lireEnAttenteBoutique).not.toHaveBeenCalled()
  })

  // Chantier 6 (spec 2026-12-22 §1, maquette) : qui doit à qui en une phrase, le
  // total en gros sur un bandeau, puis « En retard » avant « Récents ».
  it('[TC-559-02] « Crédit » : la phrase, le total, puis les agents en retard avant les récents', async () => {
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(within(fenetre).getByRole('heading', { name: 'Crédit' })).toBeInTheDocument()
    expect(within(fenetre).getByText('BOUTIQUE 1')).toBeInTheDocument()
    expect(await within(fenetre).findByText('2 agents doivent à la boutique')).toBeInTheDocument()
    expect(espaces(within(fenetre).getByTestId('fenetre-total').textContent)).toBe(argent(375000))
    expect(within(fenetre).getByText('1 en retard')).toBeInTheDocument()
    expect(within(fenetre).getByText('1 récent')).toBeInTheDocument()

    const retard = within(fenetre).getByRole('region', { name: 'En retard · plus d’un jour' })
    const recents = within(fenetre).getByRole('region', { name: 'Récents · moins d’un jour' })
    expect(retard.compareDocumentPosition(recents) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const kabore = espaces(within(retard).getByRole('listitem').textContent)
    expect(kabore).toContain('Hamado KABORE')
    expect(kabore).toContain('Code 45441020 · 2 opérations')
    expect(kabore).toContain(argent(250000))
    expect(within(retard).getByText('2 jours')).toHaveClass('text-danger')
    const ouedraogo = espaces(within(recents).getByRole('listitem').textContent)
    expect(ouedraogo).toContain('Salif OUEDRAOGO')
    expect(ouedraogo).not.toContain('opérations')
    expect(within(recents).getByText('5 h')).not.toHaveClass('text-danger')
    expect(lireEnAttenteBoutique).toHaveBeenCalledWith('s1')
  })

  it('[TC-559-03] « Retraits non payés » : la boutique doit payer ; au-delà de 2 h, en retard', async () => {
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir les retraits non payés de BOUTIQUE 1')
    expect(within(fenetre).getByRole('heading', { name: 'Retraits non payés' })).toBeInTheDocument()
    expect(await within(fenetre).findByText('La boutique doit payer 1 agent')).toBeInTheDocument()
    const retard = within(fenetre).getByRole('region', { name: 'En retard · plus de 2 h' })
    const sana = espaces(within(retard).getByRole('listitem').textContent)
    expect(sana).toContain('Fatimata SANA')
    expect(sana).toContain(argent(80000))
    expect(within(fenetre).queryByRole('region', { name: /Récents/ })).toBeNull()
  })

  it('[TC-559-15] un groupe vide ne s’affiche pas, ni sa pastille', async () => {
    lireEnAttenteBoutique.mockResolvedValueOnce(lu([LIGNES[0], LIGNES[1]]))
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    await within(fenetre).findByText('2 agents doivent à la boutique')
    expect(within(fenetre).queryByRole('region', { name: /En retard/ })).toBeNull()
    expect(within(fenetre).queryByText(/en retard$/)).toBeNull()
    expect(within(fenetre).getByText('2 récents')).toBeInTheDocument()
  })

  it('[TC-559-04] en vol : « Lecture en cours… », jamais un zéro', async () => {
    lireEnAttenteBoutique.mockReturnValue(new Promise(() => {}))
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(within(fenetre).getByText('Lecture en cours…')).toBeInTheDocument()
    expect(within(fenetre).queryByText(/0 FCFA/)).toBeNull()
    expect(within(fenetre).queryByText('Rien en attente')).toBeNull()
  })

  it('[TC-559-05] une lecture en échec se dit, et se relance', async () => {
    lireEnAttenteBoutique.mockRejectedValueOnce(new Error('unavailable'))
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('La liste n’a pas pu être lue')).toBeInTheDocument()
    expect(within(fenetre).queryByText('Rien en attente')).toBeNull()
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Réessayer' }))
    expect(await within(fenetre).findByText('2 agents doivent à la boutique')).toBeInTheDocument()
    expect(lireEnAttenteBoutique).toHaveBeenCalledTimes(2)
  })

  it('[TC-559-06] vide, gardée sur l’appareil, ou rien du tout hors connexion', async () => {
    lireEnAttenteBoutique.mockResolvedValueOnce(lu([]))
    const { unmount } = render(<PatronBoutiques />)
    let fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('Rien en attente')).toBeInTheDocument()
    unmount()

    lireEnAttenteBoutique.mockResolvedValueOnce(lu(LIGNES, false))
    const deuxieme = render(<PatronBoutiques />)
    fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('Hors connexion : liste gardée sur cet appareil.')).toBeInTheDocument()
    expect(within(fenetre).getByText('2 agents doivent à la boutique')).toBeInTheDocument()
    deuxieme.unmount()

    lireEnAttenteBoutique.mockResolvedValueOnce(lu([], false))
    render(<PatronBoutiques />)
    fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('Hors connexion : la liste n’a pas pu être lue.')).toBeInTheDocument()
    expect(within(fenetre).queryByText('Rien en attente')).toBeNull()
  })

  it('[TC-559-07] une opération sans montant lisible se dit, hors du total', async () => {
    lireEnAttenteBoutique.mockResolvedValueOnce(lu([...LIGNES, { ...LIGNES[1], id: 'x', montant: 'abc' }]))
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('1 opération sans montant lisible n’est pas comptée')).toBeInTheDocument()
    expect(espaces(within(fenetre).getByTestId('fenetre-total').textContent)).toBe(argent(375000))
  })

  it('[TC-559-08] « Fermer » en toutes lettres ferme ; Échap aussi', async () => {
    render(<PatronBoutiques />)
    let fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    const fermer = within(fenetre).getByRole('button', { name: 'Fermer' })
    expect(fermer).toHaveTextContent('Fermer')
    fireEvent.click(fermer)
    expect(screen.queryByRole('dialog')).toBeNull()

    fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('[TC-559-09] une lecture lente qui répond après la fermeture n’écrit pas dans la fenêtre suivante', async () => {
    let repondre
    lireEnAttenteBoutique.mockReturnValueOnce(new Promise((r) => { repondre = r }))
    render(<PatronBoutiques />)
    let fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Fermer' }))

    fenetre = await ouvrir('Voir les retraits non payés de BOUTIQUE 1')
    expect(await within(fenetre).findByText('La boutique doit payer 1 agent')).toBeInTheDocument()
    repondre(lu([op('z', 'Retrait', 999000, 'kz', 'Tard', 'VENU', '4599', HEURE)]))
    await new Promise((r) => setTimeout(r, 0))
    expect(within(fenetre).getByText('La boutique doit payer 1 agent')).toBeInTheDocument()
    expect(within(fenetre).queryByText(/VENU/)).toBeNull()
  })

  // Relecture finale, I-1 : la fenêtre restait montée fermée, et sa lecture
  // précédente passait pour la réponse de la nouvelle ouverture.
  it('[TC-559-13] rouvrir la même fenêtre relit : « Lecture en cours… », jamais l’ancienne liste', async () => {
    render(<PatronBoutiques />)
    let fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    await within(fenetre).findByText('2 agents doivent à la boutique')
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Fermer' }))

    lireEnAttenteBoutique.mockReturnValueOnce(new Promise(() => {}))
    fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(within(fenetre).getByText('Lecture en cours…')).toBeInTheDocument()
    expect(within(fenetre).queryByText('2 agents doivent à la boutique')).toBeNull()
  })

  // Relecture finale, M-2 regradé : l'appareil ne garde souvent que la journée
  // (la page d'une boutique) ; sans crédit dans ce cache, ce n'est pas « rien ».
  it('[TC-559-14] hors connexion, un cache sans crédit : la liste n’a pas pu être lue, jamais « Rien en attente »', async () => {
    lireEnAttenteBoutique.mockResolvedValueOnce(lu([LIGNES[3]], false))
    render(<PatronBoutiques />)
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('Hors connexion : la liste n’a pas pu être lue.')).toBeInTheDocument()
    expect(within(fenetre).queryByText('Rien en attente')).toBeNull()
  })

  it('[TC-559-10] la case dit « — » (somme en échec) : la fenêtre s’ouvre et lit quand même', async () => {
    listArgentDehors.mockRejectedValue(new Error('unavailable'))
    render(<PatronBoutiques />)
    await screen.findByTestId('boutique-s1')
    const fenetre = await ouvrir('Voir le crédit de BOUTIQUE 1')
    expect(await within(fenetre).findByText('2 agents doivent à la boutique')).toBeInTheDocument()
  })
})

describe('TC-559 — appeler la flotte', () => {
  it('[TC-559-11] un rond qui compose le numéro, sans changer le texte des numéros', async () => {
    avecCaisses([
      caisse(1, { numeros: { flotte: '70112233', dealer: '76445566', modifiesLe: null } }),
      caisse(2, { numeros: { flotte: null, dealer: '76445566', modifiesLe: null } }),
      caisse(3, { numeros: { flotte: '7011223', dealer: null, modifiesLe: null } }),
    ])
    render(<PatronBoutiques />)
    const appel = await screen.findByRole('link', { name: 'Appeler la flotte 70 11 22 33' })
    expect(appel).toHaveAttribute('href', 'tel:70112233')
    expect(espaces(screen.getByTestId('numeros-s1').textContent)).toBe('Flotte 70 11 22 33 · Dealer 76 44 55 66')
    expect(espaces(screen.getByTestId('numeros-s2').textContent)).toBe('Dealer 76 44 55 66')
    expect(screen.queryByTestId('appeler-s2')).toBeNull()
    expect(screen.queryByTestId('appeler-s3')).toBeNull()
  })
})

describe('TC-559 — la variante de Dialog', () => {
  it('[TC-559-12] par le bas, « Fermer » en toutes lettres ; sans les props, la croix seule', () => {
    const { unmount } = render(<Dialog open onClose={() => {}} title="T" bas fermerEnClair>corps</Dialog>)
    expect(screen.getByText('Fermer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeInTheDocument()
    unmount()

    render(<Dialog open onClose={() => {}} title="T">corps</Dialog>)
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeInTheDocument()
    expect(screen.queryByText('Fermer')).toBeNull()
  })
})

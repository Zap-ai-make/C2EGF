import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

/**
 * TC-501 — L'historique : le groupe ouvert dans un cadre, SANS badge
 * (spec 2026-12-17-badges-credit-groupes-cadre-design.md ; « dans
 * l'historique pas de badge », décision de l'utilisateur).
 *
 * CE QUE CE FICHIER PROTÈGE
 * ─────────────────────────
 *   1. Le même cadre que dans les non terminées, mais un bandeau qui ne dit pas
 *      « non terminés » : un groupe de l'historique mêle des statuts.
 *   2. Aucun « Crédit » ni « Créance » ici, même sur une ligne non terminée.
 *   3. ⚠ L'historique est fenêtré au-delà de 60 rangées : le cadre doit s'y
 *      rendre comme ailleurs.
 */

let transactionsValue

vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => transactionsValue,
}))
vi.mock('../../src/context/ThemeContext.jsx', () => ({
  useTheme: () => ({ themeClasses: { tableBorder: '', tableHeader: '', text: '' } }),
}))

import HistoriqueTable from '../../src/components/historique/HistoriqueTable.jsx'

const AISSATA = { nom: 'Ouedraogo', prenom: 'Aïssata' }

const tx = (over = {}) => ({
  id: 't-1',
  clientId: 'c-1',
  client: AISSATA,
  type: 'Dépôt',
  code: '000111',
  montant: 10_000,
  statut: 'Validée',
  date: '17/12/2026 14:00',
  createdAt: { toMillis: () => Date.parse('2026-12-17T14:00:00Z') },
  ...over,
})

const DEUX_DEPOTS = [
  tx({ id: 'depot-1', montant: 10_000 }),
  tx({ id: 'depot-2', montant: 25_000 }),
]
const CLE = 'c-1::depot'

const afficher = (transactions = DEUX_DEPOTS) =>
  render(<HistoriqueTable transactions={transactions} onReopen={vi.fn()} />)

const espaces = (texte) => texte.replace(/\s/g, ' ')

beforeEach(() => {
  transactionsValue = {
    getTransactionStyles: () => ({ textColor: '' }),
    trashTransaction: vi.fn(),
  }
})

describe('TC-501 — le cadre dans l’historique', () => {
  it('[TC-501-1] le bandeau dit qui, combien d’opérations et le total, sans « non terminés »', () => {
    afficher()
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    const bandeau = screen.getByTestId(`groupe-${CLE}`)
    expect(bandeau).toHaveAttribute('data-ouvert', 'true')
    const dedans = within(bandeau)
    expect(dedans.getByText('Aïssata Ouedraogo')).toBeInTheDocument()
    expect(dedans.getByText('2 dépôts')).toBeInTheDocument()
    expect(dedans.getByText((contenu) => espaces(contenu) === '35 000 FCFA')).toBeInTheDocument()
    const bouton = screen.getByTestId(`basculer-${CLE}`)
    expect(bouton).toHaveTextContent('Masquer')
    expect(bouton).toHaveAttribute('aria-expanded', 'true')
  })

  it('[TC-501-2] aucun badge, même sur des lignes non terminées, ouvert ou fermé', () => {
    afficher([
      tx({ id: 'nt-1', statut: 'Non Terminées' }),
      tx({ id: 'nt-2', statut: 'Non Terminées' }),
      tx({ id: 'nt-3', clientId: 'c-2', type: 'Retrait', statut: 'Non Terminées' }),
    ])
    expect(screen.queryAllByTestId('badge-caisse')).toHaveLength(0)

    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))
    expect(screen.queryAllByTestId('badge-caisse')).toHaveLength(0)
  })

  it('[TC-501-3] ses lignes sont encadrées jusqu’à la dernière, chacune avec ses actions', () => {
    afficher()
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    const lignes = screen.getAllByTestId('ligne-de-groupe')
    expect(lignes.map((ligne) => ligne.getAttribute('data-cadre'))).toEqual(['milieu', 'fin'])
    for (const ligne of lignes) {
      expect(within(ligne).getByTestId('modifier-historique')).toBeInTheDocument()
      expect(within(ligne).getByTestId('supprimer-historique')).toBeInTheDocument()
    }
  })

  it('[TC-501-4] le focus suit le bouton qui remplace celui qu’on a cliqué', () => {
    afficher()
    const voir = screen.getByTestId(`basculer-${CLE}`)
    voir.focus()
    fireEvent.click(voir)

    const masquer = screen.getByTestId(`basculer-${CLE}`)
    expect(masquer).toHaveTextContent('Masquer')
    expect(document.activeElement).toBe(masquer)

    fireEvent.click(masquer)
    const revoir = screen.getByTestId(`basculer-${CLE}`)
    expect(revoir).toHaveTextContent('Voir les 2')
    expect(document.activeElement).toBe(revoir)
  })

  it('[TC-501-5] fenêtré (plus de 60 rangées), le cadre s’ouvre en tête', () => {
    const seules = Array.from({ length: 70 }, (_, i) => tx({
      id: `seule-${i}`,
      clientId: `c-${100 + i}`,
      client: { nom: `Client${i}`, prenom: 'Agent' },
    }))
    afficher([...DEUX_DEPOTS, ...seules])
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    expect(screen.getByTestId(`groupe-${CLE}`)).toHaveAttribute('data-ouvert', 'true')
    expect(screen.getAllByTestId('ligne-de-groupe')).toHaveLength(2)
  })

  /**
   * ⚠ LE FENÊTRAGE COMPTE CHAQUE RANGÉE À LA HAUTEUR D'UNE LIGNE (relecture
   *   finale, point 1). Un espace de 12 px compté pour 49 ferait sauter le
   *   tableau d'environ 40 px au défilement, deux fois par cadre. Fenêtré,
   *   le cadre n'a donc pas d'espaces : son bandeau suffit à le détacher.
   */
  it('[TC-501-6] fenêtré, le cadre s’ouvre sans espaces', () => {
    const seules = Array.from({ length: 70 }, (_, i) => tx({
      id: `seule-${i}`,
      clientId: `c-${100 + i}`,
      client: { nom: `Client${i}`, prenom: 'Agent' },
    }))
    afficher([...DEUX_DEPOTS, ...seules])
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    expect(screen.queryAllByTestId('espace-groupe')).toHaveLength(0)
  })

  /**
   * Et les espaces ne font pas basculer un historique court dans le
   * fenêtrage : 60 vraies rangées restent un tableau ordinaire, espaces en
   * plus.
   */
  it('[TC-501-7] les espaces ne comptent pas pour décider du fenêtrage', () => {
    const seules = Array.from({ length: 57 }, (_, i) => tx({
      id: `seule-${i}`,
      clientId: `c-${100 + i}`,
      client: { nom: `Client${i}`, prenom: 'Agent' },
    }))
    afficher([...DEUX_DEPOTS, ...seules])
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    // 57 seules + bandeau + 2 lignes = 60 rangées : pas de fenêtrage.
    expect(screen.getAllByTestId('espace-groupe')).toHaveLength(2)
    expect(screen.getByRole('table').parentElement.className).not.toContain('max-h-[70vh]')
  })
})

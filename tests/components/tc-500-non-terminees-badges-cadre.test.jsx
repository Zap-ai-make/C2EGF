import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { TYPE_REMB_SIEGE } from '../../src/utils/rembSiege.js'
import { TYPE_TRANSFERT_ARGENT } from '../../src/utils/transfertArgent.js'

/**
 * TC-500 — Les non terminées : le badge « Crédit » / « Créance », et le groupe
 * ouvert dans un cadre (spec 2026-12-17-badges-credit-groupes-cadre-design.md,
 * variante A).
 *
 * CE QUE CE FICHIER PROTÈGE
 * ─────────────────────────
 *   1. Le badge dit ce que la ligne représente pour la caisse, et rien ne le
 *      porte à tort (remboursement au siège, transfert d'argent).
 *   2. Ouvert, le groupe se lit comme UN bloc : un bandeau qui dit qui, quoi et
 *      combien, puis ses lignes encadrées — et chacune garde ses boutons.
 *   3. ⚠ Le bouton cliqué disparaît (l'en-tête cède la place au bandeau, et
 *      l'inverse). Sans reprise du focus, une caissière au clavier repartirait
 *      du haut de la page.
 */

let transactionsValue

vi.mock('../../src/context/transactions.jsx', () => ({
  useTransactions: () => transactionsValue,
}))
vi.mock('../../src/context/ThemeContext.jsx', () => ({
  useTheme: () => ({ themeClasses: { tableBorder: '', tableHeader: '', text: '' } }),
}))

import TransactionTable from '../../src/components/transactions/TransactionTable.jsx'

const AISSATA = { nom: 'Ouedraogo', prenom: 'Aïssata' }
const SALIF = { nom: 'Kabore', prenom: 'Salif' }
const AWA = { nom: 'Sawadogo', prenom: 'Awa' }
const MOUSSA = { nom: 'Ilboudo', prenom: 'Moussa' }

const tx = (over = {}) => ({
  id: 't-1',
  clientId: 'c-1',
  client: AISSATA,
  type: 'Dépôt',
  code: '000111',
  montant: 10_000,
  statut: 'Non Terminées',
  date: '17/12/2026 14:00',
  createdAt: { toMillis: () => Date.now() - 60_000 },
  ...over,
})

const DEUX_DEPOTS = [
  tx({ id: 'depot-1', montant: 10_000 }),
  tx({ id: 'depot-2', montant: 25_000 }),
]
const CLE = 'c-1::depot'

const afficher = (transactions) => {
  transactionsValue = {
    getTransactionStyles: () => ({ textColor: '' }),
    trashTransaction: vi.fn(),
    pendingTransactions: transactions,
    completedTransactions: [],
    loading: false,
    getActionButtons: () => ({ modifier: true, encaisser: true }),
    addPaymentTranche: vi.fn(),
    addRefundTranche: vi.fn(),
    startEditTransaction: vi.fn(),
  }
  return render(<TransactionTable />)
}

const espaces = (texte) => texte.replace(/\s/g, ' ')

beforeEach(() => {
  transactionsValue = undefined
})

describe('TC-500 — le badge', () => {
  it('[TC-500-1] un dépôt seul est un « Crédit », un retrait seul une « Créance »', () => {
    afficher([
      tx({ id: 'depot' }),
      tx({ id: 'retrait', clientId: 'c-2', client: SALIF, type: 'Retrait', montant: 7_000 }),
    ])

    const depot = screen.getByText('Aïssata Ouedraogo').closest('tr')
    const retrait = screen.getByText('Salif Kabore').closest('tr')
    expect(within(depot).getByTestId('badge-caisse')).toHaveTextContent('Crédit')
    expect(within(retrait).getByTestId('badge-caisse')).toHaveTextContent('Créance')
  })

  it('[TC-500-2] l’en-tête d’un groupe porte le sien ; ni le siège ni un transfert n’en portent', () => {
    afficher([
      ...DEUX_DEPOTS,
      tx({ id: 'siege', clientId: 'c-3', client: AWA, type: TYPE_REMB_SIEGE, balanceType: 'liquidite' }),
      tx({ id: 'transfert', clientId: 'c-4', client: MOUSSA, type: TYPE_TRANSFERT_ARGENT, operation: 'retrait', codeTransfert: 'WU-1' }),
    ])

    expect(within(screen.getByTestId(`groupe-${CLE}`)).getByTestId('badge-caisse')).toHaveTextContent('Crédit')
    expect(screen.getAllByTestId('badge-caisse')).toHaveLength(1)
  })
})

describe('TC-500 — le groupe ouvert dans un cadre', () => {
  it('[TC-500-3] un bandeau dit qui, quoi, combien, et offre « Masquer »', () => {
    afficher(DEUX_DEPOTS)
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    const bandeau = screen.getByTestId(`groupe-${CLE}`)
    expect(bandeau).toHaveAttribute('data-ouvert', 'true')
    const dedans = within(bandeau)
    expect(dedans.getByText('Aïssata Ouedraogo')).toBeInTheDocument()
    expect(dedans.getByText('2 dépôts non terminés')).toBeInTheDocument()
    expect(dedans.getByTestId('badge-caisse')).toHaveTextContent('Crédit')
    expect(dedans.getByText((contenu) => espaces(contenu) === '35 000 FCFA')).toBeInTheDocument()
    const bouton = screen.getByTestId(`basculer-${CLE}`)
    expect(bouton).toHaveTextContent('Masquer')
    expect(bouton).toHaveAttribute('aria-expanded', 'true')
  })

  it('[TC-500-4] ses lignes sont encadrées jusqu’à la dernière, chacune avec ses boutons', () => {
    afficher(DEUX_DEPOTS)
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    const lignes = screen.getAllByTestId('ligne-de-groupe')
    expect(lignes.map((ligne) => ligne.getAttribute('data-cadre'))).toEqual(['milieu', 'fin'])
    for (const ligne of lignes) {
      expect(within(ligne).getByRole('button', { name: 'Encaisser' })).toBeInTheDocument()
    }
  })

  it('[TC-500-5] le focus suit le bouton qui remplace celui qu’on a cliqué', () => {
    afficher(DEUX_DEPOTS)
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

  it('[TC-500-6] « Masquer » referme le cadre', () => {
    afficher(DEUX_DEPOTS)
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))
    fireEvent.click(screen.getByTestId(`basculer-${CLE}`))

    expect(screen.queryAllByTestId('ligne-de-groupe')).toHaveLength(0)
    expect(screen.getByTestId(`groupe-${CLE}`)).not.toHaveAttribute('data-ouvert')
  })
})

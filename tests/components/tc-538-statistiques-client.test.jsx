import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import StatistiquesClient from '../../src/components/clients/StatistiquesClient.jsx'
import BadgeRemboursement from '../../src/components/clients/BadgeRemboursement.jsx'

/**
 * TC-538 — le bloc des statistiques du client
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §10.1).
 *
 * L'objet `statistiques` a la forme que rend `listClientHistory` (TC-535).
 */

const MIN = 60_000
const tranches = (t = {}) => ({ tresBon: 0, bon: 0, moyen: 0, mauvais: 0, tresMauvais: 0, ...t })
const vide = (avecModes) => ({ n: 0, moyenneMs: null, minMs: null, maxMs: null, tranches: tranches(), ...(avecModes ? { modes: {} } : {}) })

const STATS = {
  badge: 'bon',
  periodes: {
    '7j': { depot: vide(true), retrait: vide(false) },
    '30j': {
      depot: { n: 18, moyenneMs: 42 * MIN, minMs: 3 * MIN, maxMs: 310 * MIN, tranches: tranches({ tresBon: 9, bon: 5, moyen: 2, mauvais: 1, tresMauvais: 1 }), modes: { Cash: 70_000, 'Orange Money': 30_000 } },
      retrait: { n: 7, moyenneMs: 65 * MIN, minMs: 10 * MIN, maxMs: 240 * MIN, tranches: tranches({ tresBon: 2, bon: 1, moyen: 3, mauvais: 1 }) },
    },
    '12m': {
      depot: { n: 40, moyenneMs: 90 * MIN, minMs: 2 * MIN, maxMs: 600 * MIN, tranches: tranches({ tresBon: 20, moyen: 20 }), modes: { Cash: 100_000 } },
      retrait: vide(false),
    },
  },
  rythme: {
    '7j': { operations: 3, parSemaine: 3 },
    '30j': { operations: 52, parSemaine: 12.1 },
    '12m': { operations: 400, parSemaine: 7.7 },
  },
}
const BOUTIQUES = [
  { storeId: 'a', storeName: 'Boutique A', operations: 40 },
  { storeId: 'b', storeName: 'Boutique B', operations: 12 },
  { storeId: 'c', storeName: 'Boutique C', operations: 3 },
]

afterEach(cleanup)

describe('TC-538 — le bloc', () => {
  it('[TC-538-01] 30 jours par défaut, badge du titre', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} />)
    expect(screen.getByRole('button', { name: '30 j' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '7 j' })).toHaveAttribute('aria-pressed', 'false')
    const bloc = screen.getByTestId('statistiques-client')
    expect(within(bloc).getByTestId('badge-remboursement')).toHaveTextContent('Bon')
    expect(bloc).toHaveTextContent('Moyenne 42 min · sur 18 remboursements')
    expect(bloc).toHaveTextContent('Plus court 3 min · Plus long 5 h 10')
    expect(bloc).toHaveTextContent('Très bon 9 · Bon 5 · Moyen 2 · Mauvais 1 · Très mauvais 1')
    expect(bloc).toHaveTextContent('Moyenne 1 h 05 · sur 7 retraits')
  })

  it('[TC-538-02] changer de période change les chiffres, pas le badge', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} />)
    fireEvent.click(screen.getByRole('button', { name: '12 mois' }))
    expect(screen.getByRole('button', { name: '12 mois' })).toHaveAttribute('aria-pressed', 'true')
    const bloc = screen.getByTestId('statistiques-client')
    expect(bloc).toHaveTextContent('Moyenne 1 h 30 · sur 40 remboursements')
    expect(within(bloc).getByTestId('badge-remboursement')).toHaveTextContent('Bon')
    expect(bloc).toHaveTextContent('7,7 opérations par semaine')
  })

  it('[TC-538-03] modes en pourcentages des montants, Espèces', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} />)
    expect(screen.getByTestId('statistiques-client')).toHaveTextContent('Espèces 70 % · Orange Money 30 %')
  })

  it('[TC-538-10] aucun mode connu : le montant sans mode est dit seul', () => {
    const trente = STATS.periodes['30j']
    const sansMode = { ...STATS, periodes: { ...STATS.periodes, '30j': { ...trente, depot: { ...trente.depot, modes: { nonPrecise: 25_000 } } } } }
    render(<StatistiquesClient statistiques={sansMode} parBoutique={BOUTIQUES} />)
    const bloc = screen.getByTestId('statistiques-client')
    expect(bloc).toHaveTextContent('25 000 F sans mode précisé')
    expect(bloc).not.toHaveTextContent('Espèces')
  })

  it('[TC-538-04] période sans mesure', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} />)
    fireEvent.click(screen.getByRole('button', { name: '7 j' }))
    const bloc = screen.getByTestId('statistiques-client')
    expect(bloc).toHaveTextContent('Aucun remboursement mesuré sur 7 jours.')
    expect(bloc).toHaveTextContent('Aucun retrait payé mesuré sur 7 jours.')
    expect(bloc).not.toHaveTextContent('Espèces')
  })

  it('[TC-538-05] boutiques et rythme', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} />)
    const bloc = screen.getByTestId('statistiques-client')
    expect(bloc).toHaveTextContent('12,1 opérations par semaine')
    expect(bloc).toHaveTextContent('Travaille avec 3 boutiques')
    // ⚠ Le compte ne se colle pas au nom : « C2EGF KAYA 2 5 » se lirait comme
    //   une boutique appelée « KAYA 2 5 » (même piège que HistoriqueClientPanel).
    expect(bloc).toHaveTextContent('Boutique A (40) · Boutique B (12) · Boutique C (3)')
  })

  it('[TC-538-06] statistiques null : rien', () => {
    const { container } = render(<StatistiquesClient statistiques={null} parBoutique={BOUTIQUES} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('[TC-538-07] sans le détail des boutiques, le seul compte', () => {
    render(<StatistiquesClient statistiques={STATS} parBoutique={BOUTIQUES} detailBoutiques={false} />)
    const bloc = screen.getByTestId('statistiques-client')
    expect(bloc).toHaveTextContent('Travaille avec 3 boutiques')
    expect(bloc).not.toHaveTextContent('Boutique A (40)')
  })

  it('[TC-538-08] pas de badge sans remboursement mesuré', () => {
    render(<StatistiquesClient statistiques={{ ...STATS, badge: null }} parBoutique={[]} />)
    expect(screen.queryByTestId('badge-remboursement')).toBeNull()
    expect(screen.getByTestId('statistiques-client')).not.toHaveTextContent('Travaille avec')
  })
})

describe('TC-538 — le badge', () => {
  it('[TC-538-09] texte seul ou préfixé ; rien sans badge', () => {
    const { rerender, container } = render(<BadgeRemboursement badge="tresMauvais" />)
    expect(screen.getByTestId('badge-remboursement')).toHaveTextContent(/^Très mauvais$/)
    rerender(<BadgeRemboursement badge="tresBon" prefixe />)
    expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Remboursement : Très bon')
    rerender(<BadgeRemboursement badge={null} prefixe />)
    expect(container).toBeEmptyDOMElement()
  })
})

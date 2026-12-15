/**
 * TC-482 — Les composants de la journée : ce qui est AFFICHÉ, jamais comment
 * c'est habillé. Jeu de la maquette validée (tableau-caissiere-v3).
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §5.2, §7, §8.
 */
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import TableauJournee from '../../src/components/tableauDeBord/TableauJournee.jsx'

const texte = (el) => el.textContent.replace(/\s/g, ' ')
const contient = (attendu) => (_, el) => el?.children.length === 0 && texte(el).includes(attendu)

const DEPOTS = [1, 4, 5, 6, 4, 3, 2, 2]
const RETRAITS = [0, 2, 2, 3, 3, 4, 3, 2]
const parHeure = Array.from({ length: 24 }, (_, heure) => {
  const i = heure - 7
  const d = DEPOTS[i] ?? 0
  const r = RETRAITS[i] ?? 0
  return {
    heure,
    depots: d,
    retraits: r,
    montantDepots: heure === 10 ? 520000 : d * 80000,
    montantRetraits: heure === 10 ? 240000 : r * 80000,
  }
})

const rang = (nom, montant, nombre, clientId = nom) => ({ clientId, nom, montant, nombre })

const journeeMaquette = (surcharge = {}) => ({
  ca: 3870000,
  depots: { nombre: 27, montant: 2340000 },
  retraits: { nombre: 19, montant: 1530000 },
  autres: { nombre: 0, montant: 0 },
  agentsServis: 31,
  plusGrosse: { type: 'Dépôt', montant: 250000, nom: 'SOUDRE Assiata', heure: 10, minute: 12 },
  parHeure,
  classements: {
    depotsMontant: [rang('SOUDRE Assiata', 420000, 3), rang('TAPSOBA Sarifatou', 310000, 2), rang('BANABA Guafarou', 250000, 2), rang('ZONGO Salam', 180000, 1), rang('OUEDRAOGO Issa', 150000, 2)],
    depotsNombre: [rang('SOUDRE Assiata', 420000, 3), rang('TAPSOBA Sarifatou', 310000, 2), rang('BANABA Guafarou', 250000, 2)],
    retraitsMontant: [rang('KABORE Hamado de la Grande Concession du Plateau Central', 300000, 3)],
    retraitsNombre: [],
  },
  ...surcharge,
})

const vide = () => journeeMaquette({
  ca: 0,
  depots: { nombre: 0, montant: 0 },
  retraits: { nombre: 0, montant: 0 },
  agentsServis: 0,
  plusGrosse: null,
  parHeure: parHeure.map((h) => ({ ...h, depots: 0, retraits: 0, montantDepots: 0, montantRetraits: 0 })),
  classements: { depotsMontant: [], depotsNombre: [], retraitsMontant: [], retraitsNombre: [] },
})

const MAINTENANT = new Date('2026-12-15T14:20:00Z')
const afficher = (journee = journeeMaquette()) =>
  render(<TableauJournee journee={journee} maintenant={MAINTENANT} titre="Tableau de bord" />)

describe('TC-482 — la journée affichée', () => {
  it('[TJ-01] montants, nombres, agents servis, plus grosse opération, date', () => {
    afficher()
    expect(screen.getByText(contient('3 870 000 F'))).toBeInTheDocument()
    expect(screen.getByText(contient('2 340 000 F'))).toBeInTheDocument()
    expect(screen.getByText(contient('1 530 000 F'))).toBeInTheDocument()
    expect(screen.getByText('27 opérations')).toBeInTheDocument()
    expect(screen.getByText('19 opérations')).toBeInTheDocument()
    expect(screen.getByText('31')).toBeInTheDocument()
    expect(screen.getByText(contient('Dépôt de 250 000 F'))).toBeInTheDocument()
    expect(screen.getByText('SOUDRE Assiata, à 10 h 12')).toBeInTheDocument()
    expect(screen.getByText('Mardi 15 décembre, mis à jour à 14 h 20')).toBeInTheDocument()
  })

  it('[TJ-02] la barre dit ses proportions ; « Autres » n\'existe que s\'il y en a', () => {
    const { unmount } = afficher()
    expect(screen.getByRole('img', { name: 'Dépôts 60 %, retraits 40 %' })).toBeInTheDocument()
    expect(screen.queryByText('Autres')).not.toBeInTheDocument()
    unmount()
    afficher(journeeMaquette({ ca: 3920000, autres: { nombre: 1, montant: 50000 } }))
    expect(screen.getByRole('img', { name: /autres 1 %/ })).toBeInTheDocument()
    expect(screen.getByText('Autres')).toBeInTheDocument()
  })

  it('[TJ-03] filtres : aujourd\'hui actif, les quatre autres grisés et nommés', () => {
    afficher()
    expect(screen.getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-pressed', 'true')
    for (const nom of ['Semaine', '15 jours', 'Mois', 'Choisir un mois']) {
      expect(screen.getByRole('button', { name: `${nom}, bientôt disponible` })).toBeDisabled()
    }
  })

  it('[TJ-04] heure par heure : détail en francs, heure en cours, pic écrit', () => {
    afficher()
    const colonne = screen.getByLabelText('10 h : 6 dépôts (520 000 F), 3 retraits (240 000 F)', { normalizer: (s) => s.replace(/\s/g, ' ') })
    expect(colonne).toHaveAttribute('tabindex', '0')
    expect(screen.getByText('14 h, en cours')).toBeInTheDocument()
    expect(screen.getByText('9 opérations')).toBeInTheDocument()
    expect(screen.getByText('Le plus fort de la journée : entre 10 h et 11 h, 9 opérations.')).toBeInTheDocument()
    expect(screen.getByText('Dépôts, au-dessus')).toBeInTheDocument()
    expect(screen.getByText('Retraits, en dessous')).toBeInTheDocument()
  })

  it('[TJ-05] classements : titres, listes courtes sans trou, vide nommé, nom long en entier au survol', () => {
    afficher()
    expect(screen.getAllByText('Les plus gros montants')).toHaveLength(2)
    expect(screen.getAllByText("Le plus d'opérations")).toHaveLength(2)
    const depots = screen.getByRole('region', { name: 'Classements des dépôts' })
    const listes = within(depots).getAllByRole('list')
    expect(within(listes[0]).getAllByRole('listitem')).toHaveLength(5)
    expect(within(listes[1]).getAllByRole('listitem')).toHaveLength(3)
    const retraits = screen.getByRole('region', { name: 'Classements des retraits' })
    expect(within(retraits).getByText("Personne pour l'instant")).toBeInTheDocument()
    const long = 'KABORE Hamado de la Grande Concession du Plateau Central'
    expect(within(retraits).getByText(long)).toHaveAttribute('title', long)
  })

  it('[TJ-06] journée vide : la phrase, pas de pic, 0 F', () => {
    afficher(vide())
    expect(screen.getByText("Aucune opération aujourd'hui pour l'instant.")).toBeInTheDocument()
    expect(screen.queryByText(/Le plus fort de la journée/)).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.children.length === 0 && texte(el) === '0 F').length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByText("Personne pour l'instant")).toHaveLength(4)
  })

  it('[TJ-07] la couleur reste sur les marques, jamais sur le texte', () => {
    const { container } = afficher()
    expect(container.querySelectorAll('.text-inflow, .text-outflow')).toHaveLength(0)
  })
})

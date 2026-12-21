/**
 * TC-557 — la journée d'une boutique ouverte par le patron, sans les quatre
 * classements « les 5 meilleurs » ; la caissière garde les siens (même
 * composant) — et deux petits textes de la carte « Boutiques » passent à 14 px
 * (docs/superpowers/specs/2026-12-21-disposition-patron-design.md).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('../../src/services/journeeBoutiqueService.js', () => ({ lireJourneeBoutique: vi.fn() }))
vi.mock('../../src/services/boutiquesActives.js', () => ({ lireBoutiquesActives: vi.fn() }))
vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresReseau: vi.fn(() => new Promise(() => {})) }))
const propsRecues = []
vi.mock('../../src/components/tableauDeBord/TableauJournee.jsx', () => ({
  default: (props) => {
    propsRecues.push(props)
    return <div data-testid="tableau-journee" />
  },
}))

import { lireJourneeBoutique } from '../../src/services/journeeBoutiqueService.js'
import { lireBoutiquesActives } from '../../src/services/boutiquesActives.js'
import { businessDateKey } from '../../src/utils/businessDate.js'
import PatronJourneeBoutique from '../../src/pages/admin/PatronJourneeBoutique.jsx'
import BoutiquesReseau from '../../src/components/patron/BoutiquesReseau.jsx'

const { default: TableauJournee } = await vi.importActual('../../src/components/tableauDeBord/TableauJournee.jsx')

const rang = (nom) => ({ clientId: nom, nom, montant: 100000, nombre: 1 })
const journee = {
  ca: 100000,
  depots: { nombre: 1, montant: 100000 },
  retraits: { nombre: 0, montant: 0 },
  autres: { nombre: 0, montant: 0 },
  agentsServis: 1,
  plusGrosse: { type: 'Dépôt', montant: 100000, nom: 'SOUDRE Assiata', heure: 10, minute: 12 },
  parHeure: Array.from({ length: 24 }, (_, heure) => ({ heure, depots: 0, retraits: 0, montantDepots: 0, montantRetraits: 0 })),
  classements: { depotsMontant: [rang('SOUDRE Assiata')], depotsNombre: [rang('SOUDRE Assiata')], retraitsMontant: [], retraitsNombre: [] },
}
const TITRES_CLASSEMENTS = ['Les plus gros montants', 'Le plus d’opérations']

beforeEach(() => {
  propsRecues.length = 0
  lireBoutiquesActives.mockResolvedValue([{ id: 'ouaga', data: () => ({ name: 'C2EGF OUAGA' }) }])
  lireJourneeBoutique.mockResolvedValue({ nonTerminees: [], historique: [] })
})

describe('TC-557 — la journée sans classements, côté patron', () => {
  it('[TC-557-01] la page du patron demande la journée sans classements', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/tableau-de-bord/ouaga']}>
        <Routes><Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} /></Routes>
      </MemoryRouter>,
    )
    await screen.findByTestId('tableau-journee')
    expect(propsRecues.at(-1).classements).toBe(false)
  })

  it('[TC-557-02] le composant partagé : avec ses classements par défaut (la caissière), sans sur demande', () => {
    const maintenant = new Date()
    const { unmount } = render(<TableauJournee journee={journee} maintenant={maintenant} titre="Tableau de bord" />)
    for (const titre of TITRES_CLASSEMENTS) expect(screen.getAllByText(titre.replace('’', "'")).length).toBeGreaterThan(0)
    unmount()
    render(<TableauJournee journee={journee} maintenant={maintenant} titre="Tableau de bord" classements={false} />)
    for (const titre of TITRES_CLASSEMENTS) expect(screen.queryByText(titre.replace('’', "'"))).toBeNull()
  })
})

describe('TC-557 — la carte « Boutiques » du tableau de bord', () => {
  it('[TC-557-03] « Classer » et l’en-tête des colonnes en 14 px', async () => {
    render(
      <MemoryRouter>
        <BoutiquesReseau boutiques={[{ id: 'ouaga', nom: 'C2EGF OUAGA' }]} filtre="" periode={{ type: 'jour', cle: businessDateKey() }} libellePeriode="Aujourd'hui" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByTestId('classer-nom')).toBeInTheDocument())
    for (const cle of ['nom', 'paiement']) expect(screen.getByTestId(`classer-${cle}`)).toHaveClass('text-sm')
    expect(screen.getByText('Moyenne des paiements de retrait').parentElement).toHaveClass('text-sm')
  })
})

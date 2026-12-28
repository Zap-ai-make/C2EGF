/**
 * TC-557 — la journée d'une boutique ouverte par le patron, sans les quatre
 * classements « les 5 meilleurs » ; la caissière garde les siens (même
 * composant) (docs/superpowers/specs/2026-12-21-disposition-patron-design.md).
 * La carte « Boutiques » dont deux textes passaient à 14 px (TC-557-03) a quitté
 * le tableau de bord au chantier 5 (spec 2026-12-21-credit-et-tableau-patron).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const { lireJourneeBoutique } = vi.hoisted(() => ({ lireJourneeBoutique: vi.fn() }))
vi.mock('../../src/services/journeeBoutiqueService.js', () => ({
  suivreJourneeBoutique: (storeId, jour, { onNext, onError }) => {
    lireJourneeBoutique(storeId, jour).then(onNext, onError)
    return () => {}
  },
}))
vi.mock('../../src/services/reseauEnDirect.js', async () => (await import('./doubles/reseauEnDirect.js')).reseauPose().module)
vi.mock('../../src/services/boutiquesActives.js', () => ({ lireBoutiquesActives: vi.fn() }))
vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresBoutique: vi.fn(() => new Promise(() => {})) }))
const propsRecues = []
vi.mock('../../src/components/tableauDeBord/TableauJournee.jsx', () => ({
  default: (props) => {
    propsRecues.push(props)
    return <div data-testid="tableau-journee" />
  },
}))

import { lireBoutiquesActives } from '../../src/services/boutiquesActives.js'
import { businessDateKey } from '../../src/utils/businessDate.js'
import PatronJourneeBoutique from '../../src/pages/admin/PatronJourneeBoutique.jsx'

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

// Chantier 5 (spec 2026-12-21-credit-et-tableau-patron §3) : sans la rangée de
// période grisée, et avec la carte paiement et banque de la boutique.
describe('TC-557 — paiement et banque, sans rangée de période', () => {
  it('[TC-557-04] la page du patron retire la période et pose la carte de la boutique', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/tableau-de-bord/ouaga']}>
        <Routes><Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} /></Routes>
      </MemoryRouter>,
    )
    await screen.findByTestId('tableau-journee')
    const props = propsRecues.at(-1)
    expect(props.filtresPeriode).toBe(false)
    expect(props.apresJournee?.props).toMatchObject({ storeId: 'ouaga', jour: businessDateKey(), essai: 0 })
  })

  it('[TC-557-05] le composant partagé : la période par défaut (la caissière), la carte entre la journée et l’activité', () => {
    const maintenant = new Date()
    const { unmount } = render(<TableauJournee journee={journee} maintenant={maintenant} titre="Tableau de bord" />)
    expect(screen.getByRole('group', { name: 'Période' })).toBeInTheDocument()
    unmount()

    render(
      <TableauJournee
        journee={journee}
        maintenant={maintenant}
        titre="Tableau de bord"
        filtresPeriode={false}
        apresJournee={<p>CARTE DE LA BOUTIQUE</p>}
      />,
    )
    expect(screen.queryByRole('group', { name: 'Période' })).toBeNull()
    const carte = screen.getByText('CARTE DE LA BOUTIQUE')
    const avant = screen.getByRole('region', { name: 'La journée' })
    const apres = screen.getByRole('heading', { name: 'Activité heure par heure' })
    expect(avant.compareDocumentPosition(carte) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(carte.compareDocumentPosition(apres) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

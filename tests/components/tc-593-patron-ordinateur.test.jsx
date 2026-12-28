import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

/**
 * TC-593 — l'espace du patron sur ordinateur (spec 2026-12-28-patron-ordinateur) :
 * ce qui change dans le comportement. L'habillage, lui, se vérifie sur captures,
 * et ses couleurs par TC-592.
 */

const annuaire = vi.hoisted(() => ({ etat: { clients: [], pret: true, erreur: null } }))
vi.mock('../../src/services/annuairePatron.js', () => ({
  abonnerAnnuaire: () => () => {},
  lireAnnuaire: () => annuaire.etat,
  ficheEnMemoire: (id) => annuaire.etat.clients.find((c) => c.id === id) ?? null,
}))
vi.mock('../../src/services/firestore.js', () => ({ firestoreService: { subscribeToClient: () => () => {} } }))
vi.mock('../../src/services/clientHistoryService.js', () => ({
  chargerHistoriqueClient: () => new Promise(() => {}),
  CODE_CURSEUR_PERIME: 'INVALID_HISTORY_CURSOR',
}))

const { default: Dialog } = await import('../../src/components/ui/Dialog.jsx')
const { default: Montant } = await import('../../src/components/patron/Montant.jsx')
const { default: ActiviteHeures } = await import('../../src/components/tableauDeBord/ActiviteHeures.jsx')
const { default: PatronClients } = await import('../../src/pages/admin/PatronClients.jsx')
const { default: PatronHistoriqueClient } = await import('../../src/pages/admin/PatronHistoriqueClient.jsx')
const { formatCurrency } = await import('../../src/utils/formatCurrency.js')

const FICHE = {
  id: 'c1', nom: 'TRAORE', prenom: 'Awa', codeAgent: '1234567', numeroAgent: '70112233', localite: 'Tanghin',
  agentCommercial: 'OUEDRAOGO Paul', registeredStoreId: 'a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '01/12/2026',
}
const surOrdinateur = (oui) => vi.stubGlobal('matchMedia', (requete) => ({
  matches: oui && requete === '(width >= 64rem)', addEventListener() {}, removeEventListener() {},
}))
const chezLePatron = (ordinateur) => {
  document.documentElement.classList.add('espace-patron')
  surOrdinateur(ordinateur)
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('espace-patron')
  annuaire.etat = { clients: [], pret: true, erreur: null }
})

describe('TC-593 — une fenêtre du patron sur ordinateur', () => {
  const ouvrir = (props) => {
    const onClose = vi.fn()
    render(<Dialog open onClose={onClose} title="Crédit" testId="fenetre" {...props}><p>contenu</p></Dialog>)
    return { onClose, voile: screen.getByTestId('fenetre').parentElement }
  }

  it('[OR-10] la liste qu’on ne fait que lire se ferme en cliquant à côté', () => {
    chezLePatron(true)
    const { onClose, voile } = ouvrir({ bas: true })
    fireEvent.click(screen.getByText('contenu'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(voile)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('[OR-11] jamais au téléphone, ni dans une fenêtre de saisie, ni hors de l’espace du patron', () => {
    chezLePatron(false)
    const telephone = ouvrir({ bas: true })
    fireEvent.click(telephone.voile)
    expect(telephone.onClose).not.toHaveBeenCalled()
  })
  it('[OR-12] une saisie ne se perd pas d’un clic à côté', () => {
    chezLePatron(true)
    const { onClose, voile } = ouvrir({ cote: true })
    fireEvent.click(voile)
    expect(onClose).not.toHaveBeenCalled()
  })
  it('[OR-13] la caisse n’a pas ce geste', () => {
    surOrdinateur(true)
    const { onClose, voile } = ouvrir({ bas: true })
    fireEvent.click(voile)
    expect(onClose).not.toHaveBeenCalled()
  })
  it('[OR-14] le bouton pour fermer porte son mot, et ne s’annonce qu’une fois', () => {
    chezLePatron(true)
    ouvrir({ cote: true })
    expect(screen.getByRole('button', { name: 'Fermer' })).toHaveTextContent(/^Fermer$/)
  })
  it('[OR-15] au téléphone et à la caisse, la croix seule, comme avant', () => {
    chezLePatron(false)
    ouvrir({ cote: true })
    expect(screen.queryByText('Fermer')).toBeNull()
    expect(screen.getByRole('button', { name: 'Fermer' }).querySelector('svg')).toBeInTheDocument()
  })
})

describe('TC-593 — un montant', () => {
  it('[OR-20] garde son texte ; l’unité, seule, passe en petit', () => {
    chezLePatron(true)
    render(<p data-testid="m"><Montant>{formatCurrency(1250000)}</Montant></p>)
    expect(screen.getByTestId('m').textContent).toBe(formatCurrency(1250000))
    expect(screen.getByText('FCFA')).toBeInTheDocument()
  })
  it('[OR-22] au téléphone, un seul morceau de texte : le rendu d’avant, au pixel près', () => {
    chezLePatron(false)
    render(<p data-testid="m"><Montant>{formatCurrency(1250000)}</Montant></p>)
    expect(screen.getByTestId('m').childNodes).toHaveLength(1)
    expect(screen.queryByText('FCFA')).toBeNull()
  })
  it('[OR-23] la fenêtre élargie ou rétrécie, il suit', () => {
    const media = Object.assign(new EventTarget(), { matches: false })
    document.documentElement.classList.add('espace-patron')
    vi.stubGlobal('matchMedia', () => media)
    render(<Montant>{formatCurrency(1250000)}</Montant>)
    expect(screen.queryByText('FCFA')).toBeNull()
    media.matches = true
    act(() => { media.dispatchEvent(new Event('change')) })
    expect(screen.getByText('FCFA')).toBeInTheDocument()
  })
  it.each(['Inconnu', '…', '—', 'Indisponible'])('[OR-21] laisse « %s » tel quel', (mot) => {
    chezLePatron(true)
    render(<p data-testid="m"><Montant>{mot}</Montant></p>)
    expect(screen.getByTestId('m').textContent).toBe(mot)
  })
})

describe('TC-593 — l’activité heure par heure', () => {
  const heure = (h, depots, retraits) => ({ heure: h, depots, retraits, montantDepots: depots * 1000, montantRetraits: retraits * 1000 })
  it('[OR-30] le nombre d’opérations est écrit sur chaque barre, et pas sur une heure vide', () => {
    const parHeure = Array.from({ length: 24 }, (_, h) => heure(h, h === 9 ? 6 : 0, h === 9 ? 2 : h === 10 ? 3 : 0))
    render(<ActiviteHeures parHeure={parHeure} maintenant={new Date('2026-12-28T13:20:00Z')} />)
    const nombres = (h) => [...screen.getByLabelText(new RegExp(`^${h} h :`)).querySelectorAll('[data-nombre]')].map((n) => n.textContent)
    expect(nombres(9)).toEqual(['6', '2'])
    expect(nombres(10)).toEqual(['3'])
    expect(nombres(8)).toEqual([])
  })
})

describe('TC-593 — les clients', () => {
  it('[OR-40] une colonne absente sur ordinateur l’est dans l’en-tête ET dans les lignes', () => {
    annuaire.etat = { clients: [FICHE], pret: true, erreur: null }
    render(<MemoryRouter><PatronClients /></MemoryRouter>)
    const [entete, ligne] = screen.getAllByRole('row')
    const cachee = (el) => /(?:^|\s)ordi:hidden(?:\s|$)/.test(el.className)
    const etroite = (el) => /(?:^|\s)ordi:max-\[1330px\]:hidden(?:\s|$)/.test(el.className)
    const titres = within(entete).getAllByRole('columnheader')
    const cases = within(ligne).getAllByRole('cell')
    expect(cases).toHaveLength(titres.length)
    expect(titres.filter(cachee).map((t) => t.textContent)).toEqual(['Agent commercial', "Date d'ajout"])
    expect(titres.filter(etroite).map((t) => t.textContent)).toEqual(['Localité'])
    expect(cases.map(cachee)).toEqual(titres.map(cachee))
    expect(cases.map(etroite)).toEqual(titres.map(etroite))
  })

  it('[OR-41] le retour de l’historique est écrit en toutes lettres', async () => {
    annuaire.etat = { clients: [FICHE], pret: true, erreur: null }
    render(
      <MemoryRouter initialEntries={['/admin/clients/c1/historique']}>
        <Routes><Route path="/admin/clients/:clientId/historique" element={<PatronHistoriqueClient />} /></Routes>
      </MemoryRouter>,
    )
    const retour = await screen.findByRole('link', { name: 'Retour au tableau' })
    expect(retour).toHaveTextContent('Retour au tableau')
  })
})

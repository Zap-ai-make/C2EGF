/**
 * TC-554 — la carte « Boutiques » du tableau de bord du patron : la moyenne
 * des paiements de retrait et les passages à la banque, boutique par boutique
 * et pour tout le réseau (docs/superpowers/specs/2026-12-19-tableau-reseau-design.md,
 * « Ce que le patron voit » ; maquette https://claude.ai/artifact/EJYZYKpsLNsoNMz1Tk9L8B).
 *
 * ⚠ Une lecture en vol, en échec ou hors connexion ne s'affiche JAMAIS « 0 »
 *   ni « — » : le patron lirait une boutique qui n'a rien fait.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, renderHook, act, cleanup } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresReseau: vi.fn() }))
vi.mock('../../src/services/chiffreAffairesService.js', () => ({ totauxReseau: vi.fn() }))
vi.mock('../../src/services/boutiquesActives.js', () => ({ lireBoutiquesActives: vi.fn() }))
let banqueActive = true
vi.mock('../../src/utils/banque.js', async (original) => ({
  ...(await original()),
  get BANQUE_ACTIVE() { return banqueActive },
}))

import { chiffresReseau } from '../../src/services/tableauReseauService.js'
import { totauxReseau } from '../../src/services/chiffreAffairesService.js'
import { lireBoutiquesActives } from '../../src/services/boutiquesActives.js'
import { ecrireMemoire } from '../../src/utils/memoireTableauReseau.js'
import { businessDateKey } from '../../src/utils/businessDate.js'
import { derniersMois } from '../../src/utils/derniersMois.js'
import { usePeriodeReseau } from '../../src/hooks/usePeriodeReseau.js'
import BoutiquesReseau from '../../src/components/patron/BoutiquesReseau.jsx'
import PatronTableauDeBord from '../../src/pages/admin/PatronTableauDeBord.jsx'

const lu = (moyenneMs, badge, passages, depots) => {
  const nombre = moyenneMs === null ? 0 : 1
  return { ok: true, paiement: { nombre, sommeMs: (moyenneMs ?? 0) * nombre, moyenneMs, badge }, banque: { passages, depots, retraits: passages - depots } }
}
const BOUTIQUES = [
  { id: 'bobo', nom: 'C2EGF BOBO-DIOULASSO' },
  { id: 'kaya', nom: 'C2EGF KAYA' },
  { id: 'niaogho', nom: 'C2EGF NIAOGHO' },
]
const DONNEES = {
  bobo: lu(2_700_000, 'bon', 4, 3),
  kaya: lu(null, null, 0, 0),
  niaogho: lu(19_200_000, 'tresMauvais', 1, 1),
}
const JOUR = () => ({ type: 'jour', cle: businessDateKey() })
// Une lecture d'AUJOURD'HUI à « h 05 » : une date fixe passait pour « un autre
// jour » dès le lendemain, et l'en-tête dit alors la date (relecture I-3).
const aujourdhuiA05 = () => { const d = new Date(); d.setMinutes(5, 0, 0); return d.getTime() }

const repondre = (donnees = DONNEES) => chiffresReseau.mockImplementation(async (ids, _periode, { surBoutique }) => {
  for (const id of ids) surBoutique(id, donnees[id])
})

const afficher = (props = {}) => render(
  <MemoryRouter>
    <BoutiquesReseau boutiques={BOUTIQUES} filtre="" periode={JOUR()} libellePeriode="Aujourd'hui" {...props} />
  </MemoryRouter>,
)
const ligne = (nom) => screen.getByRole('link', { name: new RegExp(nom) })
const reseau = () => screen.getByTestId('ligne-reseau')
const ordre = () => screen.getAllByRole('link').map((l) => l.getAttribute('href').split('/').pop())

beforeEach(() => {
  localStorage.clear()
  banqueActive = true
  chiffresReseau.mockReset()
  repondre()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('TC-554 — ce que la carte montre', () => {
  it('[TC-554-01] les deux colonnes, tout le réseau, et chaque boutique qui ouvre sa journée', async () => {
    afficher()
    expect(screen.getByText('Moyenne des paiements de retrait')).toBeInTheDocument()
    expect(screen.getByText('Banque', { selector: '[data-testid="entete-banque"]' })).toBeInTheDocument()
    const bobo = await waitFor(() => ligne('BOBO'))
    await waitFor(() => expect(within(bobo).getByText('45 min')).toBeInTheDocument())
    expect(within(bobo).getByText('Bon')).toBeInTheDocument()
    expect(within(bobo).getByText('4')).toBeInTheDocument()
    expect(within(bobo).getByText('3 dépôts · 1 retrait')).toBeInTheDocument()
    expect(bobo).toHaveAttribute('href', '/admin/tableau-de-bord/bobo')
    // Tout le réseau : (45 min + 5 h 20) / 2 retraits, 5 passages.
    expect(within(reseau()).getByText('Tout le réseau')).toBeInTheDocument()
    expect(within(reseau()).getByText('3 h 03')).toBeInTheDocument()
    expect(within(reseau()).getByText('Mauvais')).toBeInTheDocument()
    expect(within(reseau()).getByText('5')).toBeInTheDocument()
    expect(within(reseau()).getByText('4 dépôts · 1 retrait')).toBeInTheDocument()
  })

  it('[TC-554-02] aucun retrait mesuré : « — » sans badge ; aucun passage : « 0 » sans détail', async () => {
    afficher()
    const kaya = await waitFor(() => ligne('KAYA'))
    await waitFor(() => expect(within(kaya).getByText('—')).toBeInTheDocument())
    expect(within(kaya).queryByTestId('badge-remboursement')).toBeNull()
    expect(within(kaya).getByText('0')).toBeInTheDocument()
    // Aucun détail « 1 dépôt » / « 2 retraits » (la phrase du lecteur d'écran
    // « Aucun retrait mesuré » n'en est pas un).
    expect(within(kaya).queryByText(/\d+ (dépôt|retrait)/)).toBeNull()
  })

  it('[TC-554-03] en vol : « … », jamais « 0 » ni « — » ; tout le réseau attend', () => {
    chiffresReseau.mockReturnValue(new Promise(() => {}))
    afficher()
    for (const b of BOUTIQUES) {
      const l = ligne(b.nom)
      expect(within(l).getAllByText('…').length).toBeGreaterThan(0)
      expect(within(l).queryByText('0')).toBeNull()
      expect(within(l).queryByText('—')).toBeNull()
    }
    expect(within(reseau()).getAllByText('…').length).toBeGreaterThan(0)
  })

  it('[TC-554-04] une boutique illisible : « Indisponible », et le réseau « Incomplet »', async () => {
    repondre({ ...DONNEES, niaogho: { ok: false } })
    afficher()
    await waitFor(() => expect(within(ligne('NIAOGHO')).getByText('Indisponible')).toBeInTheDocument())
    expect(within(reseau()).getByText('Incomplet')).toBeInTheDocument()
    expect(within(reseau()).queryByText('5')).toBeNull()
  })
})

describe('TC-554 — classer, chercher, profil', () => {
  it('[TC-554-05] Nom, Paiement (« — » à la fin), Banque', async () => {
    afficher()
    await waitFor(() => expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument())
    expect(screen.getByTestId('classer-nom')).toHaveAttribute('aria-pressed', 'true')
    expect(ordre()).toEqual(['bobo', 'kaya', 'niaogho'])
    fireEvent.click(screen.getByTestId('classer-paiement'))
    expect(screen.getByTestId('classer-paiement')).toHaveAttribute('aria-pressed', 'true')
    expect(ordre()).toEqual(['niaogho', 'bobo', 'kaya'])
    fireEvent.click(screen.getByTestId('classer-banque'))
    expect(ordre()).toEqual(['bobo', 'niaogho', 'kaya'])
    fireEvent.click(screen.getByTestId('classer-nom'))
    expect(ordre()).toEqual(['bobo', 'kaya', 'niaogho'])
  })

  it('[TC-554-06] la recherche cache des boutiques, jamais tout le réseau', async () => {
    afficher({ filtre: 'kaya' })
    await waitFor(() => expect(within(reseau()).getByText('5')).toBeInTheDocument())
    expect(ordre()).toEqual(['kaya'])
  })

  it('[TC-554-07] sans la banque au profil : ni colonne, ni bouton, ni requête de banque', async () => {
    banqueActive = false
    afficher()
    await waitFor(() => expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument())
    expect(screen.queryByTestId('entete-banque')).toBeNull()
    expect(screen.queryByTestId('classer-banque')).toBeNull()
    expect(chiffresReseau).toHaveBeenCalledWith(['bobo', 'kaya', 'niaogho'], JOUR(), expect.objectContaining({ banque: false }))
  })
})

describe('TC-554 — la mémoire et le quota', () => {
  it('[TC-554-08] une période déjà lue ne se relit pas ; « Actualiser » relit, et l’heure se dit', async () => {
    const premier = afficher()
    await waitFor(() => expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument())
    expect(screen.getByText(/^Aujourd'hui · à \d{1,2} h \d{2}$/)).toBeInTheDocument()
    premier.unmount()
    afficher()
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    expect(chiffresReseau).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(chiffresReseau).toHaveBeenCalledTimes(2))
    expect(chiffresReseau.mock.calls[1][0]).toEqual(['bobo', 'kaya', 'niaogho'])
  })

  it('[TC-554-09] hors connexion : le dire sans lire ; avec la mémoire, ses chiffres et leur heure', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const sansMemoire = afficher()
    expect(screen.getByText('Hors connexion : les chiffres reviendront avec le réseau.')).toBeInTheDocument()
    expect(chiffresReseau).not.toHaveBeenCalled()
    sansMemoire.unmount()

    ecrireMemoire(businessDateKey(), { luLe: aujourdhuiA05(), chiffres: DONNEES }, businessDateKey())
    afficher()
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    expect(screen.getByText(/^Aujourd'hui · à \d{1,2} h 05$/)).toBeInTheDocument()
    expect(chiffresReseau).not.toHaveBeenCalled()
  })

  it('[TC-554-10] une boutique absente de la mémoire est lue, et elle seule', async () => {
    ecrireMemoire(businessDateKey(), { luLe: Date.now(), chiffres: { bobo: DONNEES.bobo } }, businessDateKey())
    afficher()
    await waitFor(() => expect(within(ligne('NIAOGHO')).getByText('5 h 20')).toBeInTheDocument())
    expect(chiffresReseau).toHaveBeenCalledTimes(1)
    expect(chiffresReseau.mock.calls[0][0]).toEqual(['kaya', 'niaogho'])
  })

  it('[TC-554-11] changer de période pendant une lecture : l’ancienne réponse ne s’écrit pas dans la nouvelle', async () => {
    const appels = []
    chiffresReseau.mockImplementation((ids, periode, { surBoutique }) => new Promise((fini) => appels.push({ periode, surBoutique, fini })))
    const mois = { type: 'mois', cle: derniersMois()[1].cle }
    const { rerender } = afficher()
    rerender(
      <MemoryRouter>
        <BoutiquesReseau boutiques={BOUTIQUES} filtre="" periode={mois} libellePeriode="Novembre" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(appels).toHaveLength(2))
    act(() => { appels[0].surBoutique('bobo', DONNEES.bobo) })
    expect(within(ligne('BOBO')).queryByText('45 min')).toBeNull()
    expect(within(ligne('BOBO')).getAllByText('…').length).toBeGreaterThan(0)
    act(() => { appels[1].surBoutique('bobo', lu(600_000, 'tresBon', 2, 2)) })
    expect(within(ligne('BOBO')).getByText('10 min')).toBeInTheDocument()
  })
})

describe('TC-554 — relecture finale', () => {
  it('[TC-554-14] (I-1) une lecture abandonnée s’arrête, et garde ce qu’elle a déjà payé', async () => {
    const appels = []
    chiffresReseau.mockImplementation((ids, periode, options) => new Promise(() => appels.push({ ids, options })))
    const premier = afficher()
    await waitFor(() => expect(appels).toHaveLength(1))
    expect(appels[0].options.estVivant()).toBe(true)
    act(() => { appels[0].options.surBoutique('bobo', DONNEES.bobo) })
    premier.unmount()
    expect(appels[0].options.estVivant()).toBe(false)
    // Revenir : bobo vient de la mémoire, seules les deux autres sont lues.
    afficher()
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    await waitFor(() => expect(appels).toHaveLength(2))
    expect(appels[1].ids).toEqual(['kaya', 'niaogho'])
  })

  it('[TC-554-15] (I-1) « Actualiser » attend la fin de la lecture en cours', async () => {
    chiffresReseau.mockReturnValue(new Promise(() => {}))
    afficher()
    const bouton = screen.getByRole('button', { name: 'Actualiser' })
    expect(bouton).toBeDisabled()
    fireEvent.click(bouton)
    expect(chiffresReseau).toHaveBeenCalledTimes(1)
  })

  it('[TC-554-16] (I-4) un « Actualiser » qui échoue garde la mémoire et son heure', async () => {
    const neufHeures = aujourdhuiA05()
    ecrireMemoire(businessDateKey(), { luLe: neufHeures, chiffres: DONNEES }, businessDateKey())
    repondre({ bobo: { ok: false }, kaya: { ok: false }, niaogho: { ok: false } })
    afficher()
    expect(chiffresReseau).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(within(ligne('BOBO')).getByText('Indisponible')).toBeInTheDocument())
    expect(screen.getByText(/^Aujourd'hui · à \d{1,2} h 05$/)).toBeInTheDocument()
    // La mémoire n'a rien perdu : revenir montre les chiffres du matin.
    cleanup()
    afficher()
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    expect(screen.getByText(/^Aujourd'hui · à \d{1,2} h 05$/)).toBeInTheDocument()
  })

  it('[TC-554-17] (I-3) un mois lu un autre jour dit la date de sa lecture', () => {
    const mois = { type: 'mois', cle: derniersMois()[0].cle }
    const ilYaHuitJours = Date.now() - 8 * 24 * 3_600_000
    ecrireMemoire(mois.cle, { luLe: ilYaHuitJours, chiffres: DONNEES }, businessDateKey())
    afficher({ periode: mois, libellePeriode: 'Décembre 2026' })
    expect(screen.getByText(/^Décembre 2026 · le \d{1,2} \S+ à \d{1,2} h \d{2}$/)).toBeInTheDocument()
    expect(chiffresReseau).not.toHaveBeenCalled()
  })
})

describe('TC-554 — mineurs de la relecture', () => {
  it('[TC-554-18] (M-1) hors connexion avec une mémoire partielle : le réseau dit « Incomplet »', () => {
    ecrireMemoire(businessDateKey(), { luLe: Date.now(), chiffres: { bobo: DONNEES.bobo } }, businessDateKey())
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    afficher()
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    expect(within(ligne('KAYA')).getByText('Indisponible')).toBeInTheDocument()
    expect(within(reseau()).getByText('Incomplet')).toBeInTheDocument()
  })

  it('[TC-554-19] (M-3) un lecteur d’écran entend la colonne de chaque chiffre, la lecture et le « — »', async () => {
    const appels = []
    chiffresReseau.mockImplementation((ids, periode, { surBoutique }) => new Promise((fini) => appels.push({ surBoutique, fini })))
    afficher()
    const carte = screen.getByRole('region', { name: 'Boutiques du réseau' })
    expect(carte).toHaveAttribute('aria-busy', 'true')
    expect(ligne('BOBO')).toHaveAccessibleName(/Lecture en cours/)
    await waitFor(() => expect(appels).toHaveLength(1))
    act(() => {
      for (const b of BOUTIQUES) appels[0].surBoutique(b.id, DONNEES[b.id])
      appels[0].fini()
    })
    await waitFor(() => expect(carte).toHaveAttribute('aria-busy', 'false'))
    expect(ligne('BOBO')).toHaveAccessibleName(/Moyenne des paiements de retrait :\s*45 min/)
    expect(ligne('BOBO')).toHaveAccessibleName(/Banque :\s*4 passages/)
    expect(ligne('KAYA')).toHaveAccessibleName(/Aucun retrait mesuré/)
    for (const cle of ['nom', 'paiement', 'banque']) expect(screen.getByTestId(`classer-${cle}`)).toHaveClass('min-h-11')
  })

  it('[TC-554-20] (M-6) classé par paiement, l’ordre ne bouge pas pendant la lecture, une fois à la fin', async () => {
    const appels = []
    chiffresReseau.mockImplementation((ids, periode, { surBoutique }) => new Promise((fini) => appels.push({ surBoutique, fini })))
    afficher()
    fireEvent.click(screen.getByTestId('classer-paiement'))
    await waitFor(() => expect(appels).toHaveLength(1))
    act(() => { appels[0].surBoutique('niaogho', DONNEES.niaogho) })
    expect(ordre()).toEqual(['bobo', 'kaya', 'niaogho'])
    act(() => {
      appels[0].surBoutique('bobo', DONNEES.bobo)
      appels[0].surBoutique('kaya', DONNEES.kaya)
      appels[0].fini()
    })
    await waitFor(() => expect(ordre()).toEqual(['niaogho', 'bobo', 'kaya']))
  })

  it('[TC-554-21] (M-7) sans la banque, la moyenne prend toute la largeur', async () => {
    banqueActive = false
    afficher()
    const duree = await waitFor(() => within(ligne('BOBO')).getByText('45 min'))
    expect(duree.closest('.grid').className).not.toMatch(/9rem/)
  })

  it('[TC-554-22] (M-5) une boutique ajoutée sans démonter la carte : elle seule est lue, « … » d’abord', async () => {
    const appels = []
    chiffresReseau.mockImplementation((ids, periode, { surBoutique }) => new Promise((fini) => appels.push({ ids, surBoutique, fini })))
    const deux = BOUTIQUES.slice(0, 2)
    const { rerender } = render(
      <MemoryRouter><BoutiquesReseau boutiques={deux} filtre="" periode={JOUR()} libellePeriode="Aujourd'hui" /></MemoryRouter>,
    )
    await waitFor(() => expect(appels).toHaveLength(1))
    act(() => {
      for (const b of deux) appels[0].surBoutique(b.id, DONNEES[b.id])
      appels[0].fini()
    })
    await waitFor(() => expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument())
    rerender(<MemoryRouter><BoutiquesReseau boutiques={BOUTIQUES} filtre="" periode={JOUR()} libellePeriode="Aujourd'hui" /></MemoryRouter>)
    await waitFor(() => expect(appels).toHaveLength(2))
    expect(appels[1].ids).toEqual(['niaogho'])
    expect(within(ligne('NIAOGHO')).getAllByText('…').length).toBeGreaterThan(0)
    expect(within(ligne('BOBO')).getByText('45 min')).toBeInTheDocument()
    act(() => { appels[1].surBoutique('niaogho', DONNEES.niaogho) })
    expect(within(ligne('NIAOGHO')).getByText('5 h 20')).toBeInTheDocument()
  })
})

describe('TC-554 — la période', () => {
  it('[TC-554-12] à minuit, « Aujourd’hui » prend la clé du jour suivant ; un mois choisi ne bouge pas', () => {
    vi.useFakeTimers({ now: new Date('2026-12-19T23:59:59.000Z') })
    const { result } = renderHook(() => usePeriodeReseau())
    expect(result.current[0]).toEqual({ type: 'jour', cle: businessDateKey(new Date('2026-12-19T23:59:59.000Z')) })
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(result.current[0]).toEqual({ type: 'jour', cle: businessDateKey(new Date('2026-12-20T00:00:01.000Z')) })
    act(() => { result.current[1]({ type: 'mois', cle: '2026-11' }) })
    act(() => { vi.advanceTimersByTime(24 * 3_600_000) })
    expect(result.current[0]).toEqual({ type: 'mois', cle: '2026-11' })
  })

  it('[TC-554-13] la page : choisir un mois dans les totaux change aussi la carte des boutiques', async () => {
    totauxReseau.mockResolvedValue({ ca: 1, depots: { nombre: 1, montant: 1 }, retraits: { nombre: 0, montant: 0 }, incomplet: false })
    lireBoutiquesActives.mockResolvedValue(BOUTIQUES.map((b) => ({ id: b.id, data: () => ({ name: b.nom }) })))
    render(
      <MemoryRouter initialEntries={['/admin/tableau-de-bord']}>
        <Routes><Route path="/admin/tableau-de-bord" element={<PatronTableauDeBord />} /></Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(chiffresReseau).toHaveBeenCalledWith(['bobo', 'kaya', 'niaogho'], JOUR(), expect.anything()))
    const mois = derniersMois()[1]
    fireEvent.change(screen.getByRole('combobox', { name: 'Choisir un mois' }), { target: { value: mois.cle } })
    await waitFor(() => expect(chiffresReseau).toHaveBeenLastCalledWith(['bobo', 'kaya', 'niaogho'], { type: 'mois', cle: mois.cle }, expect.anything()))
    await waitFor(() => expect(totauxReseau).toHaveBeenLastCalledWith({ type: 'mois', cle: mois.cle }))
  })
})

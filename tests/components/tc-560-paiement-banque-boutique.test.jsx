/**
 * TC-560 — la carte « Paiement des retraits et banque » de la page d'une
 * boutique, côté patron : la moyenne des paiements de retrait et les passages à
 * la banque de CETTE boutique, aujourd'hui (docs/superpowers/specs/2026-12-21-credit-et-tableau-patron-design.md §3 ;
 * maquette https://claude.ai/artifact/Yaj7UTQd6fpa6Jji9cjGXj).
 *
 * Les agrégations elles-mêmes sont tenues par TC-551 à TC-553.
 *
 * ⚠ Une lecture en vol, en échec ou hors connexion ne s'affiche JAMAIS « 0 »
 *   ni « — » : le patron lirait une boutique qui n'a rien fait.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

vi.mock('../../src/services/tableauReseauService.js', () => ({ chiffresBoutique: vi.fn() }))

import { chiffresBoutique } from '../../src/services/tableauReseauService.js'
import PaiementBanqueBoutique from '../../src/components/patron/PaiementBanqueBoutique.jsx'
import { oublierPatron } from '../../src/services/reservePatron.js'

const MINUTE = 60_000
const lu = (moyenneMs, badge, passages, depots) => ({
  ok: true,
  paiement: { nombre: moyenneMs === null ? 0 : 3, sommeMs: (moyenneMs ?? 0) * 3, moyenneMs, badge },
  banque: { passages, depots, retraits: passages - depots },
})
const JOUR = '2026-12-21'
const afficher = (props = {}) => render(<PaiementBanqueBoutique storeId="ouaga" jour={JOUR} banque {...props} />)

beforeEach(() => {
  // La dernière valeur se garde (TC-588-09) : chaque cas est une première ouverture.
  oublierPatron()
  chiffresBoutique.mockReset()
  chiffresBoutique.mockResolvedValue(lu(45 * MINUTE, 'bon', 3, 2))
})
afterEach(() => vi.restoreAllMocks())

describe('TC-560 — paiement et banque, pour une boutique', () => {
  it('[TC-560-01] la moyenne et son badge, les passages et leur détail, pour aujourd’hui', async () => {
    afficher()
    expect(screen.getByRole('heading', { name: 'Paiement des retraits et banque' })).toBeInTheDocument()
    expect(await screen.findByText('45 min')).toBeInTheDocument()
    expect(screen.getByTestId('badge-remboursement')).toHaveTextContent('Bon')
    expect(screen.getByText('Moyenne des paiements de retrait')).toBeInTheDocument()
    expect(screen.getByText('Passages à la banque')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('2 dépôts · 1 retrait')).toBeInTheDocument()
    expect(screen.getByText('Moyenne des paiements de retrait : 45 min, Bon')).toHaveClass('sr-only')
    expect(chiffresBoutique).toHaveBeenCalledWith('ouaga', { type: 'jour', cle: JOUR }, { banque: true })
  })

  it('[TC-560-02] aucun retrait mesuré : « — » sans badge ; aucun passage : « 0 » sans détail', async () => {
    chiffresBoutique.mockResolvedValue(lu(null, null, 0, 0))
    afficher()
    expect(await screen.findByText('—')).toBeInTheDocument()
    expect(screen.queryByTestId('badge-remboursement')).toBeNull()
    expect(screen.getByText('Aucun retrait mesuré')).toHaveClass('sr-only')
    expect(screen.getByText('0')).toBeInTheDocument()
    expect(screen.queryByText(/dépôt|retrait ·/)).toBeNull()
  })

  it('[TC-560-03] en vol : « … » ; en échec : « Indisponible », et Réessayer relit', async () => {
    chiffresBoutique.mockReturnValueOnce(new Promise(() => {}))
    const { unmount } = afficher()
    expect(screen.getAllByText('…').length).toBeGreaterThan(0)
    expect(screen.queryByText('0')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()
    unmount()

    chiffresBoutique.mockResolvedValueOnce({ ok: false })
    afficher()
    expect(await screen.findByText('Indisponible')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('45 min')).toBeInTheDocument()
  })

  it('[TC-560-04] « Actualiser » de la page (essai) relit la carte', async () => {
    const { rerender } = afficher()
    await screen.findByText('45 min')
    rerender(<PaiementBanqueBoutique storeId="ouaga" jour={JOUR} banque essai={1} />)
    await waitFor(() => expect(chiffresBoutique).toHaveBeenCalledTimes(2))
  })

  it('[TC-560-05] hors connexion : le dire, sans lire', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    afficher()
    expect(screen.getByText('Hors connexion')).toBeInTheDocument()
    expect(chiffresBoutique).not.toHaveBeenCalled()
  })

  it('[TC-560-06] sans la banque au profil : « Paiement des retraits », ni ligne ni requête de banque', async () => {
    chiffresBoutique.mockResolvedValue({ ...lu(45 * MINUTE, 'bon', 0, 0), banque: null })
    afficher({ banque: false })
    expect(screen.getByRole('heading', { name: 'Paiement des retraits' })).toBeInTheDocument()
    expect(await screen.findByText('45 min')).toBeInTheDocument()
    expect(screen.queryByText('Passages à la banque')).toBeNull()
    expect(chiffresBoutique).toHaveBeenCalledWith('ouaga', { type: 'jour', cle: JOUR }, { banque: false })
  })

  it('[TC-560-07] une réponse lente d’une lecture précédente ne remplace pas la nouvelle', async () => {
    let ancienne
    chiffresBoutique
      .mockReturnValueOnce(new Promise((r) => { ancienne = r }))
      .mockResolvedValueOnce(lu(20 * MINUTE, 'tresBon', 1, 1))
    const { rerender } = afficher()
    rerender(<PaiementBanqueBoutique storeId="ouaga" jour={JOUR} banque essai={1} />)
    expect(await screen.findByText('20 min')).toBeInTheDocument()
    await act(async () => { ancienne(lu(300 * MINUTE, 'tresMauvais', 9, 9)) })
    expect(screen.getByText('20 min')).toBeInTheDocument()
    expect(screen.queryByText('5 h')).toBeNull()
  })
})

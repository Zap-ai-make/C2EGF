import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * TC-456 — La carte « Position de la boutique », dans Profil → Configuration
 * (spec docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * La position de ce PC d'abord, avec sa précision et un lien pour la voir sur
 * la carte ; un lien Google Maps ou des coordonnées collés sinon. Rien ne
 * s'enregistre sans le bouton.
 */

const lire = vi.fn()
const enregistrer = vi.fn()
vi.mock('../../src/services/positionBoutiqueService.js', () => ({
  lirePositionBoutique: (...a) => lire(...a),
  enregistrerPositionBoutique: (...a) => enregistrer(...a),
}))
let enLigne = true
vi.mock('../../src/hooks/useEnLigne.js', () => ({ useEnLigne: () => enLigne }))

import PositionBoutique from '../../src/components/profil/PositionBoutique.jsx'

const TROUVER = 'Trouver la position de ce PC'
const ENREGISTRER = 'Enregistrer cette position'
const COLLER = 'ou collez un lien Google Maps ou des coordonnées'
const TROUVEE_SUR_CARTE = 'Voir la position trouvée sur la carte'
const ENREGISTREE_SUR_CARTE = 'Voir la position enregistrée sur la carte'

let geolocalisation
const positionDuPc = (accuracy) => {
  geolocalisation = { getCurrentPosition: vi.fn((ok) => ok({ coords: { latitude: 12.37143, longitude: -1.519712, accuracy } })) }
  Object.defineProperty(navigator, 'geolocation', { value: geolocalisation, configurable: true })
}

beforeEach(() => {
  enLigne = true
  lire.mockReset().mockResolvedValue({ position: null, positionLe: null })
  enregistrer.mockReset().mockImplementation(async (position) => ({ position }))
  positionDuPc(40)
})
afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
})

const monter = async () => {
  render(<PositionBoutique storeId="store-a" sansCadre />)
  await screen.findByRole('button', { name: TROUVER })
}

describe('TC-456 — Position de la boutique', () => {
  it('[TC-456-01] la position du PC : précision, lien de carte, puis enregistrée au bouton seulement', async () => {
    await monter()
    expect(screen.getByRole('heading', { name: 'Position de la boutique' })).toBeInTheDocument()
    expect(screen.getByText('À faire depuis le PC de la boutique : les agents d’Oxygen verront ce point.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByText('Trouvée à environ 40 m près')).toBeInTheDocument()
    const carte = screen.getByRole('link', { name: TROUVEE_SUR_CARTE })
    expect(carte).toHaveAttribute('href', 'https://www.google.com/maps?q=12.37143,-1.519712')
    expect(carte).toHaveAttribute('target', '_blank')
    expect(enregistrer).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.37143, lng: -1.519712, precisionM: 40, source: 'appareil' }))
    expect(await screen.findByText(/^Enregistrée le \d{2}\/\d{2}\/\d{4}$/)).toBeInTheDocument()
  })

  it('[TC-456-02] au-delà de 500 m : l’avertissement, l’enregistrement reste possible', async () => {
    positionDuPc(1200)
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByText('Position peu précise : collez plutôt un lien Google Maps pris sur place.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeEnabled()
  })

  it('[TC-456-03] refus du navigateur, ou PC sans géolocalisation : un message, le champ à coller reste', async () => {
    geolocalisation.getCurrentPosition.mockImplementation((_ok, ko) => ko({ code: 1 }))
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Position refusée par le navigateur. Collez plutôt un lien Google Maps ou des coordonnées.')
    expect(screen.getByLabelText(COLLER)).toBeEnabled()

    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce PC ne donne pas sa position. Collez un lien Google Maps ou des coordonnées.')
  })

  it('[TC-456-04] des coordonnées collées : enregistrées sans précision, source « saisie »', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '12.3714, -1.5197' } })
    expect(screen.getByRole('link', { name: TROUVEE_SUR_CARTE })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.3714,-1.5197')
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3714, lng: -1.5197, source: 'saisie' }))
  })

  it('[TC-456-05] un lien court : le message dédié aussitôt, rien à enregistrer', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: 'https://maps.app.goo.gl/AbCdEf123' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Ouvrez ce lien, puis copiez les coordonnées du point.')
    expect(screen.queryByRole('button', { name: ENREGISTRER })).toBeNull()
  })

  it('[TC-456-06] une position déjà enregistrée : sa date et son lien de carte', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 11, 10, 0) })
    await monter()
    expect(screen.getByText('Enregistrée le 11/12/2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: ENREGISTREE_SUR_CARTE })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.37143,-1.519712')
  })

  it('[TC-456-07] hors ligne : on peut chercher, pas enregistrer', async () => {
    enLigne = false
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('button', { name: ENREGISTRER })).toBeDisabled()
  })

  // ─── Relecture du plan 12 ─────────────────────────────────────────────────

  it('[TC-456-08] (M-5) délai dépassé : « Position introuvable »', async () => {
    geolocalisation.getCurrentPosition.mockImplementation((_ok, ko) => ko({ code: 3 }))
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.')
  })

  it('[TC-456-09] (M-2) pendant la recherche, le champ à coller attend : une réponse tardive n’écrase rien', async () => {
    let repondre
    geolocalisation.getCurrentPosition.mockImplementation((ok) => { repondre = ok })
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(screen.getByLabelText(COLLER)).toBeDisabled()
    repondre({ coords: { latitude: 12.37143, longitude: -1.519712, accuracy: 40 } })
    expect(await screen.findByText('Trouvée à environ 40 m près')).toBeInTheDocument()
    expect(screen.getByLabelText(COLLER)).toBeEnabled()
  })

  it('[TC-456-10] (M-3) une position renvoyée inchangée garde sa date', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 1, 10, 0) })
    enregistrer.mockImplementation(async (position) => ({ position, inchange: true }))
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    fireEvent.click(await screen.findByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalled())
    expect(await screen.findByText('Enregistrée le 01/12/2026')).toBeInTheDocument()
  })

  it('[TC-456-11] (M-4) un texte illisible n’est signalé qu’en quittant le champ, relié au champ', async () => {
    await monter()
    const champ = screen.getByLabelText(COLLER)
    fireEvent.change(champ, { target: { value: '12' } })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.blur(champ)
    const erreur = screen.getByRole('alert')
    expect(erreur).toHaveTextContent('Coordonnées illisibles')
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveAttribute('aria-describedby', erreur.id)
  })

  it('[TC-456-12] (M-1) hors du Burkina Faso : à vérifier, l’enregistrement reste possible', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '-1.5197, 12.3714' } })
    expect(screen.getByText('Ce point est hors du Burkina Faso : vérifiez-le sur la carte.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeEnabled()
  })

  it('[TC-456-13] (M-4) le résultat de la recherche est annoncé', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('status')).toHaveTextContent('Trouvée à environ 40 m près')
  })
})

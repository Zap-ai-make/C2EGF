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
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByText('Trouvée à environ 40 m près')).toBeInTheDocument()
    const carte = screen.getByRole('link', { name: 'Voir sur la carte' })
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
    expect(screen.getByRole('link', { name: 'Voir sur la carte' })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.3714,-1.5197')
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3714, lng: -1.5197, source: 'saisie' }))
  })

  it('[TC-456-05] un lien court : le message dédié, rien à enregistrer', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: 'https://maps.app.goo.gl/AbCdEf123' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Ouvrez ce lien, puis copiez les coordonnées du point.')
    expect(screen.queryByRole('button', { name: ENREGISTRER })).toBeNull()
  })

  it('[TC-456-06] une position déjà enregistrée : sa date et son lien de carte', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 11, 10, 0) })
    await monter()
    expect(screen.getByText('Enregistrée le 11/12/2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voir sur la carte' })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.37143,-1.519712')
  })

  it('[TC-456-07] hors ligne : on peut chercher, pas enregistrer', async () => {
    enLigne = false
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TROUVER }))
    expect(await screen.findByRole('button', { name: ENREGISTRER })).toBeDisabled()
  })
})

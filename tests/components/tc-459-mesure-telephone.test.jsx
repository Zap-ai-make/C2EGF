import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/**
 * TC-459 — La page du téléphone : `/position/:jeton`, sans compte
 * (spec docs/superpowers/specs/2026-12-13-position-par-telephone-design.md).
 *
 * Le gérant scanne le QR code du PC, se place dans la boutique, regarde la
 * précision s'affiner, et envoie le point au PC. Rien ne s'enregistre ici.
 */

const deposer = vi.fn()
vi.mock('../../src/services/positionTelephoneService.js', () => ({
  deposerMesureTelephone: (...a) => deposer(...a),
}))

import MesurePosition from '../../src/pages/MesurePosition.jsx'

const JETON = 'MDEyMzQ1Njc4OWFiY2RlZg'
const MESURER = 'Mesurer ma position'
const ENVOYER = 'Envoyer cette position'

let geolocalisation
let suivi
beforeEach(() => {
  deposer.mockReset().mockResolvedValue(undefined)
  suivi = null
  geolocalisation = { watchPosition: vi.fn((ok, ko) => { suivi = { ok, ko }; return 3 }), clearWatch: vi.fn() }
  Object.defineProperty(navigator, 'geolocation', { value: geolocalisation, configurable: true })
})
afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
})

const mesurer = (accuracy, latitude = 12.371431, longitude = -1.519712) =>
  act(() => { suivi.ok({ coords: { latitude, longitude, accuracy } }) })

const ouvrir = () => render(
  <MemoryRouter initialEntries={[`/position/${JETON}`]}>
    <Routes>
      <Route path="/position/:jeton" element={<MesurePosition />} />
    </Routes>
  </MemoryRouter>,
)

describe('TC-459 — la page du téléphone', () => {
  it('[TC-459-01] mesurer en direct, envoyer au PC, puis le message de fin', async () => {
    ouvrir()
    expect(screen.getByRole('heading', { name: 'Position de la boutique' })).toBeInTheDocument()
    expect(screen.getByText('Placez-vous dans la boutique.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await mesurer(34)
    // Une annonce par étape, pas par mesure (audit du 14 décembre, UI-09, M-8).
    expect(screen.getByText('Précision : 34 m')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Recherche de la position…')
    await mesurer(8)
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(3)
    expect(screen.getByRole('status')).toHaveTextContent('Mesurée à environ 8 m près')

    fireEvent.click(screen.getByRole('button', { name: ENVOYER }))
    await waitFor(() => expect(deposer).toHaveBeenCalledWith(JETON, { lat: 12.371431, lng: -1.519712, precisionM: 8 }))
    expect(await screen.findByText('Position envoyée. Retournez au PC pour l’enregistrer.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: ENVOYER })).toBeNull()
  })

  it('[TC-459-02] envoyer pendant la recherche l’arrête et envoie la meilleure mesure', async () => {
    ouvrir()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await mesurer(60)
    await mesurer(30, 12.3715, -1.5198)
    fireEvent.click(screen.getByRole('button', { name: ENVOYER }))
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(3)
    await waitFor(() => expect(deposer).toHaveBeenCalledWith(JETON, { lat: 12.3715, lng: -1.5198, precisionM: 30 }))
  })

  it('[TC-459-03] un QR code qui n’est plus valable : le message du serveur, sans fin annoncée', async () => {
    deposer.mockRejectedValue(new Error('Ce QR code n’est plus valable. Recommencez depuis le PC.'))
    ouvrir()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await mesurer(8)
    fireEvent.click(screen.getByRole('button', { name: ENVOYER }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce QR code n’est plus valable. Recommencez depuis le PC.')
    expect(screen.queryByText('Position envoyée. Retournez au PC pour l’enregistrer.')).toBeNull()
  })

  it('[TC-459-04] la localisation refusée : comment l’autoriser', async () => {
    ouvrir()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await act(() => { suivi.ko({ code: 1 }) })
    expect(screen.getByRole('alert')).toHaveTextContent('Localisation refusée. Autorisez-la pour ce site dans le navigateur, puis réessayez.')
  })

  it('[TC-459-05] un téléphone sans géolocalisation : un message', async () => {
    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
    ouvrir()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce téléphone ne donne pas sa position.')
  })

  // ─── Relecture finale (2026-12-13) ────────────────────────────────────────

  it('[TC-459-06] une minute sans aucune mesure : le dire, et comment réessayer (m-8)', () => {
    vi.useFakeTimers()
    try {
      ouvrir()
      fireEvent.click(screen.getByRole('button', { name: MESURER }))
      act(() => { vi.advanceTimersByTime(60_000) })
      expect(screen.getByRole('alert')).toHaveTextContent('Position introuvable. Sortez devant la boutique, puis réessayez.')
      expect(geolocalisation.clearWatch).toHaveBeenCalledWith(3)
      expect(screen.getByRole('button', { name: MESURER })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('[TC-459-07] la zone d’annonce existe dès l’ouverture : « Position envoyée » y est lue (m-5)', async () => {
    ouvrir()
    const annonce = screen.getByRole('status')
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await mesurer(8)
    expect(annonce).toHaveTextContent('Mesurée à environ 8 m près')
    fireEvent.click(screen.getByRole('button', { name: ENVOYER }))
    await waitFor(() => expect(annonce).toHaveTextContent('Position envoyée. Retournez au PC pour l’enregistrer.'))
  })

  it('[TC-459-08] pendant l’envoi, le bouton dit « Envoi… » (m-5)', async () => {
    deposer.mockReturnValue(new Promise(() => {}))
    ouvrir()
    fireEvent.click(screen.getByRole('button', { name: MESURER }))
    await mesurer(8)
    fireEvent.click(screen.getByRole('button', { name: ENVOYER }))
    expect(await screen.findByRole('button', { name: 'Envoi…' })).toBeDisabled()
  })
})

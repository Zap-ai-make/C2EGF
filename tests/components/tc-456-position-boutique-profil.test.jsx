import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

/**
 * TC-456 — La carte « Position de la boutique », dans Profil → Configuration
 * (spec docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * La position de ce PC, suivie en direct comme sur WhatsApp (la meilleure
 * mesure, la carte qui suit), une épingle qu'on fait glisser sur la boutique,
 * ou un lien Google Maps ou des coordonnées collés. Rien ne s'enregistre sans
 * le bouton.
 */

const lire = vi.fn()
const enregistrer = vi.fn()
vi.mock('../../src/services/positionBoutiqueService.js', () => ({
  lirePositionBoutique: (...a) => lire(...a),
  enregistrerPositionBoutique: (...a) => enregistrer(...a),
}))
let enLigne = true
vi.mock('../../src/hooks/useEnLigne.js', () => ({ useEnLigne: () => enLigne }))
// Le téléphone (spec 2026-12-13) : le jeton, l'écoute, le point déposé.
const ouvrirTelephone = vi.fn()
const fermerTelephone = vi.fn()
let deposeParTelephone = null
let ecouteCoupee = null
const arreterEcoute = vi.fn()
vi.mock('../../src/services/positionTelephoneService.js', () => ({
  ouvrirMesureTelephone: (...a) => ouvrirTelephone(...a),
  fermerMesureTelephone: (...a) => fermerTelephone(...a),
  ecouterMesureTelephone: (_jeton, rappel, surErreur) => { deposeParTelephone = rappel; ecouteCoupee = surErreur; return arreterEcoute },
}))
// La carte elle-même (Leaflet) est testée à part (TC-457).
vi.mock('../../src/components/profil/CartePosition.jsx', () => ({
  default: ({ position, precisionM, onDeplacer, onDebutDeplacement }) => (
    <div data-testid="carte" data-lat={position.lat} data-lng={position.lng} data-precision={precisionM ?? ''}>
      <button type="button" onClick={() => onDebutDeplacement?.()}>saisir l’épingle</button>
      <button type="button" onClick={() => onDeplacer(12.3801, -1.5302)}>glisser l’épingle</button>
    </div>
  ),
}))

import PositionBoutique from '../../src/components/profil/PositionBoutique.jsx'

const TROUVER = 'Trouver la position de ce PC'
const ARRETER = 'Arrêter'
const ENREGISTRER = 'Enregistrer cette position'
const COLLER = 'ou collez un lien Google Maps ou des coordonnées'
// Le nom commence par le libellé visible (audit du 14 décembre, UI-09, M-6).
const TROUVEE_SUR_CARTE = 'Voir sur la carte, la position trouvée'
const ENREGISTREE_SUR_CARTE = 'Voir sur la carte, la position enregistrée'

// Le navigateur simulé : `mesurer` donne une nouvelle mesure, `echouer` une erreur.
let geolocalisation
let suivi
const installerGeolocalisation = () => {
  suivi = null
  geolocalisation = {
    watchPosition: vi.fn((ok, ko) => { suivi = { ok, ko }; return 7 }),
    clearWatch: vi.fn(),
  }
  Object.defineProperty(navigator, 'geolocation', { value: geolocalisation, configurable: true })
}
const mesurer = (accuracy, latitude = 12.37143, longitude = -1.519712) =>
  act(() => { suivi.ok({ coords: { latitude, longitude, accuracy } }) })
const echouer = (code) => act(() => { suivi.ko({ code }) })

beforeEach(() => {
  enLigne = true
  deposeParTelephone = null
  ecouteCoupee = null
  arreterEcoute.mockReset()
  fermerTelephone.mockReset().mockResolvedValue(undefined)
  ouvrirTelephone.mockReset().mockResolvedValue({ jeton: 'MDEyMzQ1Njc4OWFiY2RlZg', dureeMs: 600_000 })
  lire.mockReset().mockResolvedValue({ position: null, positionLe: null })
  enregistrer.mockReset().mockImplementation(async (position) => ({ position }))
  installerGeolocalisation()
})
afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
})

const monter = async (props = {}) => {
  const rendu = render(<PositionBoutique storeId="store-a" sansCadre {...props} />)
  await screen.findByRole('button', { name: TROUVER })
  return rendu
}
const chercher = () => fireEvent.click(screen.getByRole('button', { name: TROUVER }))

// Les zones d'annonce sont toujours montées, vides au repos (audit du 14
// décembre, UI-09, I-2) : « l'alerte » est celle qui parle.
const alerte = () => {
  const pleines = screen.queryAllByRole('alert').filter((zone) => zone.textContent.trim())
  return pleines.length === 1 ? pleines[0] : null
}
const trouverAlerte = () => waitFor(() => {
  const zone = alerte()
  if (!zone) throw new Error('Aucune alerte')
  return zone
})
const annoncePoint = () => screen.getByTestId('annonce-point')

describe('TC-456 — Position de la boutique', () => {
  it('[TC-456-01] en direct : la précision s’affine, la meilleure mesure reste ; arrêtée, elle s’enregistre au bouton', async () => {
    await monter()
    expect(screen.getByRole('heading', { name: 'Position de la boutique' })).toBeInTheDocument()
    expect(screen.getByText('À faire depuis le PC de la boutique : les agents d’Oxygen verront ce point.')).toBeInTheDocument()
    chercher()
    expect(geolocalisation.watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true }))
    await mesurer(118)
    expect(screen.getByTestId('ligne-du-point')).toHaveTextContent('Précision : 118 m')
    // Une annonce par étape, pas par mesure (audit du 14 décembre, UI-09, M-8).
    expect(annoncePoint()).toHaveTextContent('Recherche de la position…')
    await mesurer(64, 12.3715, -1.5198)
    expect(screen.getByTestId('ligne-du-point')).toHaveTextContent('Précision : 64 m')
    await mesurer(90, 12.39, -1.55)
    expect(screen.getByTestId('ligne-du-point')).toHaveTextContent('Précision : 64 m')
    expect(screen.getByTestId('carte')).toHaveAttribute('data-precision', '64')
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.3715')

    fireEvent.click(screen.getByRole('button', { name: ARRETER }))
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    expect(screen.getByText('Trouvée à environ 64 m près')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: TROUVEE_SUR_CARTE })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.3715,-1.5198')
    expect(enregistrer).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3715, lng: -1.5198, precisionM: 64, source: 'appareil' }))
    expect(await screen.findByText(/^Enregistrée le \d{2}\/\d{2}\/\d{4}$/)).toBeInTheDocument()
  })

  it('[TC-456-02] au-delà de 500 m : l’avertissement, l’enregistrement reste possible', async () => {
    await monter()
    chercher()
    await mesurer(1200)
    expect(screen.getByText('Position peu précise : faites glisser l’épingle sur la boutique, ou collez un lien Google Maps pris sur place.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeEnabled()
  })

  it('[TC-456-02b] la recherche finie, l’annonce dit le point retenu et ses avertissements, une fois (M-8)', async () => {
    await monter()
    chercher()
    await mesurer(1200)
    await mesurer(900)
    expect(annoncePoint()).toHaveTextContent('Recherche de la position…')
    fireEvent.click(screen.getByRole('button', { name: ARRETER }))
    expect(annoncePoint()).toHaveTextContent('Trouvée à environ 900 m près')
    expect(annoncePoint()).toHaveTextContent('Position peu précise')
  })

  it('[TC-456-03] refus du navigateur, ou PC sans géolocalisation : un message, le champ à coller reste', async () => {
    await monter()
    chercher()
    await echouer(1)
    expect(alerte()).toHaveTextContent('Position refusée par le navigateur. Collez plutôt un lien Google Maps ou des coordonnées.')
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    expect(screen.getByLabelText(COLLER)).toBeEnabled()

    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true })
    chercher()
    expect(await trouverAlerte()).toHaveTextContent('Ce PC ne donne pas sa position. Collez un lien Google Maps ou des coordonnées.')
  })

  it('[TC-456-04] des coordonnées collées : sur la carte, enregistrées sans précision, source « saisie »', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '12.3714, -1.5197' } })
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.3714')
    expect(screen.getByRole('link', { name: TROUVEE_SUR_CARTE })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.3714,-1.5197')
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3714, lng: -1.5197, source: 'saisie' }))
  })

  it('[TC-456-05] un lien court : le message dédié aussitôt, rien à enregistrer', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: 'https://maps.app.goo.gl/AbCdEf123' } })
    expect(alerte()).toHaveTextContent('Ouvrez ce lien, puis copiez les coordonnées du point.')
    expect(screen.queryByRole('button', { name: ENREGISTRER })).toBeNull()
  })

  it('[TC-456-06] une position déjà enregistrée : sa date, son lien, et la carte sur elle', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 11, 10, 0) })
    await monter()
    expect(screen.getByText('Enregistrée le 11/12/2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: ENREGISTREE_SUR_CARTE })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.37143,-1.519712')
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.37143')
    expect(screen.queryByRole('button', { name: ENREGISTRER })).toBeNull()
  })

  it('[TC-456-07] hors ligne : on peut chercher, pas enregistrer', async () => {
    enLigne = false
    await monter()
    chercher()
    await mesurer(40)
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeDisabled()
  })

  it('[TC-456-08] aucune mesure avant une erreur : « Position introuvable » ; après une mesure, l’erreur est ignorée', async () => {
    await monter()
    chercher()
    await echouer(3)
    expect(alerte()).toHaveTextContent('Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.')

    chercher()
    await mesurer(80)
    await echouer(2)
    expect(alerte()).toBeNull()
    expect(screen.getByTestId('ligne-du-point')).toHaveTextContent('Précision : 80 m')
  })

  it('[TC-456-09] pendant la recherche, le champ à coller attend', async () => {
    await monter()
    chercher()
    expect(screen.getByLabelText(COLLER)).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: ARRETER }))
    expect(screen.getByLabelText(COLLER)).toBeEnabled()
  })

  it('[TC-456-10] une position renvoyée inchangée garde sa date', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 1, 10, 0) })
    enregistrer.mockImplementation(async (position) => ({ position, inchange: true }))
    await monter()
    chercher()
    await mesurer(15)
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalled())
    expect(await screen.findByText('Enregistrée le 01/12/2026')).toBeInTheDocument()
  })

  it('[TC-456-11] un texte illisible n’est signalé qu’en quittant le champ, relié au champ', async () => {
    await monter()
    const champ = screen.getByLabelText(COLLER)
    fireEvent.change(champ, { target: { value: '12' } })
    expect(alerte()).toBeNull()
    fireEvent.blur(champ)
    const erreur = alerte()
    expect(erreur).toHaveTextContent('Coordonnées illisibles')
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveAttribute('aria-describedby', erreur.id)
  })

  it('[TC-456-12] hors du Burkina Faso : à vérifier, l’enregistrement reste possible', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '-1.5197, 12.3714' } })
    expect(screen.getByText('Ce point est hors du Burkina Faso : vérifiez-le sur la carte.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeEnabled()
  })

  it('[TC-456-13] à 20 m ou moins, la recherche s’arrête seule', async () => {
    await monter()
    chercher()
    await mesurer(15)
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    expect(screen.getByText('Trouvée à environ 15 m près')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: ARRETER })).toBeNull()
  })

  it('[TC-456-14] au bout du temps de recherche, elle s’arrête sur la meilleure mesure', async () => {
    await monter({ dureeRechercheMs: 30 })
    chercher()
    await mesurer(118)
    await waitFor(() => expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7))
    expect(screen.getByText('Trouvée à environ 118 m près')).toBeInTheDocument()
  })

  it('[TC-456-15] l’épingle glissée sur la boutique : la recherche s’arrête, le point devient une saisie', async () => {
    await monter()
    chercher()
    await mesurer(118)
    fireEvent.click(screen.getByRole('button', { name: 'glisser l’épingle' }))
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    expect(screen.getByText('Point placé à la main')).toBeInTheDocument()
    expect(screen.getByTestId('carte')).toHaveAttribute('data-precision', '')
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3801, lng: -1.5302, source: 'saisie' }))
  })

  it('[TC-456-16] une position enregistrée se corrige en glissant l’épingle', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 118 }, positionLe: new Date(2026, 11, 11, 10, 0) })
    await monter()
    fireEvent.click(screen.getByRole('button', { name: 'glisser l’épingle' }))
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3801, lng: -1.5302, source: 'saisie' }))
  })

  it('[TC-456-17] la page quittée pendant la recherche : le suivi s’arrête', async () => {
    const { unmount } = await monter()
    chercher()
    unmount()
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
  })

  // ─── Relecture de la carte ────────────────────────────────────────────────

  it('[TC-456-18] (I-1) le temps écoulé sans aucune mesure : « Position introuvable »', async () => {
    await monter({ dureeRechercheMs: 30 })
    chercher()
    expect(await trouverAlerte()).toHaveTextContent('Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.')
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
  })

  it('[TC-456-19] (M-1) l’épingle glissée pendant l’envoi n’est pas perdue', async () => {
    let repondre
    enregistrer.mockImplementation(() => new Promise((ok) => { repondre = ok }))
    await monter()
    chercher()
    await mesurer(15)
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    fireEvent.click(screen.getByRole('button', { name: 'glisser l’épingle' }))
    await act(async () => { repondre({ position: { lat: 12.37143, lng: -1.519712, precisionM: 15, source: 'appareil' } }) })
    expect(screen.getByText('Point placé à la main')).toBeInTheDocument()
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.3801')
  })

  it('[TC-456-20] (M-2) saisir l’épingle arrête le suivi avant qu’elle bouge', async () => {
    await monter()
    chercher()
    await mesurer(118)
    fireEvent.click(screen.getByRole('button', { name: 'saisir l’épingle' }))
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
  })

  it('[TC-456-21] (M-5) un point collé reste si la recherche échoue', async () => {
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '12.3714, -1.5197' } })
    chercher()
    await echouer(1)
    expect(screen.getByText('Coordonnées lues : 12.3714, -1.5197')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeInTheDocument()
  })

  it('[TC-456-22] (M-6) une mesure suffisante donnée tout de suite arrête quand même le suivi', async () => {
    geolocalisation.watchPosition.mockImplementation((ok) => {
      ok({ coords: { latitude: 12.37143, longitude: -1.519712, accuracy: 15 } })
      return 7
    })
    await monter()
    chercher()
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    expect(screen.getByText('Trouvée à environ 15 m près')).toBeInTheDocument()
  })

  it('[TC-456-23] (M-7) « Arrêter » parti, le focus revient sur « Trouver la position de ce PC »', async () => {
    await monter()
    chercher()
    const arreter = screen.getByRole('button', { name: ARRETER })
    arreter.focus()
    fireEvent.click(arreter)
    await waitFor(() => expect(screen.getByRole('button', { name: TROUVER })).toHaveFocus())
  })

  it('[TC-456-24] un refus après une mesure : le message, et le point garde son bouton', async () => {
    await monter()
    chercher()
    await mesurer(80)
    await echouer(1)
    expect(alerte()).toHaveTextContent('Position refusée par le navigateur.')
    expect(screen.getByRole('button', { name: ENREGISTRER })).toBeInTheDocument()
  })

  it('[TC-456-25] « Enregistrer » pendant la recherche l’arrête et envoie la meilleure mesure', async () => {
    await monter()
    chercher()
    await mesurer(118)
    await mesurer(64, 12.3715, -1.5198)
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    expect(geolocalisation.clearWatch).toHaveBeenCalledWith(7)
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.3715, lng: -1.5198, precisionM: 64, source: 'appareil' }))
  })

  it('[TC-456-26] « Annuler » rend la carte à la position enregistrée', async () => {
    lire.mockResolvedValue({ position: { lat: 12.37143, lng: -1.519712, source: 'appareil', precisionM: 40 }, positionLe: new Date(2026, 11, 11, 10, 0) })
    await monter()
    fireEvent.click(screen.getByRole('button', { name: 'glisser l’épingle' }))
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.3801')
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.getByTestId('carte')).toHaveAttribute('data-lat', '12.37143')
    expect(screen.queryByRole('button', { name: ENREGISTRER })).toBeNull()
  })

  // ─── Mesurer avec un téléphone (spec 2026-12-13) ──────────────────────────

  const TELEPHONE = 'Mesurer avec mon téléphone'
  const LIEN_TELEPHONE = `${window.location.origin}/position/MDEyMzQ1Njc4OWFiY2RlZg`

  it('[TC-456-27] le QR code du téléphone : l’image, le lien en clair, la consigne', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    const image = await screen.findByAltText('QR code pour mesurer avec un téléphone')
    expect(image.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(screen.getByRole('link', { name: LIEN_TELEPHONE })).toHaveAttribute('href', LIEN_TELEPHONE)
    expect(screen.getByText('Scannez ce QR code avec un téléphone, dans la boutique. Valable 10 minutes.')).toBeInTheDocument()
    expect(ouvrirTelephone).toHaveBeenCalledTimes(1)
  })

  it('[TC-456-28] le point du téléphone arrive sur la carte ; le QR code se ferme, l’écoute s’arrête', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    await act(async () => { deposeParTelephone({ lat: 12.371431, lng: -1.519712, precisionM: 8, source: 'appareil' }) })
    expect(screen.getByText('Mesurée par le téléphone à 8 m près')).toBeInTheDocument()
    expect(screen.getByTestId('carte')).toHaveAttribute('data-precision', '8')
    expect(screen.queryByAltText('QR code pour mesurer avec un téléphone')).toBeNull()
    expect(arreterEcoute).toHaveBeenCalled()
    expect(fermerTelephone).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    await waitFor(() => expect(enregistrer).toHaveBeenCalledWith({ lat: 12.371431, lng: -1.519712, precisionM: 8, source: 'appareil' }))
  })

  it('[TC-456-29] fermé à la main, ou la page quittée : l’écoute s’arrête, le jeton est fermé', async () => {
    const { unmount } = await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    fireEvent.click(screen.getByRole('button', { name: 'Fermer le QR code' }))
    expect(arreterEcoute).toHaveBeenCalledTimes(1)
    expect(fermerTelephone).toHaveBeenCalledWith('MDEyMzQ1Njc4OWFiY2RlZg')
    expect(screen.queryByAltText('QR code pour mesurer avec un téléphone')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    unmount()
    expect(arreterEcoute).toHaveBeenCalledTimes(2)
    expect(fermerTelephone).toHaveBeenCalledTimes(2)
  })

  it('[TC-456-30] expiré : le QR code se ferme, l’écoute s’arrête, un message', async () => {
    ouvrirTelephone.mockResolvedValue({ jeton: 'MDEyMzQ1Njc4OWFiY2RlZg', dureeMs: 30 })
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    expect(await trouverAlerte()).toHaveTextContent('Le QR code a expiré. Recommencez.')
    expect(screen.queryByAltText('QR code pour mesurer avec un téléphone')).toBeNull()
    // L'écoute se coupe au nettoyage de l'effet, que React passe APRÈS
    // l'affichage de l'alerte : sous charge, une assertion immédiate la devance.
    await waitFor(() => expect(arreterEcoute).toHaveBeenCalled())
    expect(fermerTelephone).not.toHaveBeenCalled()
  })

  it('[TC-456-31] le jeton refusé : le message du serveur', async () => {
    ouvrirTelephone.mockRejectedValue(new Error('Seul le compte boutique mesure sa position.'))
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    expect(await trouverAlerte()).toHaveTextContent('Seul le compte boutique mesure sa position.')
  })

  it('[TC-456-32] hors ligne, le téléphone ne peut pas être appelé', async () => {
    enLigne = false
    await monter()
    expect(screen.getByRole('button', { name: TELEPHONE })).toBeDisabled()
  })

  // ─── Relecture finale (2026-12-13) ────────────────────────────────────────

  it('[TC-456-33] la durée du QR code compte depuis la réponse du serveur, pas sur l’horloge du PC (I-2)', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    await act(() => new Promise((fin) => { setTimeout(fin, 50) }))
    expect(screen.getByAltText('QR code pour mesurer avec un téléphone')).toBeInTheDocument()
    expect(alerte()).toBeNull()
  })

  it('[TC-456-34] pendant la préparation du QR code, le bouton le dit et un second clic n’ouvre rien (m-1)', async () => {
    let repondre
    ouvrirTelephone.mockReturnValue(new Promise((fin) => { repondre = fin }))
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    fireEvent.click(screen.getByRole('button', { name: 'Préparation du QR code…' }))
    expect(ouvrirTelephone).toHaveBeenCalledTimes(1)
    await act(async () => { repondre({ jeton: 'MDEyMzQ1Njc4OWFiY2RlZg', dureeMs: 600_000 }) })
    expect(await screen.findByAltText('QR code pour mesurer avec un téléphone')).toBeInTheDocument()
  })

  it('[TC-456-35] une écoute coupée : le QR code se ferme, le jeton aussi, un message (m-2)', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    // Sous charge, le QR code s'affiche avant que l'écoute soit branchée (QUA-11).
    await waitFor(() => expect(typeof ecouteCoupee).toBe('function'))
    await act(async () => { ecouteCoupee() })
    expect(alerte()).toHaveTextContent('Le PC ne reçoit plus le téléphone. Recommencez.')
    expect(screen.queryByAltText('QR code pour mesurer avec un téléphone')).toBeNull()
    expect(fermerTelephone).toHaveBeenCalledWith('MDEyMzQ1Njc4OWFiY2RlZg')
  })

  it('[TC-456-36] le focus va sur « Fermer le QR code », puis revient au bouton du téléphone (m-5)', async () => {
    await monter()
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    const fermer = await screen.findByRole('button', { name: 'Fermer le QR code' })
    expect(fermer).toHaveFocus()
    fireEvent.click(fermer)
    expect(screen.getByRole('button', { name: TELEPHONE })).toHaveFocus()
  })

  it('[TC-456-37] la zone d’annonce existe avant le point : celui du téléphone y est lu (m-5)', async () => {
    await monter()
    const annonce = annoncePoint()
    expect(annonce).toHaveTextContent('')
    fireEvent.click(screen.getByRole('button', { name: TELEPHONE }))
    await screen.findByAltText('QR code pour mesurer avec un téléphone')
    await act(async () => { deposeParTelephone({ lat: 12.371431, lng: -1.519712, precisionM: 8, source: 'appareil' }) })
    expect(annonce).toHaveTextContent('Mesurée par le téléphone à 8 m près')
  })

  it('[TC-456-38] pendant l’enregistrement, le bouton dit « Enregistrement… » (m-5)', async () => {
    enregistrer.mockReturnValue(new Promise(() => {}))
    await monter()
    fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '12.3714, -1.5197' } })
    fireEvent.click(screen.getByRole('button', { name: ENREGISTRER }))
    expect(await screen.findByRole('button', { name: 'Enregistrement…' })).toBeDisabled()
  })
})

// Audit du 14 décembre, UI-09 (I-2 de l'interface).
describe('TC-456 — les messages et le focus', () => {
  it('[TC-456-40] enregistrée : le message dans une zone déjà là, le focus sur « Trouver »', async () => {
    await monter()
    expect(screen.getAllByRole('alert').every((a) => a.textContent === '')).toBe(true)
    chercher()
    await mesurer(64)
    fireEvent.click(screen.getByRole('button', { name: ARRETER }))
    const enregistrerBouton = screen.getByRole('button', { name: ENREGISTRER })
    enregistrerBouton.focus()
    fireEvent.click(enregistrerBouton)
    await waitFor(() => expect(screen.getAllByRole('status').some((z) => z.textContent === 'Enregistrée.')).toBe(true))
    expect(screen.getByRole('button', { name: TROUVER })).toHaveFocus()
  })

  it('[TC-456-41] « Trouver » garde le focus pendant la recherche, et un second clic ne relance rien', async () => {
    await monter()
    const trouver = screen.getByRole('button', { name: TROUVER })
    trouver.focus()
    fireEvent.click(trouver)
    const enCours = screen.getByRole('button', { name: 'Recherche…' })
    expect(enCours).toHaveFocus()
    expect(enCours).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(enCours)
    expect(geolocalisation.watchPosition).toHaveBeenCalledTimes(1)
  })

  it('[TC-456-42] « Annuler » rend le focus à « Trouver »', async () => {
    await monter()
    chercher()
    await mesurer(64)
    fireEvent.click(screen.getByRole('button', { name: ARRETER }))
    const annuler = screen.getByRole('button', { name: 'Annuler' })
    annuler.focus()
    fireEvent.click(annuler)
    expect(screen.getByRole('button', { name: TROUVER })).toHaveFocus()
  })

  // Relecture du lot E4, mineur 2 : la réponse tarde (3G), elle tape déjà le
  // numéro flotte ; le focus ne saute pas sur « Trouver » en pleine frappe.
  it('[TC-456-43] partie taper ailleurs pendant l’envoi : la réponse ne lui reprend pas le focus', async () => {
    let repondre
    enregistrer.mockImplementationOnce(() => new Promise((r) => { repondre = r }))
    await monter()
    const ailleurs = document.body.appendChild(document.createElement('input'))
    try {
      fireEvent.change(screen.getByLabelText(COLLER), { target: { value: '12.3714, -1.5197' } })
      const bouton = screen.getByRole('button', { name: ENREGISTRER })
      bouton.focus()
      fireEvent.click(bouton)
      ailleurs.focus()
      await act(async () => { repondre({ position: { lat: 12.3714, lng: -1.5197, source: 'saisie' }, inchange: false }) })
      await waitFor(() => expect(screen.getAllByRole('status').some((z) => z.textContent === 'Enregistrée.')).toBe(true))
      expect(ailleurs).toHaveFocus()
    } finally {
      ailleurs.remove()
    }
  })
})

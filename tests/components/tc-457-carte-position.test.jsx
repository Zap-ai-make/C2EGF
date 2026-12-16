import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

/**
 * TC-457 — La petite carte de la position de la boutique (spec
 * 2026-12-11-position-boutique-design.md, « Carte et précision en direct »).
 *
 * Leaflet est simulé : on vérifie ce que la carte lui demande — le point, le
 * cercle de la précision, l'épingle qu'on fait glisser —, pas son dessin.
 */

const L = vi.hoisted(() => {
  const marqueur = { gestionnaires: {} }
  marqueur.addTo = vi.fn(() => marqueur)
  marqueur.setLatLng = vi.fn(() => marqueur)
  marqueur.getLatLng = vi.fn(() => ({ lat: 12.3801, lng: -1.5302 }))
  marqueur.on = vi.fn((evenement, fn) => { marqueur.gestionnaires[evenement] = fn; return marqueur })
  const cercle = {}
  cercle.addTo = vi.fn(() => cercle)
  cercle.setLatLng = vi.fn(() => cercle)
  cercle.setRadius = vi.fn(() => cercle)
  cercle.remove = vi.fn()
  cercle.getBounds = vi.fn(() => 'bornes')
  const carte = { gestionnaires: {}, attributionControl: { setPrefix: vi.fn() } }
  carte.on = vi.fn((evenement, fn) => { carte.gestionnaires[evenement] = fn; return carte })
  carte.setView = vi.fn(() => carte)
  carte.fitBounds = vi.fn(() => carte)
  carte.remove = vi.fn()
  const tuiles = {}
  tuiles.addTo = vi.fn(() => tuiles)
  const zoom = {}
  zoom.addTo = vi.fn(() => zoom)
  return {
    marqueur, cercle, carte, tuiles,
    map: vi.fn(() => carte),
    tileLayer: vi.fn(() => tuiles),
    marker: vi.fn(() => marqueur),
    circle: vi.fn(() => cercle),
    icon: vi.fn(() => ({})),
    zoom,
    control: { zoom: vi.fn(() => zoom) },
  }
})
vi.mock('leaflet', () => ({ default: L }))

import CartePosition from '../../src/components/profil/CartePosition.jsx'

const ICI = { lat: 12.37143, lng: -1.519712 }

beforeEach(() => {
  vi.clearAllMocks()
  L.marqueur.gestionnaires = {}
  L.carte.gestionnaires = {}
})

describe('TC-457 — CartePosition', () => {
  it('[TC-457-01] la carte sur le point, les tuiles d’OpenStreetMap, une épingle qu’on peut faire glisser', () => {
    render(<CartePosition position={ICI} onDeplacer={() => {}} />)
    expect(screen.getByRole('region', { name: 'Carte de la position' })).toBeInTheDocument()
    expect(L.map).toHaveBeenCalledTimes(1)
    expect(L.carte.setView).toHaveBeenCalledWith([ICI.lat, ICI.lng], 17)
    expect(L.tileLayer).toHaveBeenCalledWith('https://tile.openstreetmap.org/{z}/{x}/{y}.png', expect.objectContaining({ attribution: expect.stringContaining('OpenStreetMap') }))
    expect(L.marker).toHaveBeenCalledWith([ICI.lat, ICI.lng], expect.objectContaining({ draggable: true }))
  })

  it('[TC-457-02] la précision dessine un cercle, qui suit chaque nouvelle mesure', () => {
    const { rerender } = render(<CartePosition position={ICI} precisionM={118} onDeplacer={() => {}} />)
    expect(L.circle).toHaveBeenCalledWith([ICI.lat, ICI.lng], expect.objectContaining({ radius: 118 }))
    expect(L.carte.fitBounds).toHaveBeenCalledWith('bornes', expect.anything())

    rerender(<CartePosition position={{ lat: 12.3715, lng: -1.5198 }} precisionM={64} onDeplacer={() => {}} />)
    expect(L.cercle.setRadius).toHaveBeenLastCalledWith(64)
    expect(L.cercle.setLatLng).toHaveBeenLastCalledWith([12.3715, -1.5198])
    expect(L.marqueur.setLatLng).toHaveBeenLastCalledWith([12.3715, -1.5198])
    expect(L.map).toHaveBeenCalledTimes(1)
  })

  it('[TC-457-03] l’épingle lâchée donne son nouveau point', () => {
    const onDeplacer = vi.fn()
    render(<CartePosition position={ICI} onDeplacer={onDeplacer} />)
    L.marqueur.gestionnaires.dragend()
    expect(onDeplacer).toHaveBeenCalledWith(12.3801, -1.5302)
  })

  it('[TC-457-04] sans précision, pas de cercle ; fermée, la carte est détruite', () => {
    const { rerender, unmount } = render(<CartePosition position={ICI} precisionM={118} onDeplacer={() => {}} />)
    rerender(<CartePosition position={ICI} onDeplacer={() => {}} />)
    expect(L.cercle.remove).toHaveBeenCalled()
    unmount()
    expect(L.carte.remove).toHaveBeenCalled()
  })

  // ─── Relecture de la carte ────────────────────────────────────────────────

  it('[TC-457-05] (M-2) saisir l’épingle prévient tout de suite : le suivi s’arrête avant qu’elle bouge', () => {
    const onDebutDeplacement = vi.fn()
    render(<CartePosition position={ICI} onDeplacer={() => {}} onDebutDeplacement={onDebutDeplacement} />)
    L.marqueur.gestionnaires.dragstart()
    expect(onDebutDeplacement).toHaveBeenCalled()
  })

  it('[TC-457-06] (M-3) un clic sur la carte y place l’épingle ; l’épingle et le zoom ont des noms français', () => {
    const onDeplacer = vi.fn()
    render(<CartePosition position={ICI} onDeplacer={onDeplacer} />)
    L.carte.gestionnaires.click({ latlng: { lat: 12.39, lng: -1.51 } })
    expect(L.marqueur.setLatLng).toHaveBeenCalledWith([12.39, -1.51])
    expect(onDeplacer).toHaveBeenCalledWith(12.39, -1.51)
    expect(L.marker).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ alt: 'Épingle de la boutique' }))
    expect(L.map).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ zoomControl: false }))
    expect(L.control.zoom).toHaveBeenCalledWith(expect.objectContaining({ zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }))
  })

  it('[TC-457-07] (M-4) les liens de la carte s’ouvrent dans un nouvel onglet : le point en cours reste', () => {
    render(<CartePosition position={ICI} onDeplacer={() => {}} />)
    expect(L.tileLayer).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ attribution: expect.stringContaining('target="_blank"') }))
    expect(L.carte.attributionControl.setPrefix).toHaveBeenCalledWith(expect.stringContaining('target="_blank"'))
  })

  it('[TC-457-08] sans animation : Leaflet 1.9 lève si on ferme la carte en plein zoom animé', () => {
    const { rerender } = render(<CartePosition position={ICI} precisionM={118} onDeplacer={() => {}} />)
    expect(L.carte.fitBounds).toHaveBeenLastCalledWith('bornes', expect.objectContaining({ animate: false }))
    rerender(<CartePosition position={{ lat: 12.4, lng: -1.5 }} onDeplacer={() => {}} />)
    expect(L.carte.setView).toHaveBeenLastCalledWith([12.4, -1.5], undefined, { animate: false })
  })

  // Audit du 14 décembre, UI-09 (M-7).
  it('[TC-457-09] l’épingle n’est pas un faux bouton au clavier : hors de l’ordre de tabulation', () => {
    render(<CartePosition position={ICI} onDeplacer={() => {}} />)
    expect(L.marker).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ keyboard: false }))
  })
})

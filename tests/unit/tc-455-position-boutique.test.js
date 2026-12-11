import { describe, it, expect } from 'vitest'
import { coordonneesCollees, lienCarte, SEUIL_PRECISION_M } from '../../src/utils/positionBoutique.js'

/**
 * TC-455 — Lire une position collée : des coordonnées, ou un lien Google Maps
 * (spec docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * ⚠ LE LIEN D'UN LIEU porte deux positions : `@…` le centre de la vue, et
 *   `!3d…!4d…` le point du lieu. C'est le point qu'il faut.
 */

describe('TC-455 — coordonneesCollees', () => {
  it('[TC-455-01] des coordonnées nues, avec virgule, point-virgule ou espace', () => {
    expect(coordonneesCollees('12.3714, -1.5197')).toEqual({ lat: 12.3714, lng: -1.5197 })
    expect(coordonneesCollees('12.3714,-1.5197')).toEqual({ lat: 12.3714, lng: -1.5197 })
    expect(coordonneesCollees('  12.3714 -1.5197 ')).toEqual({ lat: 12.3714, lng: -1.5197 })
    expect(coordonneesCollees('12.3714; -1.5197')).toEqual({ lat: 12.3714, lng: -1.5197 })
  })

  it('[TC-455-02] un lien Google Maps : vue (@), recherche (q=, query=, encodée)', () => {
    expect(coordonneesCollees('https://www.google.com/maps/@12.3714302,-1.5197123,17z')).toEqual({ lat: 12.3714302, lng: -1.5197123 })
    expect(coordonneesCollees('https://maps.google.com/?q=12.37,-1.52')).toEqual({ lat: 12.37, lng: -1.52 })
    expect(coordonneesCollees('https://www.google.com/maps/search/?api=1&query=12.37%2C-1.52')).toEqual({ lat: 12.37, lng: -1.52 })
  })

  it('[TC-455-03] le lien d’un lieu : le point du lieu (!3d!4d), pas le centre de la vue (@)', () => {
    const lieu = 'https://www.google.com/maps/place/Boutique/@12.3700000,-1.5100000,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d12.3714302!4d-1.5197123'
    expect(coordonneesCollees(lieu)).toEqual({ lat: 12.3714302, lng: -1.5197123 })
  })

  it('[TC-455-04] un lien court ne porte pas la position', () => {
    expect(coordonneesCollees('https://maps.app.goo.gl/AbCdEf123')).toEqual({ erreur: 'lien_court' })
    expect(coordonneesCollees('https://goo.gl/maps/xyz')).toEqual({ erreur: 'lien_court' })
  })

  it('[TC-455-05] illisible : du texte, rien, ou hors bornes', () => {
    for (const texte of ['bonjour', '', '   ', '95, 10', '12.3, -190', 'https://www.google.com/maps']) {
      expect(coordonneesCollees(texte)).toEqual({ erreur: 'illisible' })
    }
  })
})

describe('TC-455 — lienCarte et seuil', () => {
  it('[TC-455-06] Google Maps sur le point ; le seuil de précision à 500 m', () => {
    expect(lienCarte({ lat: 12.37143, lng: -1.519712 })).toBe('https://www.google.com/maps?q=12.37143,-1.519712')
    expect(SEUIL_PRECISION_M).toBe(500)
  })
})

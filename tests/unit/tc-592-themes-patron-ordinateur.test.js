/**
 * TC-592 — les deux thèmes de l'espace du patron sur ordinateur (spec
 * 2026-12-28-patron-ordinateur). Ils ne sont que des jetons redéfinis dans
 * `src/index.css` : ce sont eux qu'on lit ici.
 *
 *   [OR-01] ni le téléphone, ni les boutiques, ni le dealer ne les reçoivent ;
 *   [OR-02] tout texte s'y lit, au rapport AA (4,5:1) ;
 *   [OR-03] aucun jeton n'est oublié en sombre : il resterait clair sur clair ;
 *   [OR-04] un fond plein sous un texte blanc le garde lisible dans les deux.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'

const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const ORDINATEUR = '@media (width >= 64rem)'
const SOMBRE = '@media (width >= 64rem) and (prefers-color-scheme: dark)'

/** Le contenu de chaque bloc ouvert par exactement `tete`. */
function blocs(texte, tete) {
  const trouves = []
  for (let i = texte.indexOf(`${tete} {`); i !== -1; i = texte.indexOf(`${tete} {`, i + 1)) {
    const debut = texte.indexOf('{', i) + 1
    let fin = debut
    for (let n = 1; n > 0; fin += 1) n += texte[fin] === '{' ? 1 : texte[fin] === '}' ? -1 : 0
    trouves.push(texte.slice(debut, fin - 1))
  }
  return trouves
}
const couleurs = (texte) => Object.fromEntries([...texte.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map(([, nom, v]) => [nom, v]))
const regle = (media, selecteur) => couleurs(blocs(css, media).flatMap((b) => blocs(b, selecteur)).join('\n'))

const base = couleurs([...blocs(css, '@theme'), ...blocs(css, '@theme static')].join('\n'))
const clair = { ...base, ...regle(ORDINATEUR, '.espace-patron') }
const ecritesEnSombre = regle(SOMBRE, '.espace-patron')
const sombre = { ...clair, ...ecritesEnSombre }
const plein = { ...sombre, ...regle(SOMBRE, '.espace-patron .text-white') }

const luminance = (hex) => {
  const [r, v, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * v + 0.0722 * b
}
const contraste = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

const LISIBLES = {
  ink: ['canvas', 'surface', 'surface-2', 'brand-50', 'brand-100', 'gray-100'],
  'ink-muted': ['canvas', 'surface', 'surface-2', 'brand-50'],
  'brand-400': ['canvas', 'surface', 'surface-2'],
  'brand-500': ['canvas', 'surface', 'surface-2', 'brand-100'],
  success: ['surface', 'surface-2', 'success-soft'],
  warn: ['canvas', 'surface', 'surface-2', 'warn-soft'],
  danger: ['canvas', 'surface', 'surface-2', 'danger-soft'],
  inflow: ['surface', 'surface-2', 'inflow-soft'],
  outflow: ['surface', 'surface-2', 'outflow-soft'],
  siege: ['surface', 'surface-2', 'siege-soft'],
  pending: ['pending-soft'],
  'gray-600': ['surface', 'gray-100'],
  'gray-700': ['surface', 'gray-50', 'gray-100'],
  'vif-encre': ['vif'],
}

describe('TC-592 — les deux thèmes du patron sur ordinateur', () => {
  it('[OR-01] une couleur ne se redéfinit que sur ordinateur, dans l’espace du patron', () => {
    expect(Object.keys(regle(ORDINATEUR, '.espace-patron')).length).toBeGreaterThan(0)
    let reste = css
    for (const tete of ['@theme', '@theme static', ORDINATEUR, SOMBRE]) for (const bloc of blocs(css, tete)) reste = reste.replace(bloc, '')
    expect(couleurs(reste)).toEqual({})
    for (const media of [ORDINATEUR, SOMBRE]) {
      for (const bloc of blocs(css, media)) {
        for (const [, selecteurs] of bloc.matchAll(/([^{}]+)\{/g)) {
          for (const s of selecteurs.trim().split('\n')) expect(s.trim()).toMatch(/^(&:where\(\.espace-patron \*\)|\.espace-patron\b)/)
        }
      }
    }
  })

  it.each([['clair', clair], ['sombre', sombre]])('[OR-02] tout texte se lit en thème %s', (_nom, jetons) => {
    const illisibles = Object.entries(LISIBLES).flatMap(([texte, fonds]) => fonds
      .map((fond) => [texte, fond, contraste(jetons[texte], jetons[fond])])
      .filter(([, , c]) => !(c >= 4.5))
      .map(([t, f, c]) => `${t} sur ${f} : ${c?.toFixed(2)}`))
    expect(illisibles).toEqual([])
  })

  it('[OR-03] chaque couleur a sa valeur en thème sombre', () => {
    // Le jaune du bouton principal et son encre sont les mêmes dans les deux. Les
    // demandes d'agent et les transferts n'existent qu'à la caisse.
    const memes = /^(vif|agent|transfert)/
    expect(Object.keys(base).filter((nom) => !memes.test(nom) && !ecritesEnSombre[nom])).toEqual([])
    expect(luminance(sombre.canvas)).toBeLessThan(0.02)
  })

  it('[OR-04] le texte blanc se lit sur chaque fond plein', () => {
    for (const jetons of [clair, plein]) {
      for (const fond of ['tete', 'brand-400', 'brand-500', 'success', 'danger', 'warn', 'outflow', 'outflow-deep']) {
        expect(contraste('#ffffff', jetons[fond]), fond).toBeGreaterThanOrEqual(4.5)
      }
      // Dans un bandeau plein, une étiquette posée sur `surface` garde son rouge.
      expect(contraste(jetons.danger, jetons.surface)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('[OR-05] l’écriture est livrée avec l’app, sans service extérieur', () => {
    const adresses = new Set([...css.matchAll(/@font-face\s*\{[^}]*url\(["']?([^"')]+)/g)].map(([, u]) => u))
    expect(adresses.size).toBe(2)
    for (const u of adresses) expect(existsSync(`src/${u.replace('./', '')}`), u).toBe(true)
  })

  it('[OR-06] l’espace des milliers est élargie dans les deux graisses : « 116 937 908 » se lit par trois', () => {
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, corps]) => corps)
    for (const graisse of ['400', '600']) {
      const siennes = faces.filter((f) => f.includes(`font-weight: ${graisse}`))
      expect(siennes.filter((f) => /unicode-range: U\+202F;/.test(f) && /size-adjust: 280%/.test(f)), graisse).toHaveLength(1)
      // L'autre l'exclut : sans cela, c'est elle que le navigateur choisit.
      expect(siennes.filter((f) => /unicode-range: U\+0-202E, U\+2030-FFFF;/.test(f)), graisse).toHaveLength(1)
    }
  })
})

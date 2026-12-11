/**
 * position.js — la position de la boutique, que l'app Oxygen lit pour trouver
 * les boutiques les plus proches de l'agent.
 *
 * Spec : docs/superpowers/specs/2026-12-11-position-boutique-design.md.
 *
 * La boutique l'enregistre elle-même depuis son Profil (`updateStorePosition`) :
 * la position de son PC, ou un lien Google Maps ou des coordonnées collés.
 * Oxygen n'en reçoit que `{ lat, lng }` ; la distance se calcule sur le
 * téléphone de l'agent, dont la position ne nous parvient jamais.
 */

export const SOURCES_POSITION = Object.freeze(['appareil', 'saisie'])

const CLES = Object.freeze(['lat', 'lng', 'precisionM', 'source'])

/** Degrés décimaux arrondis à 6 décimales : une dizaine de centimètres. */
const arrondi = (valeur) => Math.round(valeur * 1e6) / 1e6

const nombreEntre = (valeur, min, max) => typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= min && valeur <= max

/**
 * La position telle qu'elle s'enregistre, ou le refus.
 *
 * ⚠ `precisionM` ABSENT, JAMAIS `null` : une position collée n'en a pas.
 *
 * @returns {{ ok: true, position: { lat: number, lng: number, precisionM?: number, source: string } } | { ok: false, message: string }}
 */
export function positionSaisie(brute) {
  const refus = { ok: false, message: 'Position invalide.' }
  if (!brute || typeof brute !== 'object' || Array.isArray(brute)) return refus
  if (Object.keys(brute).some((cle) => !CLES.includes(cle))) return refus
  const { lat, lng, precisionM, source } = brute
  if (!nombreEntre(lat, -90, 90) || !nombreEntre(lng, -180, 180)) return refus
  // (0, 0), au large du Gabon : la position de personne, le signe d'une lecture ratée.
  if (lat === 0 && lng === 0) return refus
  if (precisionM !== undefined && !(nombreEntre(precisionM, 0, Number.MAX_SAFE_INTEGER) && precisionM > 0)) return refus
  if (!SOURCES_POSITION.includes(source)) return refus
  return {
    ok: true,
    position: {
      lat: arrondi(lat),
      lng: arrondi(lng),
      ...(precisionM !== undefined ? { precisionM: Math.max(1, Math.round(precisionM)) } : {}),
      source,
    },
  }
}

/** La position enregistrée sur la fiche de la boutique, ou `null`. */
export function positionDe(fiche) {
  const lue = positionSaisie(fiche?.position)
  return lue.ok ? lue.position : null
}

/** Deux positions identiques, champ par champ : l'ordre des clés d'une fiche lue n'est pas garanti. */
export const memePosition = (a, b) => (a === null || b === null
  ? a === b
  : CLES.every((cle) => a[cle] === b[cle]))

/** Ce qu'Oxygen reçoit (contrat demande-operation §8) : `{ lat, lng }`, ou `null`. */
export function positionPourOxygen(fiche) {
  const position = positionDe(fiche)
  return position ? { lat: position.lat, lng: position.lng } : null
}

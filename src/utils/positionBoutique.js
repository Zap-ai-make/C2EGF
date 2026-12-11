/**
 * La position de la boutique, côté écran : lire ce qu'on colle, montrer le
 * point sur une carte (spec docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * Le serveur valide et arrondit (`functions/src/boutiques/position.js`) ; ici,
 * seulement de quoi aider la boutique avant d'enregistrer.
 */

/** Au-delà, la position du PC est trop vague : mieux vaut coller un lien pris sur place. */
export const SEUIL_PRECISION_M = 500

const NOMBRE = String.raw`-?\d+(?:\.\d+)?`

/**
 * Les formes reconnues, de la plus sûre à la moins sûre.
 * ⚠ `!3d…!4d…` AVANT `@…` : le lien d'un lieu porte les deux, et `@` n'est que
 *   le centre de la vue au moment du partage.
 */
const FORMES = [
  new RegExp(String.raw`!3d(${NOMBRE})!4d(${NOMBRE})`),
  new RegExp(String.raw`@(${NOMBRE}),(${NOMBRE})`),
  new RegExp(String.raw`[?&](?:q|query|ll)=(${NOMBRE}),\s*(${NOMBRE})`),
  new RegExp(String.raw`^\s*(${NOMBRE})\s*[,; ]\s*(${NOMBRE})\s*$`),
]

const LIEN_COURT = /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i

const decode = (texte) => {
  try {
    return decodeURIComponent(texte)
  } catch {
    return texte
  }
}

/**
 * Des coordonnées ou un lien Google Maps, collés.
 *
 * @returns {{ lat: number, lng: number } | { erreur: 'lien_court' | 'illisible' }}
 */
export function coordonneesCollees(texte) {
  const brut = decode(String(texte ?? '').trim())
  if (LIEN_COURT.test(brut)) return { erreur: 'lien_court' }
  for (const forme of FORMES) {
    const trouve = brut.match(forme)
    if (!trouve) continue
    const lat = Number(trouve[1])
    const lng = Number(trouve[2])
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return { erreur: 'illisible' }
    return { lat, lng }
  }
  return { erreur: 'illisible' }
}

/** Google Maps ouvert sur le point, pour vérifier avant d'enregistrer. */
export const lienCarte = ({ lat, lng }) => `https://www.google.com/maps?q=${lat},${lng}`

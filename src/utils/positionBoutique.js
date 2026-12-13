/**
 * La position de la boutique, côté écran : lire ce qu'on colle, montrer le
 * point sur une carte (spec docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * Le serveur valide et arrondit (`functions/src/boutiques/position.js`) ; ici,
 * seulement de quoi aider la boutique avant d'enregistrer.
 */

/** Au-delà, la position du PC est trop vague : mieux vaut coller un lien pris sur place. */
export const SEUIL_PRECISION_M = 500

/** La recherche en direct s'arrête seule à cette précision, ou au bout de ce temps. */
export const PRECISION_SUFFISANTE_M = 20
export const DUREE_RECHERCHE_MS = 60_000

const NOMBRE = String.raw`-?\d+(?:\.\d+)?`

/**
 * Les formes reconnues, de la plus sûre à la moins sûre.
 * ⚠ `!3d…!4d…` AVANT `@…` : le lien d'un lieu porte les deux, et `@` n'est que
 *   le centre de la vue au moment du partage. De même `q=` (le point
 *   cherché) avant `ll=` (le centre de la vue).
 */
const FORMES = [
  new RegExp(String.raw`!3d(${NOMBRE})!4d(${NOMBRE})`),
  new RegExp(String.raw`@(${NOMBRE}),(${NOMBRE})`),
  new RegExp(String.raw`[?&](?:q|query)=(${NOMBRE}),\s*(${NOMBRE})`),
  new RegExp(String.raw`[?&]ll=(${NOMBRE}),\s*(${NOMBRE})`),
  new RegExp(String.raw`^\s*(${NOMBRE})\s*[,; ]\s*(${NOMBRE})\s*$`),
]

/** « 12,3714 -1,5197 » : la virgule décimale, les deux nombres séparés par un espace ou un point-virgule. */
const A_LA_FRANCAISE = /^\s*(-?\d+),(\d+)\s*[; ]\s*(-?\d+),(\d+)\s*$/

const LIEN_COURT = /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i

/** Un itinéraire n'a pas de point : son `@` est le centre de la vue, entre deux lieux. */
const ITINERAIRE = /\/maps\/dir\//i

/** Le Burkina Faso, large : au-delà, sans doute une erreur (latitude et longitude inversées). */
const BURKINA = Object.freeze({ latMin: 9, latMax: 15.5, lngMin: -5.6, lngMax: 2.5 })

export const horsBurkina = ({ lat, lng }) =>
  lat < BURKINA.latMin || lat > BURKINA.latMax || lng < BURKINA.lngMin || lng > BURKINA.lngMax

/** Des nombres lus, ou `illisible` : hors bornes, ou (0, 0), qui n'est la position de personne. */
const enPosition = (lat, lng) => {
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return { erreur: 'illisible' }
  return { lat, lng }
}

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
  if (ITINERAIRE.test(brut)) return { erreur: 'illisible' }
  const francaise = brut.match(A_LA_FRANCAISE)
  if (francaise) return enPosition(Number(`${francaise[1]}.${francaise[2]}`), Number(`${francaise[3]}.${francaise[4]}`))
  for (const forme of FORMES) {
    const trouve = brut.match(forme)
    if (trouve) return enPosition(Number(trouve[1]), Number(trouve[2]))
  }
  return { erreur: 'illisible' }
}

/** Google Maps ouvert sur le point, pour vérifier avant d'enregistrer. */
export const lienCarte = ({ lat, lng }) => `https://www.google.com/maps?q=${lat},${lng}`

const MINUTE = 60_000
const HEURE = 60 * MINUTE
const JOUR = 24 * HEURE

/**
 * Une durée de statistique, en mots : « 42 min », « 1 h 05 », « 3 j 4 h ».
 *
 * Ce n'est pas le compteur des non terminées (`formaterAttente`, « 00:42:13 ») :
 * ici on lit une moyenne, pas une attente qui tourne. Les secondes n'y disent
 * rien, et « 76:12:04 » se déchiffre au lieu de se lire.
 */
export function dureeLisible(ms) {
  const duree = Math.max(0, Number(ms) || 0)
  if (duree < MINUTE) return "moins d'1 min"
  if (duree < HEURE) return `${Math.floor(duree / MINUTE)} min`
  if (duree < JOUR) {
    const heures = Math.floor(duree / HEURE)
    const minutes = Math.floor((duree % HEURE) / MINUTE)
    return minutes ? `${heures} h ${String(minutes).padStart(2, '0')}` : `${heures} h`
  }
  const jours = Math.floor(duree / JOUR)
  const heures = Math.floor((duree % JOUR) / HEURE)
  return heures ? `${jours} j ${heures} h` : `${jours} j`
}

export default dureeLisible

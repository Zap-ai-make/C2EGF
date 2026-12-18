const MINUTE = 60_000
const HEURE = 60 * MINUTE
const JOUR = 24 * HEURE

/**
 * Une durée de statistique, en mots : « 42 min », « 1 h 05 », « 3 j 4 h ».
 *
 * Ce n'est pas le compteur des non terminées (`formaterAttente`, « 00:42:13 ») :
 * ici on lit une moyenne, pas une attente qui tourne. Les secondes n'y disent
 * rien, et « 76:12:04 » se déchiffre au lieu de se lire.
 *
 * ⚠ ARRONDIE À LA MINUTE SUPÉRIEURE, À CAUSE DES BADGES. Leurs bornes (30 min,
 *   1 h, 2 h, 4 h) sont comprises : 30 min 30 s est « Bon ». Arrondie vers le
 *   bas, elle s'écrirait « 30 min » à côté de « Bon », et le patron lirait une
 *   contradiction. Vers le haut, « 30 min » veut toujours dire « Très bon ».
 */
export function dureeLisible(ms) {
  const duree = Math.max(0, Number(ms) || 0)
  if (duree < MINUTE) return "moins d'1 min"
  const enMinutes = Math.ceil(duree / MINUTE) * MINUTE
  if (enMinutes < HEURE) return `${enMinutes / MINUTE} min`
  if (enMinutes < JOUR) {
    const heures = Math.floor(enMinutes / HEURE)
    const minutes = (enMinutes % HEURE) / MINUTE
    return minutes ? `${heures} h ${String(minutes).padStart(2, '0')}` : `${heures} h`
  }
  const jours = Math.floor(enMinutes / JOUR)
  const heures = Math.floor((enMinutes % JOUR) / HEURE)
  return heures ? `${jours} j ${heures} h` : `${jours} j`
}

export default dureeLisible

/**
 * Les badges de remboursement, tels que l'écran les nomme
 * (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md §3).
 *
 * ⚠ LE SERVEUR DÉCIDE, L'ÉCRAN NOMME. `functions/src/clients/statsClient.js`
 *   calcule le badge et rend sa clé ; ce fichier ne fait que la traduire —
 *   sauf pour le tableau réseau (`BORNES_BADGE_MS`, plus bas). TC-537 vérifie
 *   que l'ordre et les bornes ci-dessous restent ceux du serveur.
 */

export const ORDRE_BADGES = Object.freeze(['tresBon', 'bon', 'moyen', 'mauvais', 'tresMauvais'])

export const LIBELLES_BADGE = Object.freeze({
  tresBon: 'Très bon',
  bon: 'Bon',
  moyen: 'Moyen',
  mauvais: 'Mauvais',
  tresMauvais: 'Très mauvais',
})

/**
 * Les bornes HAUTES des quatre premiers badges, comprises (30 min pile est
 * « Très bon ») — une COPIE de `BORNES_MS` du serveur.
 *
 * ⚠ LA SEULE EXCEPTION À « LE SERVEUR DÉCIDE ». Le tableau réseau du patron
 *   calcule la moyenne d'une boutique dans le navigateur, à partir de ses
 *   agrégations (spec 2026-12-19-tableau-reseau) : aucun serveur ne lui rend de
 *   badge. TC-537-04 compare cette copie à l'original.
 */
export const BORNES_BADGE_MS = Object.freeze([30 * 60_000, 60 * 60_000, 2 * 3_600_000, 4 * 3_600_000])

/** Le badge d'une moyenne en millisecondes ; `null` sans moyenne. */
export function badgeDeMoyenne(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null
  const i = BORNES_BADGE_MS.findIndex((borne) => ms <= borne)
  return ORDRE_BADGES[i === -1 ? ORDRE_BADGES.length - 1 : i]
}

/** `Cash` est le mot de la base ; la caisse dit « Espèces ». */
export const LIBELLES_MODE = Object.freeze({
  Cash: 'Espèces',
  'Orange Money': 'Orange Money',
})

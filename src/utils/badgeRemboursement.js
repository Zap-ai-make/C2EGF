/**
 * Les badges de remboursement, tels que l'écran les nomme
 * (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md §3).
 *
 * ⚠ LE SERVEUR DÉCIDE, L'ÉCRAN NOMME. `functions/src/clients/statsClient.js`
 *   calcule le badge et rend sa clé ; ce fichier ne fait que la traduire. Les
 *   bornes (30 min, 1 h, 2 h, 4 h) n'existent qu'au serveur. TC-537 vérifie que
 *   l'ordre ci-dessous reste celui du serveur.
 */

export const ORDRE_BADGES = Object.freeze(['tresBon', 'bon', 'moyen', 'mauvais', 'tresMauvais'])

export const LIBELLES_BADGE = Object.freeze({
  tresBon: 'Très bon',
  bon: 'Bon',
  moyen: 'Moyen',
  mauvais: 'Mauvais',
  tresMauvais: 'Très mauvais',
})

/** `Cash` est le mot de la base ; la caisse dit « Espèces ». */
export const LIBELLES_MODE = Object.freeze({
  Cash: 'Espèces',
  'Orange Money': 'Orange Money',
})

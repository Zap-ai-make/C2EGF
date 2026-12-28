import { getStorageKey } from '../config/clientIsolation.js'
import { AUTH_ROLES } from '../constants/authMessages.js'

/**
 * La réserve du patron : sa session et ses derniers chiffres, gardés sur le
 * téléphone (spec 2026-12-28-patron-instantane §1). Son espace s'affiche ainsi
 * dès l'ouverture, avant toute réponse du réseau.
 *
 * `localStorage`, parce qu'il se lit pendant le premier rendu : une base
 * IndexedDB répondrait après un écran vide.
 *
 * ⚠ CE N'EST PAS UN CONTRÔLE D'ACCÈS. La session gardée porte un identifiant, un
 *   nom et un rôle, jamais un jeton ni une adresse. Retouchée à la main, elle
 *   dessine une coquille vide : les règles Firestore décident, comme avant.
 * ⚠ SEUL LE GÉRANT DU RÉSEAU EN A UNE. Les autres espaces attendent leur profil :
 *   une boutique désactivée ne doit pas s'ouvrir sur un poste partagé.
 * ⚠ TOUT PEUT MANQUER : navigation privée, stockage plein ou vidé. Chaque accès
 *   retombe sur `null` ; l'écran se charge alors comme à la première ouverture.
 */

// Changer de numéro quand la forme de ce qui est gardé change : une réserve
// d'une ancienne version est ignorée, et effacée à la déconnexion.
const RACINE = getStorageKey('patron_')
const PREFIXE = `${RACINE}v1_`
const SESSION = `${PREFIXE}session`

const oublis = new Set()

const MARQUE_DATE = '$date'
// `toJSON` d'une Date passe avant le remplaçant : la valeur d'origine est dans `this`.
function versTexte(cle, valeur) {
  return this[cle] instanceof Date ? { [MARQUE_DATE]: this[cle].getTime() } : valeur
}
const depuisTexte = (_cle, valeur) => (
  valeur && typeof valeur === 'object' && typeof valeur[MARQUE_DATE] === 'number' ? new Date(valeur[MARQUE_DATE]) : valeur
)

function lire(cle) {
  try {
    return JSON.parse(localStorage.getItem(cle), depuisTexte)
  } catch {
    return null
  }
}

function ecrire(cle, valeur) {
  try {
    localStorage.setItem(cle, JSON.stringify(valeur, versTexte))
  } catch { /* sans réserve, l'écran se charge comme avant */ }
}

/** La session gardée du patron, ou `null`. */
export function lireSession() {
  const session = lire(SESSION)
  if (typeof session?.uid !== 'string' || session.profil?.role !== AUTH_ROLES.SYSTEM_MANAGER) return null
  return session
}

/** Garde la session d'un gérant du réseau ; ne fait rien pour un autre rôle. */
export function garderSession(uid, profil) {
  if (profil?.role !== AUTH_ROLES.SYSTEM_MANAGER) return
  ecrire(SESSION, { uid, profil: { name: profil.name ?? null, role: profil.role, active: true } })
}

/** Les derniers chiffres gardés sous ce nom, ou `null`. */
export const lireReserve = (nom) => lire(`${PREFIXE}${nom}`)

export const garderReserve = (nom, valeur) => ecrire(`${PREFIXE}${nom}`, valeur)

/** Prévenu quand le téléphone doit tout oublier : la mémoire suit le stockage. */
export function surOubli(rappel) {
  oublis.add(rappel)
}

/** Déconnexion, compte refusé ou autre compte : plus rien du patron ne reste. */
export function oublierPatron() {
  try {
    for (const cle of Object.keys({ ...localStorage })) {
      if (cle.startsWith(RACINE)) localStorage.removeItem(cle)
    }
  } catch { /* stockage bloqué : rien n'y a été écrit */ }
  oublis.forEach((rappel) => rappel())
}

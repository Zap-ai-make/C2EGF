import { AUTH_ROLES } from '../../constants/authMessages.js'
import { lireSession } from '../../services/reservePatron.js'
import { getDefaultRouteForRole } from '../../utils/roleRouting.js'

/**
 * L'écran d'ouverture du patron, chargé avant le premier affichage (spec
 * 2026-12-28-patron-instantane §4).
 *
 * ⚠ `React.lazy` AFFICHE EN DEUX TEMPS MÊME QUAND LE FICHIER EST DÉJÀ LÀ :
 *   « Chargement… », puis la page 300 ms plus tard au mieux. D'où la réponse
 *   immédiate d'`importerBoutiques` une fois la page chargée.
 * ⚠ L'ICÔNE DU TÉLÉPHONE OUVRE « / », qui redirige : une page vide, puis
 *   l'écran. L'adresse est donc corrigée avant que le routeur la lise.
 */

/** Au-delà, l'application s'affiche sans l'attendre. */
export const ATTENTE_MAX_MS = 1_000

let page = null

export const importerBoutiques = () => (
  page ? { then: (pret) => pret(page) } : import('./PatronBoutiques.jsx').then((m) => { page = m; return m })
)

/** @returns {Promise<void>|null} `null` : personne à servir en avance, on affiche tout de suite. */
export function ecranDOuverture(importer = importerBoutiques) {
  if (!lireSession()) return null
  const accueil = getDefaultRouteForRole(AUTH_ROLES.SYSTEM_MANAGER)
  if (window.location.pathname === '/') window.history.replaceState(null, '', accueil)
  if (window.location.pathname !== accueil) return null
  return Promise.race([
    importer().then(() => {}, () => {}),
    new Promise((fin) => { setTimeout(fin, ATTENTE_MAX_MS) }),
  ])
}

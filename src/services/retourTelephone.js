/**
 * Le bouton « retour » du téléphone ferme la fenêtre ouverte (crédit, fiche
 * client…) au lieu de quitter l'écran — dans l'espace du patron seulement, tant
 * que `suivreLeRetour` y est posé.
 *
 * Le retour n'annonce rien à la page : il recule d'une étape dans l'historique.
 * Chaque fenêtre ouverte y pose donc une étape, à la même adresse ; reculer la
 * consomme et ferme la fenêtre.
 *
 * ⚠ ON ACCORDE L'HISTORIQUE AUX FENÊTRES, APRÈS COUP. L'étape courante dit
 *   combien de fenêtres elle suppose (`history.state.fenetres`) ; `accorder`
 *   compare à celles qui sont ouvertes, puis ajoute ou retire la différence.
 *   Fermer par « Fermer », en fermer deux d'un geste, en remplacer une par une
 *   autre, recharger la page fenêtre ouverte : tout passe par là, et aucun ne
 *   laisse un « retour » qui ne fait rien.
 * ⚠ L'ÉTAT DU ROUTEUR EST RECOPIÉ, jamais remplacé : react-router y range sa
 *   position, et prendrait l'étape pour un changement d'écran.
 */

/** Les fenêtres ouvertes, la plus récente en dernier. */
const ouvertes = []
let suivi = false
// Un recul demandé par `accorder` : son arrivée n'est pas un geste du patron.
let enRecul = false
let minuteur = null

const etapes = () => window.history.state?.fenetres ?? 0

function accorder() {
  minuteur = null
  if (!suivi || enRecul) return
  const ecart = ouvertes.length - etapes()
  if (ecart < 0) {
    enRecul = true
    window.history.go(ecart)
    return
  }
  for (let i = 0; i < ecart; i += 1) {
    window.history.pushState({ ...window.history.state, fenetres: etapes() + 1 }, '')
  }
}

// Après le rendu en cours : une fenêtre qui en remplace une autre se compte une fois.
function accorderBientot() {
  if (suivi && minuteur === null) minuteur = setTimeout(accorder, 0)
}

function surRetour() {
  if (enRecul) enRecul = false
  // Une par une, celle du dessus d'abord ; elle se retire elle-même en fermant.
  else ouvertes.slice(etapes()).reverse().forEach((fermer) => fermer())
  accorderBientot()
}

/**
 * Une fenêtre s'ouvre.
 * @param {() => void} fermer  ce que « Fermer » ferait
 * @returns {() => void} à appeler quand elle se ferme, quelle qu'en soit la raison
 */
export function annoncerFenetre(fermer) {
  ouvertes.push(fermer)
  accorderBientot()
  return () => {
    const place = ouvertes.lastIndexOf(fermer)
    if (place !== -1) ouvertes.splice(place, 1)
    accorderBientot()
  }
}

/** @returns {() => void} rend au retour son rôle ordinaire */
export function suivreLeRetour() {
  suivi = true
  enRecul = false
  window.addEventListener('popstate', surRetour)
  accorderBientot()
  return () => {
    suivi = false
    clearTimeout(minuteur)
    minuteur = null
    window.removeEventListener('popstate', surRetour)
  }
}

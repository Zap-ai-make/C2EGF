import { useSyncExternalStore } from 'react'

/**
 * L'espace du patron, affiché sur un ordinateur ? Le pendant, en JavaScript, de la
 * variante `ordi:` (index.css) : même largeur, même classe sur `<html>`.
 *
 * ⚠ POUR CE QUE LE CSS NE SAIT PAS FAIRE SEULEMENT. Couper un texte en deux
 *   morceaux ou écrire un mot de plus se verrait aussi au téléphone et à la caisse,
 *   qui ne doivent pas changer. Une couleur ou une taille reste sous `ordi:`.
 */
const REQUETE = '(width >= 64rem)'

// Une seule question au navigateur pour toute la page : l'écran des boutiques porte
// des centaines de montants.
let source
let ecran
const largeur = () => {
  if (window.matchMedia !== source) {
    source = window.matchMedia
    ecran = source?.call(window, REQUETE)
  }
  return ecran
}

export const surOrdinateurDuPatron = () =>
  document.documentElement.classList.contains('espace-patron') && Boolean(largeur()?.matches)

const suivre = (prevenir) => {
  const media = largeur()
  media?.addEventListener('change', prevenir)
  return () => media?.removeEventListener('change', prevenir)
}

export const useOrdinateurDuPatron = () => useSyncExternalStore(suivre, surOrdinateurDuPatron)

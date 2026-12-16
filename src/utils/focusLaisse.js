/**
 * Vrai si personne n'a porté le focus ailleurs depuis `depart`, l'élément qui
 * l'avait au début du geste : sur le bouton, ou perdu sur la page quand le
 * bouton s'est grisé. Un geste qui finit après une réponse lente ne reprend
 * pas le focus à une caissière qui tape déjà ailleurs (relecture du lot E4).
 *
 * @param {Element|null} depart
 */
export function focusLaisse(depart) {
  const actif = document.activeElement
  return !actif || actif === document.body || actif === depart
}

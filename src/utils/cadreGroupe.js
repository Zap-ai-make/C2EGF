/**
 * Le cadre d'un groupe ouvert (spec 2026-12-17, variante A), dessiné RANGÉE
 * PAR RANGÉE.
 *
 * Un `<tbody>` encadré aurait suffi au tableau des non terminées, mais
 * l'historique est fenêtré au-delà de 60 rangées : le haut d'un groupe peut
 * être hors de la fenêtre quand ses dernières lignes y sont. Chaque cellule
 * porte donc son bout de bordure — à gauche sur la première, à droite sur la
 * dernière, en bas sur la dernière ligne —, et le cadre reste juste quelle que
 * soit la partie rendue.
 */

/** Les classes d'une cellule d'une ligne encadrée. */
export function bordureCadre({ premiere = false, derniere = false, fin = false } = {}) {
  return [
    premiere && 'border-l-2 border-l-brand-500',
    derniere && 'border-r-2 border-r-brand-500',
    fin && 'border-b-2 border-b-brand-500',
  ].filter(Boolean).join(' ')
}

/**
 * La rangée sur laquelle le fenêtrage mesure la hauteur de TOUTES les autres.
 *
 * ⚠ Jamais l'espace de 12 px ni le bandeau d'un cadre : une hauteur fausse
 *   ferait réserver trop ou trop peu de vide, et le tableau sauterait au
 *   défilement. −1 quand aucune ligne ordinaire n'est rendue : on garde alors
 *   la dernière mesure.
 */
export function premiereLigneMesurable(items = []) {
  return items.findIndex((item) => Boolean(item?.seule))
}

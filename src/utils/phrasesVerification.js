/**
 * Les raisons d'un « Non vérifié », telles que la caissière les lit dans le
 * bloc Oxygen de la fiche (spec 2026-12-23 §6.7). L'agent, lui, ne les voit
 * jamais : l'app l'envoie seulement à la boutique.
 *
 * Une phrase courte par raison : la caissière lit, corrige la fiche d'après la
 * carte, et le statut se recalcule seul.
 */

const PHRASES = Object.freeze({
  aucuneLecture: () => 'L\'agent n\'a pas encore scanné sa CNIB dans Oxygen.',
  controleFaux: () => 'La lecture de la carte n\'est pas valable : il doit la scanner à nouveau.',
  pieceExpiree: () => 'Sa CNIB est expirée.',
  // Nommer l'autre fiche dit où aller pour réunir les deux : toutes les
  // boutiques lisent toutes les fiches. Rien de cette fiche ne part chez Oxygen.
  numeroSurAutreFiche: ({ autreFiche }) => {
    const nom = `${autreFiche?.nom ?? ''} ${autreFiche?.prenom ?? ''}`.trim()
    return nom ? `Ce numéro de CNIB est déjà sur la fiche de « ${nom} ».` : 'Ce numéro de CNIB est déjà sur une autre fiche.'
  },
  aucunNumeroSurFiche: () => 'La fiche n\'a pas de numéro d\'identité : saisissez celui de la carte.',
  numeroDifferent: () => 'Le numéro de la carte ne correspond pas à la fiche.',
  nomDifferent: () => 'Le nom de la carte ne correspond pas à la fiche.',
  // Manquante sur la fiche, la caissière l'ajoute ; manquante dans la lecture
  // (déposée avant la v11), seul un nouveau scan l'apporte.
  prevenirAbsent: ({ prevenirSurFiche }) => (prevenirSurFiche
    ? 'La personne à prévenir n\'a pas été lue : il doit scanner la carte à nouveau.'
    : 'La fiche n\'a pas de personne à prévenir : recopiez celle de la carte.'),
  prevenirDifferent: () => 'La personne à prévenir ne correspond pas à la fiche.',
  commercialDifferent: () => 'Le commercial donné par l\'agent n\'est sur aucune de ses SIM.',
  positionManquante: ({ codeSim }) => (codeSim
    ? `La SIM ${codeSim} n'a pas encore la position de son point de vente.`
    : 'Une SIM n\'a pas encore la position de son point de vente.'),
})

/** La phrase d'une raison ; `''` pour une raison inconnue ou absente. */
export function phraseRaison(raison, contexte = {}) {
  return Object.hasOwn(PHRASES, raison ?? '') ? PHRASES[raison](contexte) : ''
}

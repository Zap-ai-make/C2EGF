/**
 * verificationsFiches.js — le statut « Vérifié » de chaque fiche, sur
 * l'annuaire déjà en mémoire : aucune lecture.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.7.
 *
 * ⚠ UNE TABLE, CONSTRUITE UNE FOIS. La liste montre 15 000 lignes : chercher
 *   pour chacune les autres fiches qui portent son numéro reprendrait toute la
 *   base à chaque ligne. La table « numéro normalisé → fiches » se construit
 *   une fois par version de l'annuaire ; chaque statut se calcule ensuite à la
 *   demande, et se garde.
 *
 * PUR : aucun React, aucun Firebase.
 */

import { cleNumeroIdentite, statutVerification } from './verificationCompte.js'

/**
 * @param {Array<object>} fiches      les fiches (avec `id`), telles que l'annuaire les donne
 * @param {string} aujourdhui         `AAAA-MM-JJ`, en UTC
 * @returns {(ficheId: string) => ({ statut: string, raison?: string, base: string, saisie?: true, autreFiche?: { id: string, nom: string, prenom: string } } | null)}
 */
export function creerVerificationDe(fiches = [], aujourdhui) {
  const parId = new Map()
  const porteurs = new Map()
  for (const fiche of fiches) {
    if (!fiche?.id) continue
    parId.set(fiche.id, fiche)
    const cle = cleNumeroIdentite(fiche.numeroIdentite)
    if (!cle) continue
    if (!porteurs.has(cle)) porteurs.set(cle, [])
    porteurs.get(cle).push(fiche.id)
  }

  const calcules = new Map()
  return (ficheId) => {
    if (calcules.has(ficheId)) return calcules.get(ficheId)
    const fiche = parId.get(ficheId)
    if (!fiche) return null
    const cleLue = cleNumeroIdentite(fiche.oxygen?.lecture?.numero)
    const cleFiche = cleNumeroIdentite(fiche.numeroIdentite)
    const porteursLu = porteurs.get(cleLue) ?? []
    const statut = statutVerification({
      fiche,
      porteursLu,
      porteursFiche: cleFiche && cleFiche !== cleLue ? porteurs.get(cleFiche) ?? [] : null,
      aujourdhui,
    })
    // L'écran nomme la fiche qui porte déjà le numéro : c'est là qu'il faut
    // aller pour réunir les deux. Toutes les boutiques lisent toutes les fiches.
    const autre = statut.raison === 'numeroSurAutreFiche' ? parId.get(porteursLu.find((id) => id !== ficheId)) : null
    let resultat = autre
      ? { ...statut, autreFiche: { id: autre.id, nom: autre.nom ?? '', prenom: autre.prenom ?? '' } }
      : statut
    // Un « Vérifié » dont la CNIB a été tapée, pas scannée : la liste et la
    // fiche le disent (décision du 2026-12-28).
    if (statut.statut === 'verifie' && fiche.oxygen?.lecture?.source === 'saisie') resultat = { ...resultat, saisie: true }
    calcules.set(ficheId, resultat)
    return resultat
  }
}

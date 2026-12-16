/**
 * creditsReseau.js — ce que l'écran demande au serveur pour savoir si un client
 * a un crédit dans le réseau (spec 2026-12-15-credits-reseau).
 *
 * LA FICHE, PAS LE CODE. Toutes les SIM d'une personne sont sur sa fiche : la
 * demande porte l'identifiant de la fiche ET les codes de toutes ses SIM. Le
 * serveur trouve ainsi un crédit pris avec une autre SIM, ou pris « sans client
 * enregistré » avec l'un de ses codes.
 *
 * ⚠ LES CODES VIENNENT DE LA LISTE DÉJÀ SUR L'APPAREIL. Le formulaire reçoit une
 *   ligne par SIM (`lignesSim`) ; les lignes de même `id` sont les SIM de la
 *   fiche. Demander au serveur de relire la fiche coûterait une lecture par
 *   client servi.
 *
 * ⚠ LES CODES TELS QU'ÉCRITS, ROGNÉS : une non terminée recopie le code de la
 *   fiche tel quel (`preparerTransaction`), et le serveur le compare à
 *   l'identique. Un code écrit avec des espaces part AUSSI en chiffres seuls :
 *   le même code a pu être tapé sans espaces dans l'autre boutique. Au-delà
 *   de 29, les codes tels qu'écrits passent avant leurs variantes.
 *
 * PUR : aucun React, aucun Firebase.
 */

/** Le plafond du serveur : 30 disjonctions, dont une pour la fiche. */
export const MAX_CODES = 29

/** Ce que le serveur accepte ; un seul code refusé ferait refuser la demande entière. */
const CODE_VALIDE = /^[0-9 ]{1,20}$/

/** Un code tapé sans fiche ne part qu'entier : sept chiffres au moins. */
const CHIFFRES_MINIMUM = 7

const rogner = (valeur) => String(valeur ?? '').trim()

/** Les codes tels qu'écrits, puis leurs variantes en chiffres seuls ; 29 au plus, triés. */
const avecVariantes = (ecrits) => {
  const uniques = [...new Set(ecrits)].sort()
  const variantes = uniques.map((code) => code.replace(/\s/g, ''))
  return [...new Set([...uniques, ...variantes])].slice(0, MAX_CODES).sort()
}

/**
 * @param {{ client: object|null, lignes: object[] }} p
 *   `client` : la ligne de la fiche désignée, ou le client manuel `{ isManual, orange }`
 * @returns {{ cle: string, clientId?: string, codes: string[] } | null}  `null` : rien à demander
 */
export function demandeDeCredits({ client, lignes = [] }) {
  if (!client) return null

  if (client.isManual) {
    const code = rogner(client.orange)
    if (!CODE_VALIDE.test(code) || code.replace(/\s/g, '').length < CHIFFRES_MINIMUM) return null
    const codes = avecVariantes([code])
    return { cle: `|${codes.join(',')}`, codes }
  }

  const clientId = rogner(client.id)
  if (!clientId) return null

  const sims = (Array.isArray(lignes) ? lignes : []).filter((ligne) => rogner(ligne?.id) === clientId)
  const codes = avecVariantes([client, ...sims]
    .flatMap((ligne) => [ligne.codeAgent, ligne.numeroAgent, ligne.orange])
    .map(rogner)
    .filter((code) => CODE_VALIDE.test(code)))

  return { cle: `${clientId}|${codes.join(',')}`, clientId, codes }
}

/**
 * simsOxygen.js — les SIM d'une fiche, vues par la liaison Oxygen.
 *
 * Contrats : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 6, §10, et
 * demande-operation.md, version 11, §12, avec les corrections du CRM du
 * 2026-12-05 (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md,
 * « La part CRM du contrat liaison-agent v6 »).
 *
 * PUR : aucune I/O, comme `liaison.js`. Le point d'entrée et l'acceptation des
 * demandes apportent les fiches ; ce module dit quelles SIM elles portent, ce
 * qu'Oxygen en reçoit, et si deux fiches sont au même nom.
 *
 * ⚠ CE MODULE NE PEUT RIEN IMPORTER DE `src/`. Le dossier `functions/` est
 *   déployé seul.
 */

import { simsDe } from '../clients/simsFiche.js'
import { chiffres } from './liaison.js'

/**
 * Un code ou un numéro de SIM qu'Oxygen renvoie (`codes`, `code`) : tout ce
 * que `codesDeFiche` rend, et rien de plus. La longueur n'est pas garantie
 * (contrat v6) : un code de 3 chiffres saisi tel quel doit se relire, pas
 * tomber en panne (relecture finale du 2026-12-05).
 */
export const FORMAT_CODE_SIM = /^\d{1,128}$/

const enCodeSim = (valeur) => {
  const brut = chiffres(valeur)
  return FORMAT_CODE_SIM.test(brut) ? brut : ''
}

/**
 * Les SIM de la fiche telles qu'Oxygen les reçoit : `[{ code?, numero? }]`,
 * la principale en premier, en chiffres seuls.
 *
 * ⚠ UNE SIM PEUT N'AVOIR QU'UN NUMÉRO (correction A). Une SIM sans aucun des
 *   deux n'ouvre rien : elle n'est pas rendue.
 */
export function codesDeFiche(fiche) {
  return simsDe(fiche)
    .map((sim) => {
      const code = enCodeSim(sim.codeAgent)
      const numero = enCodeSim(sim.numeroAgent)
      return { ...(code ? { code } : {}), ...(numero ? { numero } : {}) }
    })
    .filter((entree) => entree.code || entree.numero)
}

/**
 * Les clés du verrou « un seul compte actif » : la fiche, puis chaque
 * identifiant de chacune de ses SIM, une fois. 21 au plus (10 SIM, code et
 * numéro) : sous la limite de 30 d'`array-contains-any`.
 */
export function clesVerrouDe(clientId, fiche) {
  const identifiants = simsDe(fiche).flatMap((sim) => [chiffres(sim.codeAgent), chiffres(sim.numeroAgent)])
  return [clientId, ...new Set(identifiants.filter(Boolean))]
}

/** La SIM dont le code agent ou le numéro agent est ce code, en chiffres seuls ; sinon `null`. */
export function simDeCode(fiche, code) {
  const cherche = chiffres(code)
  if (!cherche) return null
  return simsDe(fiche).find((sim) => chiffres(sim.codeAgent) === cherche || chiffres(sim.numeroAgent) === cherche) ?? null
}

/**
 * La SIM à laquelle une ligne d'activité est comptée.
 *
 * ⚠ UN CODE QUI N'EST À AUCUNE SIM COMPTE À LA PRINCIPALE : une ligne sans
 *   code, écrite autrement, ou d'avant la correction d'un code. Même règle que
 *   les chiffres de la caisse (`ligneDeOperation`).
 */
export function simDeLigne(fiche, codeLigne) {
  return simDeCode(fiche, codeLigne) ?? simsDe(fiche)[0] ?? null
}

/**
 * Le code d'une SIM sur le réseau : le code agent, à défaut le numéro, tel que
 * la fiche le porte. C'est ce que porte `orange`, donc le `code` d'une
 * opération saisie au formulaire.
 */
export const codeDeSim = (sim) => sim?.codeAgent || sim?.numeroAgent || ''

/** Espaces rognés et compactés, casse ignorée. Les accents restent. */
const nomCompare = (valeur) => String(valeur ?? '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('fr-FR')

/**
 * Deux fiches sont-elles au même nom ? (Décision de l'utilisateur,
 * 2026-12-05.) Nom avec nom, prénom avec prénom, à l'identique ; seules la
 * casse et les espaces en trop ne comptent pas.
 *
 * ⚠ LES ACCENTS COMPTENT : « TRAORÉ » et « TRAORE » sont deux noms. Dans le
 *   doute, l'agent demande au dealer de corriger le nom ; jamais une liaison
 *   ouverte sur la fiche d'un autre.
 */
export function memeNom(a, b) {
  return nomCompare(a?.nom) === nomCompare(b?.nom) && nomCompare(a?.prenom) === nomCompare(b?.prenom)
}

/**
 * Le refus de `relier` quand le compte tient déjà d'autres fiches (contrat v6
 * §10.2) : `autre_nom` si l'une est à un autre nom, `fiche_double` si elles
 * sont toutes au même nom, `null` s'il n'y en a aucune.
 *
 * @param {object} fiche          la fiche du code saisi
 * @param {object[]} autresFiches les fiches des AUTRES liaisons actives du compte, existantes
 */
export function refusDeNom(fiche, autresFiches) {
  if (autresFiches.some((autre) => !memeNom(fiche, autre))) return 'autre_nom'
  return autresFiches.length > 0 ? 'fiche_double' : null
}

/** Les identifiants des SIM d'une fiche, en chiffres seuls ; aucun pour une fiche absente. */
const identifiantsDe = (fiche) => new Set(
  (fiche ? codesDeFiche(fiche) : []).flatMap((entree) => [entree.code, entree.numero]).filter(Boolean),
)

/**
 * Deux fiches portent-elles une même SIM — un code ou un numéro en commun ?
 * C'est ce qui justifie de fermer la liaison de l'autre fiche dans `relier`
 * (spec 2026-12-07) : une liaison dont la fiche ne porte plus la SIM n'a plus
 * rien à céder.
 */
export function partageUneSim(ficheA, ficheB) {
  const deA = identifiantsDe(ficheA)
  return [...identifiantsDe(ficheB)].some((identifiant) => deA.has(identifiant))
}

/**
 * Les SIM parties d'une fiche (spec 2026-12-07) : retirées, ou déplacées vers
 * une autre fiche, depuis `depuisMs`. Oxygen les montre grisées, avec leurs
 * anciennes opérations.
 *
 * ⚠ UNE SIM REVENUE N'EST PAS PARTIE. Retirée puis rajoutée, elle est sur la
 *   fiche : ses lignes comptent à elle, pas à une ombre.
 *
 * @param {{avant: {codeAgent?: string, numeroAgent?: string}, heureMs: number}[]} entrees
 *   les retraits et les déplacements du journal `journalSims`
 * @param {object|null} fiche  la fiche actuelle ; `null` si elle n'existe plus
 * @param {number} depuisMs    le début des périodes du compte sur la fiche
 * @returns {{code?: string, numero?: string, partieLe: number}[]}  la plus récente d'abord
 */
export function simsPartiesDe(entrees = [], fiche = null, depuisMs = 0) {
  const actuels = identifiantsDe(fiche)
  const parSim = new Map()
  for (const { avant, heureMs } of entrees) {
    if (!Number.isFinite(heureMs) || heureMs < depuisMs) continue
    const code = enCodeSim(avant?.codeAgent)
    const numero = enCodeSim(avant?.numeroAgent)
    if (!code && !numero) continue
    if (actuels.has(code) || actuels.has(numero)) continue
    const cle = `${code}|${numero}`
    if ((parSim.get(cle)?.partieLe ?? -Infinity) >= heureMs) continue
    parSim.set(cle, { ...(code ? { code } : {}), ...(numero ? { numero } : {}), partieLe: heureMs })
  }
  return [...parSim.values()].sort((a, b) => b.partieLe - a.partieLe)
}

/** La SIM partie dont le code ou le numéro, en chiffres seuls, est `code` ; `null` sinon. */
export function simPartieDe(parties, code) {
  const enChiffres = chiffres(code)
  if (!enChiffres) return null
  return parties.find((partie) => partie.code === enChiffres || partie.numero === enChiffres) ?? null
}

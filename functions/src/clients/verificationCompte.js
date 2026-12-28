/**
 * verificationCompte.js — le statut « Vérifié / Non vérifié » d'une fiche.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 8, §11.3,
 * version 10, §13.3 (une saisie à la main échappe à controleFaux), et version
 * 11, §14.4 (la personne à prévenir et le commercial).
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.2.
 *
 * Le CRM compare la DERNIÈRE lecture de CNIB déposée par Oxygen avec la fiche
 * TELLE QU'ELLE EST au moment du calcul : une correction de la fiche peut faire
 * monter le statut, une erreur le faire descendre. Rien n'est stocké : il se
 * recalcule à chaque lecture.
 *
 * ⚠ « VÉRIFIÉ » N'EST JAMAIS APPROXIMATIF. Une plateforme de la police se
 *   branchera sur ces données (lutte contre l'arnaque, BLCC) : un « non
 *   vérifié » de trop est sans danger, un « vérifié » de trop ne l'est pas.
 *   D'où l'égalité stricte des numéros, sans repli O/0 ni lettre manquante.
 *
 * ⚠ CE MODULE A UNE JUMELLE : `src/utils/verificationCompte.js`. Les functions
 *   sont un paquet à part et ne lisent pas `src/`. Le serveur rend ce statut à
 *   Oxygen, l'écran le montre à la caisse : s'ils divergeaient, la caisse
 *   montrerait un badge que le serveur ne rend pas. TC-564 les fait tourner
 *   sur les mêmes cas.
 *
 * PUR : aucun React, aucun Firebase.
 */

import { simsDe } from './simsFiche.js'

/** Les raisons, dans l'ordre où elles s'évaluent : la première qui échoue est rendue. */
export const RAISONS_VERIFICATION = Object.freeze([
  'aucuneLecture', 'controleFaux', 'pieceExpiree', 'numeroSurAutreFiche',
  'aucunNumeroSurFiche', 'numeroDifferent', 'nomDifferent',
  'prevenirAbsent', 'prevenirDifferent', 'commercialDifferent', 'positionManquante',
])

/**
 * Une valeur portée par trois fiches ou plus est du remplissage, pas une
 * personne (même seuil que `agentFields.js`, relecture du plan 9, M-7).
 */
export const SEUIL_REMPLISSAGE_IDENTITE = 3

const BASE = 'pieceEtFiche'

const FORMAT_JOUR = /^\d{4}-\d{2}-\d{2}$/

const texte = (valeur) => String(valeur ?? '').trim()

/** Ce qu'on tape faute de mieux dans la case d'identité : pas un numéro. */
const IDENTITES_DE_REMPLISSAGE = new Set(['NEANT', 'AUCUN', 'AUCUNE', 'INCONNU', 'NONE'])

/**
 * Un numéro d'identité réduit à ses lettres et chiffres, en majuscules :
 * « b 1234-5678 » et « B12345678 » sont la même pièce. Vide pour une valeur
 * de remplissage. Copie de `cleNumeroIdentite` (`src/utils/agentFields.js`).
 */
export function cleNumeroIdentite(valeur) {
  // NFD sépare « É » en « E » et son accent ; l'accent part avec le reste de ce
  // qui n'est ni lettre ni chiffre.
  const cle = texte(valeur).normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (cle.length < 5 || /^(.)\1*$/.test(cle) || IDENTITES_DE_REMPLISSAGE.has(cle)) return ''
  return cle
}

/** Les mots d'un nom : sans accents, en majuscules, ceux d'une lettre retirés. */
export function motsDuNom(valeur) {
  return texte(valeur)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter((mot) => mot.length > 1)
}

/**
 * Le nom lu sur la bande concorde-t-il avec la fiche ?
 *
 * Tous les mots du nom (N) sont sur la fiche, et au moins un des prénoms (P),
 * nom et prénom de la fiche confondus : l'inversion ne compte pas, les mots en
 * trop sur la fiche non plus (une consigne écrite dans le nom, un prénom omis).
 * Sans prénoms lus, N seul ; sans nom lu, jamais.
 *
 * ⚠ LIGNE PLEINE : la bande coupe à 30 caractères. Le DERNIER mot lu peut être
 *   tronqué ; il compte alors s'il commence un mot de la fiche.
 */
export function nomConcorde({ nom, prenoms, lignePleine } = {}, fiche = {}) {
  const n = motsDuNom(nom)
  const p = motsDuNom(prenoms)
  if (n.length === 0) return false
  const f = new Set([...motsDuNom(fiche?.nom), ...motsDuNom(fiche?.prenom)])
  const dernier = lignePleine === true ? (p.length ? p[p.length - 1] : n[n.length - 1]) : null
  const present = (mot) => f.has(mot) || (mot === dernier && [...f].some((m) => m.startsWith(mot)))
  return n.every(present) && (p.length === 0 || p.some(present))
}

const chiffres = (valeur) => String(valeur ?? '').replace(/\D/g, '')

/** Tous les mots de `a` sont-ils dans `b` ? Jamais pour une liste vide. */
const tousDans = (a, b) => a.length > 0 && a.every((mot) => b.includes(mot))

/** Une personne à prévenir utilisable : au moins un mot et un chiffre (v11 §14.4). */
export const personneAPrevenirRemplie = (personne) => motsDuNom(personne?.nom).length > 0 && chiffres(personne?.numero) !== ''

/**
 * La personne à prévenir lue par Oxygen est-elle celle de la fiche ? Tous les
 * mots lus sont sur la fiche, dans n'importe quel ordre — un mot en trop sur la
 * fiche (« FRERE ») ne compte pas —, et les 8 derniers chiffres sont égaux.
 *
 * ⚠ FAIL CLOSED : un nom lu sans aucun mot, ou un numéro de moins de 8
 *   chiffres, ne concorde avec rien.
 */
export function prevenirConcorde(lue, personne) {
  const numeroLu = chiffres(lue?.numero).slice(-8)
  return tousDans(motsDuNom(lue?.nom), motsDuNom(personne?.nom))
    && numeroLu.length === 8 && numeroLu === chiffres(personne?.numero).slice(-8)
}

/**
 * Le commercial donné par l'agent, face à ceux des SIM actuelles : tous les
 * mots de l'un sont dans l'autre, dans un sens ou dans l'autre (la caissière
 * tape souvent un seul nom). Une SIM qui concorde suffit.
 *
 * @returns {'rien'|'concorde'|'differe'}  `rien` : vide d'un côté, rien à comparer
 */
export function comparerCommercial(donne, sims = []) {
  const lus = motsDuNom(donne)
  const portes = sims.map((sim) => motsDuNom(sim?.agentCommercial)).filter((mots) => mots.length > 0)
  if (lus.length === 0 || portes.length === 0) return 'rien'
  return portes.some((mots) => tousDans(lus, mots) || tousDans(mots, lus)) ? 'concorde' : 'differe'
}

/** Les identifiants d'une SIM, en chiffres : ceux pour lesquels une position est déclarée. */
export const identifiantsDeSim = (sim) => ({ codeAgent: chiffres(sim?.codeAgent), numeroAgent: chiffres(sim?.numeroAgent) })

/**
 * Une position compte si elle existe ET a été déclarée pour les identifiants
 * que la SIM porte encore. Une SIM dont une boutique a corrigé le code ou le
 * numéro garde son entrée — et avec elle `envoyeLe`, qui fait refuser un envoi
 * plus ancien — mais pas sa position : Oxygen la renverra sous le nouveau code.
 */
export function positionValable(entree, sim) {
  const attendus = identifiantsDeSim(sim)
  return Boolean(entree?.position)
    && entree.sim?.codeAgent === attendus.codeAgent
    && entree.sim?.numeroAgent === attendus.numeroAgent
}

/** Le jour d'un instant, en UTC — l'heure du Burkina Faso. */
export const jourUTC = (ms) => new Date(ms).toISOString().slice(0, 10)

const non = (raison) => ({ statut: 'nonVerifie', raison, base: BASE })

/**
 * Le statut d'une fiche.
 *
 * @param {object} p
 * @param {object} p.fiche              la fiche, AVEC son `id`
 * @param {string[]} p.porteursLu       les fiches qui portent le numéro lu
 * @param {string[]|null} p.porteursFiche  celles qui portent le numéro de la
 *   fiche, quand il diffère du numéro lu (le seuil de remplissage)
 * @param {string} p.aujourdhui         `AAAA-MM-JJ`, en UTC
 * @returns {{ statut: 'verifie'|'nonVerifie', raison?: string, base: 'pieceEtFiche' }}
 */
export function statutVerification({ fiche, porteursLu = [], porteursFiche = null, aujourdhui } = {}) {
  const lecture = fiche?.oxygen?.lecture
  if (!lecture || typeof lecture !== 'object') return non('aucuneLecture')
  // Une saisie à la main n'a pas de bande à contrôler (v10 §13.3). Toute autre
  // source, ou aucune, est la bande : ses contrôles comptent.
  if (lecture.source !== 'saisie' && lecture.controlesJustes !== true) return non('controleFaux')
  // ⚠ FAIL CLOSED : une date d'expiration ou du jour illisible ne laisse
  //   jamais passer une pièce — `undefined > '2030-01-01'` vaut faux.
  if (!FORMAT_JOUR.test(String(lecture.expiration)) || !FORMAT_JOUR.test(String(aujourdhui))
    || aujourdhui > lecture.expiration) return non('pieceExpiree')

  const cleLue = cleNumeroIdentite(lecture.numero)
  const lu = Array.isArray(porteursLu) ? porteursLu : []
  const autres = lu.filter((id) => id !== fiche.id)
  if (cleLue && lu.length < SEUIL_REMPLISSAGE_IDENTITE && autres.length > 0) return non('numeroSurAutreFiche')

  const cleFiche = cleNumeroIdentite(fiche.numeroIdentite)
  const porteurs = cleFiche === cleLue ? lu : (Array.isArray(porteursFiche) ? porteursFiche : [])
  // ⚠ FAIL CLOSED : le répertoire doit compter CETTE fiche pour son propre
  //   numéro. Sinon il n'est pas à jour (pas encore rempli, ou en retard d'une
  //   écriture) et rien ne dit qu'une autre fiche ne porte pas ce numéro.
  const confirmee = cleFiche !== cleLue || lu.includes(fiche.id)
  if (!cleFiche || porteurs.length >= SEUIL_REMPLISSAGE_IDENTITE || !confirmee) return non('aucunNumeroSurFiche')
  if (cleFiche !== cleLue) return non('numeroDifferent')

  if (!nomConcorde(lecture, fiche)) return non('nomDifferent')

  // La personne à prévenir et le commercial (v11 §14.4), déposés avec la
  // lecture. Une lecture d'avant la v11 n'en a pas : elle ne vérifie plus.
  const { prevenir, commercial } = fiche.oxygen.declare ?? {}
  if (!prevenir || !personneAPrevenirRemplie(fiche.personneAPrevenir)) return non('prevenirAbsent')
  if (!prevenirConcorde(prevenir, fiche.personneAPrevenir)) return non('prevenirDifferent')

  // Les SIM ACTUELLES seulement : une SIM partie ne compte plus.
  const sims = simsDe(fiche)
  if (comparerCommercial(commercial, sims) === 'differe') return non('commercialDifferent')

  const positions = fiche.oxygen.positions ?? {}
  if (sims.some((sim) => !positionValable(positions[sim.id], sim))) return non('positionManquante')

  return { statut: 'verifie', base: BASE }
}

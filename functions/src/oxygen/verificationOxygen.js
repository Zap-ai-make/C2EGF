/**
 * verificationOxygen.js — la forme de ce qu'Oxygen envoie pour « Vérifier mon
 * compte », avant toute lecture en base.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 8, §11.2
 * (`deposerLecture`) et §11.4 (`poserPositions`), complétés par la version 10,
 * §13.2 (la saisie à la main, `lecture.source`), et la version 11, §14.2 (la
 * personne à prévenir et le commercial, dans `declare`) ; contrat des demandes,
 * version 14, §15.2 (le badge d'un gérant).
 *
 * Chaque fonction rend `{ ok: true, … }` ou `{ ok: false, message }`, comme
 * `positionSaisie` : le point d'entrée transforme le refus en 400, une forme
 * fausse étant une panne de l'appelant, pas un refus métier.
 *
 * PUR : aucun Firebase.
 */

import { positionSaisie } from '../boutiques/position.js'
import { FORMAT_CODE_SIM } from './simsOxygen.js'

const CLES_LECTURE = Object.freeze(['nom', 'prenoms', 'numero', 'naissance', 'expiration', 'controlesJustes', 'lignePleine', 'luLe', 'source'])
/** D'où vient la lecture (v10 §13.2). Absente, c'est la bande : un relais d'avant la v10. */
const SOURCES = Object.freeze(['bande', 'saisie'])
const CLES_DECLARE = Object.freeze(['quartier', 'numeroPersonnel', 'whatsapp', 'prevenir', 'commercial'])
const CLES_POSITION = Object.freeze(['lat', 'lng', 'precisionM', 'accordLe'])

/** Majuscules sans accents et espaces : la ligne 3 de la bande, `<` devenus des espaces. */
const FORMAT_NOM = /^[A-Z ]{1,80}$/
const FORMAT_PRENOMS = /^[A-Z ]{0,80}$/
/** Le numéro du document lu sur la bande, protégé par son chiffre de contrôle. */
const FORMAT_NUMERO = /^[A-Z0-9]{5,20}$/
/** Des chiffres, `+` permis en tête, 8 à 15 caractères en tout. */
const FORMAT_TELEPHONE = /^(?=.{8,15}$)\+?[0-9]+$/
const QUARTIER_MAX = 60
/** La personne à prévenir (v11 §14.2), déjà mise en forme par Oxygen. */
const FORMAT_PREVENIR_NOM = /^[A-Z ]{2,80}$/
const FORMAT_PREVENIR_NUMERO = /^[0-9]{8}$/
const COMMERCIAL_MAX = 60
const POSITIONS_MAX = 10
const PRECISION_MAX = 10_000
const STATUTS = Object.freeze(['verifie', 'nonVerifie'])

const refus = (message) => ({ ok: false, message })

const estObjetSimple = (valeur) => valeur !== null && typeof valeur === 'object' && !Array.isArray(valeur)

/** Les clés de l'objet sont-elles toutes permises ? */
const clesPermises = (objet, permises) => Object.keys(objet).every((cle) => permises.includes(cle))

const estInstant = (valeur) => Number.isSafeInteger(valeur) && valeur > 0

/** `AAAA-MM-JJ`, et une date qui existe : ni 30 février, ni 13e mois. */
function estDate(valeur) {
  if (typeof valeur !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return false
  const [a, m, j] = valeur.split('-').map(Number)
  const date = new Date(Date.UTC(a, m - 1, j))
  return date.getUTCFullYear() === a && date.getUTCMonth() === m - 1 && date.getUTCDate() === j
}

const estTelephone = (valeur) => typeof valeur === 'string' && FORMAT_TELEPHONE.test(valeur)

/** Entière ou pas du tout : le nom et le numéro, rien d'autre. */
const estPrevenir = (valeur) => estObjetSimple(valeur) && clesPermises(valeur, ['nom', 'numero'])
  && typeof valeur.nom === 'string' && FORMAT_PREVENIR_NOM.test(valeur.nom)
  && typeof valeur.numero === 'string' && FORMAT_PREVENIR_NUMERO.test(valeur.numero)

/** Ni caractère de contrôle (U+0000 à U+001F, U+007F), ni chevron. */
const caractereSimple = (c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f && c !== '<' && c !== '>'

/**
 * Le commercial tel que l'agent l'a tapé, espaces déjà resserrés par Oxygen :
 * hors de cette forme, c'est refusé, jamais corrigé en silence (v11 §14.2).
 */
function estCommercial(valeur) {
  if (typeof valeur !== 'string' || / {2}|^ | $/.test(valeur)) return false
  const caracteres = [...valeur]
  return caracteres.length >= 1 && caracteres.length <= COMMERCIAL_MAX && caracteres.every(caractereSimple)
}

/**
 * La lecture de la CNIB du patron et ce qu'il déclare (§11.2). Rendues telles
 * qu'arrivées : `declare` absent vaut `{}`, `source` absente n'est pas ajoutée.
 *
 * ⚠ UNE SAISIE À LA MAIN (v10 §13.2) n'a pas de bande à contrôler : elle vient
 *   avec `controlesJustes` et `lignePleine` à faux, et sa date de naissance.
 *   Oxygen l'a déjà mise aux formes de la bande, contrôlées ici de même.
 */
export function lectureRecue(corps) {
  const { lecture, declare = {} } = corps ?? {}
  if (!estObjetSimple(lecture) || !clesPermises(lecture, CLES_LECTURE)) return refus('Lecture invalide.')
  const { nom, prenoms, numero, naissance, expiration, controlesJustes, lignePleine, luLe, source } = lecture
  if (source !== undefined && !SOURCES.includes(source)) return refus('Source invalide.')
  if (typeof nom !== 'string' || !FORMAT_NOM.test(nom)) return refus('Nom invalide.')
  if (typeof prenoms !== 'string' || !FORMAT_PRENOMS.test(prenoms)) return refus('Prénoms invalides.')
  if (typeof numero !== 'string' || !FORMAT_NUMERO.test(numero)) return refus('Numéro invalide.')
  if (naissance !== undefined && !estDate(naissance)) return refus('Date de naissance invalide.')
  if (!estDate(expiration)) return refus('Date d’expiration invalide.')
  if (typeof controlesJustes !== 'boolean' || typeof lignePleine !== 'boolean') return refus('Lecture invalide.')
  if (!estInstant(luLe)) return refus('Heure de lecture invalide.')
  if (source === 'saisie' && (controlesJustes || lignePleine)) return refus('Saisie invalide.')
  if (source === 'saisie' && naissance === undefined) return refus('Date de naissance invalide.')

  if (!estObjetSimple(declare) || !clesPermises(declare, CLES_DECLARE)) return refus('Déclaration invalide.')
  const { quartier, numeroPersonnel, whatsapp, prevenir, commercial } = declare
  if (quartier !== undefined && (typeof quartier !== 'string' || !quartier.trim() || quartier.length > QUARTIER_MAX)) {
    return refus('Quartier invalide.')
  }
  if (numeroPersonnel !== undefined && !estTelephone(numeroPersonnel)) return refus('Numéro personnel invalide.')
  if (whatsapp !== undefined && !estTelephone(whatsapp)) return refus('WhatsApp invalide.')
  if (prevenir !== undefined && !estPrevenir(prevenir)) return refus('Personne à prévenir invalide.')
  if (commercial !== undefined && !estCommercial(commercial)) return refus('Commercial invalide.')

  return { ok: true, lecture, declare }
}

/**
 * Une position de point de vente : `null`, ou ses coordonnées arrondies à six
 * décimales (les bornes et le refus de (0, 0) sont ceux des boutiques).
 */
function positionRecue(position) {
  if (position === null) return { ok: true, position: null }
  if (!estObjetSimple(position) || !clesPermises(position, CLES_POSITION)) return refus('Position invalide.')
  const { lat, lng, precisionM, accordLe } = position
  const bornee = positionSaisie({ lat, lng, source: 'appareil' })
  if (!bornee.ok) return refus('Position invalide.')
  if (precisionM !== undefined && !(Number.isInteger(precisionM) && precisionM >= 1 && precisionM <= PRECISION_MAX)) {
    return refus('Précision invalide.')
  }
  if (!estInstant(accordLe)) return refus('Accord invalide.')
  return {
    ok: true,
    position: { lat: bornee.position.lat, lng: bornee.position.lng, ...(precisionM !== undefined ? { precisionM } : {}), accordLe },
  }
}

/**
 * Les positions d'un envoi (§11.4) : 1 à 10 SIM, chacune une fois.
 *
 * ⚠ `envoyeLe` EST FIXÉ PAR OXYGEN À LA PREMIÈRE TENTATIVE : c'est lui, et non
 *   l'ordre d'arrivée, qui empêche une retentative tardive d'écraser une
 *   position plus récente.
 */
export function positionsRecues(corps) {
  const { envoyeLe, positions } = corps ?? {}
  if (!estInstant(envoyeLe)) return refus('Heure d’envoi invalide.')
  if (!Array.isArray(positions) || positions.length < 1 || positions.length > POSITIONS_MAX) return refus('Positions invalides.')

  const codes = new Set()
  const rendues = []
  for (const entree of positions) {
    if (!estObjetSimple(entree) || !clesPermises(entree, ['code', 'position']) || !('position' in entree)) {
      return refus('Positions invalides.')
    }
    if (typeof entree.code !== 'string' || !FORMAT_CODE_SIM.test(entree.code)) return refus('Code invalide.')
    if (codes.has(entree.code)) return refus('Code en double.')
    codes.add(entree.code)
    const lue = positionRecue(entree.position)
    if (!lue.ok) return lue
    rendues.push({ code: entree.code, position: lue.position })
  }
  return { ok: true, envoyeLe, positions: rendues }
}

/**
 * Le badge d'une gérante ou d'un gérant (contrat des demandes v14 §15.2) :
 * tiré du scan seul, il n'a qu'une forme.
 */
export function verificationGerantRecue(valeur) {
  if (!estObjetSimple(valeur) || !clesPermises(valeur, ['statut', 'base'])) return refus('Vérification invalide.')
  if (!STATUTS.includes(valeur.statut) || valeur.base !== 'pieceSeule') return refus('Vérification invalide.')
  return { ok: true, verification: { statut: valeur.statut, base: 'pieceSeule' } }
}

/** Deux positions de SIM identiques ? `null` vaut `null` ; rien gardé ne vaut pas `null`. */
export function memePositionSim(a, b) {
  if (a === null || b === null) return a === b
  if (!estObjetSimple(a) || !estObjetSimple(b)) return false
  return CLES_POSITION.every((cle) => a[cle] === b[cle])
}

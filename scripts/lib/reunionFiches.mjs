/**
 * reunionFiches.mjs — réunir sur une fiche les SIM d'une même personne : la
 * logique pure, sans base (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
 *
 * POURQUOI
 * ────────
 * Depuis le 5 décembre, une fiche porte toutes les SIM d'une personne. Les
 * fiches d'avant sont restées une par SIM : un agent à trois SIM apparaît
 * comme trois clients, et son patron doit relier chaque fiche à part dans
 * Oxygen. Le script `scripts/reunirFiches.mjs` les réunit ; ce module décide
 * qui va avec qui, et ce que devient chaque fiche.
 *
 * LA RÈGLE A (décision de l'utilisateur, 2026-12-16)
 * ──────────────────────────────────────────────────
 * Deux fiches sont la même personne si elles ont le même numéro d'identité, ou
 * un numéro personnel en commun. Le nom n'entre pas dans la règle : il est mal
 * orthographié trop souvent (KOANDA/KAONDA), et un numéro personnel ne se
 * répète pas d'une personne à l'autre (décision du 9 décembre).
 *
 * ⚠ UN NUMÉRO DE REMPLISSAGE NE RELIE PERSONNE. En octobre, un même numéro
 *   portait 66 fiches aux 53 noms différents : le téléphone de la boutique, un
 *   70000000. Une clé portée par 5 fiches ou plus, sous 3 noms ou plus, est
 *   écartée (le seuil de `numerosSurRepresentes`) — identités comprises.
 */

import { createHash } from 'node:crypto'
import { cleNumeroIdentite, clesNumerosPersonnels } from '../../src/utils/agentFields.js'
import { numerosPersonnelsDe } from '../../src/utils/simsFiche.js'
import { nomComplet } from './doublonsClients.mjs'

export const SEUIL_FICHES_REMPLISSAGE = 5
export const SEUIL_NOMS_REMPLISSAGE = 3

const sha1 = (texte) => createHash('sha1').update(texte).digest('hex')

/**
 * Les clés d'une fiche : `id:<pièce>` pour l'identité, `tel:<8 chiffres>` pour
 * chaque numéro personnel. Une case « A / B » en porte deux.
 *
 * @param {object} fiche
 * @returns {string[]}
 */
export function clesPersonne(fiche) {
  const cles = new Set()
  const identite = cleNumeroIdentite(fiche?.numeroIdentite)
  if (identite) cles.add(`id:${identite}`)
  for (const numero of numerosPersonnelsDe(fiche)) {
    for (const cle of clesNumerosPersonnels(numero)) cles.add(`tel:${cle}`)
  }
  return [...cles]
}

/**
 * Les clés de remplissage : portées par `SEUIL_FICHES_REMPLISSAGE` fiches ou
 * plus, sous `SEUIL_NOMS_REMPLISSAGE` noms ou plus. Les deux conditions
 * comptent : une famille partage un téléphone sous un ou deux noms.
 *
 * @param {Array<{id: string}>} fiches
 * @returns {{exclues: Set<string>, ecartees: Array<{cle: string, fiches: number, nomsDistincts: number}>}}
 */
export function clesDeRemplissage(fiches = []) {
  const parCle = new Map()
  for (const fiche of fiches) {
    for (const cle of clesPersonne(fiche)) {
      if (!parCle.has(cle)) parCle.set(cle, { fiches: 0, noms: new Set() })
      const entree = parCle.get(cle)
      entree.fiches += 1
      entree.noms.add(nomComplet(fiche))
    }
  }
  const ecartees = [...parCle.entries()]
    .filter(([, e]) => e.fiches >= SEUIL_FICHES_REMPLISSAGE && e.noms.size >= SEUIL_NOMS_REMPLISSAGE)
    .map(([cle, e]) => ({ cle, fiches: e.fiches, nomsDistincts: e.noms.size }))
    .sort((a, b) => b.fiches - a.fiches || a.cle.localeCompare(b.cle))
  return { exclues: new Set(ecartees.map((e) => e.cle)), ecartees }
}

/**
 * Les groupes de fiches d'une même personne : reliées de proche en proche par
 * une clé non écartée. A et B partagent un numéro, B et C une identité : A, B
 * et C forment un groupe.
 *
 * L'identifiant d'un groupe ne dépend que de ses fiches : le rapport et la
 * fusion, lancés à des moments différents, parlent du même groupe.
 *
 * @param {Array<{id: string}>} fiches
 * @param {{exclues?: Set<string>}} options
 * @returns {Array<{id: string, fiches: object[]}>}
 */
export function grouperPersonnes(fiches = [], { exclues = new Set() } = {}) {
  const parent = new Map()
  const racine = (id) => {
    let r = id
    while (parent.get(r) !== r) r = parent.get(r)
    // Compression du chemin : les recherches suivantes vont droit au but.
    let n = id
    while (parent.get(n) !== r) {
      const suivant = parent.get(n)
      parent.set(n, r)
      n = suivant
    }
    return r
  }
  const unir = (a, b) => {
    const ra = racine(a)
    const rb = racine(b)
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb)
  }

  const parId = new Map()
  const premierPorteur = new Map()
  for (const fiche of fiches) {
    if (!fiche?.id) continue
    parId.set(fiche.id, fiche)
    parent.set(fiche.id, fiche.id)
    for (const cle of clesPersonne(fiche)) {
      if (exclues.has(cle)) continue
      if (premierPorteur.has(cle)) unir(premierPorteur.get(cle), fiche.id)
      else premierPorteur.set(cle, fiche.id)
    }
  }

  const composantes = new Map()
  for (const id of parId.keys()) {
    const r = racine(id)
    if (!composantes.has(r)) composantes.set(r, [])
    composantes.get(r).push(parId.get(id))
  }

  return [...composantes.values()]
    .filter((membres) => membres.length >= 2)
    .map((membres) => {
      const tries = [...membres].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      return { id: `g-${sha1(tries.map((f) => f.id).join(',')).slice(0, 8)}`, fiches: tries }
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

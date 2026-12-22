/**
 * TC-562 — chaque somme que l'app demande à Firestore a son index.
 *
 * Firestore calcule `sum()` en parcourant un index : il lui faut un index qui
 * porte les champs filtrés ET le champ sommé, sinon la requête échoue
 * (`failed-precondition`). L'émulateur n'applique aucun index : la suite était
 * verte pendant que la production disait « Chiffre indisponible » (spec
 * docs/superpowers/specs/2026-12-22-boutiques-actives-et-credit-lisible-design.md §4).
 * Ce test lit `firestore.indexes.json` et y cherche, pour chaque forme
 * d'agrégation posée par l'app, un index qui la couvre.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { requetesTotaux } from '../../src/utils/totauxReseau.js'
import { requetesBoutique } from '../../src/utils/tableauReseau.js'

const { indexes } = JSON.parse(readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'))

/**
 * Un index couvre une forme quand ses champs sont, DANS CET ORDRE, les champs
 * d'égalité dans l'ordre de la requête, puis le champ d'intervalle s'il y en a
 * un, puis le champ sommé.
 *
 * ⚠ L'ORDRE DES ÉGALITÉS COMPTE. Le 2026-12-22, la production a refusé
 *   `statut == … ET type == …` et réclamé l'index (statut, type, createdAt,
 *   montant) : le fichier portait (type, statut, …). Firestore a été lu au mot.
 */
const couvre = (index, { equalites, intervalle, somme }) => {
  const champs = index.fields.map((f) => f.fieldPath)
  const attendu = [...equalites, ...(intervalle ? [intervalle] : []), somme]
  return champs.length === attendu.length && attendu.every((champ, i) => champs[i] === champ)
}
const couverte = (liste, forme) => liste.some((index) => index.collectionGroup === forme.groupe
  && index.queryScope === forme.portee
  && couvre(index, forme))
const decrire = (forme) => `${forme.portee} ${forme.groupe} [${forme.equalites.join(', ')}] ${forme.intervalle ?? '—'} Σ ${forme.somme}`

const formesDuTotal = () => requetesTotaux().map((r) => ({
  portee: 'COLLECTION_GROUP',
  groupe: r.groupe,
  // L'ordre des clauses de `agregerTotaux` : `statut`, puis `type`.
  equalites: [r.statut && 'statut', r.type && 'type'].filter(Boolean),
  intervalle: 'createdAt',
  somme: 'montant',
}))

const formesDUneBoutique = () => requetesBoutique('s1', { type: 'jour', cle: '2026-12-22' }, { banque: true }).map((r) => ({
  portee: 'COLLECTION',
  groupe: r.chemin.split('/').pop(),
  equalites: r.filtres.map(([champ]) => champ),
  intervalle: null,
  somme: r.somme,
}))

describe('TC-562 — les index des sommes', () => {
  it('[TC-562-01] le total du réseau : chaque agrégation a son index avec `montant`', () => {
    const manquantes = formesDuTotal().filter((f) => !couverte(indexes, f)).map(decrire)
    expect(manquantes).toEqual([])
  })

  it('[TC-562-02] la carte paiement et banque d’une boutique : chaque agrégation a son index avec le champ sommé', () => {
    const manquantes = formesDUneBoutique().filter((f) => !couverte(indexes, f)).map(decrire)
    expect(manquantes).toEqual([])
  })

  it('[TC-562-03] le contrôle refuse un index qui n’a pas le champ sommé', () => {
    const sansMontant = [{
      collectionGroup: 'history',
      queryScope: 'COLLECTION_GROUP',
      fields: [{ fieldPath: 'type', order: 'ASCENDING' }, { fieldPath: 'createdAt', order: 'ASCENDING' }],
    }]
    const forme = { portee: 'COLLECTION_GROUP', groupe: 'history', equalites: ['type'], intervalle: 'createdAt', somme: 'montant' }
    expect(couverte(sansMontant, forme)).toBe(false)
    expect(couverte([{ ...sansMontant[0], fields: [...sansMontant[0].fields, { fieldPath: 'montant', order: 'ASCENDING' }] }], forme)).toBe(true)
  })
})

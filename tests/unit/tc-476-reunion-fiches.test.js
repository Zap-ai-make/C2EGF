/**
 * TC-476 — Réunir sur une fiche les SIM d'une même personne : la logique pure
 * (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
 *
 * Deux fiches sont la même personne si elles ont le même numéro d'identité,
 * ou un numéro personnel en commun (règle A de l'utilisateur, 2026-12-16). Un
 * numéro de remplissage, porté par beaucoup de fiches sous beaucoup de noms,
 * ne relie personne.
 */

import { describe, expect, it } from 'vitest'
import { clesDeRemplissage, clesPersonne, grouperPersonnes } from '../../scripts/lib/reunionFiches.mjs'

const fiche = (id, champs = {}) => ({ id, nom: `NOM-${id}`, prenom: 'P', ...champs })
const idsDes = (groupes) => groupes.map((g) => g.fiches.map((f) => f.id))
const sansExclusion = { exclues: new Set() }

describe('TC-476 — les clés d’une personne et les groupes', () => {
  it('[TC-476-01] l’identité et chaque numéro personnel, normalisés', () => {
    expect(clesPersonne({ numeroIdentite: 'b 1234-5678', numeroPersonnel: '+226 70 11 22 33', autresNumerosPersonnels: ['76000001'] }))
      .toEqual(['id:B12345678', 'tel:70112233', 'tel:76000001'])
    // Le même numéro écrit deux fois ne fait qu'une clé.
    expect(clesPersonne({ numeroPersonnel: '70112233', autresNumerosPersonnels: ['70 11 22 33'] })).toEqual(['tel:70112233'])
  })

  it('[TC-476-02] une identité de remplissage ou trop courte n’est pas une clé', () => {
    expect(clesPersonne({ numeroIdentite: 'NEANT' })).toEqual([])
    expect(clesPersonne({ numeroIdentite: 'B12' })).toEqual([])
    expect(clesPersonne({})).toEqual([])
  })

  it('[TC-476-03] deux numéros dans une case : chacun relie', () => {
    const groupes = grouperPersonnes([
      fiche('a', { numeroPersonnel: '70 11 22 33 / 76 00 00 01' }),
      fiche('b', { numeroPersonnel: '76000001' }),
    ], sansExclusion)
    expect(idsDes(groupes)).toEqual([['a', 'b']])
  })

  it('[TC-476-04] de proche en proche : a et b par un numéro, b et c par l’identité', () => {
    const groupes = grouperPersonnes([
      fiche('c', { numeroIdentite: 'B12345678' }),
      fiche('a', { numeroPersonnel: '70112233' }),
      fiche('b', { numeroPersonnel: '70112233', numeroIdentite: 'b12345678' }),
      fiche('d', { numeroPersonnel: '76543210' }),
    ], sansExclusion)
    expect(idsDes(groupes)).toEqual([['a', 'b', 'c']])
  })

  it('[TC-476-05] une clé portée par 5 fiches sous 3 noms est écartée, et nommée', () => {
    const remplissage = (id, nom) => fiche(id, { nom, numeroPersonnel: '70000000' })
    const cinqFichesTroisNoms = [remplissage('1', 'A'), remplissage('2', 'B'), remplissage('3', 'C'), remplissage('4', 'A'), remplissage('5', 'A')]
    const { exclues, ecartees } = clesDeRemplissage(cinqFichesTroisNoms)
    expect(ecartees).toEqual([{ cle: 'tel:70000000', fiches: 5, nomsDistincts: 3 }])
    expect(grouperPersonnes(cinqFichesTroisNoms, { exclues })).toEqual([])

    // Cinq fiches sous deux noms : une famille, pas du remplissage.
    const famille = [remplissage('1', 'A'), remplissage('2', 'B'), remplissage('3', 'A'), remplissage('4', 'B'), remplissage('5', 'A')]
    expect(clesDeRemplissage(famille).ecartees).toEqual([])
    // Le même seuil vaut pour une identité.
    const pieces = ['1', '2', '3', '4', '5'].map((id, i) => fiche(id, { nom: ['A', 'B', 'C'][i % 3], numeroIdentite: 'PASDECNIB' }))
    expect(clesDeRemplissage(pieces).ecartees).toEqual([{ cle: 'id:PASDECNIB', fiches: 5, nomsDistincts: 3 }])
  })

  it('[TC-476-06] une fiche seule ne forme pas de groupe ; l’identifiant d’un groupe ne dépend pas de l’ordre', () => {
    expect(grouperPersonnes([fiche('a', { numeroPersonnel: '70112233' })], sansExclusion)).toEqual([])
    const fiches = [fiche('b', { numeroPersonnel: '70112233' }), fiche('a', { numeroPersonnel: '70112233' })]
    const [un] = grouperPersonnes(fiches, sansExclusion)
    const [deux] = grouperPersonnes([...fiches].reverse(), sansExclusion)
    expect(un.id).toMatch(/^g-[0-9a-f]{8}$/)
    expect(un.id).toBe(deux.id)
    expect(un.fiches.map((f) => f.id)).toEqual(['a', 'b'])
  })
})

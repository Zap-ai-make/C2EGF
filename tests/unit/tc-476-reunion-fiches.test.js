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
import {
  analyserGroupe, choisirGardee, clesDeRemplissage, clesPersonne, empreinteFiche, grouperPersonnes,
} from '../../scripts/lib/reunionFiches.mjs'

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

const sim = (id, codeAgent, champs = {}) => ({ id, codeAgent, numeroAgent: '', localite: '', agentCommercial: '', registeredStoreId: 's1', registeredStoreName: 'S1', dateAjout: '01/12/2026', ...champs })
const avecSims = (id, sims, champs = {}) => fiche(id, { sims, codeAgent: sims[0]?.codeAgent ?? '', numeroAgent: '', ...champs })
const contexte = ({ operations = {}, nonTerminees = {}, liaisons = {} } = {}) => ({
  operations: new Map(Object.entries(operations)),
  nonTerminees: new Map(Object.entries(nonTerminees)),
  liaisons: new Map(Object.entries(liaisons).map(([id, comptes]) => [id, new Set(comptes)])),
})
const groupeDe = (fiches) => grouperPersonnes(fiches, sansExclusion)[0]

describe('TC-476 — analyser un groupe', () => {
  it('[TC-476-07] la gardée : le plus d’opérations, puis la plus ancienne, puis le plus petit identifiant', () => {
    const a = fiche('a', { createdAt: { seconds: 200 } })
    const b = fiche('b', { createdAt: { seconds: 100 } })
    const c = fiche('c')
    expect(choisirGardee([a, b, c], new Map([['a', 5], ['b', 2]]))).toBe('a')
    expect(choisirGardee([a, b, c], new Map([['a', 2], ['b', 2]]))).toBe('b')
    // Sans date : après les datées ; entre elles, l'identifiant.
    expect(choisirGardee([fiche('z'), fiche('y')], new Map())).toBe('y')
    expect(choisirGardee([c, a], new Map())).toBe('a')
    // Un Timestamp de firebase-admin se lit aussi.
    expect(choisirGardee([fiche('t', { createdAt: { toMillis: () => 50_000 } }), b], new Map())).toBe('t')
  })

  it('[TC-476-08] des identités différentes : signalées en tête', () => {
    const groupe = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', numeroIdentite: 'B11111111' }),
      fiche('b', { numeroPersonnel: '70112233', numeroIdentite: 'B22222222', nom: 'AUTRE' }),
    ])
    const { signaux, blocages } = analyserGroupe(groupe, contexte())
    expect(signaux[0]).toBe('Identités différentes : sans doute deux personnes')
    expect(signaux).toContain('Noms différents')
    expect(blocages).toEqual([])
  })

  it('[TC-476-09] quatre fiches sous trois noms sur un numéro : groupées, « Noms différents » (Review Focus 1)', () => {
    const fiches = ['A', 'B', 'C', 'A'].map((nom, i) => fiche(String(i), { nom, numeroPersonnel: '70000000' }))
    const { exclues } = clesDeRemplissage(fiches)
    const [groupe] = grouperPersonnes(fiches, { exclues })
    expect(groupe.fiches).toHaveLength(4)
    expect(analyserGroupe(groupe, contexte()).signaux).toContain('Noms différents')
  })

  it('[TC-476-10] une consigne écrite dans un nom est nommée', () => {
    const groupe = groupeDe([
      fiche('a', { nom: 'SOUBEIGA', prenom: 'INOUSSA', numeroPersonnel: '70112233' }),
      fiche('b', { nom: 'SOUBEIGA', prenom: 'INOUSSA INTERDIT', numeroPersonnel: '70112233' }),
    ])
    const { signaux } = analyserGroupe(groupe, contexte())
    expect(signaux.find((s) => s.startsWith('Consigne dans le nom'))).toMatch(/^Consigne dans le nom : SOUBEIGA INOUSSA INTERDIT \(.*interdi.*\)$/)
  })

  it('[TC-476-11] plus de 10 SIM, ou une même SIM sur deux fiches : bloqué', () => {
    const six = Array.from({ length: 6 }, (_, i) => sim(`s${i}`, `40800${10 + i}`))
    const cinq = Array.from({ length: 5 }, (_, i) => sim(`t${i}`, `40900${10 + i}`))
    const trop = groupeDe([avecSims('a', six, { numeroPersonnel: '70112233' }), avecSims('b', cinq, { numeroPersonnel: '70112233' })])
    expect(analyserGroupe(trop, contexte()).blocages).toEqual(['Plus de 10 SIM (11)'])

    const double = groupeDe([
      avecSims('a', [sim('principale', '4082157')], { numeroPersonnel: '70112233' }),
      avecSims('b', [sim('principale', '408 2157')], { numeroPersonnel: '70112233' }),
    ])
    expect(analyserGroupe(double, contexte()).blocages).toEqual(['Une même SIM sur deux fiches : 4082157'])
  })

  it('[TC-476-12] des liaisons Oxygen de comptes différents bloquent ; un seul compte, non', () => {
    const groupe = groupeDe([fiche('a', { numeroPersonnel: '70112233' }), fiche('b', { numeroPersonnel: '70112233' })])
    expect(analyserGroupe(groupe, contexte({ liaisons: { a: ['cpt-1'], b: ['cpt-2'] } })).blocages).toEqual(['Liaisons Oxygen de comptes différents'])
    expect(analyserGroupe(groupe, contexte({ liaisons: { a: ['cpt-1'], b: ['cpt-1'] } })).blocages).toEqual([])
  })

  it('[TC-476-13] l’empreinte change avec une SIM, pas avec `updatedAt` ; les non terminées et le surplus de numéros sont signalés', () => {
    const avant = avecSims('a', [sim('principale', '4082157')], { numeroPersonnel: '70112233' })
    expect(empreinteFiche({ ...avant, updatedAt: { seconds: 9 } })).toBe(empreinteFiche(avant))
    expect(empreinteFiche({ ...avant, sims: [...avant.sims, sim('s2', '4082311')] })).not.toBe(empreinteFiche(avant))

    const groupe = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', autresNumerosPersonnels: ['76000001', '76000002'] }),
      fiche('b', { numeroPersonnel: '70112233', autresNumerosPersonnels: ['76000003'] }),
    ])
    const { gardeeId, signaux } = analyserGroupe(groupe, contexte({ operations: { a: 3 }, nonTerminees: { b: 2 } }))
    expect(gardeeId).toBe('a')
    expect(signaux).toContain('Plus de 3 numéros personnels : 76000003')
    expect(signaux).toContain('Non terminées sur une fiche à supprimer : 2')
  })
})

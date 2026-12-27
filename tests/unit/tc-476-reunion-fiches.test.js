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
  COLONNES_RAPPORT, analyserGroupe, choisirGardee, clesDeRemplissage, clesPersonne, ecartesCsv, empreinteDocument,
  clesChangees, empreinteFiche, empreintesParCle, groupesValides, grouperPersonnes, lireValidations, rapportCsv,
  reunirGroupe,
} from '../../scripts/lib/reunionFiches.mjs'
import { simsDe } from '../../functions/src/clients/simsFiche.js'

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

  it('[TC-476-11] plus de 14 SIM : bloqué ; une même SIM sur deux fiches : signalée, plus bloquée (règle de la SIM, 19 décembre)', () => {
    const huit = Array.from({ length: 8 }, (_, i) => sim(`s${i}`, `40800${10 + i}`))
    const sept = Array.from({ length: 7 }, (_, i) => sim(`t${i}`, `40900${10 + i}`))
    const trop = groupeDe([avecSims('a', huit, { numeroPersonnel: '70112233' }), avecSims('b', sept, { numeroPersonnel: '70112233' })])
    expect(analyserGroupe(trop, contexte()).blocages).toEqual(['Plus de 14 SIM (15)'])

    const double = groupeDe([
      avecSims('a', [sim('principale', '4082157')], { numeroPersonnel: '70112233' }),
      avecSims('b', [sim('principale', '408 2157')], { numeroPersonnel: '70112233' }),
    ])
    const { signaux, blocages } = analyserGroupe(double, contexte())
    expect(blocages).toEqual([])
    expect(signaux).toContain('Même SIM sur plusieurs fiches, réunie en une : 4082157')
  })

  it('[TC-476-12] des liaisons Oxygen de comptes différents bloquent ; un seul compte, non', () => {
    const groupe = groupeDe([fiche('a', { numeroPersonnel: '70112233' }), fiche('b', { numeroPersonnel: '70112233' })])
    expect(analyserGroupe(groupe, contexte({ liaisons: { a: ['cpt-1'], b: ['cpt-2'] } })).blocages).toEqual(['Liaisons Oxygen de comptes différents'])
    expect(analyserGroupe(groupe, contexte({ liaisons: { a: ['cpt-1'], b: ['cpt-1'] } })).blocages).toEqual([])
  })

  it('[TC-476-OX] une fiche qui porte un bloc Oxygen bloque le groupe : la réunion pourrait perdre sa lecture ou ses positions', () => {
    const groupe = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', oxygen: { lecture: { numero: 'B12345678' } } }),
      fiche('b', { numeroPersonnel: '70112233' }),
    ])
    expect(analyserGroupe(groupe, contexte()).blocages).toEqual(['Bloc Oxygen : une fiche a déjà une lecture de CNIB ou des positions'])
  })

  it('[TC-476-OX2] à l’exécution aussi : un bloc Oxygen apparu depuis le rapport fait abandonner le groupe', () => {
    const fiches = [
      fiche('a', { numeroPersonnel: '70112233' }),
      fiche('b', { numeroPersonnel: '70112233', oxygen: { positions: {} } }),
    ]
    let erreur = null
    try { reunirGroupe(fiches, 'a', { nouvelId: () => 'n1' }) } catch (e) { erreur = e }
    expect(erreur?.code).toBe('BLOC_OXYGEN')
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

describe('TC-476 — réunir un groupe, en mémoire', () => {
  const nouvelIds = () => { let n = 0; return () => `n${++n}` }
  const ancienne = (id, codeAgent, champs = {}) => fiche(id, {
    codeAgent, numeroAgent: '', orange: codeAgent, localite: '', agentCommercial: '',
    registeredStoreId: 's1', registeredStoreName: 'S1', dateAjout: '01/10/2026', numeroPersonnel: '70112233', ...champs,
  })

  it('[TC-476-14] chaque SIM garde sa boutique, sa date, sa localité, son commercial ; la principale de la gardée reste première', () => {
    const a = ancienne('a', '4082157', { createdAt: { seconds: 1 } })
    const b = ancienne('b', '4082311', { localite: 'Tanghin', agentCommercial: 'PAUL', registeredStoreId: 's2', registeredStoreName: 'S2', dateAjout: '05/11/2026' })
    const { gardee, supprimees } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    const sims = simsDe(gardee)
    expect(sims[0]).toMatchObject({ id: 'principale', codeAgent: '4082157' })
    expect(sims[1]).toMatchObject({ id: 'n1', codeAgent: '4082311', localite: 'Tanghin', agentCommercial: 'PAUL', registeredStoreId: 's2', registeredStoreName: 'S2', dateAjout: '05/11/2026' })
    expect(gardee.identifiantsAgent).toEqual(['4082157', '4082311'])
    expect(gardee).not.toHaveProperty('id')
    expect(supprimees).toEqual(['b'])
  })

  it('[TC-476-15] les déplacements, dans l’ordre des dates ; « derniere » sur celui qui vide la fiche', () => {
    const a = ancienne('a', '4082157')
    const b = fiche('b', {
      numeroPersonnel: '70112233',
      sims: [sim('principale', '4090001', { dateAjout: '03/11/2026' }), sim('s2', '4090002', { dateAjout: '01/11/2026' })],
      codeAgent: '4090001', numeroAgent: '',
    })
    const { deplacements } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(deplacements.map((d) => [d.sourceId, d.sourceSimId, d.simId, d.avant.codeAgent, d.apres.codeAgent, d.derniere])).toEqual([
      ['b', 's2', 'n1', '4090002', '4090002', false],
      ['b', 'principale', 'n2', '4090001', '4090001', true],
    ])
  })

  it('[TC-476-16] les numéros personnels réunis : trois gardés, le reste en trop ; un même numéro écrit autrement compte une fois', () => {
    const a = ancienne('a', '4082157', { autresNumerosPersonnels: ['76000001', '76000002'] })
    const b = ancienne('b', '4082311', { numeroPersonnel: '70 11 22 33', autresNumerosPersonnels: ['76000003'] })
    const { gardee, numerosEnTrop } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(gardee.numeroPersonnel).toBe('70112233')
    expect(gardee.autresNumerosPersonnels).toEqual(['76000001', '76000002'])
    expect(numerosEnTrop).toEqual(['76000003'])
  })

  it('[TC-476-17] une gardée sans code ni numéro : la première SIM réunie prend sa place (Review Focus 4)', () => {
    const vide = ancienne('a', '', { orange: '' })
    const b = ancienne('b', '4082311')
    const { gardee } = reunirGroupe([vide, b], 'a', { nouvelId: nouvelIds() })
    const sims = simsDe(gardee)
    expect(sims).toHaveLength(1)
    expect(sims[0].codeAgent).toBe('4082311')
  })

  it('[TC-476-18] un champ vide de la gardée est complété ; son nom n’est jamais remplacé', () => {
    const a = ancienne('a', '4082157', { nom: 'TRAORE', prenom: 'Moussa', numeroIdentite: '' })
    const b = ancienne('b', '4082311', { nom: 'TRAORÉ MOUSSA', prenom: 'M', numeroIdentite: 'B12345678' })
    const { gardee } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(gardee).toMatchObject({ nom: 'TRAORE', prenom: 'Moussa', numeroIdentite: 'B12345678' })
  })

  it('[TC-476-19] `anciennesFiches` : celles de la gardée, les supprimées, et les leurs', () => {
    const a = ancienne('a', '4082157', { anciennesFiches: ['x'] })
    const b = ancienne('b', '4082311', { anciennesFiches: ['y'] })
    expect(reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() }).gardee.anciennesFiches).toEqual(['x', 'b', 'y'])
  })

  it('[TC-476-20] une fiche sans aucune SIM utile : supprimée, sans déplacement', () => {
    const a = ancienne('a', '4082157')
    const c = ancienne('c', '', { orange: '' })
    const { supprimees, sansSim, deplacements } = reunirGroupe([a, c], 'a', { nouvelId: nouvelIds() })
    expect(sansSim).toEqual(['c'])
    expect(supprimees).toEqual(['c'])
    expect(deplacements).toEqual([])
  })
})

describe('TC-476 — le rapport et ses validations', () => {
  const BOM = String.fromCharCode(0xfeff)
  const analyse = (fiches, gardeeId, { signaux = [], blocages = [] } = {}) => ({
    id: 'g-0000000a', fiches, gardeeId, signaux, blocages,
    operations: new Map([[gardeeId, 4]]), nonTerminees: new Map(), liaisons: new Map([[gardeeId, new Set(['cpt-1'])]]),
  })
  const lignesDe = (csv) => csv.replace(BOM, '').trim().split('\r\n')

  it('[TC-476-21] l’en-tête exact, le BOM, la gardée d’abord, `valider` vide', () => {
    const a = fiche('a', { nom: 'TRAORE', prenom: 'Moussa', numeroPersonnel: '70112233', codeAgent: '4082157', numeroAgent: '', registeredStoreName: 'S1' })
    const b = fiche('b', { nom: 'TRAORE', prenom: 'Moussa', numeroPersonnel: '70112233', codeAgent: '4082311', numeroAgent: '', registeredStoreName: 'S2' })
    const csv = rapportCsv([analyse([b, a], 'a', { signaux: ['Noms différents'] })])
    expect(csv.startsWith(BOM)).toBe(true)
    const [entete, premiere, seconde] = lignesDe(csv)
    expect(entete).toBe(COLONNES_RAPPORT.join(';'))
    expect(COLONNES_RAPPORT).toEqual(['groupe', 'fiche', 'gardee', 'nom', 'prenom', 'identite', 'numerosPersonnels', 'sims', 'boutique', 'operations', 'nonTerminees', 'liaisons', 'signaux', 'valider'])
    expect(premiere).toBe('g-0000000a;a;oui;TRAORE;Moussa;;70112233;4082157;S1;4;0;cpt-1;Noms différents;')
    expect(seconde).toBe('g-0000000a;b;;TRAORE;Moussa;;70112233;4082311;S2;0;0;;;')
  })

  it('[TC-476-22] un nom avec « ; » et des guillemets reste intact ; une formule est désarmée', () => {
    const a = fiche('a', { nom: 'SHOP "FADA"; RELAI', prenom: '=SOMME(1)', codeAgent: '4082157', numeroAgent: '' })
    const csv = rapportCsv([analyse([a, fiche('b', { codeAgent: '4082311', numeroAgent: '' })], 'a')])
    expect(lignesDe(csv)[1]).toContain(';"SHOP ""FADA""; RELAI";\'=SOMME(1);')
  })

  it('[TC-476-23] ne sont validés que les groupes dont la ligne gardée porte « oui »', () => {
    const csv = [
      BOM + COLONNES_RAPPORT.join(';'),
      'g-1;a;oui;A;;;;;;0;0;;;OUI ',
      'g-1;b;;B;;;;;;0;0;;;',
      'g-2;c;oui;"C; D";;;;;;0;0;;;',
      'g-2;d;;D;;;;;;0;0;;;oui',
      'g-3;e;oui;E;;;;;;0;0;;"Noms différents";oui',
    ].join('\r\n')
    expect([...groupesValides(csv)]).toEqual(['g-1', 'g-3'])
  })

  it('[TC-476-24] un groupe bloqué le dit ; les clés écartées ont leur fichier', () => {
    const a = fiche('a', { codeAgent: '4082157', numeroAgent: '' })
    const csv = rapportCsv([analyse([a, fiche('b', { codeAgent: '4082157', numeroAgent: '' })], 'a', {
      signaux: ['Noms différents'], blocages: ['Une même SIM sur deux fiches : 4082157'],
    })])
    expect(lignesDe(csv)[1]).toContain(';Noms différents | BLOQUÉ : Une même SIM sur deux fiches : 4082157;')
    expect(lignesDe(ecartesCsv([{ cle: 'tel:70000000', fiches: 66, nomsDistincts: 53 }]))).toEqual(['cle;fiches;nomsDistincts', 'tel:70000000;66;53'])
  })
})

describe('TC-476 — l’empreinte d’un document, pour l’annulation', () => {
  it('[TC-476-25] l’ordre des clés et `updatedAt` n’y entrent pas ; une localité changée, si', () => {
    const gardee = { nom: 'TRAORE', sims: [{ id: 'principale', codeAgent: '4082157', localite: 'Tanghin' }], createdAt: { seconds: 5, nanoseconds: 0 } }
    const memeAutrement = { createdAt: { nanoseconds: 0, seconds: 5 }, sims: [{ localite: 'Tanghin', codeAgent: '4082157', id: 'principale' }], nom: 'TRAORE', updatedAt: { seconds: 9 } }
    expect(empreinteDocument(memeAutrement)).toBe(empreinteDocument(gardee))
    expect(empreinteDocument({ ...gardee, sims: [{ ...gardee.sims[0], localite: 'Pissy' }] })).not.toBe(empreinteDocument(gardee))
  })
})

// Relecture indépendante de la branche (16 décembre).
describe('TC-476 — après la relecture', () => {
  const nouvelIds = () => { let n = 0; return () => `n${++n}` }
  const FORMAT_REGLES = /^[0-9+\-\s()/]{8,120}$/
  const avecCode = (id, codeAgent, champs = {}) => fiche(id, {
    codeAgent, numeroAgent: '', orange: codeAgent, registeredStoreId: 's1', registeredStoreName: 'S1', dateAjout: '01/10/2026', ...champs,
  })

  it('[TC-476-26] I2 : d’une autre fiche, seuls les vrais numéros : ni « NEANT », ni le remplissage, ni « (mari) »', () => {
    const a = avecCode('a', '4082157', { numeroPersonnel: '70112233', createdAt: { seconds: 1 } })
    const b = avecCode('b', '4082311', { numeroPersonnel: 'NEANT', autresNumerosPersonnels: ['70000000', '76112233 (mari)'], createdAt: { seconds: 2 } })
    const c = avecCode('c', '4082312', { numeroPersonnel: '76000001', createdAt: { seconds: 3 } })
    const { gardee, numerosEnTrop } = reunirGroupe([a, b, c], 'a', { nouvelId: nouvelIds(), exclues: new Set(['tel:70000000']) })
    expect(gardee.numeroPersonnel).toBe('70112233')
    expect(gardee.autresNumerosPersonnels).toEqual(['76000001'])
    expect(numerosEnTrop).toEqual([])
    for (const n of [gardee.numeroPersonnel, ...gardee.autresNumerosPersonnels]) expect(n).toMatch(FORMAT_REGLES)
  })

  it('[TC-476-27] I3 : une identité de remplissage sur la gardée est complétée par une vraie, jamais par une écartée', () => {
    const a = avecCode('a', '4082157', { numeroIdentite: 'NEANT', numeroPersonnel: '70112233' })
    const b = avecCode('b', '4082311', { numeroIdentite: 'B12345678', numeroPersonnel: '70112233' })
    expect(reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() }).gardee.numeroIdentite).toBe('B12345678')
    const c = avecCode('c', '4082311', { numeroIdentite: 'PASDECNIB', numeroPersonnel: '70112233' })
    expect(reunirGroupe([a, c], 'a', { nouvelId: nouvelIds(), exclues: new Set(['id:PASDECNIB']) }).gardee.numeroIdentite).toBe('NEANT')
  })

  it('[TC-476-28] I4 : un code écrit à l’ancienne, « 70-12-34-56 », passe en chiffres seuls', () => {
    const a = avecCode('a', '4082157')
    const b = avecCode('b', '70-12-34-56')
    const { gardee } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(simsDe(gardee).map((s) => s.codeAgent)).toEqual(['4082157', '70123456'])
  })

  it('[TC-476-29] I4 : ce que la fusion refuserait est bloqué dès le rapport, en le nommant', () => {
    const groupe = groupeDe([
      avecCode('a', '4082157', { numeroPersonnel: '70112233' }),
      avecCode('b', '4082311', { numeroPersonnel: '70112233', localite: 'x'.repeat(101) }),
    ])
    expect(analyserGroupe(groupe, contexte()).blocages).toEqual(['Fusion impossible : Localité ou commercial trop long.'])
  })

  it('[TC-476-30] M6 : plus de 30 fiches bloquent (la limite d’un « in »)', () => {
    const fiches = Array.from({ length: 31 }, (_, i) => fiche(`f${String(i).padStart(2, '0')}`, { nom: 'MEME', numeroPersonnel: '70112233' }))
    expect(analyserGroupe(groupeDe(fiches), contexte()).blocages).toEqual(['Plus de 30 fiches (31)'])
  })

  it('[TC-476-31] M9 : une identité écartée ne fait pas « Identités différentes »', () => {
    const groupe = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', numeroIdentite: 'PASDECNIB' }),
      fiche('b', { numeroPersonnel: '70112233', numeroIdentite: 'B12345678' }),
    ])
    expect(analyserGroupe(groupe, { ...contexte(), exclues: new Set(['id:PASDECNIB']) }).signaux).not.toContain('Identités différentes : sans doute deux personnes')
  })

  it('[TC-476-32] M10 : une liaison active sur une fiche à supprimer est signalée', () => {
    const groupe = groupeDe([fiche('a', { numeroPersonnel: '70112233' }), fiche('b', { numeroPersonnel: '70112233' })])
    const { signaux } = analyserGroupe(groupe, contexte({ operations: { a: 3 }, liaisons: { b: ['cpt-1'] } }))
    expect(signaux).toContain('Liaison Oxygen active sur une fiche à supprimer : b')
  })

  it('[TC-476-33] M4 : la colonne « gardee » déplacée dans le tableur se voit', () => {
    const csv = [
      COLONNES_RAPPORT.join(';'),
      'g-1;a;;A;;;;;;0;0;;;',
      'g-1;b;oui;B;;;;;;0;0;;;oui',
      'g-2;c;oui;C;;;;;;0;0;;;oui',
      'g-2;d;;D;;;;;;0;0;;;',
    ].join('\r\n')
    expect(lireValidations(csv)).toEqual(new Map([
      ['g-1', { valide: true, gardees: ['b'] }],
      ['g-2', { valide: true, gardees: ['c'] }],
    ]))
  })
})

describe('TC-476 — dire ce qui a changé', () => {
  it('[TC-476-34] M3 : les champs changés, sans leurs valeurs ; `updatedAt` n’en est pas', () => {
    const avant = { nom: 'TRAORE', localite: 'Tanghin', sims: [{ id: 'principale', codeAgent: '4082157' }] }
    const apres = { ...avant, localite: 'Pissy', updatedAt: { seconds: 9 }, autresNumerosPersonnels: ['76000001'] }
    expect(clesChangees(empreintesParCle(avant), empreintesParCle(apres))).toEqual(['autresNumerosPersonnels', 'localite'])
    expect(clesChangees(empreintesParCle(avant), empreintesParCle({ ...avant }))).toEqual([])
  })
})

// Réponses de l'utilisateur (16 décembre) : la gardée reste celle qui a le
// plus d'opérations ; un groupe aux identités différentes avec une liaison
// Oxygen active se SIGNALE, en tête, sans bloquer.
describe('TC-476 — les réponses de l’utilisateur', () => {
  const SIGNAL = 'Identités différentes et liaison Oxygen active : un compte Oxygen verrait l’activité d’une autre personne'

  it('[TC-476-35] identités différentes et une liaison active, même sur la gardée : signalé en tête, sans bloquer', () => {
    const groupe = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', numeroIdentite: 'B11111111' }),
      fiche('b', { numeroPersonnel: '70112233', numeroIdentite: 'B22222222' }),
    ])
    const { gardeeId, signaux, blocages } = analyserGroupe(groupe, contexte({ operations: { a: 2 }, liaisons: { a: ['cpt-1'] } }))
    expect(gardeeId).toBe('a')
    expect(signaux[0]).toBe(SIGNAL)
    expect(signaux).toContain('Identités différentes : sans doute deux personnes')
    expect(blocages).toEqual([])
  })

  it('[TC-476-36] sans liaison, ou avec une seule identité : pas ce signal', () => {
    const differentes = groupeDe([
      fiche('a', { numeroPersonnel: '70112233', numeroIdentite: 'B11111111' }),
      fiche('b', { numeroPersonnel: '70112233', numeroIdentite: 'B22222222' }),
    ])
    expect(analyserGroupe(differentes, contexte()).signaux).not.toContain(SIGNAL)
    const memes = groupeDe([fiche('a', { numeroPersonnel: '70112233' }), fiche('b', { numeroPersonnel: '70112233' })])
    expect(analyserGroupe(memes, contexte({ liaisons: { a: ['cpt-1'] } })).signaux).not.toContain(SIGNAL)
  })
})

// La règle de la SIM (décision de l'utilisateur, 19 décembre) : 26 groupes de la
// première fusion ont été abandonnés parce qu'une de leurs SIM était aussi sur
// une fiche sans même identité ni même numéro personnel. Une SIM commune relie
// désormais deux fiches, et la SIM en double est réunie en une.
describe('TC-476 — la règle de la SIM', () => {
  const nouvelIds = () => { let n = 0; return () => `n${++n}` }
  const RATTACHEES = 'Rattachées à la gardée par une SIM seulement (ni même identité, ni même numéro personnel)'

  it('[TC-476-37] une fiche a pour clés ses SIM en chiffres seuls : code, numéro, l’ancien `orange` et `identifiantsAgent`', () => {
    expect(clesPersonne({ codeAgent: '408 2157', numeroAgent: '70-44-55-66', orange: '4082157' })).toEqual(['sim:4082157', 'sim:70445566'])
    // Une fiche d'avant la séparation : le code n'est que dans `orange`.
    expect(clesPersonne({ orange: '4090001' })).toEqual(['sim:4090001'])
    // Une fiche à plusieurs SIM : toutes, y compris celles que seul `identifiantsAgent` nomme.
    expect(clesPersonne(avecSims('a', [sim('principale', '4082157'), sim('s2', '4082311')], { identifiantsAgent: ['4082157', '4082311', '4099999'] })))
      .toEqual(['sim:4082157', 'sim:4082311', 'sim:4099999'])
    // L'identité et les numéros d'abord, comme avant.
    expect(clesPersonne({ numeroIdentite: 'B12345678', numeroPersonnel: '70112233', codeAgent: '4082157' })).toEqual(['id:B12345678', 'tel:70112233', 'sim:4082157'])
  })

  it('[TC-476-38] deux fiches sans identité ni numéro commun, mais une même SIM : un groupe', () => {
    const groupes = grouperPersonnes([
      fiche('a', { codeAgent: '4082157', numeroAgent: '70445566', numeroPersonnel: '78001122' }),
      fiche('b', { orange: '4082157', numeroPersonnel: '76000001' }),
      fiche('c', { codeAgent: '4099999' }),
    ], sansExclusion)
    expect(idsDes(groupes)).toEqual([['a', 'b']])
  })

  it('[TC-476-39] une SIM de remplissage (5 fiches, 3 noms) est écartée comme un numéro', () => {
    const fiches = ['A', 'B', 'C', 'A', 'A'].map((nom, i) => fiche(String(i), { nom, codeAgent: '4000001' }))
    const { exclues, ecartees } = clesDeRemplissage(fiches)
    expect(ecartees).toEqual([{ cle: 'sim:4000001', fiches: 5, nomsDistincts: 3 }])
    expect(grouperPersonnes(fiches, { exclues })).toEqual([])
  })

  it('[TC-476-40] le rapport nomme les fiches rattachées à la gardée par une SIM seulement', () => {
    const groupe = groupeDe([
      fiche('a', { codeAgent: '4082157', numeroAgent: '70445566', numeroPersonnel: '78001122' }),
      fiche('b', { codeAgent: '4082311', numeroPersonnel: '78001122' }),
      fiche('c', { codeAgent: '4082157', nom: 'NOM-a' }),
    ])
    const { gardeeId, signaux, blocages } = analyserGroupe(groupe, contexte({ operations: { c: 3 } }))
    expect(gardeeId).toBe('c')
    expect(signaux).toContain(`${RATTACHEES} : a, b`)
    expect(signaux).toContain('Même SIM sur plusieurs fiches, réunie en une : 4082157')
    expect(blocages).toEqual([])
    // Reliées par un numéro personnel : pas ce signal.
    const parNumero = groupeDe([fiche('a', { numeroPersonnel: '78001122' }), fiche('b', { numeroPersonnel: '78001122' })])
    expect(analyserGroupe(parNumero, contexte()).signaux.some((s) => s.startsWith(RATTACHEES))).toBe(false)
  })

  it('[TC-476-41] la SIM déjà sur la gardée n’est pas ajoutée deux fois ; son départ est un déplacement vers elle', () => {
    const a = fiche('a', { codeAgent: '4082157', numeroAgent: '70445566', orange: '4082157', createdAt: { seconds: 1 } })
    const b = fiche('b', { codeAgent: '408 2157', numeroAgent: '', orange: '4082157', registeredStoreId: 's2' })
    const { gardee, supprimees, deplacements } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(simsDe(gardee).map((s) => [s.id, s.codeAgent, s.numeroAgent])).toEqual([['principale', '4082157', '70445566']])
    expect(supprimees).toEqual(['b'])
    expect(deplacements.map((d) => [d.sourceId, d.sourceSimId, d.simId, d.avant.codeAgent, d.apres.numeroAgent, d.derniere, d.doublon])).toEqual([
      ['b', 'principale', 'principale', '408 2157', '70445566', true, true],
    ])
  })

  it('[TC-476-42] la SIM en double apporte le numéro qui manquait : la SIM de la gardée est complétée', () => {
    const vieille = fiche('v', { codeAgent: '4082157', numeroAgent: '', orange: '4082157', createdAt: { seconds: 1 } })
    const recente = fiche('r', {
      sims: [sim('principale', '4082157', { numeroAgent: '70445566' }), sim('s2', '4082311')],
      codeAgent: '4082157', numeroAgent: '70445566', identifiantsAgent: ['4082157', '70445566', '4082311'],
    })
    const { gardee, deplacements } = reunirGroupe([vieille, recente], 'v', { nouvelId: nouvelIds() })
    expect(simsDe(gardee).map((s) => [s.id, s.codeAgent, s.numeroAgent])).toEqual([
      ['principale', '4082157', '70445566'], ['n1', '4082311', ''],
    ])
    expect(gardee.identifiantsAgent).toEqual(['4082157', '70445566', '4082311'])
    expect(deplacements.map((d) => [d.sourceSimId, d.simId, Boolean(d.doublon), d.derniere])).toEqual([
      ['principale', 'principale', true, false], ['s2', 'n1', false, true],
    ])
    expect(deplacements[0].apres).toMatchObject({ codeAgent: '4082157', numeroAgent: '70445566' })
  })

  it('[TC-476-43] une même SIM avec deux numéros différents : réunion refusée, groupe bloqué, sans montrer la SIM', () => {
    const a = fiche('a', { codeAgent: '4082157', numeroAgent: '70445566', numeroPersonnel: '78001122' })
    const b = fiche('b', { codeAgent: '4082157', numeroAgent: '70999999', numeroPersonnel: '78001122' })
    let erreur
    try { reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() }) } catch (e) { erreur = e }
    expect(erreur?.code).toBe('SIM_EN_DOUBLE')
    expect(erreur.message).not.toMatch(/4082157|70445566|70999999/)
    const { blocages } = analyserGroupe(groupeDe([a, b]), contexte())
    expect(blocages).toEqual([`Fusion impossible : ${erreur.message}`])
  })

  it('[TC-476-44] les SIM en double ne comptent qu’une fois dans la limite de 14', () => {
    const huit = Array.from({ length: 8 }, (_, i) => sim(`s${i}`, `40800${10 + i}`))
    const huitDontDeuxEnDouble = [sim('t0', '4080010'), sim('t1', '4080011'), ...Array.from({ length: 6 }, (_, i) => sim(`t${i + 2}`, `40900${10 + i}`))]
    const groupe = groupeDe([avecSims('a', huit), avecSims('b', huitDontDeuxEnDouble)])
    expect(analyserGroupe(groupe, contexte()).blocages).toEqual([])
    expect(simsDe(reunirGroupe(groupe.fiches, 'a', { nouvelId: nouvelIds() }).gardee)).toHaveLength(14)
  })
})

describe('TC-476 — la règle de la SIM, après la relecture', () => {
  const nouvelIds = () => { let n = 0; return () => `n${++n}` }

  it('[TC-476-45] I1 : un code trop court ou d’un seul chiffre répété ne relie personne, même sous le seuil de remplissage', () => {
    expect(clesPersonne({ codeAgent: '0' })).toEqual([])
    expect(clesPersonne({ codeAgent: '408215' })).toEqual([])
    expect(clesPersonne({ numeroAgent: '00000000' })).toEqual([])
    expect(clesPersonne({ codeAgent: '1111111', identifiantsAgent: ['1111111', '4082157'] })).toEqual(['sim:4082157'])
    const zeros = ['A', 'B', 'C', 'D'].map((nom, i) => fiche(String(i), { nom, numeroAgent: '00000000' }))
    expect(grouperPersonnes(zeros, sansExclusion)).toEqual([])
    expect(grouperPersonnes([fiche('a', { codeAgent: '0', numeroIdentite: 'B1111111' }), fiche('b', { codeAgent: '0', numeroIdentite: 'B2222222' })], sansExclusion)).toEqual([])
  })

  it('[TC-476-46] M4 : l’ancien `orange` n’est lu que si la fiche n’a ni `codeAgent` ni `numeroAgent`, comme la caisse', () => {
    expect(clesPersonne({ codeAgent: '4082157', numeroAgent: '', orange: '4099999' })).toEqual(['sim:4082157'])
    expect(clesPersonne({ orange: '4099999' })).toEqual(['sim:4099999'])
  })

  it('[TC-476-47] I2 : une liaison Oxygen dans un groupe où une fiche ne tient que par une SIM : signalé en tête', () => {
    const groupe = groupeDe([
      fiche('x', { codeAgent: '4082157' }),
      fiche('y', { codeAgent: '4082157', numeroAgent: '70445566', numeroPersonnel: '78001122' }),
      fiche('y2', { codeAgent: '4090009', numeroPersonnel: '78001122' }),
    ])
    const { gardeeId, signaux } = analyserGroupe(groupe, contexte({ operations: { x: 10 }, liaisons: { x: ['cpt-1'] } }))
    expect(gardeeId).toBe('x')
    expect(signaux[0]).toBe('Fiches rattachées par une SIM seulement et liaison Oxygen active : un compte Oxygen verrait l’activité d’une autre personne')
    // Sans liaison : pas ce signal.
    expect(analyserGroupe(groupe, contexte({ operations: { x: 10 } })).signaux[0]).not.toMatch(/liaison Oxygen/)
  })

  it('[TC-476-48] I3 : la SIM en double reçoit la localité et le commercial qui lui manquent ; sa boutique et sa date restent', () => {
    const gardee = fiche('a', { codeAgent: '4082157', numeroAgent: '', orange: '4082157', localite: '', agentCommercial: '', registeredStoreId: 'sA', registeredStoreName: 'A', dateAjout: '01/10/2026', createdAt: { seconds: 1 } })
    const source = fiche('b', { codeAgent: '4082157', numeroAgent: '70445566', localite: 'OUAGA', agentCommercial: 'KABORE', registeredStoreId: 'sB', registeredStoreName: 'B', dateAjout: '05/12/2026' })
    const { gardee: apres } = reunirGroupe([gardee, source], 'a', { nouvelId: nouvelIds() })
    expect(simsDe(apres)).toEqual([expect.objectContaining({
      codeAgent: '4082157', numeroAgent: '70445566', localite: 'OUAGA', agentCommercial: 'KABORE', registeredStoreId: 'sA', dateAjout: '01/10/2026',
    })])
    // Remplis des deux côtés : celui de la gardée reste.
    const pleine = { ...gardee, localite: 'BOBO' }
    expect(simsDe(reunirGroupe([pleine, source], 'a', { nouvelId: nouvelIds() }).gardee)[0].localite).toBe('BOBO')
  })

  it('[TC-476-49] I3 : une même SIM enregistrée par deux boutiques est signalée', () => {
    const groupe = groupeDe([
      fiche('a', { codeAgent: '4082157', registeredStoreId: 'sA' }),
      fiche('b', { codeAgent: '4082157', registeredStoreId: 'sB' }),
    ])
    expect(analyserGroupe(groupe, contexte()).signaux).toContain('Même SIM enregistrée par plusieurs boutiques, une seule la gardera : 4082157')
    const memeBoutique = groupeDe([fiche('a', { codeAgent: '4082157', registeredStoreId: 'sA' }), fiche('b', { codeAgent: '4082157', registeredStoreId: 'sA' })])
    expect(analyserGroupe(memeBoutique, contexte()).signaux.some((s) => s.startsWith('Même SIM enregistrée'))).toBe(false)
  })

  it('[TC-476-50] M3 : une SIM de remplissage sur une fiche à supprimer bloque dès le rapport (la fusion l’abandonnerait)', () => {
    const groupe = groupeDe([
      fiche('a', { codeAgent: '4082157', numeroPersonnel: '78001122' }),
      fiche('b', { codeAgent: '4099999', numeroPersonnel: '78001122' }),
    ])
    const { blocages } = analyserGroupe(groupe, { ...contexte({ operations: { a: 2 } }), exclues: new Set(['sim:4099999']) })
    expect(blocages).toEqual(['SIM portée aussi par beaucoup d’autres fiches (remplissage) : 4099999'])
    // Sur la gardée, elle ne bouge pas : pas de blocage.
    expect(analyserGroupe(groupe, { ...contexte({ operations: { b: 2 } }), exclues: new Set(['sim:4099999']) }).blocages).toEqual([])
  })

  it('[TC-476-51] M5 : chaque refus dit son cas, sans numéro ; un groupe bloqué ne dit pas « réunie en une »', () => {
    const refus = (fiches) => {
      try { reunirGroupe(fiches, fiches[0].id, { nouvelId: nouvelIds() }) } catch (e) { return e }
      return null
    }
    // Croisé, avec en plus un numéro que la gardée n'a pas (sans lui, c'est la
    // même SIM : TC-476-54).
    const croise = refus([fiche('a', { codeAgent: '4082157', numeroAgent: '70445566' }), fiche('b', { codeAgent: '70445566', numeroAgent: '70111222' })])
    expect(croise?.code).toBe('SIM_EN_DOUBLE')
    expect(croise.message).toBe('un code agent est le numéro agent d’une autre fiche : à réunir à la main')
    // Le code d'une SIM de la gardée, le numéro d'une autre, qui ne sont pas un
    // même numéro réparti en deux codes (sans le numéro sur la première : TC-476-53).
    const deux = refus([
      avecSims('a', [sim('principale', '4082157', { numeroAgent: '70999999' }), sim('s2', '4082311', { numeroAgent: '70445566' })]),
      fiche('b', { codeAgent: '4082157', numeroAgent: '70445566' }),
    ])
    expect(deux?.message).toBe('une SIM correspond à deux SIM de la fiche gardée : à réunir à la main')
    const differents = refus([fiche('a', { codeAgent: '4082157', numeroAgent: '70445566' }), fiche('b', { codeAgent: '4082157', numeroAgent: '70999999' })])
    expect(differents?.message).toBe('une même SIM a un code ou un numéro différent sur deux fiches : à réunir à la main')
    for (const e of [croise, deux, differents]) expect(e.message).not.toMatch(/\d{7}/)

    const { signaux, blocages } = analyserGroupe(groupeDe([
      fiche('a', { codeAgent: '4082157', numeroAgent: '70445566' }), fiche('b', { codeAgent: '4082157', numeroAgent: '70999999' }),
    ]), contexte())
    expect(blocages).toHaveLength(1)
    expect(signaux).toContain('Même SIM sur plusieurs fiches : 4082157')
    expect(signaux.some((s) => s.includes('réunie en une'))).toBe(false)
  })
})

// Les décisions de l'utilisateur du 27 décembre, sur les 255 groupes bloqués :
// 250 portaient un même numéro agent sous deux codes. « Si code différent, alors
// ça devient un deuxième code agent. » Un même code sous deux numéros reste
// refusé (TC-476-43) : il n'y en a aucun, et rien n'a été décidé.
describe('TC-476 — les décisions du 27 décembre', () => {
  const nouvelIds = () => { let n = 0; return () => `n${++n}` }
  const agent = (id, codeAgent, numeroAgent, champs = {}) => fiche(id, {
    codeAgent, numeroAgent, orange: codeAgent, localite: '', agentCommercial: '', numeroPersonnel: '78001122',
    registeredStoreId: 'sA', registeredStoreName: 'A', dateAjout: '01/10/2026', ...champs,
  })

  it('[TC-476-52] un même numéro agent sous deux codes : le second code devient une SIM à part, sans le numéro', () => {
    const a = agent('a', '4082157', '70445566', { createdAt: { seconds: 1 } })
    const b = agent('b', '4082311', '70 44 55 66', { localite: 'OUAGA', agentCommercial: 'KABORE', registeredStoreId: 'sB', registeredStoreName: 'B', dateAjout: '05/12/2026' })
    const { gardee, deplacements } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(simsDe(gardee).map((s) => [s.id, s.codeAgent, s.numeroAgent])).toEqual([['principale', '4082157', '70445566'], ['n1', '4082311', '']])
    expect(simsDe(gardee)[1]).toMatchObject({ localite: 'OUAGA', agentCommercial: 'KABORE', registeredStoreId: 'sB', registeredStoreName: 'B', dateAjout: '05/12/2026' })
    expect(gardee.identifiantsAgent).toEqual(['4082157', '70445566', '4082311'])
    // Un déplacement vers une SIM nouvelle, comme « Déplacer » : pas un doublon.
    expect(deplacements).toHaveLength(1)
    expect(deplacements[0]).toMatchObject({ sourceId: 'b', sourceSimId: 'principale', simId: 'n1', derniere: true, apres: { codeAgent: '4082311', numeroAgent: '' } })
    expect(deplacements[0].doublon).toBeUndefined()

    const { blocages, signaux } = analyserGroupe(groupeDe([a, b]), contexte({ operations: { a: 2 } }))
    expect(blocages).toEqual([])
    expect(signaux).toContain('Même numéro agent sous un autre code : ce code devient une SIM à part : 4082311')
    expect(signaux.some((s) => s.includes('réunie en une'))).toBe(false)
  })

  it('[TC-476-53] le même couple sur une troisième fiche : réuni à la SIM du second code, rien de plus', () => {
    const fiches = [
      agent('a', '4082157', '70445566', { createdAt: { seconds: 1 } }),
      agent('b', '4082311', '70445566'),
      agent('c', '4082311', '70445566'),
    ]
    const { gardee, deplacements } = reunirGroupe(fiches, 'a', { nouvelId: nouvelIds() })
    expect(simsDe(gardee).map((s) => [s.codeAgent, s.numeroAgent])).toEqual([['4082157', '70445566'], ['4082311', '']])
    expect(deplacements.map((d) => Boolean(d.doublon)).sort()).toEqual([false, true])
    expect(deplacements.every((d) => d.simId === 'n1')).toBe(true)
    const { blocages, signaux } = analyserGroupe(groupeDe(fiches), contexte({ operations: { a: 2 } }))
    expect(blocages).toEqual([])
    expect(signaux).toContain('Même SIM sur plusieurs fiches, réunie en une : 4082311')
  })

  it('[TC-476-54] un numéro tapé dans la case du code : c’est la même SIM, rien n’est ajouté ni recopié', () => {
    const a = agent('a', '4082157', '70445566', { createdAt: { seconds: 1 } })
    const b = agent('b', '70445566', '', { localite: 'OUAGA' })
    const { gardee, deplacements } = reunirGroupe([a, b], 'a', { nouvelId: nouvelIds() })
    expect(simsDe(gardee)).toEqual([expect.objectContaining({ id: 'principale', codeAgent: '4082157', numeroAgent: '70445566', localite: 'OUAGA' })])
    expect(deplacements).toEqual([expect.objectContaining({ sourceId: 'b', simId: 'principale', doublon: true })])
    expect(analyserGroupe(groupeDe([a, b]), contexte({ operations: { a: 2 } })).blocages).toEqual([])
  })

  it('[TC-476-55] le second code compte dans la limite de 14 : au-delà, bloqué dès le rapport', () => {
    const treize = Array.from({ length: 13 }, (_, i) => sim(`s${i}`, `40800${10 + i}`))
    const pleine = avecSims('a', [sim('principale', '4082157', { numeroAgent: '70445566' }), ...treize], { createdAt: { seconds: 1 } })
    const b = agent('b', '4082311', '70445566')
    expect(analyserGroupe(groupeDe([pleine, b]), contexte({ operations: { a: 2 } })).blocages).toEqual(['Fusion impossible : 14 SIM au plus par fiche.'])
  })

  it('[TC-476-56] le rapport montre le code et le numéro de chaque SIM', () => {
    const a = avecSims('a', [sim('principale', '4082157', { numeroAgent: '70445566' }), sim('s2', '4082311')], { numeroPersonnel: '78001122' })
    const b = fiche('b', { codeAgent: '', numeroAgent: '70111222', numeroPersonnel: '78001122' })
    const lignes = rapportCsv([{ id: 'g-0000000a', fiches: [a, b], gardeeId: 'a', signaux: [], blocages: [], operations: new Map(), nonTerminees: new Map(), liaisons: new Map() }])
      .replace(String.fromCharCode(0xfeff), '').trim().split('\r\n')
    expect(lignes[1]).toContain(';78001122;4082157 n° 70445566 / 4082311;')
    expect(lignes[2]).toContain(';78001122;n° 70111222;')
  })
})

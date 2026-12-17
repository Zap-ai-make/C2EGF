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

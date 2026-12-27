/**
 * TC-439 — Déplacer une SIM d'une fiche à une autre, dans le module pur
 * (spec docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 *
 * Comportement protégé :
 *   la SIM part entière (code et numéro de la source), avec la localité et le
 *   commercial tapés s'il y en a ; elle arrive sous un identifiant neuf, avec
 *   la boutique et la date du geste ; la source perd la SIM, ou disparaît si
 *   c'était sa dernière ; `porteurAilleurs` dit quand proposer le déplacement.
 */

import { describe, it, expect } from 'vitest'
import { MAX_SIMS, appliquerGeste, deplacerSim, porteurAilleurs, simsDe } from '../../src/utils/simsFiche.js'

const BOUTIQUE = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }

const UNE_SIM = Object.freeze({
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
})

const ajout = (simId, sim) => ({ action: 'ajouter', simId, sim, dateAjout: '02/06/2026' })

/** TRAORÉ Moussa avec trois SIM : principale, s2 (4082311, Tanghin), s3 (4090012). */
const troisSim = () => {
  const deux = appliquerGeste(UNE_SIM, ajout('s2', { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' }), { boutique: { storeId: 'store-a', storeName: 'A' } }).fiche
  return appliquerGeste(deux, ajout('s3', { codeAgent: '4090012', numeroAgent: '06456789', localite: 'Pissy', agentCommercial: 'SAWADOGO Inès' }), { boutique: { storeId: 'store-a', storeName: 'A' } }).fiche
}

const ALI = Object.freeze({
  nom: 'KONÉ', prenom: 'Ali', codeAgent: '3981120', numeroAgent: '', orange: '3981120',
  registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '01/01/2026',
})

/** Une fiche d'avant la séparation : tout dans `orange`, huit chiffres. */
const ANCIENNE = Object.freeze({ nom: 'KABORE', prenom: 'Awa', orange: '70123456', registeredStoreId: 'store-c', registeredStoreName: 'C2EGF SIEGE' })

/** Une fiche pleine (`MAX_SIMS` SIM). */
const pleine = () => {
  let fiche = ALI
  for (let n = 2; n <= MAX_SIMS; n += 1) {
    fiche = appliquerGeste(fiche, ajout(`s${n}`, { codeAgent: `50900${String(n).padStart(2, '0')}` }), { boutique: BOUTIQUE }).fiche
  }
  return fiche
}

const geste = (over = {}) => ({ simId: 'n1', sourceSimId: 's2', sim: {}, dateAjout: '06/12/2026', ...over })
const codeDe = (fn) => {
  try {
    fn()
  } catch (erreur) {
    return erreur.code
  }
  return null
}

describe('TC-439 — deplacerSim', () => {
  it('[TC-439-01] la SIM 2 d’une fiche à trois SIM passe sur une fiche simple : la source en garde deux, la cible en a deux, la SIM d’origine d’abord', () => {
    const r = deplacerSim(troisSim(), ALI, geste(), { boutique: BOUTIQUE })
    expect(simsDe(r.source).map((s) => s.id)).toEqual(['principale', 's3'])
    expect(simsDe(r.cible).map((s) => s.id)).toEqual(['principale', 'n1'])
    expect(r.avant).toMatchObject({ id: 's2', codeAgent: '4082311' })
    expect(r.apres).toMatchObject({
      id: 'n1', codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul',
      registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '06/12/2026',
    })
    expect(r.cible.identifiantsAgent).toContain('4082311')
    expect(r.source.identifiantsAgent).not.toContain('4082311')
  })

  it('[TC-439-02] la localité et le commercial tapés remplacent ceux de la source ; le code et le numéro, jamais', () => {
    const r = deplacerSim(troisSim(), ALI, geste({ sim: { localite: 'Kossodo', agentCommercial: '  ', codeAgent: '9999999', numeroAgent: '01010101' } }), { boutique: BOUTIQUE })
    expect(r.apres).toMatchObject({ codeAgent: '4082311', numeroAgent: '', localite: 'Kossodo', agentCommercial: 'OUÉDRAOGO Paul' })
  })

  it('[TC-439-03] une fiche d’avant la séparation (orange 8 chiffres) cède sa seule SIM : source null, la cible reçoit numeroAgent', () => {
    const r = deplacerSim(ANCIENNE, ALI, geste({ sourceSimId: 'principale' }), { boutique: BOUTIQUE })
    expect(r.source).toBeNull()
    expect(r.apres).toMatchObject({ codeAgent: '', numeroAgent: '70123456' })
    expect(simsDe(r.cible)).toHaveLength(2)
  })

  it('[TC-439-04] la principale qui part : la suivante devient principale, les miroirs suivent', () => {
    const r = deplacerSim(troisSim(), ALI, geste({ sourceSimId: 'principale' }), { boutique: BOUTIQUE })
    expect(simsDe(r.source)[0].id).toBe('s2')
    expect(r.source).toMatchObject({ codeAgent: '4082311', localite: 'Tanghin' })
    expect(r.apres).toMatchObject({ codeAgent: '4082157', numeroAgent: '07123456' })
  })

  it('[TC-439-05] cible pleine : TROP_DE_SIM ; SIM absente de la source : SIM_INCONNUE', () => {
    expect(codeDe(() => deplacerSim(troisSim(), pleine(), geste(), { boutique: BOUTIQUE }))).toBe('TROP_DE_SIM')
    expect(codeDe(() => deplacerSim(troisSim(), ALI, geste({ sourceSimId: 'x' }), { boutique: BOUTIQUE }))).toBe('SIM_INCONNUE')
  })
})

describe('TC-439 — les vieilles valeurs', () => {
  it('[TC-439-07] une vieille SIM écrite avec des tirets part en chiffres seuls, au lieu d’un refus', () => {
    const r = deplacerSim({ nom: 'SANOU', prenom: 'Issa', orange: '70-12-34-56' }, ALI, geste({ sourceSimId: 'principale' }), { boutique: BOUTIQUE })
    expect(r.source).toBeNull()
    expect(`${r.apres.codeAgent}${r.apres.numeroAgent}`).toBe('70123456')
  })
})

describe('TC-439 — une fiche sans code ni numéro (ajout du 2026-12-07)', () => {
  // Telle que « Créer la fiche avec cette SIM » l'envoie, ou une vieille fiche sans code.
  const SANS_CODE = Object.freeze({ nom: 'SANOU', prenom: 'Issa', codeAgent: '', numeroAgent: '', localite: 'Kossodo', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' })

  it('[TC-439-08] la SIM ajoutée ou déplacée devient sa première, pas une deuxième derrière une carte vide', () => {
    const ajoutee = appliquerGeste(SANS_CODE, ajout('s1', { codeAgent: '5550001' }), { boutique: BOUTIQUE }).fiche
    expect(simsDe(ajoutee).map((s) => s.id)).toEqual(['s1'])
    // La localité de la fiche, que la SIM n'apporte pas, n'est pas perdue.
    expect(ajoutee).toMatchObject({ codeAgent: '5550001', orange: '5550001', localite: 'Kossodo', identifiantsAgent: ['5550001'] })

    const r = deplacerSim(troisSim(), SANS_CODE, geste(), { boutique: BOUTIQUE })
    expect(simsDe(r.cible).map((s) => s.id)).toEqual(['n1'])
    expect(r.cible).toMatchObject({ codeAgent: '4082311', localite: 'Tanghin', identifiantsAgent: ['4082311'] })
  })
})

describe('TC-439 — porteurAilleurs', () => {
  it('[TC-439-06] le porteur d’une autre fiche, derniere selon son nombre de SIM ; null pour une SIM sœur de la fiche ouverte', () => {
    const moussa = { id: 'moussa', ...troisSim() }
    const ancienne = { id: 'awa', ...ANCIENNE }
    const ali = { id: 'ali', ...ALI }
    const fiches = [moussa, ancienne, ali]

    expect(porteurAilleurs(fiches, { codeAgent: '4082311', numeroAgent: '' }, 'ali')).toMatchObject({
      fiche: { id: 'moussa' }, sim: { id: 's2' }, derniere: false,
    })
    expect(porteurAilleurs(fiches, { codeAgent: '', numeroAgent: '70 12 34 56' }, 'ali')).toMatchObject({
      fiche: { id: 'awa' }, sim: { id: 'principale' }, derniere: true,
    })
    expect(porteurAilleurs(fiches, { codeAgent: '4090012', numeroAgent: '' }, 'moussa')).toBeNull()
    expect(porteurAilleurs(fiches, { codeAgent: '1111111', numeroAgent: '' }, 'ali')).toBeNull()
  })
})

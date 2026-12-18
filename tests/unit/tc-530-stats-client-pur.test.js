import { describe, it, expect } from 'vitest'
import { grouperParFiche, ligneARattraper, mesureRattrapee } from '../../scripts/lib/rattrapageStats.mjs'
import {
  BORNES_MS,
  TRANCHES,
  additionnerStats,
  ajouterMesure,
  badgeDe,
  cleJour,
  cleMois,
  compartimentDe,
  effetReglement,
  mesureDeLigne,
  poserCompartiment,
  resumerStats,
  retirerMesure,
  trancheDe,
} from '../../functions/src/clients/statsClient.js'

/**
 * TC-530 — le module pur des statistiques du client
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §7 à §9).
 *
 * L'horloge est un paramètre partout : `MAINTENANT` est fixe.
 */

const MAINTENANT = new Date('2026-12-18T12:00:00Z')
const MIN = 60_000
const H = 60 * MIN
const ts = (iso) => ({ toMillis: () => Date.parse(iso) })

/** Une mesure écrite à la main, pour les tests de compartiments. */
const mesure = (ms, jour = '2026-12-18', type = 'depot', extra = {}) => ({
  fiche: 'f1', type, ms, jour, mois: jour.slice(0, 7), ...(type === 'depot' ? { modes: { Cash: 1000 } } : {}), ...extra,
})

describe('TC-530 — tranches et badge', () => {
  it('[TC-530-01] tranches aux bornes', () => {
    expect(TRANCHES).toEqual(['tresBon', 'bon', 'moyen', 'mauvais', 'tresMauvais'])
    expect(BORNES_MS).toEqual([1_800_000, 3_600_000, 7_200_000, 14_400_000])
    expect(trancheDe(1_800_000)).toBe('tresBon')
    expect(trancheDe(1_800_001)).toBe('bon')
    expect(trancheDe(3_600_000)).toBe('bon')
    expect(trancheDe(3_600_001)).toBe('moyen')
    expect(trancheDe(7_200_000)).toBe('moyen')
    expect(trancheDe(14_400_000)).toBe('mauvais')
    expect(trancheDe(14_400_001)).toBe('tresMauvais')
    expect(badgeDe(null)).toBeNull()
    expect(badgeDe(2_700_000)).toBe('bon')
  })
})

describe('TC-530 — la mesure d’une ligne', () => {
  it('[TC-530-02] mesure d’un dépôt encaissé en espèces', () => {
    const m = mesureDeLigne(
      { type: 'Dépôt', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), paymentMethod: 'Cash', paidAmount: 5000, montant: 5000 },
      new Date('2026-12-18T10:42:00Z'),
    )
    expect(m).toEqual({ fiche: 'f1', type: 'depot', ms: 2_520_000, jour: '2026-12-18', mois: '2026-12', modes: { Cash: 5000 } })
  })

  it('[TC-530-03] un retrait n’a pas de modes', () => {
    const m = mesureDeLigne(
      { type: 'Retrait', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), paymentMethod: 'Cash', montant: 5000 },
      new Date('2026-12-18T11:00:00Z'),
    )
    expect(m).toEqual({ fiche: 'f1', type: 'retrait', ms: 3_600_000, jour: '2026-12-18', mois: '2026-12' })
  })

  it('[TC-530-04] tranches mêlées : chaque tranche apporte son montant à son mode', () => {
    const m = mesureDeLigne({
      type: 'Depot',
      clientId: 'f1',
      createdAt: ts('2026-12-18T10:00:00Z'),
      paymentMethod: 'Orange Money',
      paidAmount: 5000,
      montant: 5000,
      reglements: [{ montant: 3000, mode: 'Cash' }, { montant: 2000, mode: 'Orange Money' }],
    }, new Date('2026-12-18T10:30:00Z'))
    expect(m.modes).toEqual({ Cash: 3000, 'Orange Money': 2000 })
  })

  it('[TC-530-05] « Valider » sans mode : non précisé', () => {
    const m = mesureDeLigne(
      { type: 'Dépôt', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), montant: 7000 },
      new Date('2026-12-18T10:10:00Z'),
    )
    expect(m.modes).toEqual({ nonPrecise: 7000 })
  })

  it('[TC-530-06] pas de mesure', () => {
    const base = { type: 'Dépôt', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), montant: 1000 }
    const fin = new Date('2026-12-18T11:00:00Z')
    expect(mesureDeLigne({ ...base, type: 'Remb. siège' }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, type: 'Transfert argent' }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, type: 'ravitaillement' }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, clientId: undefined }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, clientId: '' }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, clientId: 'a/b' }, fin)).toBeNull()
    expect(mesureDeLigne({ ...base, createdAt: null }, fin)).toBeNull()
    expect(mesureDeLigne(base, new Date('2026-12-18T10:00:00Z'))).toBeNull()
    expect(mesureDeLigne(base, new Date('2026-12-18T09:00:00Z'))).toBeNull()
  })

  it('[TC-530-07] effet d’un règlement : ajout, garder, type changé, rouverte sans marque', () => {
    const fin = new Date('2026-12-18T10:42:00Z')
    const ligne = { type: 'Dépôt', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), paymentMethod: 'Cash', paidAmount: 5000, montant: 5000 }

    const ajout = effetReglement(ligne, fin)
    expect(ajout.ajout).toEqual(mesureDeLigne(ligne, fin))
    expect(ajout.retrait).toBeNull()
    expect(ajout.mesureLigne).toEqual(ajout.ajout)

    const ancienne = mesure(600_000, '2026-12-10')
    expect(effetReglement({ ...ligne, statsMesure: ancienne, reopenedFromHistoryId: 'h1' }, fin))
      .toEqual({ ajout: null, retrait: null, mesureLigne: ancienne })

    expect(effetReglement({ ...ligne, type: 'Retrait', statsMesure: ancienne, reopenedFromHistoryId: 'h1' }, fin))
      .toEqual({ ajout: null, retrait: ancienne, mesureLigne: null })

    expect(effetReglement({ ...ligne, reopenedFromHistoryId: 'h1' }, fin))
      .toEqual({ ajout: null, retrait: null, mesureLigne: null })

    expect(effetReglement({ ...ligne, type: 'Remb. siège' }, fin))
      .toEqual({ ajout: null, retrait: null, mesureLigne: null })
  })

  it('[TC-530-17] une correction qui change l’agent déplace la mesure, sans la remesurer', () => {
    const fin = new Date('2026-12-18T10:42:00Z')
    const ancienne = mesure(600_000, '2026-12-10')
    const ligne = { type: 'Dépôt', clientId: 'f2', createdAt: ts('2026-12-10T10:00:00Z'), statsMesure: ancienne }
    const deplacee = { ...ancienne, fiche: 'f2' }

    expect(effetReglement(ligne, fin, { clientAvant: 'f1' }))
      .toEqual({ ajout: deplacee, retrait: ancienne, mesureLigne: deplacee })
    // Rangée par le rattrapage sous la fiche gardée d'une réunion : corrigée vers cette fiche, elle y est déjà.
    expect(effetReglement({ ...ligne, clientId: 'f1' }, fin, { clientAvant: 'ancienne' }))
      .toEqual({ ajout: null, retrait: null, mesureLigne: ancienne })
    // Vers un agent illisible : la mesure part, rien n'arrive.
    expect(effetReglement({ ...ligne, clientId: '' }, fin, { clientAvant: 'f1' }))
      .toEqual({ ajout: null, retrait: ancienne, mesureLigne: null })
    // Sans agent d'avant (une validation), la marque reste où elle est.
    expect(effetReglement(ligne, fin))
      .toEqual({ ajout: null, retrait: null, mesureLigne: ancienne })
  })
})

describe('TC-530 — les compartiments', () => {
  it('[TC-530-08] deux mesures le même jour', () => {
    let stats = ajouterMesure(null, mesure(10 * MIN), MAINTENANT)
    stats = ajouterMesure(stats, mesure(90 * MIN, '2026-12-18', 'depot', { modes: { 'Orange Money': 2000 } }), MAINTENANT)
    const attendu = {
      n: 2,
      sommeMs: 100 * MIN,
      minMs: 10 * MIN,
      maxMs: 90 * MIN,
      tranches: { tresBon: 1, bon: 0, moyen: 1, mauvais: 0, tresMauvais: 0 },
      modes: { Cash: 1000, 'Orange Money': 2000 },
    }
    expect(stats.jours['2026-12-18'].depot).toEqual(attendu)
    expect(stats.mois['2026-12'].depot).toEqual(attendu)
    expect(stats.jours['2026-12-18'].retrait).toBeUndefined()
  })

  it('[TC-530-09] purge : 31 jours gardés, pas 32 ; 13 mois', () => {
    const avant = {
      jours: {
        '2026-11-18': { retrait: compartimentDe([mesure(MIN, '2026-11-18', 'retrait')]) },
        '2026-11-17': { retrait: compartimentDe([mesure(MIN, '2026-11-17', 'retrait')]) },
      },
      mois: {
        '2025-12': { retrait: compartimentDe([mesure(MIN, '2025-12-05', 'retrait')]) },
        '2025-11': { retrait: compartimentDe([mesure(MIN, '2025-11-05', 'retrait')]) },
      },
    }
    const stats = ajouterMesure(avant, mesure(5 * MIN), MAINTENANT)
    expect(Object.keys(stats.jours).sort()).toEqual(['2026-11-18', '2026-12-18'])
    expect(Object.keys(stats.mois).sort()).toEqual(['2025-12', '2026-12'])
  })

  it('[TC-530-10] une mesure trop vieille pour les jours ne touche que son mois', () => {
    const stats = ajouterMesure(null, mesure(5 * MIN, '2026-11-02'), MAINTENANT)
    expect(stats.jours).toEqual({})
    expect(stats.mois['2026-11'].depot.n).toBe(1)
    const tropVieille = ajouterMesure(null, mesure(5 * MIN, '2025-10-02'), MAINTENANT)
    expect(tropVieille).toEqual({ jours: {}, mois: {} })
  })

  it('[TC-530-11] retirer : sans recalcul, avec recalcul du plus long, jusqu’à vider', () => {
    const a = mesure(10 * MIN)
    const b = mesure(40 * MIN)
    const c = mesure(5 * H)
    let stats = [a, b, c].reduce((s, m) => ajouterMesure(s, m, MAINTENANT), null)

    const sansRecalcul = retirerMesure(stats, b, MAINTENANT)
    expect(sansRecalcul.aRecalculer).toEqual([])
    expect(sansRecalcul.stats.jours['2026-12-18'].depot).toMatchObject({ n: 2, sommeMs: 10 * MIN + 5 * H, minMs: 10 * MIN, maxMs: 5 * H })
    expect(sansRecalcul.stats.jours['2026-12-18'].depot.tranches.bon).toBe(0)
    expect(sansRecalcul.stats.jours['2026-12-18'].depot.modes).toEqual({ Cash: 2000 })

    const avecRecalcul = retirerMesure(stats, c, MAINTENANT)
    expect(avecRecalcul.aRecalculer).toEqual([
      { portee: 'jours', cle: '2026-12-18', type: 'depot' },
      { portee: 'mois', cle: '2026-12', type: 'depot' },
    ])
    const recalcule = poserCompartiment(avecRecalcul.stats, avecRecalcul.aRecalculer[0], compartimentDe([a, b]))
    expect(recalcule.jours['2026-12-18'].depot).toMatchObject({ n: 2, minMs: 10 * MIN, maxMs: 40 * MIN })

    stats = ajouterMesure(null, a, MAINTENANT)
    const vide = retirerMesure(stats, a, MAINTENANT)
    expect(vide.aRecalculer).toEqual([])
    expect(vide.stats).toEqual({ jours: {}, mois: {} })
  })

  it('[TC-530-12] additionner deux fiches', () => {
    const f1 = ajouterMesure(null, mesure(10 * MIN), MAINTENANT)
    const f2 = ajouterMesure(null, mesure(3 * H, '2026-12-18', 'depot', { modes: { 'Orange Money': 500 } }), MAINTENANT)
    const total = additionnerStats([f1, null, f2])
    expect(total.jours['2026-12-18'].depot).toEqual({
      n: 2,
      sommeMs: 10 * MIN + 3 * H,
      minMs: 10 * MIN,
      maxMs: 3 * H,
      tranches: { tresBon: 1, bon: 0, moyen: 0, mauvais: 1, tresMauvais: 0 },
      modes: { Cash: 1000, 'Orange Money': 500 },
    })
    expect(additionnerStats([])).toEqual({ jours: {}, mois: {} })
  })
})

describe('TC-530 — périodes et badge', () => {
  it('[TC-530-13] fenêtres 7 j / 30 j / 12 mois, et le jour de Ouagadougou', () => {
    expect(cleJour(new Date('2026-12-11T23:59:00Z'))).toBe('2026-12-11')
    expect(cleJour(new Date('2026-12-12T00:01:00Z'))).toBe('2026-12-12')
    expect(cleMois(new Date('2026-12-12T00:01:00Z'))).toBe('2026-12')

    const stats = [
      mesure(10 * MIN, '2026-12-12'),
      mesure(20 * MIN, '2026-12-11'),
      mesure(30 * MIN, '2026-11-19'),
      mesure(40 * MIN, '2026-11-18'),
    ].reduce((s, m) => ajouterMesure(s, m, MAINTENANT), {
      jours: {},
      mois: {
        '2026-01': { depot: compartimentDe([mesure(50 * MIN, '2026-01-10')]) },
        '2025-12': { depot: compartimentDe([mesure(60 * MIN, '2025-12-10')]) },
      },
    })

    const { periodes } = resumerStats(stats, MAINTENANT)
    expect(periodes['7j'].depot).toMatchObject({ n: 1, moyenneMs: 10 * MIN, minMs: 10 * MIN, maxMs: 10 * MIN })
    expect(periodes['30j'].depot).toMatchObject({ n: 3, moyenneMs: 20 * MIN, minMs: 10 * MIN, maxMs: 30 * MIN })
    expect(periodes['12m'].depot).toMatchObject({ n: 5, minMs: 10 * MIN, maxMs: 50 * MIN })
    expect(periodes['7j'].retrait).toEqual({
      n: 0, moyenneMs: null, minMs: null, maxMs: null,
      tranches: { tresBon: 0, bon: 0, moyen: 0, mauvais: 0, tresMauvais: 0 },
    })
  })

  it('[TC-530-14] badge : moyenne 30 j des dépôts ; retraits seuls → null', () => {
    const lent = [mesure(5 * H), mesure(4 * H)].reduce((s, m) => ajouterMesure(s, m, MAINTENANT), null)
    expect(resumerStats(lent, MAINTENANT).badge).toBe('tresMauvais')

    const unSeul = ajouterMesure(null, mesure(5 * H), MAINTENANT)
    expect(resumerStats(unSeul, MAINTENANT).badge).toBe('tresMauvais')

    const retraitsSeuls = ajouterMesure(null, mesure(5 * MIN, '2026-12-18', 'retrait'), MAINTENANT)
    expect(resumerStats(retraitsSeuls, MAINTENANT).badge).toBeNull()
    expect(resumerStats(null, MAINTENANT).badge).toBeNull()

    const vieux = ajouterMesure(null, mesure(5 * MIN, '2026-11-10'), MAINTENANT)
    expect(resumerStats(vieux, MAINTENANT).badge).toBeNull()
  })
})

describe('TC-530 — le rattrapage (scripts/lib/rattrapageStats.mjs)', () => {
  const DEPUIS = new Date('2025-12-01T00:00:00Z')
  const reglee = (extra = {}) => ({
    type: 'Dépôt', clientId: 'f1', montant: 1000, paymentMethod: 'Cash', paidAmount: 1000, statut: 'Encaissé par Cash',
    createdAt: ts('2026-12-18T09:00:00Z'), validatedAt: ts('2026-12-18T10:00:00Z'), ...extra,
  })

  it('[TC-530-15] ligneARattraper écarte chaque cas qui ne se rattrape pas', () => {
    expect(ligneARattraper(reglee(), { depuis: DEPUIS })).toBe(true)
    expect(ligneARattraper(reglee({ type: 'Retrait' }), { depuis: DEPUIS })).toBe(true)
    expect(ligneARattraper(reglee({ type: 'Remb. siège' }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ clientId: undefined }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ validatedAt: undefined }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ validatedAt: ts('2025-11-30T23:00:00Z') }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ statsMesure: { fiche: 'f1' } }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ reopenedFromHistoryId: 'h0' }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ statut: 'Supprimée' }), { depuis: DEPUIS })).toBe(false)
    expect(ligneARattraper(reglee({ statut: 'Annulée' }), { depuis: DEPUIS })).toBe(false)
  })

  it('[TC-530-16] mesureRattrapee : la durée jusqu’à validatedAt, la fiche gardée d’une réunion', () => {
    const gardees = new Map([['ancienne', 'gardee']])
    expect(mesureRattrapee(reglee(), gardees)).toEqual({
      fiche: 'f1', type: 'depot', ms: 3_600_000, jour: '2026-12-18', mois: '2026-12', modes: { Cash: 1000 },
    })
    expect(mesureRattrapee(reglee({ clientId: 'ancienne' }), gardees).fiche).toBe('gardee')
    expect(mesureRattrapee(reglee({ createdAt: null }), gardees)).toBeNull()

    const groupes = grouperParFiche([
      { chemin: 'a', mesure: { fiche: 'f1' } },
      { chemin: 'b', mesure: { fiche: 'f2' } },
      { chemin: 'c', mesure: { fiche: 'f1' } },
    ])
    expect([...groupes.keys()]).toEqual(['f1', 'f2'])
    expect(groupes.get('f1').map((e) => e.chemin)).toEqual(['a', 'c'])
  })
})

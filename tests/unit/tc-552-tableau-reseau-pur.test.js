import { describe, it, expect } from 'vitest'
import {
  classerBoutiques,
  combinerBoutique,
  detailPassages,
  requetesBoutique,
  resumerReseau,
} from '../../src/utils/tableauReseau.js'

/**
 * TC-552 — les chiffres du tableau réseau, en pur : quelles agrégations poser
 * pour une boutique, comment les combiner, le résumé du réseau, les
 * classements et la phrase des passages
 * (docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « Les chiffres,
 * exactement »).
 */

const ok = (nombre, somme) => ({ ok: true, nombre, somme })

describe('TC-552 — une boutique', () => {
  it('[TC-552-01] trois requêtes par boutique, une sans la banque', () => {
    const r = requetesBoutique('s1', { type: 'mois', cle: '2026-12' }, { banque: true })
    expect(r.map((q) => [q.cle, q.chemin, q.filtres, q.somme])).toEqual([
      ['paiements', 'clients/s1/history', [['statsMesure.type', '==', 'retrait'], ['statsMesure.mois', '==', '2026-12']], 'statsMesure.ms'],
      ['banqueHistorique', 'clients/s1/history', [['passageBanque.mois', '==', '2026-12']], 'passageBanque.depot'],
      ['banqueEnAttente', 'clients/s1/drafts', [['passageBanque.mois', '==', '2026-12']], 'passageBanque.depot'],
    ])
    const jour = requetesBoutique('s1', { type: 'jour', cle: '2026-12-19' }, { banque: false })
    expect(jour.map((q) => q.cle)).toEqual(['paiements'])
    expect(jour[0].filtres).toEqual([['statsMesure.type', '==', 'retrait'], ['statsMesure.jour', '==', '2026-12-19']])
  })

  it('[TC-552-02] combiner : moyenne, badge, passages', () => {
    const m = new Map([['paiements', ok(2, 7_200_000)], ['banqueHistorique', ok(2, 1)], ['banqueEnAttente', ok(1, 1)]])
    expect(combinerBoutique(m, { banque: true })).toEqual({
      ok: true,
      paiement: { nombre: 2, sommeMs: 7_200_000, moyenneMs: 3_600_000, badge: 'bon' },
      banque: { passages: 3, depots: 2, retraits: 1 },
    })
    m.set('paiements', ok(0, 0))
    expect(combinerBoutique(m, { banque: true }).paiement).toEqual({ nombre: 0, sommeMs: 0, moyenneMs: null, badge: null })
    m.set('banqueEnAttente', { ok: false })
    expect(combinerBoutique(m, { banque: true })).toEqual({ ok: false })
    // Sans la banque au profil, la colonne n'existe pas.
    expect(combinerBoutique(new Map([['paiements', ok(1, 600_000)]]), { banque: false })).toEqual({
      ok: true,
      paiement: { nombre: 1, sommeMs: 600_000, moyenneMs: 600_000, badge: 'tresBon' },
      banque: null,
    })
  })
})

describe('TC-552 — le réseau', () => {
  it('[TC-552-03] le réseau pondère par le nombre de retraits, et n’est complet qu’entier', () => {
    const a = { ok: true, paiement: { nombre: 1, sommeMs: 1_800_000, moyenneMs: 1_800_000, badge: 'tresBon' }, banque: { passages: 2, depots: 1, retraits: 1 } }
    const b = { ok: true, paiement: { nombre: 3, sommeMs: 18_000_000, moyenneMs: 6_000_000, badge: 'mauvais' }, banque: { passages: 0, depots: 0, retraits: 0 } }
    expect(resumerReseau([a, b], { banque: true })).toEqual({
      complet: true,
      paiement: { moyenneMs: 4_950_000, badge: 'moyen' },
      banque: { passages: 2, depots: 1, retraits: 1 },
    })
    expect(resumerReseau([a, null], { banque: true }).complet).toBe(false)
    expect(resumerReseau([a, { ok: false }], { banque: true })).toEqual({ complet: false, paiement: null, banque: null })
    // Aucun retrait mesuré dans tout le réseau : pas de moyenne, pas de badge.
    const vide = { ok: true, paiement: { nombre: 0, sommeMs: 0, moyenneMs: null, badge: null }, banque: null }
    expect(resumerReseau([vide], { banque: false })).toEqual({ complet: true, paiement: { moyenneMs: null, badge: null }, banque: null })
  })

  it('[TC-552-04] classer : nom, paiement (« — » et non lues à la fin), banque (égalité par nom)', () => {
    const c = (moyenneMs, passages) => ({
      ok: true,
      paiement: { nombre: moyenneMs ? 1 : 0, sommeMs: moyenneMs ?? 0, moyenneMs, badge: null },
      banque: { passages, depots: passages, retraits: 0 },
    })
    const lignes = [
      { id: 'z', nom: 'ZORGHO', chiffres: c(5_700_000, 2) },
      { id: 'k', nom: 'KAYA', chiffres: c(null, 1) },
      { id: 'b', nom: 'BOBO', chiffres: c(2_700_000, 2) },
      { id: 'n', nom: 'NIAOGHO', chiffres: null },
    ]
    const ids = (tri) => classerBoutiques(lignes, tri).map((l) => l.id)
    expect(ids('nom')).toEqual(['b', 'k', 'n', 'z'])
    expect(ids('paiement')).toEqual(['z', 'b', 'k', 'n'])
    expect(ids('banque')).toEqual(['b', 'z', 'k', 'n'])
    // L'entrée n'est pas modifiée.
    expect(lignes.map((l) => l.id)).toEqual(['z', 'k', 'b', 'n'])
  })

  it('[TC-552-05] le détail des passages', () => {
    expect(detailPassages(2, 1)).toBe('2 dépôts · 1 retrait')
    expect(detailPassages(1, 0)).toBe('1 dépôt')
    expect(detailPassages(0, 3)).toBe('3 retraits')
    expect(detailPassages(0, 0)).toBe('')
  })
})

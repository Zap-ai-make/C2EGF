import { describe, it, expect } from 'vitest'
import {
  combinerBoutique,
  detailPassages,
  requetesBoutique,
} from '../../src/utils/tableauReseau.js'

/**
 * TC-552 — les chiffres du tableau réseau, en pur : quelles agrégations poser
 * pour une boutique, comment les combiner, et la phrase des passages (le
 * résumé du réseau et les classements sont partis au chantier 5)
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

describe('TC-552 — le détail des passages', () => {
  // TC-552-03 (résumé du réseau) et TC-552-04 (classer) sont partis avec la
  // carte du tableau de bord qui s'en servait (chantier 5).
  it('[TC-552-05] le détail des passages', () => {
    expect(detailPassages(2, 1)).toBe('2 dépôts · 1 retrait')
    expect(detailPassages(1, 0)).toBe('1 dépôt')
    expect(detailPassages(0, 3)).toBe('3 retraits')
    expect(detailPassages(0, 0)).toBe('')
  })
})

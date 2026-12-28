import { describe, it, expect, vi } from 'vitest'

/**
 * TC-582 — le crédit et les retraits du réseau, calculés sur le téléphone
 * (spec 2026-12-28-patron-instantane §2 et §3).
 *
 * ⚠ MÊMES RÈGLES QUE LE SERVEUR, MÊME RÉSULTAT. L'accueil du dealer lit encore la
 *   callable `listOutstandingDrafts` : deux écrans ne peuvent pas annoncer deux
 *   crédits. Chaque jeu passe donc aux deux calculs.
 */

vi.mock('firebase/firestore', () => ({}))

const { agregerNonTerminees } = await import('../../src/utils/nonTermineesReseau.js')
const { aggregateOutstandingDrafts } = await import('../../functions/src/dealerMetrics/listOutstandingDrafts.js')
const { requetesTotaux, resultatsEnMemoire } = await import('../../src/utils/totauxReseau.js')

const BOUTIQUES = [
  { storeId: 's1', name: 'FADA' }, { storeId: 's2', name: 'KAYA' }, { storeId: 's3', name: 'ÉLAN' }, { storeId: 's4', name: null },
]
const docs = BOUTIQUES.map((b) => ({ id: b.storeId, data: () => ({ name: b.name }) }))
const serveur = (lignes) => aggregateOutstandingDrafts({ stores: docs, drafts: lignes })

describe('TC-582 — égal à la callable', () => {
  const JEUX = {
    vide: [],
    'types, accents et casse': [
      { storeId: 's1', type: 'Dépôt', montant: 100 }, { storeId: 's1', type: 'depot', montant: 50 },
      { storeId: 's2', type: ' RETRAIT ', montant: 30 }, { storeId: 's2', type: 'Dépôt', montant: 20 },
    ],
    'reste à payer avant montant, zéro compris': [
      { storeId: 's1', type: 'Dépôt', montant: 100, remainingAmount: 40 },
      { storeId: 's1', type: 'Retrait', montant: 100, remainingAmount: 0 },
      { storeId: 's2', type: 'Dépôt', montant: 100, remainingAmount: 'x' },
    ],
    'hors crédit : siège, transfert, banque': [
      { storeId: 's1', type: 'Remb. siège', montant: 9 }, { storeId: 's1', type: 'Transfert argent', montant: 9 },
      { storeId: 's1', type: 'Banque', operation: 'depot', montant: 9 },
    ],
    'illisibles et hors réseau': [
      { storeId: 's1', type: 'Dépôt', montant: 'abc' }, { storeId: 's1', type: 'Autre', montant: 5 }, { storeId: 's1', montant: 5 },
      { storeId: 'fermee', type: 'Dépôt', montant: 5 }, { type: 'Dépôt', montant: 5 }, { storeId: 's1', type: 'Dépôt', montant: NaN },
    ],
    'égalité de tri, nom absent': [
      { storeId: 's4', type: 'Dépôt', montant: 10 }, { storeId: 's3', type: 'Dépôt', montant: 10 }, { storeId: 's1', type: 'Dépôt', montant: 10 },
      { storeId: 's2', type: 'Retrait', montant: 10 },
    ],
  }
  it.each(Object.entries(JEUX))('[TC-582-01] %s', (_nom, lignes) => {
    expect(agregerNonTerminees(BOUTIQUES, lignes)).toEqual(serveur(lignes))
  })
})

describe('TC-582 — la part des non terminées dans les totaux du jour', () => {
  const debut = new Date('2026-12-28T00:00:00.000Z')
  const fin = new Date('2026-12-29T00:00:00.000Z')
  const a = (heure) => ({ toMillis: () => Date.parse(`2026-12-28T${heure}:00.000Z`) })
  const valeur = (resultats, cle) => resultats.get(cle)

  it('[TC-582-02] répond à toutes les requêtes `drafts`, et à elles seules', () => {
    const attendues = requetesTotaux().filter((r) => r.groupe === 'drafts').map((r) => r.cle)
    expect([...resultatsEnMemoire([], { debut, fin }).keys()]).toEqual(attendues)
    expect(attendues).toHaveLength(27)
  })

  it('[TC-582-03] compte comme l’agrégation : bornes du jour, type exact, statut, montant numérique seulement', () => {
    const r = resultatsEnMemoire([
      { type: 'Dépôt', montant: 100, createdAt: { toMillis: () => debut.getTime() } },
      { type: 'Dépôt', montant: 50, statut: 'Annulée', createdAt: a('10:00') },
      { type: 'Retrait', montant: 30, createdAt: new Date('2026-12-28T11:00:00.000Z') },
      { type: 'Remb. siège', montant: 7, createdAt: a('12:00') },
      { type: 'Dépôt', montant: '900', createdAt: a('12:30') },
      // `count()` demandé avec `sum('montant')` ignore une fiche sans ce champ
      // (vérifié sur l'émulateur, TC-485-02).
      { type: 'Dépôt', createdAt: a('12:45') },
      // Hors de la journée, ou sans date : `where('createdAt', …)` les écarte.
      { type: 'Dépôt', montant: 1000, createdAt: { toMillis: () => fin.getTime() } },
      { type: 'Dépôt', montant: 1000, createdAt: { toMillis: () => debut.getTime() - 1 } },
      { type: 'Dépôt', montant: 1000 },
      { type: 'Dépôt', montant: 1000, createdAt: null },
      // « Depot » sans accent n'est pas `where('type', '==', 'Dépôt')`.
      { type: 'Depot', montant: 4, createdAt: a('13:00') },
    ], { debut, fin })
    expect(valeur(r, 'drafts||')).toEqual({ ok: true, nombre: 6, montant: 191 })
    expect(valeur(r, 'drafts|Dépôt|')).toEqual({ ok: true, nombre: 3, montant: 150 })
    expect(valeur(r, 'drafts|Dépôt|Annulée')).toEqual({ ok: true, nombre: 1, montant: 50 })
    expect(valeur(r, 'drafts||Annulée')).toEqual({ ok: true, nombre: 1, montant: 50 })
    expect(valeur(r, 'drafts|Retrait|')).toEqual({ ok: true, nombre: 1, montant: 30 })
    expect(valeur(r, 'drafts|Remb. siège|')).toEqual({ ok: true, nombre: 1, montant: 7 })
    expect(valeur(r, 'drafts|Banque|')).toEqual({ ok: true, nombre: 0, montant: 0 })
  })
})

import { describe, it, expect } from 'vitest'
import {
  borneUtc, selectionner, planifierLigne, marquesCorbeille, rapportCsv,
  empreinte, empreinteHorsCorbeille, resoudreBoutique, restaurerSoldes,
} from '../../scripts/lib/suppressionRavitaillements.mjs'

/**
 * TC-503 — La logique de la suppression des ravitaillements
 * (spec 2026-12-17-supprimer-ravitaillements-design.md).
 *
 * CE QUE CE FICHIER PROTÈGE
 * ─────────────────────────
 *   1. Le choix des lignes : avant une date à 0 h UTC (heure de Ouagadougou),
 *      ou un jour et un montant ; jamais un retour, jamais une ligne déjà à la
 *      corbeille.
 *   2. ⚠ Les soldes. `garder` ne bouge rien (les anciens, choix A de
 *      l'utilisateur). `corriger` retire le ravitaillement de sa réserve et y
 *      rend ses retours ENCORE ACTIFS — un retour déjà à la corbeille a déjà
 *      été défait, le recréditer compterait l'argent deux fois. Une réserve qui
 *      passerait sous zéro refuse la ligne.
 */

const date = (iso) => ({ toMillis: () => Date.parse(iso) })

const rav = (over = {}) => ({
  id: 'rav-1',
  type: 'Ravitaillement',
  montant: 500_000,
  balanceType: 'stock',
  reseau: 'Orange',
  expediteur: 'Patron',
  remainingAmount: 400_000,
  statut: 'Validée',
  createdAt: date('2026-12-10T09:00:00Z'),
  ...over,
})

const retour = (over = {}) => ({
  id: 'ret-1',
  type: 'Retour',
  montant: 100_000,
  balanceType: 'stock',
  reseau: 'Orange',
  replenishmentId: 'rav-1',
  statut: 'Validée',
  createdAt: date('2026-12-10T18:00:00Z'),
  ...over,
})

const soldes = (stock, liquidite = 0) => ({ Orange: { stock, liquidite } })

describe('TC-503 — borneUtc', () => {
  it('[TC-503-1] un jour vaut minuit UTC, et un autre format est refusé', () => {
    expect(borneUtc('2026-12-15').toISOString()).toBe('2026-12-15T00:00:00.000Z')
    expect(() => borneUtc('15/12/2026')).toThrow()
  })
})

describe('TC-503 — selectionner', () => {
  it('[TC-503-2] avant une date : la veille à 23:59 oui, le jour même à 0 h non', () => {
    const lignes = [
      rav({ id: 'veille', createdAt: date('2026-12-14T23:59:00Z') }),
      rav({ id: 'jour', createdAt: date('2026-12-15T00:00:00Z') }),
    ]
    expect(selectionner(lignes, { avant: borneUtc('2026-12-15') }).map((l) => l.id)).toEqual(['veille'])
  })

  it('[TC-503-3] jamais un retour, jamais une ligne déjà à la corbeille', () => {
    const lignes = [
      rav({ id: 'garde' }),
      retour(),
      rav({ id: 'supprime', deletedAt: date('2026-12-11T00:00:00Z') }),
    ]
    expect(selectionner(lignes, { avant: borneUtc('2026-12-15') }).map((l) => l.id)).toEqual(['garde'])
  })

  it('[TC-503-4] un jour et un montant désignent une seule livraison', () => {
    const lignes = [
      rav({ id: 'bon', createdAt: date('2026-12-18T14:00:00Z'), montant: 500_000 }),
      rav({ id: 'autre-montant', createdAt: date('2026-12-18T15:00:00Z'), montant: 200_000 }),
      rav({ id: 'autre-jour', createdAt: date('2026-12-17T14:00:00Z'), montant: 500_000 }),
    ]
    expect(selectionner(lignes, { jour: borneUtc('2026-12-18'), montant: 500_000 }).map((l) => l.id)).toEqual(['bon'])
  })

  it('[TC-503-5] du plus ancien au plus récent', () => {
    const lignes = [
      rav({ id: 'recent', createdAt: date('2026-12-12T09:00:00Z') }),
      rav({ id: 'ancien', createdAt: date('2026-12-01T09:00:00Z') }),
    ]
    expect(selectionner(lignes, { avant: borneUtc('2026-12-15') }).map((l) => l.id)).toEqual(['ancien', 'recent'])
  })
})

describe('TC-503 — planifierLigne', () => {
  const base = { storeId: 'store-a', storeName: 'Boutique A', ravitaillement: rav() }

  it('[TC-503-6] garder : les soldes ne bougent pas ; seuls les retours actifs suivent', () => {
    const ligne = planifierLigne({
      ...base,
      retours: [retour(), retour({ id: 'ret-supprime', deletedAt: date('2026-12-11T00:00:00Z') }), retour({ id: 'ret-autre', replenishmentId: 'rav-9' })],
      soldes: soldes(900_000),
      mode: 'garder',
    })
    expect(ligne.retoursIds).toEqual(['ret-1'])
    expect(ligne.soldesApres).toEqual(soldes(900_000))
    expect(ligne.refus).toBeNull()
  })

  it('[TC-503-7] corriger : le ravitaillement ressort, ses retours actifs reviennent', () => {
    const ligne = planifierLigne({
      ...base,
      retours: [retour(), retour({ id: 'ret-supprime', deletedAt: date('2026-12-11T00:00:00Z') })],
      soldes: soldes(900_000),
      mode: 'corriger',
    })
    // 900 000 − 500 000 + 100 000 ; le retour supprimé n'est pas recrédité.
    expect(ligne.soldesApres).toEqual(soldes(500_000))
    expect(ligne.refus).toBeNull()
  })

  it('[TC-503-8] corriger compte le net : les retours rendus d’abord, puis le ravitaillement', () => {
    const ligne = planifierLigne({ ...base, retours: [retour()], soldes: soldes(450_000), mode: 'corriger' })
    expect(ligne.soldesApres).toEqual(soldes(50_000))
    expect(ligne.refus).toBeNull()
  })

  it('[TC-503-9] corriger refuse une réserve qui passerait sous zéro', () => {
    const ligne = planifierLigne({ ...base, retours: [], soldes: soldes(300_000), mode: 'corriger' })
    expect(ligne.refus).toMatch(/insuffisant/i)
    expect(ligne.soldesApres).toEqual(soldes(300_000))
  })

  it('[TC-503-10] la ligne dit ce qu’elle supprime', () => {
    const ligne = planifierLigne({ ...base, retours: [], soldes: soldes(900_000), mode: 'garder' })
    expect(ligne).toMatchObject({
      storeId: 'store-a', storeName: 'Boutique A', id: 'rav-1', montant: 500_000,
      balanceType: 'stock', reseau: 'Orange', expediteur: 'Patron', reste: 400_000,
      createdAtMs: Date.parse('2026-12-10T09:00:00Z'),
    })
  })
})

describe('TC-503 — marquesCorbeille et rapportCsv', () => {
  it('[TC-503-11] la corbeille de l’application, signée par le script et son lot', () => {
    const faitLe = new Date('2026-12-18T21:00:00Z')
    expect(marquesCorbeille({ lot: 'lot-1', faitLe })).toEqual({
      statut: 'Supprimée',
      deletedAt: faitLe,
      deletedBy: 'script',
      deletedByName: 'Script ravitaillements',
      suppressionLot: 'lot-1',
      updatedAt: faitLe,
    })
  })

  it('[TC-503-12] le rapport : un en-tête fixe, et la raison d’un refus', () => {
    const accepte = planifierLigne({ storeId: 'store-a', storeName: 'Boutique A', ravitaillement: rav(), retours: [retour()], soldes: soldes(900_000), mode: 'corriger' })
    const refuse = planifierLigne({ storeId: 'store-b', storeName: 'Boutique B', ravitaillement: rav({ id: 'rav-2' }), retours: [], soldes: soldes(0), mode: 'corriger' })
    const csv = rapportCsv([accepte, refuse])
    // Sans BOM, Excel ouvre les accents en charabia (relecture finale, M1).
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lignes = csv.slice(1).trim().split('\n')

    expect(lignes[0]).toBe('boutique;date;montant;reserve;expediteur;reste;retours;action')
    expect(lignes[1]).toBe('Boutique A;10/12/2026 09:00;500000;stock;Patron;400000;1;mettre à la corbeille')
    expect(lignes[2]).toMatch(/^Boutique B;.*;refusé : .*insuffisant/i)
  })

  /**
   * ⚠ L'expéditeur est tapé au comptoir, et le rapport s'ouvre dans Excel.
   *   Un nom qui commence par « = » y deviendrait une formule (revue de
   *   sécurité du commit 78aa99b) : il doit rester du texte.
   */
  it('[TC-503-13] un champ qui ressemble à une formule reste du texte', () => {
    const ligne = planifierLigne({
      storeId: 'store-a', storeName: '+Boutique', ravitaillement: rav({ expediteur: '=HYPERLINK("x")' }),
      retours: [], soldes: soldes(900_000), mode: 'garder',
    })
    const [, corps] = rapportCsv([ligne]).slice(1).trim().split('\n')
    expect(corps.startsWith("'+Boutique;")).toBe(true)
    expect(corps).toContain(`"'=HYPERLINK(""x"")"`)
  })
})

describe('TC-503 — ce dont le script a besoin', () => {
  /** L'effacement saute une ligne qui a bougé depuis le rapport. */
  it('[TC-503-14] l’empreinte ignore updatedAt et suit tout le reste', () => {
    const a = empreinte(rav({ updatedAt: date('2026-12-10T10:00:00Z') }))
    expect(empreinte(rav({ updatedAt: date('2026-12-18T10:00:00Z') }))).toBe(a)
    expect(empreinte(rav({ remainingAmount: 300_000 }))).not.toBe(a)
  })

  it('[TC-503-15] une boutique se désigne par son id ou son nom exact, accents et casse ignorés', () => {
    const boutiques = [{ id: 'store-a', name: 'Boutique Kossodo' }, { id: 'store-b', name: 'Boutique Tampouy' }]
    expect(resoudreBoutique(boutiques, 'boutique  KOSSODO')).toBe('store-a')
    expect(resoudreBoutique(boutiques, 'store-b')).toBe('store-b')
    expect(() => resoudreBoutique(boutiques, 'Boutique')).toThrow(/Boutique Kossodo \(store-a\)/)
  })

  it('[TC-503-16] deux boutiques au même nom : il faut l’id', () => {
    const boutiques = [{ id: 'store-a', name: 'Kossodo' }, { id: 'store-c', name: 'Kossodo' }]
    expect(() => resoudreBoutique(boutiques, 'kossodo')).toThrow(/store-a.*store-c|store-c.*store-a/)
  })

  /** L'annulation d'un `corriger` : l'inverse, dans l'ordre qui compte le net. */
  it('[TC-503-17] restaurer remet le ravitaillement puis reprend ses retours', () => {
    const ligne = planifierLigne({ storeId: 'store-a', ravitaillement: rav(), retours: [retour()], soldes: soldes(900_000), mode: 'corriger' })
    const remis = restaurerSoldes({ soldes: ligne.soldesApres, ligne, retours: [retour()] })
    expect(remis).toEqual({ soldesApres: soldes(900_000), refus: null })
  })

  /**
   * ⚠ Relecture finale, I3 : un ravitaillement de test a pu recevoir, après la
   *   date choisie, un VRAI retour d'argent au dealer. `--avant` ne l'emporte
   *   pas en silence : la ligne est refusée, à traiter à part.
   */
  it('[TC-503-19] avant une date : un retour saisi après elle refuse la ligne', () => {
    const tardif = retour({ id: 'ret-tardif', createdAt: date('2026-12-16T11:00:00Z') })
    const ligne = planifierLigne({
      storeId: 'store-a', ravitaillement: rav(), retours: [retour(), tardif],
      soldes: soldes(900_000), mode: 'garder', avant: borneUtc('2026-12-15'),
    })
    expect(ligne.refus).toMatch(/16\/12\/2026/)
    expect(ligne.refus).toMatch(/à part/)

    const sansDate = planifierLigne({ storeId: 'store-a', ravitaillement: rav(), retours: [tardif], soldes: soldes(900_000), mode: 'garder' })
    expect(sansDate.refus).toBeNull()
  })

  /** Relecture finale, I2 : l'annulation compare sans les marques de la corbeille. */
  it('[TC-503-20] l’empreinte hors corbeille ignore ce que le script a posé', () => {
    const avant = rav({ replenishmentStatus: 'open' })
    const supprime = { ...avant, statut: 'Supprimée', deletedAt: date('2026-12-18T21:00:00Z'), deletedBy: 'script', deletedByName: 'Script ravitaillements', suppressionLot: 'lot-1', replenishmentStatus: 'deleted', updatedAt: date('2026-12-18T21:00:00Z') }
    expect(empreinteHorsCorbeille(supprime)).toBe(empreinteHorsCorbeille(avant))
    expect(empreinteHorsCorbeille({ ...supprime, remainingAmount: 0 })).not.toBe(empreinteHorsCorbeille(avant))
  })

  it('[TC-503-18] restaurer refuse si un retour ne peut plus ressortir', () => {
    const ligne = planifierLigne({ storeId: 'store-a', ravitaillement: rav({ montant: 100_000 }), retours: [retour({ montant: 300_000, balanceType: 'liquidite' })], soldes: soldes(900_000, 0), mode: 'corriger' })
    // La liquidité reçue au retour a été dépensée depuis.
    const remis = restaurerSoldes({ soldes: soldes(900_000, 0), ligne, retours: [retour({ montant: 300_000, balanceType: 'liquidite' })] })
    expect(remis.refus).toMatch(/insuffisant/i)
  })
})

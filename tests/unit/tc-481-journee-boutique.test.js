/**
 * TC-481 — La journée de la boutique, calculée sur ce que le téléphone a déjà.
 *
 * Spec : docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md §6.
 *
 * ⚠ LE RISQUE N° 1 EST LE DOUBLE COMPTAGE. Une opération est une seule fiche :
 *   non terminée (`drafts`) OU validée (`history`), jamais les deux en base —
 *   mais le téléphone reçoit les deux listes par deux écoutes, et pendant un
 *   instant il peut voir le brouillon ET la ligne validée, sous deux
 *   identifiants différents (`storeTransactionCommand.js:856-857`). Les
 *   tranches, encaissements et remboursements, eux, ne sont jamais des lignes.
 */
import { describe, it, expect } from 'vitest'
import { calculerJournee } from '../../src/utils/journeeBoutique.js'

const JOUR = '2026-12-15'
const instant = (iso) => ({ toMillis: () => Date.parse(iso) })

const ligne = (o = {}) => ({
  id: o.id ?? `l-${Math.random()}`,
  type: 'Dépôt',
  montant: 100000,
  statut: 'Validée',
  clientId: 'c-soudre',
  client: { prenom: 'Assiata', nom: 'SOUDRE' },
  date: '15/12/2026 10:12',
  createdAt: instant('2026-12-15T10:12:00Z'),
  ...o,
})

const journee = (nonTerminees = [], historique = []) =>
  calculerJournee({ nonTerminees, historique, jour: JOUR })

describe('TC-481 — calcul de la journée', () => {
  it('[JR-01] validées et non terminées comptent, au montant complet', () => {
    const j = journee(
      [ligne({ id: 'd1', type: 'Retrait', montant: 80000, statut: 'Non Terminées' })],
      [ligne({ id: 'h1', montant: 100000 }), ligne({ id: 'h2', montant: 250000 })],
    )
    expect(j.depots).toEqual({ nombre: 2, montant: 350000 })
    expect(j.retraits).toEqual({ nombre: 1, montant: 80000 })
    expect(j.ca).toBe(430000)
  })

  it('[JR-02] une non terminée validée ne change pas les totaux', () => {
    const commun = { montant: 120000, createdAt: instant('2026-12-15T09:30:00Z'), date: '15/12/2026 09:30' }
    const avant = journee([ligne({ id: 'd1', statut: 'Non Terminées', ...commun })], [])
    const apres = journee([], [ligne({ id: 'h9', statut: 'Encaissé par Cash', ...commun })])
    expect(apres.ca).toBe(avant.ca)
    expect(apres.depots).toEqual(avant.depots)
    expect(apres.agentsServis).toBe(avant.agentsServis)
    expect(apres.classements).toEqual(avant.classements)
  })

  it('[JR-03] validation en vol : brouillon et ligne validée vus ensemble comptent une fois', () => {
    const commun = { montant: 120000, createdAt: instant('2026-12-15T09:30:00Z'), date: '15/12/2026 09:30' }
    const j = journee(
      [ligne({ id: 'd1', statut: 'Non Terminées', ...commun })],
      [ligne({ id: 'h9', statut: 'Encaissé par Cash', ...commun })],
    )
    expect(j.depots).toEqual({ nombre: 1, montant: 120000 })
    expect(j.ca).toBe(120000)
  })

  it('[JR-04] le même identifiant dans les deux listes compte une fois', () => {
    const j = journee([ligne({ id: 'x1', statut: 'Non Terminées' })], [ligne({ id: 'x1' })])
    expect(j.depots).toEqual({ nombre: 1, montant: 100000 })
  })

  it('[JR-05] une ligne réglée en tranches compte son montant, jamais les tranches', () => {
    const j = journee([], [ligne({
      montant: 300000, paidAmount: 120000, settlementAmount: 120000, remainingAmount: 180000,
    })])
    expect(j.depots).toEqual({ nombre: 1, montant: 300000 })
    expect(j.ca).toBe(300000)
  })

  it('[JR-06] annulées et supprimées sont exclues partout', () => {
    const j = journee([], [
      ligne({ id: 'a', statut: 'Annulée', montant: 900000 }),
      ligne({ id: 's', type: 'Retrait', statut: 'Supprimée', montant: 700000 }),
    ])
    expect(j.ca).toBe(0)
    expect(j.depots).toEqual({ nombre: 0, montant: 0 })
    expect(j.retraits).toEqual({ nombre: 0, montant: 0 })
    expect(j.agentsServis).toBe(0)
    expect(j.plusGrosse).toBeNull()
    expect(j.classements.depotsMontant).toEqual([])
    expect(j.parHeure[10]).toMatchObject({ depots: 0, retraits: 0 })
  })

  it('[JR-07] ravitaillements, retours, clôtures, remb. siège et transferts restent hors du compte', () => {
    const j = journee([], ['Ravitaillement', 'Retour', 'Clôture', 'Remb. siège', 'Transfert argent']
      .map((type, i) => ligne({ id: `t${i}`, type, montant: 2000000, clientId: `c${i}` })))
    expect(j.ca).toBe(0)
    expect(j.depots.nombre + j.retraits.nombre + j.autres.nombre).toBe(0)
    expect(j.agentsServis).toBe(0)
    expect(j.classements.depotsMontant).toEqual([])
  })

  it('[JR-08] une non terminée de la veille ne compte pas aujourd\'hui', () => {
    const j = journee([ligne({
      statut: 'Non Terminées', date: '14/12/2026 18:00', createdAt: instant('2026-12-14T18:00:00Z'),
    })], [])
    expect(j.depots.nombre).toBe(0)
  })

  it('[JR-09] une opération encore dans la file d\'envoi compte déjà', () => {
    const j = journee([ligne({ id: 'file-1', statut: 'Non Terminées', createdAt: undefined })], [])
    expect(j.depots).toEqual({ nombre: 1, montant: 100000 })
  })

  it('[JR-10] un type inattendu non exclu va dans « autres » et dans le chiffre d\'affaires', () => {
    const j = journee([], [ligne({ type: 'Crédit', montant: 50000 }), ligne({ montant: 100000 })])
    expect(j.autres).toEqual({ nombre: 1, montant: 50000 })
    expect(j.ca).toBe(150000)
  })

  it('[JR-11] agents servis : un par clientId distinct', () => {
    const j = journee([], [
      ligne({ clientId: 'a' }), ligne({ clientId: 'a', type: 'Retrait' }), ligne({ clientId: 'b' }),
    ])
    expect(j.agentsServis).toBe(2)
  })

  it('[JR-12] plus grosse opération, et la plus ancienne en cas d\'égalité', () => {
    const j = journee([], [
      ligne({ montant: 100000 }),
      ligne({ montant: 250000, date: '15/12/2026 10:12' }),
      ligne({ montant: 250000, clientId: 'c-autre', client: { prenom: 'Ali', nom: 'DIALLO' }, date: '15/12/2026 11:40', createdAt: instant('2026-12-15T11:40:00Z') }),
    ])
    expect(j.plusGrosse).toEqual({ type: 'Dépôt', montant: 250000, nom: 'Assiata SOUDRE', heure: 10, minute: 12 })
  })

  // En production, `date` ne porte PAS l'heure (`dateFr()` serveur, `jourFr` de
  // la file : « 15/12/2026 ») : l'heure vient de `createdAt`, dans le fuseau.
  it('[JR-13] activité heure par heure, l\'heure lue dans `createdAt` (format réel)', () => {
    const jourSeul = { date: '15/12/2026' }
    const j = journee([ligne({ type: 'Retrait', montant: 40000, statut: 'Non Terminées', ...jourSeul, createdAt: instant('2026-12-15T10:50:00Z') })], [
      ligne({ montant: 100000, ...jourSeul, createdAt: instant('2026-12-15T10:05:00Z') }),
      ligne({ montant: 60000, ...jourSeul, createdAt: instant('2026-12-15T10:30:00Z') }),
      ligne({ montant: 5000, ...jourSeul, createdAt: instant('2026-12-15T11:05:00Z') }),
    ])
    expect(j.parHeure).toHaveLength(24)
    expect(j.parHeure[10]).toEqual({ heure: 10, depots: 2, retraits: 1, montantDepots: 160000, montantRetraits: 40000 })
    expect(j.parHeure[11]).toMatchObject({ depots: 1, retraits: 0, montantDepots: 5000 })
  })

  it('[JR-14] classements : décroissants, 5 au plus, égalités par nom, dépôts seuls', () => {
    const agents = ['Fati', 'Bema', 'Awa', 'Issa', 'Ali', 'Zara']
    const lignes = agents.map((prenom, i) => ligne({
      clientId: `c${i}`, client: { prenom, nom: 'X' }, montant: i < 2 ? 50000 : 10000 * (i + 1),
    }))
    lignes.push(ligne({ clientId: 'c5', client: { prenom: 'Zara', nom: 'X' }, type: 'Retrait', montant: 5000 }))
    const j = journee([], lignes)
    expect(j.classements.depotsMontant.map((r) => r.nom)).toEqual(['Zara X', 'Ali X', 'Bema X', 'Fati X', 'Issa X'])
    expect(j.classements.depotsMontant[0]).toEqual({ clientId: 'c5', nom: 'Zara X', montant: 60000, nombre: 1 })
    expect(j.classements.depotsNombre).toHaveLength(5)
    expect(j.classements.depotsNombre.every((r) => r.nombre === 1)).toBe(true)
    expect(j.classements.retraitsMontant).toEqual([{ clientId: 'c5', nom: 'Zara X', montant: 5000, nombre: 1 }])
  })

  it('[JR-15] homonymes séparés par clientId ; un même clientId reste un seul agent', () => {
    const j = journee([], [
      ligne({ clientId: 'z1', client: { prenom: 'Salam', nom: 'ZONGO' }, montant: 30000 }),
      ligne({ clientId: 'z2', client: { prenom: 'Salam', nom: 'ZONGO' }, montant: 20000 }),
      ligne({ clientId: 'k1', client: { prenom: 'Hamado', nom: 'KABORE' }, montant: 10000 }),
      ligne({ clientId: 'k1', client: { prenom: 'Hamadou', nom: 'KABORÉ' }, montant: 15000 }),
    ])
    const rangs = j.classements.depotsMontant
    expect(rangs.filter((r) => r.nom === 'Salam ZONGO')).toHaveLength(2)
    expect(rangs.filter((r) => r.clientId === 'k1')).toEqual([expect.objectContaining({ montant: 25000, nombre: 2 })])
    expect(j.agentsServis).toBe(3)
  })

  it('[JR-16] lignes abîmées : sans jour ignorée, montant illisible à 0, montant texte lu', () => {
    const j = journee([], [
      ligne({ date: undefined, createdAt: undefined, montant: 999999 }),
      ligne({ montant: 'abc' }),
      ligne({ montant: '7000' }),
    ])
    expect(j.depots).toEqual({ nombre: 2, montant: 7000 })
  })

  it('[JR-17] journée vide', () => {
    const j = journee()
    expect(j.ca).toBe(0)
    expect(j.depots).toEqual({ nombre: 0, montant: 0 })
    expect(j.retraits).toEqual({ nombre: 0, montant: 0 })
    expect(j.autres).toEqual({ nombre: 0, montant: 0 })
    expect(j.agentsServis).toBe(0)
    expect(j.plusGrosse).toBeNull()
    expect(j.parHeure).toHaveLength(24)
    expect(Object.values(j.classements).every((l) => l.length === 0)).toBe(true)
  })
it('[JR-18] une saisie refusée par le serveur ne compte pas (ignorer)', () => {
    const j = calculerJournee({
      nonTerminees: [ligne({ id: 'file-9', statut: 'Non Terminées', montant: 70000 })],
      historique: [ligne({ id: 'h1', montant: 100000 })],
      jour: JOUR,
      ignorer: new Set(['file-9']),
    })
    expect(j.depots).toEqual({ nombre: 1, montant: 100000 })
    expect(j.ca).toBe(100000)
  })

  it('[JR-20] le jour est celui de createdAt (spec §6.1), pas celui de date', () => {
    const tard = ligne({ date: '15/12/2026', createdAt: instant('2026-12-16T00:00:00.300Z') })
    expect(calculerJournee({ nonTerminees: [], historique: [tard], jour: '2026-12-15' }).depots.nombre).toBe(0)
    expect(calculerJournee({ nonTerminees: [], historique: [tard], jour: '2026-12-16' }).depots.nombre).toBe(1)
  })

  it('[JR-21] une date illisible ne fait pas perdre une ligne qui a un createdAt', () => {
    const j = journee([], [ligne({ date: 'pas une date', createdAt: instant('2026-12-15T10:00:00Z') })])
    expect(j.depots.nombre).toBe(1)
  })
})

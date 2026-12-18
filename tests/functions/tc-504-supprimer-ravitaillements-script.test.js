/**
 * TC-504 — `scripts/supprimerRavitaillements.mjs` sur l'émulateur
 * (spec docs/superpowers/specs/2026-12-17-supprimer-ravitaillements-design.md).
 *
 * CE QUE CE FICHIER PROTÈGE
 * ─────────────────────────
 *   1. Le rapport n'écrit RIEN en base.
 *   2. L'effacement ne touche que les lignes du rapport, les met à la
 *      corbeille avec leurs retours encore actifs, et ne bouge les soldes
 *      qu'en `corriger`.
 *   3. ⚠ Ce qui a bougé depuis le rapport est sauté ; une relance ne refait
 *      rien ; une réserve qui passerait sous zéro refuse la ligne, au rapport
 *      ET à l'effacement.
 *   4. L'annulation remet les documents tels qu'ils étaient, et les soldes en
 *      `corriger`.
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const dossiers = []

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true })
  await deleteApp(app)
})

const ts = (iso) => Timestamp.fromDate(new Date(iso))

const HISTORIQUE = {
  'store-a': {
    'rav-a1': { type: 'Ravitaillement', montant: 500_000, balanceType: 'stock', reseau: 'Orange', expediteur: 'Patron', returnedAmount: 100_000, remainingAmount: 400_000, statut: 'Validée', createdAt: ts('2026-12-10T09:00:00Z') },
    'ret-a1': { type: 'Retour', montant: 100_000, balanceType: 'stock', reseau: 'Orange', replenishmentId: 'rav-a1', statut: 'Validée', createdAt: ts('2026-12-10T18:00:00Z') },
    'ret-a2': { type: 'Retour', montant: 50_000, balanceType: 'stock', reseau: 'Orange', replenishmentId: 'rav-a1', statut: 'Supprimée', deletedAt: ts('2026-12-11T08:00:00Z'), createdAt: ts('2026-12-10T19:00:00Z') },
    'rav-a2': { type: 'Ravitaillement', montant: 200_000, balanceType: 'stock', reseau: 'Orange', expediteur: 'DG', remainingAmount: 200_000, statut: 'Validée', createdAt: ts('2026-12-16T10:00:00Z') },
    'dep-a1': { type: 'Dépôt', montant: 10_000, statut: 'Validée', createdAt: ts('2026-12-10T10:00:00Z') },
  },
  'store-b': {
    'rav-b1': { type: 'Ravitaillement', montant: 300_000, balanceType: 'liquidite', reseau: 'Orange', expediteur: 'Patron', remainingAmount: 300_000, statut: 'Validée', createdAt: ts('2026-12-12T08:00:00Z') },
  },
}
const SOLDES = {
  'store-a': { Orange: { stock: 1_000_000, liquidite: 300_000 } },
  'store-b': { Orange: { stock: 0, liquidite: 500_000 } },
}

async function semer() {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const ecritures = [
    db.doc('stores/store-a').set({ name: 'Boutique Kossodo' }),
    db.doc('stores/store-b').set({ name: 'Boutique Tampouy' }),
  ]
  for (const [store, lignes] of Object.entries(HISTORIQUE)) {
    for (const [id, donnees] of Object.entries(lignes)) ecritures.push(db.doc(`clients/${store}/history/${id}`).set(donnees))
    ecritures.push(db.doc(`clients/${store}/networkBalances/current`).set({ balances: SOLDES[store] }))
  }
  await Promise.all(ecritures)
}

beforeEach(semer, 60_000)

function lancer(...options) {
  const env = { ...process.env, GCLOUD_PROJECT: PROJECT }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  delete env.AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS
  const r = spawnSync(process.execPath, ['scripts/supprimerRavitaillements.mjs', ...options], { env, encoding: 'utf8', timeout: 120_000 })
  return { code: r.status, sortie: `${r.stdout}${r.stderr}` }
}

function rapport(...criteres) {
  const dossier = mkdtempSync(path.join(tmpdir(), 'ravitaillements-'))
  dossiers.push(dossier)
  const resultat = lancer(`--sortie=${dossier}`, ...criteres)
  const lire = (nom) => (existsSync(path.join(dossier, nom)) ? readFileSync(path.join(dossier, nom), 'utf8') : null)
  return { ...resultat, dossier, lire, plan: () => JSON.parse(lire('plan.json')) }
}

const effacer = (dossier) => lancer(`--rapport=${dossier}`, '--execute')
const annuler = (dossier) => lancer(`--annuler=${dossier}`, '--execute')
const lireDoc = async (chemin) => (await db.doc(chemin).get()).data()
const soldes = async (store) => (await lireDoc(`clients/${store}/networkBalances/current`)).balances
const journaux = async (store) => (await db.collection(`clients/${store}/auditLogs`).get()).docs.map((d) => d.data())
const execution = (dossier) => readFileSync(path.join(dossier, 'execution.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

describe('TC-504 — le rapport', { timeout: 120_000 }, () => {
  it('[TC-504-1] avant le 15 : deux ravitaillements, deux boutiques, rien d’écrit', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    expect(r.code, r.sortie).toBe(0)
    expect(r.plan().lignes.map((l) => l.id).sort()).toEqual(['rav-a1', 'rav-b1'])
    expect(r.lire('rapport.csv').trim().split('\n')).toHaveLength(3)
    expect((await lireDoc('clients/store-a/history/rav-a1')).deletedAt).toBeUndefined()
    expect(await journaux('store-a')).toHaveLength(0)
  })

  /**
   * Relecture finale, I3 : un vrai retour saisi après la date, sous une
   * livraison de test, n'est pas emporté par `--avant` sans qu'on le voie.
   */
  it('[TC-504-15] un retour saisi après la date refuse sa ligne ; les autres passent', async () => {
    await db.doc('clients/store-b/history/ret-b2').set({ type: 'Retour', montant: 50_000, balanceType: 'liquidite', reseau: 'Orange', replenishmentId: 'rav-b1', statut: 'Validée', createdAt: ts('2026-12-16T11:00:00Z') })
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    expect(r.code, r.sortie).toBe(0)
    const parId = Object.fromEntries(r.plan().lignes.map((l) => [l.id, l]))
    expect(parId['rav-b1'].refus).toMatch(/après le 15\/12\/2026/)
    expect(parId['rav-a1'].refus).toBeNull()
    effacer(r.dossier)
    expect((await lireDoc('clients/store-b/history/rav-b1')).deletedAt).toBeUndefined()
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Supprimée')
  })

  it('[TC-504-8] sans --soldes, rien ne part', () => {
    const r = lancer(`--sortie=${mkdtempSync(path.join(tmpdir(), 'ravitaillements-'))}`, '--avant=2026-12-15')
    expect(r.code).not.toBe(0)
    expect(r.sortie).toContain('--soldes=garder')
    expect(r.sortie).toContain('--soldes=corriger')
  })

  it('[TC-504-9] la boutique par son nom ; un nom inconnu donne la liste', () => {
    const r = rapport('--boutique=boutique kossodo', '--jour=2026-12-16', '--soldes=garder')
    expect(r.code, r.sortie).toBe(0)
    expect(r.plan().lignes.map((l) => [l.storeId, l.id])).toEqual([['store-a', 'rav-a2']])

    const inconnue = lancer(`--sortie=${mkdtempSync(path.join(tmpdir(), 'ravitaillements-'))}`, '--boutique=Inconnue', '--jour=2026-12-16', '--soldes=garder')
    expect(inconnue.code).not.toBe(0)
    expect(inconnue.sortie).toContain('Boutique Kossodo (store-a)')
  })
})

describe('TC-504 — l’effacement', { timeout: 120_000 }, () => {
  it('[TC-504-2] garder : corbeille pour les lignes et leurs retours actifs, soldes intacts', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    const e = effacer(r.dossier)
    expect(e.code, e.sortie).toBe(0)
    const { lot } = r.plan()

    for (const chemin of ['clients/store-a/history/rav-a1', 'clients/store-a/history/ret-a1', 'clients/store-b/history/rav-b1']) {
      const doc = await lireDoc(chemin)
      expect(doc.statut, chemin).toBe('Supprimée')
      expect(doc.suppressionLot, chemin).toBe(lot)
      expect(doc.deletedBy, chemin).toBe('script')
    }
    // Hors de l'écoute des livraisons dues (`replenishmentStatus == 'open'`,
    // historyService.js) : sinon chaque poste les relirait à chaque ouverture.
    expect((await lireDoc('clients/store-a/history/rav-a1')).replenishmentStatus).toBe('deleted')
    expect((await lireDoc('clients/store-b/history/rav-b1')).replenishmentStatus).toBe('deleted')
    const dejaSupprime = await lireDoc('clients/store-a/history/ret-a2')
    expect(dejaSupprime.suppressionLot).toBeUndefined()
    expect(dejaSupprime.deletedAt.toDate().toISOString()).toBe('2026-12-11T08:00:00.000Z')
    expect((await lireDoc('clients/store-a/history/rav-a2')).deletedAt).toBeUndefined()
    expect((await lireDoc('clients/store-a/history/dep-a1')).statut).toBe('Validée')
    expect(await soldes('store-a')).toEqual(SOLDES['store-a'])
    expect(await soldes('store-b')).toEqual(SOLDES['store-b'])
    const [journal] = await journaux('store-a')
    expect(journal).toMatchObject({ action: 'scriptSupprimerRavitaillement', transactionId: 'rav-a1', retoursIds: ['ret-a1'], mode: 'garder', lot })
    expect(await journaux('store-b')).toHaveLength(1)
  })

  it('[TC-504-3] relancé sur le même rapport, rien n’est refait', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    effacer(r.dossier)
    const e = effacer(r.dossier)
    expect(e.code, e.sortie).toBe(0)
    expect(await journaux('store-a')).toHaveLength(1)
    expect(execution(r.dossier).some((x) => /déjà à la corbeille/.test(x.raison ?? ''))).toBe(true)
  })

  it('[TC-504-4] une ligne qui a bougé depuis le rapport est sautée, les autres passent', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    await db.doc('clients/store-b/history/ret-b1').set({ type: 'Retour', montant: 10_000, balanceType: 'liquidite', reseau: 'Orange', replenishmentId: 'rav-b1', statut: 'Validée', createdAt: ts('2026-12-18T20:00:00Z') })
    const e = effacer(r.dossier)
    expect(e.code, e.sortie).toBe(0)
    expect((await lireDoc('clients/store-b/history/rav-b1')).deletedAt).toBeUndefined()
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Supprimée')
    expect(execution(r.dossier).find((x) => x.id === 'rav-b1').raison).toMatch(/a changé depuis le rapport/)
  })

  it('[TC-504-5] corriger : le montant ressort de la réserve', async () => {
    const r = rapport('--boutique=store-a', '--jour=2026-12-16', '--soldes=corriger')
    const e = effacer(r.dossier)
    expect(e.code, e.sortie).toBe(0)
    expect((await lireDoc('clients/store-a/history/rav-a2')).statut).toBe('Supprimée')
    expect(await soldes('store-a')).toEqual({ Orange: { stock: 800_000, liquidite: 300_000 } })
  })

  it('[TC-504-6] corriger refuse une réserve trop basse, au rapport comme à l’effacement', async () => {
    await db.doc('clients/store-a/networkBalances/current').set({ balances: { Orange: { stock: 100_000, liquidite: 300_000 } } })
    const refuse = rapport('--boutique=store-a', '--jour=2026-12-16', '--soldes=corriger')
    expect(refuse.code, refuse.sortie).toBe(0)
    expect(refuse.plan().lignes[0].refus).toMatch(/insuffisant/i)
    expect(refuse.lire('rapport.csv')).toMatch(/refusé/)
    effacer(refuse.dossier)
    expect((await lireDoc('clients/store-a/history/rav-a2')).deletedAt).toBeUndefined()

    await db.doc('clients/store-a/networkBalances/current').set({ balances: SOLDES['store-a'] })
    const accepte = rapport('--boutique=store-a', '--jour=2026-12-16', '--soldes=corriger')
    expect(accepte.plan().lignes[0].refus).toBeNull()
    await db.doc('clients/store-a/networkBalances/current').set({ balances: { Orange: { stock: 100_000, liquidite: 300_000 } } })
    const e = effacer(accepte.dossier)
    expect(e.code, e.sortie).toBe(0)
    expect((await lireDoc('clients/store-a/history/rav-a2')).deletedAt).toBeUndefined()
    expect(execution(accepte.dossier)[0].raison).toMatch(/insuffisant/i)
  })
})

describe('TC-504 — l’annulation', { timeout: 120_000 }, () => {
  it('[TC-504-7] garder : les documents reviennent tels quels, soldes intacts', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    effacer(r.dossier)
    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    for (const [store, id] of [['store-a', 'rav-a1'], ['store-a', 'ret-a1'], ['store-b', 'rav-b1']]) {
      const doc = await lireDoc(`clients/${store}/history/${id}`)
      expect(doc.statut, id).toBe('Validée')
      expect(doc.deletedAt, id).toBeUndefined()
      expect(doc.suppressionLot, id).toBeUndefined()
    }
    expect((await lireDoc('clients/store-a/history/ret-a2')).statut).toBe('Supprimée')
    expect((await lireDoc('clients/store-a/history/rav-a1')).replenishmentStatus).toBeUndefined()
    expect(await soldes('store-a')).toEqual(SOLDES['store-a'])
  })

  /**
   * ⚠ RELECTURE FINALE, C1. Un effacement arrêté en route puis relancé : la
   *   seconde copie contient la première ligne DÉJÀ supprimée. L'annulation
   *   doit reprendre, pour chaque ligne, la copie du lancement qui l'a
   *   effacée — sinon elle la « remet » supprimée, et en `corriger` recrédite
   *   la réserve.
   */
  it('[TC-504-11] relance après un arrêt, puis annulation : tout revient, au franc près', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=corriger')
    expect(r.plan().lignes.every((l) => l.refus === null), r.sortie).toBe(true)
    await db.doc('clients/store-b/networkBalances/current').set({ balances: { Orange: { stock: 0, liquidite: 100_000 } } })
    effacer(r.dossier)
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Supprimée')
    expect((await lireDoc('clients/store-b/history/rav-b1')).deletedAt).toBeUndefined()

    await db.doc('clients/store-b/networkBalances/current').set({ balances: SOLDES['store-b'] })
    effacer(r.dossier)
    expect((await lireDoc('clients/store-b/history/rav-b1')).statut).toBe('Supprimée')

    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Validée')
    expect((await lireDoc('clients/store-a/history/ret-a1')).statut).toBe('Validée')
    expect((await lireDoc('clients/store-b/history/rav-b1')).statut).toBe('Validée')
    expect(await soldes('store-a')).toEqual(SOLDES['store-a'])
    expect(await soldes('store-b')).toEqual(SOLDES['store-b'])

    // Relancée, l'annulation ne recrédite rien.
    annuler(r.dossier)
    expect(await soldes('store-a')).toEqual(SOLDES['store-a'])
  })

  /** Relecture finale, I1 : le journal local perdu, la base dit encore quoi défaire. */
  it('[TC-504-14] sans execution.ndjson, l’annulation retrouve les lignes en base', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    effacer(r.dossier)
    unlinkSync(path.join(r.dossier, 'execution.ndjson'))
    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Validée')
    expect((await lireDoc('clients/store-b/history/rav-b1')).statut).toBe('Validée')
  })

  /** Relecture finale, I2 : un document qui a bougé depuis l'effacement n'est pas écrasé. */
  it('[TC-504-12] un ravitaillement modifié depuis l’effacement reste à la corbeille', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    effacer(r.dossier)
    await db.doc('clients/store-b/history/rav-b1').update({ remainingAmount: 0 })
    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    expect((await lireDoc('clients/store-b/history/rav-b1')).statut).toBe('Supprimée')
    expect((await lireDoc('clients/store-a/history/rav-a1')).statut).toBe('Validée')
  })

  it('[TC-504-13] un retour ajouté depuis l’effacement laisse la ligne à la corbeille', async () => {
    const r = rapport('--avant=2026-12-15', '--soldes=garder')
    effacer(r.dossier)
    await db.doc('clients/store-b/history/ret-b9').set({ type: 'Retour', montant: 10_000, balanceType: 'liquidite', reseau: 'Orange', replenishmentId: 'rav-b1', statut: 'Validée', createdAt: ts('2026-12-18T22:00:00Z') })
    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    expect((await lireDoc('clients/store-b/history/rav-b1')).statut).toBe('Supprimée')
  })

  it('[TC-504-10] corriger : la réserve reprend le montant', async () => {
    const r = rapport('--boutique=store-a', '--jour=2026-12-16', '--soldes=corriger')
    effacer(r.dossier)
    const a = annuler(r.dossier)
    expect(a.code, a.sortie).toBe(0)
    expect((await lireDoc('clients/store-a/history/rav-a2')).statut).toBe('Validée')
    expect(await soldes('store-a')).toEqual(SOLDES['store-a'])
  })
})

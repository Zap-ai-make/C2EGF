import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Filter, Timestamp } from 'firebase-admin/firestore'
import { listClientHistoryHandler } from '../../functions/src/clients/listClientHistory.js'
import { ajouterMesure, cleJour, cleMois } from '../../functions/src/clients/statsClient.js'

/**
 * TC-535 — l'historique rend les statistiques, la caisse reçoit le badge
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §9, §10).
 *
 * Exécution : émulateur Firestore, projet demo-akayis-test.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const MIN = 60_000
const JOUR = 24 * 60 * MIN

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const ilYa = (ms) => Timestamp.fromMillis(Date.now() - ms)
const operation = (clientId, ageMs, over = {}) => ({ clientId, type: 'Dépôt', montant: 1000, statut: 'Validée', createdAt: ilYa(ageMs), operatorName: 'Awa', ...over })
const mesure = (ms, fiche = 'f1') => {
  const maintenant = new Date()
  return { fiche, type: 'depot', ms, jour: cleJour(maintenant), mois: cleMois(maintenant), modes: { Cash: 1000 } }
}
const statsDe = (...mesures) => mesures.reduce((s, m) => ajouterMesure(s, m, new Date()), null)

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('users/u-patron').set({ role: 'system_manager', active: true, name: 'Patron' }),
    db.doc('users/u-caissiere').set({ role: 'member', storeId: 'store-a', active: true, name: 'Awa' }),
    db.doc('stores/store-a').set({ name: 'C2EGF OUAGA', active: true }),
    db.doc('stores/store-b').set({ name: 'C2EGF BOBO', active: true }),
    db.doc('globalClients/f1').set({ nom: 'KONE', prenom: 'Ali', createdAt: ilYa(200 * JOUR) }),
  ])
}, 30000)

const historique = (clientId, { curseur, taillePage, base = db } = {}) => listClientHistoryHandler(
  { auth: { uid: 'u-patron' }, data: { clientId, ...(curseur ? { curseur } : {}) } },
  { db: base, Filter, ...(taillePage ? { taillePage } : {}) },
)
const credits = (data) => listClientHistoryHandler({ auth: { uid: 'u-caissiere' }, data: { mode: 'credits', ...data } }, { db, Filter })

describe('TC-535 — les statistiques de la fiche', () => {
  it('[TC-535-01] la première page rend les statistiques', async () => {
    await db.doc('statsClients/f1').set(statsDe(mesure(30 * MIN), mesure(60 * MIN)))
    await db.doc('clients/store-a/history/h1').set(operation('f1', JOUR))
    const r = await historique('f1')
    expect(r.statistiques.badge).toBe('bon')
    expect(r.statistiques.periodes['30j'].depot).toMatchObject({ n: 2, moyenneMs: 45 * MIN, minMs: 30 * MIN, maxMs: 60 * MIN })
    expect(r.lignes.map((l) => l.id)).toEqual(['h1'])
  })

  it('[TC-535-02] la page suivante n’en rend pas', async () => {
    await db.doc('statsClients/f1').set(statsDe(mesure(30 * MIN)))
    await db.doc('clients/store-a/history/h1').set(operation('f1', JOUR))
    await db.doc('clients/store-a/history/h2').set(operation('f1', 2 * JOUR))
    const premiere = await historique('f1', { taillePage: 1 })
    expect(premiere.statistiques).toBeTruthy()
    const suivante = await historique('f1', { curseur: premiere.curseurSuivant, taillePage: 1 })
    expect(suivante).not.toHaveProperty('statistiques')
  })

  it('[TC-535-03] une fiche réunie additionne ses anciennes fiches', async () => {
    await db.doc('globalClients/gardee').set({ nom: 'TRAORE', prenom: 'Moussa', anciennesFiches: ['ancienne'] })
    await db.doc('statsClients/gardee').set(statsDe(mesure(10 * MIN, 'gardee')))
    await db.doc('statsClients/ancienne').set(statsDe(mesure(50 * MIN, 'ancienne')))
    const r = await historique('gardee')
    expect(r.statistiques.periodes['30j'].depot).toMatchObject({ n: 2, minMs: 10 * MIN, maxMs: 50 * MIN })
  })

  it('[TC-535-04] rythme : 14 opérations en 30 j, une supprimée → 13 et 3 par semaine', async () => {
    await Promise.all(Array.from({ length: 14 }, (_, i) => db.doc(`clients/store-${i % 2 ? 'a' : 'b'}/history/r${i}`)
      .set(operation('f1', (i * 2 + 0.5) * JOUR, i === 0 ? { statut: 'Supprimée' } : {}))))
    await db.doc('clients/store-a/history/vieille').set(operation('f1', 40 * JOUR))
    const { rythme } = (await historique('f1')).statistiques
    expect(rythme['7j']).toEqual({ operations: 3, parSemaine: 3 })
    expect(rythme['30j']).toEqual({ operations: 13, parSemaine: 3 })
    // La fiche a 200 jours : 14 opérations sur 200/7 semaines, pas sur 52.
    expect(rythme['12m']).toEqual({ operations: 14, parSemaine: 0.5 })
  })

  it('[TC-535-05] une fiche créée il y a 10 jours n’est pas divisée par 52', async () => {
    await db.doc('globalClients/f1').set({ nom: 'KONE', prenom: 'Ali', createdAt: ilYa(10 * JOUR) })
    await Promise.all(Array.from({ length: 5 }, (_, i) => db.doc(`clients/store-a/history/n${i}`).set(operation('f1', (i + 1) * JOUR))))
    const { rythme } = (await historique('f1')).statistiques
    expect(rythme['30j']).toEqual({ operations: 5, parSemaine: 3.5 })
    expect(rythme['12m']).toEqual({ operations: 5, parSemaine: 3.5 })
  })

  it('[TC-535-11] une fiche réunie part de la plus vieille date connue : la SIM venue d’une ancienne fiche', async () => {
    // Les anciennes fiches sont supprimées avec leur createdAt ; leurs SIM, déplacées
    // dans la gardée, gardent leur date d'ajout (« 18/12/2026 »).
    const ajoutee = new Date(Date.now() - 140 * JOUR).toLocaleDateString('fr-FR', { timeZone: 'UTC' })
    await db.doc('globalClients/gardee').set({
      nom: 'TRAORE', prenom: 'Moussa', createdAt: ilYa(20 * JOUR), anciennesFiches: ['ancienne'],
      sims: [{ id: 's1', codeAgent: '111', dateAjout: ajoutee }],
    })
    await Promise.all(Array.from({ length: 20 }, (_, i) => db.doc(`clients/store-a/history/v${i}`).set(operation('ancienne', (35 + i * 4) * JOUR))))
    const { rythme } = (await historique('gardee')).statistiques
    // 20 opérations sur ~140 jours (20 semaines), pas 0 sur les 20 jours de la fiche gardée.
    expect(rythme['12m']).toEqual({ operations: 20, parSemaine: 1 })
  })

  it('[TC-535-06] statistiques illisibles : la réponse garde ses lignes', async () => {
    await db.doc('clients/store-a/history/h1').set(operation('f1', JOUR))
    const panne = new Proxy(db, {
      get: (cible, cle) => (cle === 'getAll'
        ? () => Promise.reject(new Error('panne de lecture'))
        : (typeof cible[cle] === 'function' ? cible[cle].bind(cible) : cible[cle])),
    })
    const r = await historique('f1', { base: panne })
    expect(r.statistiques).toBeNull()
    expect(r.lignes.map((l) => l.id)).toEqual(['h1'])
    expect(r.totaux.operations).toBe(1)
  })
})

describe('TC-535 — le badge pour la caisse', () => {
  it('[TC-535-07] le mode credits rend le badge', async () => {
    await db.doc('statsClients/f1').set(statsDe(mesure(5 * 60 * MIN)))
    const r = await credits({ clientId: 'f1', codes: [] })
    expect(r.badge).toBe('tresMauvais')
    expect(r).toMatchObject({ success: true, credits: [], total: 0 })
  })

  it('[TC-535-08] sansBadge : pas de clé badge', async () => {
    await db.doc('statsClients/f1').set(statsDe(mesure(5 * MIN)))
    const r = await credits({ clientId: 'f1', codes: [], sansBadge: true })
    expect(r).not.toHaveProperty('badge')
  })

  it('[TC-535-09] codes seuls : pas de clé badge', async () => {
    const r = await credits({ codes: ['70123456'] })
    expect(r).not.toHaveProperty('badge')
  })

  it('[TC-535-10] aucune statistique : badge null', async () => {
    const r = await credits({ clientId: 'f1', codes: [] })
    expect(r.badge).toBeNull()
  })
})

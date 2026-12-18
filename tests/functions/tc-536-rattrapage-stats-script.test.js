/**
 * TC-536 — `scripts/rattraperStatsClients.mjs` sur l'émulateur
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §11).
 *
 * Le script que l'utilisateur lancera en production, après le déploiement des
 * functions. Le rapport ne fait que lire ; l'exécution compte chaque ligne une
 * fois, la marque, et ne touche jamais `updatedAt`.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { cleJour } from '../../functions/src/clients/statsClient.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const MIN = 60_000
const H = 60 * MIN
const JOUR = 24 * H
const MAJ = Timestamp.fromMillis(Date.UTC(2026, 0, 1))

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const ilYa = (ms) => Timestamp.fromMillis(Date.now() - ms)
const reglee = (clientId, debut, fin, over = {}) => ({
  clientId, type: 'Dépôt', montant: 1000, paymentMethod: 'Cash', paidAmount: 1000, statut: 'Encaissé par Cash',
  createdAt: ilYa(debut), validatedAt: ilYa(fin), updatedAt: MAJ, ...over,
})
const MARQUE_SERVEUR = { fiche: 'c1', type: 'depot', ms: 5 * MIN, jour: '2026-12-01', mois: '2026-12', modes: { Cash: 1000 } }

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('stores/store-a').set({ name: 'C2EGF OUAGA', active: true }),
    db.doc('stores/store-b').set({ name: 'C2EGF BOBO', active: true }),
    db.doc('globalClients/c1').set({ nom: 'KONE', prenom: 'Ali' }),
    db.doc('globalClients/gardee').set({ nom: 'TRAORE', prenom: 'Moussa', anciennesFiches: ['ancienne'] }),
    db.doc('clients/store-a/history/h1').set(reglee('c1', 3 * H, 2 * H)),
    db.doc('clients/store-a/history/h2').set(reglee('c1', 3 * JOUR, 3 * JOUR - 30 * MIN, { type: 'Retrait', statut: 'Payé par Cash' })),
    db.doc('clients/store-a/history/h3').set({ clientId: 'c1', type: 'Dépôt', montant: 1000, statut: 'Validée', createdAt: ilYa(H), directValidation: true }),
    db.doc('clients/store-a/history/h4').set(reglee('c1', 5 * H, 4 * H, { type: 'Remb. siège', statut: 'Validée' })),
    db.doc('clients/store-b/history/h5').set(reglee('ancienne', 2 * H, 2 * H - 10 * MIN)),
    db.doc('clients/store-a/history/h6').set(reglee('c1', 6 * H, 5 * H, { statsMesure: MARQUE_SERVEUR })),
    db.doc('clients/store-a/history/h7').set(reglee('c1', 7 * H, 6 * H, { statut: 'Supprimée' })),
    db.doc('clients/store-a/history/h8').set(reglee('c1', 8 * H, 7 * H, { reopenedFromHistoryId: 'h0' })),
    db.doc('clients/store-a/history/h9').set(reglee('c1', 430 * JOUR, 429 * JOUR)),
  ])
}, 30000)

const lancer = (...options) => {
  const env = { ...process.env, GCLOUD_PROJECT: PROJECT }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  return spawnSync(process.execPath, ['scripts/rattraperStatsClients.mjs', ...options], { env, encoding: 'utf8', timeout: 120_000 })
}
const lire = async (chemin) => (await db.doc(chemin).get())

describe('TC-536 — le rapport', { timeout: 120_000 }, () => {
  it('[TC-536-01] le rapport n’écrit rien et compte juste', async () => {
    const r = lancer('--toutes')
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('store-a : 6 lues, 2 à rattraper, 1 fiche(s)')
    expect(r.stdout).toContain('store-b : 1 lues, 1 à rattraper, 1 fiche(s)')
    expect(r.stdout).toContain('Total : 7 lues, 3 à rattraper, 2 fiche(s), 5 écriture(s) prévue(s)')
    expect((await db.collection('statsClients').get()).size).toBe(0)
    expect((await lire('clients/store-a/history/h1')).data().statsMesure).toBeUndefined()
  })

  it('[TC-536-07] refus sans --boutique ni --toutes', () => {
    const r = lancer()
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('--boutique=<id> ou --toutes')
  })
})

describe('TC-536 — l’exécution', { timeout: 120_000 }, () => {
  it('[TC-536-02] l’exécution rattrape et marque, sans toucher updatedAt', async () => {
    const r = lancer('--toutes', '--execute')
    expect(r.status, r.stderr).toBe(0)

    const c1 = (await lire('statsClients/c1')).data()
    expect(c1.jours[cleJour(new Date(Date.now() - 2 * H))].depot).toMatchObject({ n: 1, sommeMs: H })
    expect(c1.jours[cleJour(new Date(Date.now() - 3 * JOUR + 30 * MIN))].retrait).toMatchObject({ n: 1, sommeMs: 30 * MIN })

    for (const chemin of ['clients/store-a/history/h1', 'clients/store-a/history/h2', 'clients/store-b/history/h5']) {
      const ligne = (await lire(chemin)).data()
      expect(ligne.statsMesure, chemin).toBeTruthy()
      expect(ligne.updatedAt.toMillis(), chemin).toBe(MAJ.toMillis())
    }
    for (const chemin of ['clients/store-a/history/h3', 'clients/store-a/history/h4', 'clients/store-a/history/h7', 'clients/store-a/history/h8', 'clients/store-a/history/h9']) {
      expect((await lire(chemin)).data().statsMesure, chemin).toBeUndefined()
    }
  })

  it('[TC-536-03] relancé, il ne compte rien deux fois', async () => {
    lancer('--toutes', '--execute')
    const avant = (await lire('statsClients/c1')).data()
    const r = lancer('--toutes', '--execute')
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('Total : 7 lues, 0 à rattraper')
    expect((await lire('statsClients/c1')).data().jours).toEqual(avant.jours)
  })

  it('[TC-536-04] une ligne déjà marquée par le serveur est sautée', async () => {
    lancer('--toutes', '--execute')
    expect((await lire('clients/store-a/history/h6')).data().statsMesure).toEqual(MARQUE_SERVEUR)
    const depot = (await lire('statsClients/c1')).data().mois[cleJour(new Date(Date.now() - 2 * H)).slice(0, 7)].depot
    expect(depot.n).toBe(1)
  })

  it('[TC-536-05] l’ancienne fiche d’une réunion va à la gardée', async () => {
    lancer('--toutes', '--execute')
    expect((await lire('clients/store-b/history/h5')).data().statsMesure.fiche).toBe('gardee')
    expect((await lire('statsClients/gardee')).exists).toBe(true)
    expect((await lire('statsClients/ancienne')).exists).toBe(false)
  })

  it('[TC-536-06] le plafond coupe et dit comment reprendre', async () => {
    const premier = lancer('--boutique=store-a', '--plafond=2', '--execute')
    expect(premier.status, premier.stderr).toBe(0)
    const reprise = premier.stdout.match(/--depuis-ligne=(\S+)/)
    expect(reprise, premier.stdout).toBeTruthy()

    const second = lancer('--boutique=store-a', `--depuis-ligne=${reprise[1]}`, '--execute')
    expect(second.status, second.stderr).toBe(0)
    expect(second.stdout).not.toContain('--depuis-ligne=')
    expect((await lire('clients/store-a/history/h1')).data().statsMesure).toBeTruthy()
    expect((await lire('clients/store-a/history/h2')).data().statsMesure).toBeTruthy()
  })

  it('[TC-536-08] --toutes coupé par le plafond reprend à sa boutique et à sa ligne, sans relire les autres', async () => {
    const premier = lancer('--toutes', '--plafond=2', '--execute')
    expect(premier.status, premier.stderr).toBe(0)
    const reprise = premier.stdout.match(/Pour reprendre : node scripts\/rattraperStatsClients\.mjs (.+) --execute/)
    expect(reprise?.[1], premier.stdout).toMatch(/^--toutes --depuis-boutique=store-a --depuis-ligne=clients\/store-a\/history\/\S+$/)

    const second = lancer(...reprise[1].split(' '), '--execute')
    expect(second.status, second.stderr).toBe(0)
    expect(second.stdout).toContain('store-a : 4 lues')
    expect(second.stdout).toContain('store-b : 1 lues, 1 à rattraper')
    expect(second.stdout).not.toContain('Pour reprendre')
    expect((await lire('statsClients/gardee')).exists).toBe(true)
  })

  it('[TC-536-09] --depuis-boutique : avec --toutes seulement, et une boutique qui existe', () => {
    const seule = lancer('--boutique=store-a', '--depuis-boutique=store-a')
    expect(seule.status).toBe(1)
    expect(seule.stderr).toContain('--depuis-boutique ne va qu’avec --toutes')
    const inconnue = lancer('--toutes', '--depuis-boutique=store-z')
    expect(inconnue.status).toBe(1)
    expect(inconnue.stderr).toContain('store-z')
  })
})

/**
 * TC-478 — L'historique d'une fiche réunie lit aussi ses anciennes fiches
 * (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md,
 * « L'historique de la fiche gardée »).
 *
 * La réunion n'écrit aucune opération : chacune garde le `clientId` de sa
 * fiche, supprimée depuis. Sans cette lecture, l'historique de la fiche gardée
 * paraîtrait vide du passé de la personne.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { listClientHistoryHandler } from '../../functions/src/clients/listClientHistory.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const a = (heure) => Timestamp.fromMillis(Date.UTC(2026, 11, 1, heure, 0))
const operation = (clientId, heure, over = {}) => ({ clientId, type: 'Dépôt', montant: 1000, statut: 'Validée', createdAt: a(heure), operatorName: 'Awa', ...over })

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('users/u-caissiere').set({ role: 'member', storeId: 'store-a', active: true, name: 'Awa' }),
    db.doc('stores/store-a').set({ name: 'C2EGF OUAGA', active: true }),
    db.doc('stores/store-b').set({ name: 'C2EGF BOBO', active: true }),
    db.doc('globalClients/gardee').set({ nom: 'TRAORE', prenom: 'Moussa', anciennesFiches: ['ancienne'] }),
    db.doc('globalClients/seule').set({ nom: 'KONE', prenom: 'Ali' }),
    db.doc('clients/store-a/history/h1').set(operation('gardee', 9)),
    db.doc('clients/store-a/history/h2').set(operation('ancienne', 8)),
    db.doc('clients/store-b/history/h3').set(operation('ancienne', 7)),
    db.doc('clients/store-a/history/h4').set(operation('autre', 10)),
    db.doc('clients/store-a/history/h5').set(operation('seule', 6)),
    db.doc('clients/store-a/drafts/d1').set(operation('ancienne', 11, { statut: 'Non Terminées', montantPaye: 0 })),
  ])
}, 30000)

const appel = (clientId, curseur, taillePage) => listClientHistoryHandler(
  { auth: { uid: 'u-caissiere' }, data: { clientId, ...(curseur ? { curseur } : {}) } },
  { db, ...(taillePage ? { taillePage } : {}) },
)

describe('TC-478 — l’historique d’une fiche réunie', () => {
  it('[TC-478-01] les opérations des anciennes fiches sont dans la page et dans les totaux', async () => {
    const r = await appel('gardee')
    expect(r.lignes.map((l) => l.id)).toEqual(['h1', 'h2', 'h3'])
    expect(r.totaux.operations).toBe(3)
    expect(r.totaux.parBoutique.map((b) => [b.storeId, b.operations])).toEqual([['store-a', 2], ['store-b', 1]])
  })

  it('[TC-478-02] la pagination traverse les fiches : chaque opération une fois, dans l’ordre', async () => {
    const vues = []
    let curseur = null
    for (let tour = 0; tour < 6; tour += 1) {
      const r = await appel('gardee', curseur, 1)
      vues.push(...r.lignes.map((l) => l.id))
      if (!r.encore) break
      curseur = r.curseurSuivant
    }
    expect(vues).toEqual(['h1', 'h2', 'h3'])
  })

  it('[TC-478-03] une non terminée d’une ancienne fiche est en cours', async () => {
    const r = await appel('gardee')
    expect(r.enCours.map((l) => l.id)).toEqual(['d1'])
    expect(r.totaux.nbEnAttente).toBe(1)
  })

  it('[TC-478-04] une fiche sans anciennes fiches, ou absente : comme avant', async () => {
    const seule = await appel('seule')
    expect(seule.lignes.map((l) => l.id)).toEqual(['h5'])
    expect(seule.totaux.operations).toBe(1)
    const absente = await appel('ancienne')
    expect(absente.lignes.map((l) => l.id)).toEqual(['h2', 'h3'])
  })

  // Relecture de la branche, M5 : la fiche est relue, et 'a/b' serait un chemin
  // de collection. Refusé net, comme commandeSim, au lieu d'une erreur interne.
  it('[TC-478-05] un identifiant qui contient « / » est refusé', async () => {
    await expect(appel('globalClients/x')).rejects.toMatchObject({ code: 'INVALID_CLIENT_ID' })
  })
})

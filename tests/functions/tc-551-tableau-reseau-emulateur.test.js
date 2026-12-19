/**
 * TC-551 — Les chiffres du tableau réseau contre le VRAI émulateur Firestore.
 *
 * TC-553 vérifie les appels du service, Firestore simulé. Ici, les requêtes
 * décrites par `requetesBoutique()` — celles que le service exécute — tournent
 * sur l'émulateur (Admin SDK, même garde que TC-485), et leurs réponses
 * passent par `combinerBoutique()` et `resumerReseau()` — la même arithmétique
 * que l'écran.
 *
 * Spec : docs/superpowers/specs/2026-12-19-tableau-reseau-design.md, « Les
 * chiffres, exactement ».
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, AggregateField } from 'firebase-admin/firestore'
import { combinerBoutique, requetesBoutique, resumerReseau } from '../../src/utils/tableauReseau.js'

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Valeur reçue : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

const BOUTIQUES = ['tr-a', 'tr-b']
const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

beforeEach(async () => {
  await Promise.all(BOUTIQUES.flatMap((b) => [effacer(`clients/${b}/history`), effacer(`clients/${b}/drafts`)]))
}, 30000)

// Un jour passé qu'aucun autre test n'utilise (même parti que TC-485).
const JOUR = { type: 'jour', cle: '2024-02-29' }
const MOIS = { type: 'mois', cle: '2024-02' }
const mesure = (ms, jour = '2024-02-29', type = 'retrait') => ({ type, ms, jour, mois: jour.slice(0, 7), fiche: 'agent-1' })
const passage = (depot, jour = '2024-02-29') => ({ jour, mois: jour.slice(0, 7), depot })

async function semer() {
  const l = (chemin, data) => db.doc(chemin).set(data)
  await Promise.all([
    // tr-a : deux retraits payés ce jour-là (30 min, 90 min), un dépôt mesuré, un retrait d'un autre jour.
    l('clients/tr-a/history/r1', { type: 'Retrait', statut: 'Validée', statsMesure: mesure(1_800_000) }),
    l('clients/tr-a/history/r2', { type: 'Retrait', statut: 'Validée', statsMesure: mesure(5_400_000) }),
    l('clients/tr-a/history/d1', { type: 'Dépôt', statut: 'Validée', statsMesure: mesure(600_000, '2024-02-29', 'depot') }),
    l('clients/tr-a/history/r3', { type: 'Retrait', statut: 'Validée', statsMesure: mesure(9_000_000, '2024-02-10') }),
    // tr-b : un dépôt en banque en attente, un retrait en banque validé, un annulé (sans marque), un passage du 10.
    l('clients/tr-b/drafts/b1', { type: 'Banque', operation: 'depot', statut: 'Non Terminées', passageBanque: passage(1) }),
    l('clients/tr-b/history/b2', { type: 'Banque', operation: 'retrait', statut: 'Validée', passageBanque: passage(0) }),
    l('clients/tr-b/history/b3', { type: 'Banque', operation: 'depot', statut: 'Supprimée' }),
    l('clients/tr-b/history/b4', { type: 'Banque', operation: 'depot', statut: 'Validée', passageBanque: passage(1, '2024-02-10') }),
  ])
}

async function chiffres(storeId, periode) {
  const resultats = new Map()
  for (const r of requetesBoutique(storeId, periode, { banque: true })) {
    let base = db.collection(r.chemin)
    for (const [champ, op, valeur] of r.filtres) base = base.where(champ, op, valeur)
    const snap = await base.aggregate({ nombre: AggregateField.count(), somme: AggregateField.sum(r.somme) }).get()
    resultats.set(r.cle, { ok: true, ...snap.data() })
  }
  return combinerBoutique(resultats, { banque: true })
}

describe('TC-551 — les chiffres sur l’émulateur', () => {
  it('[TC-551-01] la moyenne des paiements de retrait d’une boutique, ce jour-là', async () => {
    await semer()
    expect((await chiffres('tr-a', JOUR)).paiement).toEqual({ nombre: 2, sommeMs: 7_200_000, moyenneMs: 3_600_000, badge: 'bon' })
  })

  it('[TC-551-02] les passages à la banque : en attente et validés, sans les annulés', async () => {
    await semer()
    expect((await chiffres('tr-b', JOUR)).banque).toEqual({ passages: 2, depots: 1, retraits: 1 })
  })

  it('[TC-551-03] un mois compte tout le mois, et seulement lui', async () => {
    await semer()
    expect((await chiffres('tr-a', MOIS)).paiement.nombre).toBe(3)
    expect((await chiffres('tr-b', MOIS)).banque).toEqual({ passages: 3, depots: 2, retraits: 1 })
    const mars = await chiffres('tr-b', { type: 'mois', cle: '2024-03' })
    expect(mars.banque).toEqual({ passages: 0, depots: 0, retraits: 0 })
    expect(mars.paiement.moyenneMs).toBeNull()
  })

  it('[TC-551-04] tout le réseau, ce jour-là', async () => {
    await semer()
    const reseau = resumerReseau([await chiffres('tr-a', JOUR), await chiffres('tr-b', JOUR)], { banque: true })
    expect(reseau).toEqual({ complet: true, paiement: { moyenneMs: 3_600_000, badge: 'bon' }, banque: { passages: 2, depots: 1, retraits: 1 } })
  })
})

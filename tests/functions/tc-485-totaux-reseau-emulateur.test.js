/**
 * TC-485 — Les totaux du réseau contre le VRAI émulateur Firestore.
 *
 * TC-484 vérifie les appels du service, Firestore simulé. Ici, les requêtes
 * décrites par `requetesTotaux()` — celles que le service exécute — tournent
 * sur l'émulateur (Admin SDK, même garde que TC-273), et leurs réponses
 * passent par `combinerTotaux()` — la même arithmétique que le service.
 *
 * Le jeu mêle validées (`history`) et non terminées (`drafts`), sur deux
 * boutiques, avec tout ce qui ne doit pas compter : annulée, supprimée,
 * ravitaillement, remb. siège, et une opération de la veille. La ligne sans
 * `statut` compte (l'application la traite comme « Validée », voir TC-273).
 *
 * Vérité terrain : ca = 181 000 ; dépôts = 3 pour 151 000 ; retraits = 1 pour 30 000.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp, AggregateField } from 'firebase-admin/firestore'
import { requetesTotaux, combinerTotaux, resultatsEnMemoire } from '../../src/utils/totauxReseau.js'

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (!PROJECT_ID) throw new Error('SÉCURITÉ : GCLOUD_PROJECT non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Valeur reçue : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

const BOUTIQUES = ['tdb-a', 'tdb-b']
const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

beforeEach(async () => {
  await Promise.all(BOUTIQUES.flatMap((b) => [effacer(`clients/${b}/history`), effacer(`clients/${b}/drafts`)]))
}, 30000)

// ⚠ UN JOUR PASSÉ QU'AUCUN AUTRE TEST N'UTILISE. Les agrégations portent sur
//   tout le collection-group, toutes boutiques confondues, et l'émulateur est
//   partagé par la suite : d'autres tests écrivent des opérations « maintenant ».
//   Sur la date du jour, TC-485 les comptait (mesuré : 2 dépôts de plus dans
//   `npm run test:functions`, aucun quand il tournait seul). Même parti que
//   TC-273 (une date passée fixe).
const DEBUT = new Date('2024-02-29T00:00:00.000Z')
const FIN = new Date('2024-03-01T00:00:00.000Z')
const AUJOURDHUI = Timestamp.fromDate(new Date('2024-02-29T10:00:00.000Z'))
const HIER = Timestamp.fromDate(new Date('2024-02-28T10:00:00.000Z'))

async function semer() {
  const l = (chemin, data) => db.doc(chemin).set({ createdAt: AUJOURDHUI, ...data })
  await Promise.all([
    l('clients/tdb-a/history/depot', { type: 'Dépôt', statut: 'Validée', montant: 100000 }),
    l('clients/tdb-a/drafts/depot-nt', { type: 'Dépôt', statut: 'Non Terminées', montant: 50000 }),
    l('clients/tdb-b/history/retrait', { type: 'Retrait', statut: 'Payé par Cash', montant: 30000 }),
    l('clients/tdb-b/history/depot-annule', { type: 'Dépôt', statut: 'Annulée', montant: 9000 }),
    l('clients/tdb-a/history/retrait-supprime', { type: 'Retrait', statut: 'Supprimée', montant: 7000 }),
    l('clients/tdb-b/history/ravitaillement', { type: 'Ravitaillement', statut: 'Validée', montant: 2000000 }),
    l('clients/tdb-a/history/remb-siege', { type: 'Remb. siège', statut: 'Validée', montant: 40000 }),
    l('clients/tdb-b/history/sans-statut', { type: 'Dépôt', montant: 1000 }),
    l('clients/tdb-a/history/depot-hier', { type: 'Dépôt', statut: 'Validée', montant: 5000, createdAt: HIER }),
  ])
}

async function executer({ groupe, type, statut }) {
  let q = db.collectionGroup(groupe).where('createdAt', '>=', DEBUT).where('createdAt', '<', FIN)
  if (statut) q = q.where('statut', '==', statut)
  if (type) q = q.where('type', '==', type)
  const snap = await q.aggregate({ nombre: AggregateField.count(), montant: AggregateField.sum('montant') }).get()
  const { nombre, montant } = snap.data()
  return { ok: true, nombre, montant }
}

describe('TC-485 — totaux du réseau sur l’émulateur', () => {
  it('[TC-485-01] validées et non terminées, sans ce qui ne compte pas', async () => {
    await semer()
    const resultats = new Map()
    for (const r of requetesTotaux()) resultats.set(r.cle, await executer(r))
    expect(combinerTotaux(resultats)).toEqual({
      ca: 181000,
      depots: { nombre: 3, montant: 151000 },
      retraits: { nombre: 1, montant: 30000 },
      incomplet: false,
    })
  }, 60000)

  // L'espace du patron ne demande plus les 27 agrégations `drafts` : il les
  // calcule sur les non terminées qu'il tient déjà (`resultatsEnMemoire`).
  // Firestore est ici la vérité : mêmes clés, mêmes nombres, cas tordus compris.
  it('[TC-485-02] non terminées : le calcul en mémoire donne les nombres de Firestore', async () => {
    await semer()
    const l = (id, data) => db.doc(`clients/tdb-b/drafts/${id}`).set(data)
    const nt = { type: 'Dépôt', statut: 'Non Terminées', montant: 700, createdAt: AUJOURDHUI }
    await Promise.all([
      l('debut-pile', { ...nt, createdAt: Timestamp.fromDate(DEBUT) }),
      l('fin-pile', { ...nt, createdAt: Timestamp.fromDate(FIN) }),
      l('hier', { ...nt, createdAt: HIER }),
      l('sans-date', { type: nt.type, statut: nt.statut, montant: 800 }),
      l('montant-texte', { ...nt, montant: '900' }),
      l('sans-montant', { type: 'Retrait', statut: nt.statut, createdAt: AUJOURDHUI }),
      l('sans-statut', { type: 'Dépôt', montant: 1100, createdAt: AUJOURDHUI }),
      l('annulee', { ...nt, statut: 'Annulée', montant: 1300 }),
      l('supprimee', { ...nt, type: 'Retrait', statut: 'Supprimée', montant: 1700 }),
      l('remb-siege', { ...nt, type: 'Remb. siège', montant: 1900 }),
      l('ravitaillement', { ...nt, type: 'Ravitaillement', montant: 2300 }),
    ])
    const lignes = (await db.collectionGroup('drafts').get()).docs.map((d) => ({ id: d.id, ...d.data() }))
    const attendus = []
    for (const r of requetesTotaux().filter((q) => q.groupe === 'drafts')) attendus.push([r.cle, await executer(r)])
    expect([...resultatsEnMemoire(lignes, { debut: DEBUT, fin: FIN })]).toEqual(attendus)
    expect(attendus.some(([, r]) => r.nombre > 0 && r.montant > 0)).toBe(true)
  }, 60000)
})

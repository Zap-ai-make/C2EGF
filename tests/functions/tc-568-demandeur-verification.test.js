/**
 * TC-568 — Le badge de qui demande (`demandeur.verification`), figé sur la
 *   demande, l'opération et la tranche de règlement.
 *
 * Contrat : demande-operation v14 §15.2, corrections C11 et C12 (dépôt Oxygen,
 * commit 5af2477). Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.5.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { demandeurRendu, sansTraceDeLaDemande } from '../../functions/src/oxygen/demande.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
  return db.doc('chauffe/x').get()
}, 60000)
afterAll(async () => { await deleteApp(app) })

const T0 = Date.UTC(2026, 11, 23, 9, 0)
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF', remboursement: true }
const appel = (corps) => traiterDemandeOxygen(corps, { db, Timestamp, maintenant: () => T0, oxygen: OXYGEN })

const MULTI = { distributeurId: 'c2egf', compteOxygen: 'ox-3', liaison: 'L3' }
const GERANTE = { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' }
const PATRON = { compte: 'ox-3', personne: 'ox-3', nom: 'Issa Ouedraogo', titre: 'Patron' }
const BADGE_GERANTE = { statut: 'verifie', base: 'pieceSeule' }
const STORE = 'b1'
const UID = 'caisse-b1'

const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1 }
const POS_PRINCIPALE = { ...POS, sim: { codeAgent: '1234567', numeroAgent: '' } }
const POS_S2 = { ...POS, sim: { codeAgent: '', numeroAgent: '76445566' } }
const FICHE = {
  nom: 'OUEDRAOGO', prenom: 'Issa', numeroIdentite: 'B12345678', codeAgent: '1234567', numeroAgent: '', orange: '1234567',
  sims: [{ id: 'principale', codeAgent: '1234567', numeroAgent: '' }, { id: 's2', codeAgent: '', numeroAgent: '76445566' }],
  identifiantsAgent: ['1234567', '76445566'],
  personneAPrevenir: { nom: 'ZONGO ADAMA', numero: '70556677' },
  oxygen: {
    declare: { prevenir: { nom: 'ZONGO ADAMA', numero: '70556677' } },
    lecture: { nom: 'OUEDRAOGO', prenoms: 'ISSA', numero: 'B12345678', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1 },
    positions: { principale: POS_PRINCIPALE, s2: POS_S2 },
  },
}

const demander = (over = {}) => appel({
  action: 'demander', ...MULTI, boutiqueId: STORE, sens: 'depot', reseau: 'Orange', montant: 5000,
  saisieLe: T0 - 5000, cle: 'k-1', code: '76445566', ...over,
})
const demandeDoc = async (cle) => (await db.doc(`clients/${STORE}/demandesAgent/${cle}`).get()).data()

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('liaisonsOxygen/L3').set({ compteOxygen: 'ox-3', distributeurId: 'c2egf', clientId: 'c3', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null }),
    db.doc('globalClients/c3').set(FICHE),
    db.doc('identitesClients/B12345678').set({ fiches: ['c3'] }),
    db.doc('identitesClients/_etat').set({ complet: true }),
    db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique 1' }),
    db.doc(`users/${UID}`).set({ role: 'member', active: true, storeId: STORE, name: 'Caissière', email: 'c@c2egf.test' }),
    db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 100_000, liquidite: 50_000 } } }),
    db.doc(`clients/${STORE}/drafts/op-s2`).set({
      type: 'Dépôt', montant: 20_000, clientId: 'c3', client: { nom: 'OUEDRAOGO', prenom: 'Issa' }, code: '76445566',
      reseau: 'Orange', statut: 'Non Terminées', storeId: STORE, createdAt: Timestamp.fromMillis(T0 - 500),
    }),
  ])
}, 30000)

describe('TC-568 — le badge de qui demande', () => {
  it('[TC-568-01] une gérante : le badge d’Oxygen, gardé tel quel ; une autre base, 400', async () => {
    const { statut, corps } = await demander({ demandeur: { ...GERANTE, verification: BADGE_GERANTE } })
    expect(statut).toBe(200)
    expect(corps.demande.demandeur).toEqual({ ...GERANTE, verification: BADGE_GERANTE })
    expect((await demandeDoc('k-1')).demandeur).toEqual({ ...GERANTE, verification: BADGE_GERANTE })

    const mauvaise = await demander({ cle: 'k-2', demandeur: { ...GERANTE, verification: { statut: 'verifie', base: 'pieceEtFiche' } } })
    expect(mauvaise.statut).toBe(400)
    expect(await demandeDoc('k-2')).toBeUndefined()
  })

  it('[TC-568-02] le patron : ce qu’Oxygen envoie est ignoré, le CRM pose le badge de la fiche', async () => {
    const { statut, corps } = await demander({ demandeur: { ...PATRON, verification: 'nimporte' } })
    expect(statut).toBe(200)
    const attendu = { ...PATRON, verification: { statut: 'verifie', base: 'pieceEtFiche' } }
    expect(corps.demande.demandeur).toEqual(attendu)
    expect((await demandeDoc('k-1')).demandeur).toEqual(attendu)
  })

  it('[TC-568-02b] le patron, fiche qui ne concorde pas : non vérifié, sans raison ni heure', async () => {
    await db.doc('globalClients/c3').update({ nom: 'TRAORE' })
    const { corps } = await demander({ demandeur: PATRON })
    expect(corps.demande.demandeur.verification).toEqual({ statut: 'nonVerifie', base: 'pieceEtFiche' })
  })

  it('[TC-568-03] sans `demandeur`, pas de badge', async () => {
    await demander()
    expect(await demandeDoc('k-1')).not.toHaveProperty('demandeur')
  })

  it('[TC-568-04] rejouée après une correction de fiche : le badge reste celui du moment de la demande', async () => {
    await demander({ demandeur: PATRON })
    await db.doc('globalClients/c3').update({ nom: 'TRAORE' })
    const { corps } = await demander({ demandeur: PATRON })
    expect(corps.demande.demandeur.verification.statut).toBe('verifie')
  })

  it('[TC-568-05] acceptée : l’opération et la tranche le gardent ; les journaux, jamais', async () => {
    await demander({ demandeur: PATRON })
    await appel({
      action: 'rembourser', ...MULTI, boutiqueId: STORE, operationId: 'op-s2', montant: 1000, mode: 'Cash',
      saisieLe: T0 - 2000, cle: 'r-1', code: '76445566', demandeur: { ...GERANTE, verification: BADGE_GERANTE },
    })
    const call = (data) => storeTransactionCommandHandler({ auth: { uid: UID }, data }, { db, FieldValue, logWriter: () => {} })
    await call({ action: 'acceptAgentRequest', demandeId: 'k-1', statut: 'Validée' })
    await call({ action: 'acceptAgentRequest', demandeId: 'r-1', statut: 'Validée' })

    const operation = (await db.doc(`clients/${STORE}/history/k-1`).get()).data()
    expect(operation.demandeur).toEqual({ ...PATRON, verification: { statut: 'verifie', base: 'pieceEtFiche' } })
    const tranche = (await db.doc(`clients/${STORE}/drafts/op-s2`).get()).data().reglements[0]
    expect(tranche.demandeur).toEqual({ ...GERANTE, verification: BADGE_GERANTE })

    expect(sansTraceDeLaDemande({ demandeur: operation.demandeur, reglements: [tranche] })).toEqual({ reglements: [expect.not.objectContaining({ demandeur: expect.anything() })] })
  })

  it('[TC-568-05b] le rendu ne laisse passer qu’un badge bien formé', () => {
    expect(demandeurRendu({ ...GERANTE, verification: BADGE_GERANTE })).toEqual({ ...GERANTE, verification: BADGE_GERANTE })
    expect(demandeurRendu({ ...GERANTE, verification: { statut: 'oui', base: 'pieceSeule' } })).toEqual(GERANTE)
    expect(demandeurRendu({ ...GERANTE, verification: { statut: 'verifie', base: 'pieceSeule', raison: 'x' } }))
      .toEqual({ ...GERANTE, verification: BADGE_GERANTE })
    expect(demandeurRendu(GERANTE)).toEqual(GERANTE)
  })

  it('[TC-568-06] le patron dont la fiche n’existe plus : pas de badge', async () => {
    await db.doc('globalClients/c3').delete()
    const { corps } = await appel({
      action: 'rembourser', ...MULTI, boutiqueId: STORE, operationId: 'op-s2', montant: 1000, mode: 'Cash',
      saisieLe: T0 - 2000, cle: 'r-2', demandeur: PATRON,
    })
    expect(corps.ok).toBe(true)
    expect(corps.demande.demandeur).toEqual(PATRON)
  })
})

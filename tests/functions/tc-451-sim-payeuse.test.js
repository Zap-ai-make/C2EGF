/**
 * TC-451 — Une SIM paie le crédit d'une autre SIM de la fiche (`rembourser`).
 *   Handlers avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Spec : docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * « Une SIM paie le crédit d'une autre (2026-12-10) ».
 *
 * Comportement protégé :
 *   code     : la SIM qui paie — une SIM actuellement sur la fiche, ou le code
 *              de la ligne elle-même ; sinon code_inconnu, et rien ne s'écrit.
 *   payePar  : gardé sur la demande — le code de la SIM qui paie, à défaut
 *              son numéro (demandé par l'utilisateur le 2026-12-11) — quand
 *              elle ne porte pas le code de la ligne ; jamais rendu à Oxygen.
 *   agent.code : la SIM du crédit, comme avant.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'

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

const T0 = Date.UTC(2026, 11, 10, 9, 0)
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF', remboursement: true }
const appel = (corps) => traiterDemandeOxygen(corps, { db, Timestamp, maintenant: () => T0, oxygen: OXYGEN })

const rembourser = (over = {}) => appel({
  action: 'rembourser', distributeurId: 'c2egf', compteOxygen: 'ox-3', liaison: 'L3', boutiqueId: 'b1',
  operationId: 'op-s2', montant: 1000, mode: 'Orange Money', saisieLe: T0 - 2000, cle: 'r-1', ...over,
})

const demandeDoc = async (cle) => (await db.doc(`clients/b1/demandesAgent/${cle}`).get()).data()
const nbDemandes = async () => (await db.collection('clients/b1/demandesAgent').get()).size

const credit = (code) => ({
  type: 'Dépôt', montant: 20_000, clientId: 'c3', client: { nom: 'OUEDRAOGO', prenom: 'Issa' }, reseau: 'Orange',
  statut: 'Non Terminées', createdAt: Timestamp.fromMillis(T0 - 500), storeId: 'b1', code,
})

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('liaisonsOxygen/L3').set({ compteOxygen: 'ox-3', distributeurId: 'c2egf', clientId: 'c3', debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null }),
    db.doc('globalClients/c3').set({
      nom: 'OUEDRAOGO', prenom: 'Issa', codeAgent: '1234567', numeroAgent: '70112233', orange: '1234567',
      sims: [{ id: 'principale', codeAgent: '1234567', numeroAgent: '70112233' }, { id: 's2', codeAgent: '', numeroAgent: '76445566' }],
      identifiantsAgent: ['1234567', '70112233', '76445566'],
    }),
    db.doc('stores/b1').set({ active: true, name: 'Boutique 1' }),
    db.doc('clients/b1/drafts/op-p').set(credit('1234567')),
    db.doc('clients/b1/drafts/op-s2').set(credit('76445566')),
    // La SIM 5550001 est partie de la fiche ; son crédit reste à payer.
    db.doc('clients/b1/drafts/op-parti').set(credit('5550001')),
  ])
}, 30000)

describe('TC-451 — une SIM paie le crédit d’une autre SIM de la fiche', () => {
  it('[TC-451-01] le crédit de la SIM 2, payé par la principale : accepté, payé par son code, rien de nouveau pour Oxygen', async () => {
    const { statut, corps } = await rembourser({ code: '1234567' })
    expect(statut).toBe(200)
    expect(corps).toMatchObject({ ok: true, demande: { code: '1234567', cibleId: 'op-s2' } })
    expect(corps.demande).not.toHaveProperty('payePar')
    expect(await demandeDoc('r-1')).toMatchObject({ payePar: '1234567', agent: { code: '76445566' } })
  })

  it('[TC-451-02] le crédit de la principale, payé par la SIM 2 ; payé par sa propre SIM, même par son numéro : pas de payePar', async () => {
    expect((await rembourser({ operationId: 'op-p', code: '76445566' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-1')).toMatchObject({ payePar: '76445566', agent: { code: '1234567' } })

    expect((await rembourser({ cle: 'r-2', operationId: 'op-p', code: '70112233', mode: 'Cash' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-2')).not.toHaveProperty('payePar')
  })

  it('[TC-451-03] le crédit d’une SIM partie : payé par une SIM restée (payePar), ou par son propre code (sans)', async () => {
    expect((await rembourser({ operationId: 'op-parti', code: '76445566' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-1')).toMatchObject({ payePar: '76445566' })

    expect((await rembourser({ cle: 'r-2', operationId: 'op-parti', code: '5550001', mode: 'Cash' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-2')).not.toHaveProperty('payePar')
  })

  it('[TC-451-04] un code ni sur la fiche ni celui de la ligne : code_inconnu, rien ne s’écrit', async () => {
    expect((await rembourser({ code: '9999999' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect(await nbDemandes()).toBe(0)
  })

  it('[TC-451-05] fiche supprimée : seul le code de la ligne paie, comme avant', async () => {
    await db.doc('globalClients/c3').delete()
    expect((await rembourser({ code: '1234567' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect(await nbDemandes()).toBe(0)
    expect((await rembourser({ cle: 'r-2', code: '76445566' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-2')).not.toHaveProperty('payePar')
  })

  // Choix de la relecture (M1) : `payePar` dit quelle SIM paie
  // dès que le code affiché sur la ligne ne le dit pas — même quand la ligne
  // est comptée à la SIM qui paie (sans code, ou code corrigé depuis).
  it('[TC-451-07] une ligne sans code : la SIM qui paie est dite, même la principale', async () => {
    await db.doc('clients/b1/drafts/op-sans').set(credit(''))
    expect((await rembourser({ operationId: 'op-sans', code: '1234567' })).corps.ok).toBe(true)
    expect(await demandeDoc('r-1')).toMatchObject({ payePar: '1234567' })
  })

  it('[TC-451-06] la même clé rejouée rend la même demande, sans doublon', async () => {
    const premiere = await rembourser({ code: '1234567' })
    const rejouee = await rembourser({ code: '1234567' })
    expect(rejouee.corps).toEqual(premiere.corps)
    expect(await nbDemandes()).toBe(1)
    expect(await demandeDoc('r-1')).toMatchObject({ payePar: '1234567' })
  })
})

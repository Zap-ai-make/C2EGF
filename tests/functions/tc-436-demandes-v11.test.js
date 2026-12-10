/**
 * TC-436 — Les demandes d'agent en version 11 : la SIM, le point de vente et
 * qui demande.
 *   Handlers avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\demande-operation.md, version 11, §12.2 ;
 * corrections B du CRM (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md).
 *
 * Comportement protégé :
 *   code         : une SIM de la fiche (code ou numéro), sinon code_inconnu ;
 *                  obligatoire quand la fiche en a plusieurs ; pour rembourser,
 *                  la SIM qui paie (TC-451).
 *   pointDeVente, demandeur : gardés et rendus tels qu'arrivés ; une forme
 *                  fausse est une panne de l'appelant (400) et rien ne s'écrit.
 *   fiche à une SIM, sans code : comme avant.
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

const T0 = Date.UTC(2026, 11, 5, 9, 0)
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF', remboursement: true }
const appel = (corps) => traiterDemandeOxygen(corps, { db, Timestamp, maintenant: () => T0, oxygen: OXYGEN })

const UNE_SIM = { distributeurId: 'c2egf', compteOxygen: 'ox-1', liaison: 'L1' }
const MULTI = { distributeurId: 'c2egf', compteOxygen: 'ox-3', liaison: 'L3' }
const DEMANDEUR = { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' }

const demander = (qui, over = {}) => appel({
  action: 'demander', ...qui, boutiqueId: 'b1', sens: 'depot', reseau: 'Orange', montant: 5000, saisieLe: T0 - 5000, cle: 'k-1', ...over,
})
const rembourser = (over = {}) => appel({
  action: 'rembourser', ...MULTI, boutiqueId: 'b1', operationId: 'op-s2', montant: 1000, mode: 'Cash', saisieLe: T0 - 2000, cle: 'r-1', ...over,
})
const rembourserSiege = (over = {}) => appel({
  action: 'rembourserSiege', ...MULTI, boutiqueId: 'b1', montant: 3000, mode: 'Cash', saisieLe: T0 - 2000, cle: 's-1', ...over,
})

const demandeDoc = async (cle) => (await db.doc(`clients/b1/demandesAgent/${cle}`).get()).data()
const nbDemandes = async () => (await db.collection('clients/b1/demandesAgent').get()).size

const ligne = (over = {}) => ({
  type: 'Dépôt', montant: 20_000, clientId: 'c3', reseau: 'Orange', statut: 'Non Terminées',
  createdAt: Timestamp.fromMillis(T0 - 500), storeId: 'b1', ...over,
})

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const liaison = (compteOxygen, clientId) => ({ compteOxygen, distributeurId: 'c2egf', clientId, debutLe: Timestamp.fromMillis(T0 - 1000), finLe: null })
  await Promise.all([
    db.doc('liaisonsOxygen/L1').set(liaison('ox-1', 'c1')),
    db.doc('liaisonsOxygen/L3').set(liaison('ox-3', 'c3')),
    // Une fiche d'avant la séparation : une seule SIM, tout dans `orange`.
    db.doc('globalClients/c1').set({ nom: 'KABORE', prenom: 'Awa', orange: '70123456' }),
    db.doc('globalClients/c3').set({
      nom: 'OUEDRAOGO', prenom: 'Issa', codeAgent: '1234567', numeroAgent: '', orange: '1234567',
      sims: [{ id: 'principale', codeAgent: '1234567', numeroAgent: '' }, { id: 's2', codeAgent: '', numeroAgent: '76445566' }],
      identifiantsAgent: ['1234567', '76445566'],
    }),
    db.doc('stores/b1').set({ active: true, name: 'Boutique 1' }),
    db.doc('clients/b1/drafts/op-p').set(ligne({ code: '1234567' })),
    db.doc('clients/b1/drafts/op-s2').set(ligne({ code: '76445566' })),
    // Le code de la ligne a été corrigé depuis sur la fiche : la ligne compte à la principale.
    db.doc('clients/b1/drafts/op-corrige').set(ligne({ code: '5550000' })),
  ])
}, 30000)

describe('TC-436 — demander, rembourser, rembourserSiege en v11', () => {
  it('[TC-436-01] demander sur une SIM qui n’est pas la principale, avec le point de vente et qui demande', async () => {
    const { statut, corps } = await demander(MULTI, { code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    expect(statut).toBe(200)
    expect(corps.demande).toMatchObject({ id: 'k-1', code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    expect(await demandeDoc('k-1')).toMatchObject({
      agent: { nom: 'OUEDRAOGO', prenom: 'Issa', code: '76445566' }, code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR,
    })
  })

  it('[TC-436-02] une fiche à plusieurs SIM : sans code, ou un code qui n’est pas à elle, code_inconnu', async () => {
    expect((await demander(MULTI)).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect((await demander(MULTI, { code: '9999999' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect(await nbDemandes()).toBe(0)
  })

  it('[TC-436-03] une fiche ancienne à une SIM : sans code, comme avant ; avec son code, accepté ; un autre, refusé', async () => {
    const sans = await demander(UNE_SIM)
    expect(sans.corps.ok).toBe(true)
    expect(sans.corps.demande).not.toHaveProperty('code')
    expect((await demandeDoc('k-1')).agent.code).toBe('70123456')

    expect((await demander(UNE_SIM, { cle: 'k-2', code: '70123456' })).corps.demande).toMatchObject({ code: '70123456' })
    expect((await demander(UNE_SIM, { cle: 'k-3', code: '1234567' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
  })

  it('[TC-436-04] rembourser : une SIM de la fiche paie (spec 2026-12-10) ; une ligne au code corrigé compte à la principale', async () => {
    expect((await rembourser({ code: '76445566' })).corps).toMatchObject({ ok: true, demande: { code: '76445566' } })
    expect((await rembourser({ cle: 'r-2', operationId: 'op-p', code: '76445566' })).corps).toMatchObject({ ok: true })
    expect((await demandeDoc('r-2')).payePar).toBe('76445566')
    expect((await rembourser({ cle: 'r-5', operationId: 'op-p', code: '9999999', mode: 'Orange Money' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect((await rembourser({ cle: 'r-3', operationId: 'op-p', mode: 'Orange Money' })).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect((await rembourser({ cle: 'r-4', operationId: 'op-corrige', code: '1234567' })).corps).toMatchObject({ ok: true })
    // Le code affiché sur la ligne (5550000) ne dit pas d'où vient l'argent : `payePar` le dit (TC-451-07).
    expect(await demandeDoc('r-4')).toMatchObject({ agent: { code: '1234567' }, payePar: '1234567' })
  })

  it('[TC-436-05] rembourserSiege : le code est obligatoire sur une fiche à plusieurs SIM, et recopié', async () => {
    expect((await rembourserSiege()).corps).toEqual({ ok: false, raison: 'code_inconnu' })
    expect((await rembourserSiege({ code: '76445566', demandeur: DEMANDEUR })).corps).toMatchObject({ ok: true, demande: { code: '76445566', demandeur: DEMANDEUR } })
    expect((await demandeDoc('s-1')).agent.code).toBe('76445566')
  })

  it('[TC-436-06] une forme fausse est une panne de l’appelant : 400, et rien ne s’écrit', async () => {
    const fausses = [
      { demandeur: { ...DEMANDEUR, titre: 'Chef' } },
      { demandeur: { ...DEMANDEUR, nom: 'A'.repeat(81) } },
      { demandeur: { ...DEMANDEUR, photo: 'x' } },
      { demandeur: { compte: 'ox-g1', nom: 'Awa', titre: 'Gérante' } },
      { demandeur: 'Awa' },
      { pointDeVente: '' },
      { pointDeVente: '   ' },
      { pointDeVente: 'P'.repeat(41) },
      { code: '12a' },
      { code: 1234567 },
    ]
    for (const over of fausses) {
      expect((await demander(MULTI, { code: '76445566', ...over })).statut, JSON.stringify(over)).toBe(400)
    }
    expect(await nbDemandes()).toBe(0)
  })

  it('[TC-436-07] la même clé renvoyée rend la demande d’origine, avec ses trois champs', async () => {
    const premiere = await demander(MULTI, { code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    const seconde = await demander(MULTI, { code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    expect(seconde.corps).toEqual(premiere.corps)
    expect(await nbDemandes()).toBe(1)
  })

  it('[TC-436-08] un code court ou long que le CRM a rendu dans codes : la demande part', async () => {
    await db.doc('globalClients/c3').update({
      sims: [
        { id: 'principale', codeAgent: '1234567', numeroAgent: '' },
        { id: 's2', codeAgent: '', numeroAgent: '76445566' },
        { id: 's3', codeAgent: '123', numeroAgent: '2260076445566778' },
      ],
      identifiantsAgent: ['1234567', '76445566', '123', '2260076445566778'],
    })
    for (const [cle, code] of [['k-court', '123'], ['k-long', '2260076445566778']]) {
      const { statut, corps } = await demander(MULTI, { code, cle })
      expect(statut, code).toBe(200)
      expect(corps.demande).toMatchObject({ code })
    }
  })
})

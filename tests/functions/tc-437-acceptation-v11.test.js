import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'

/**
 * TC-437 — La caissière accepte une demande v11 : l'opération prend la SIM de
 * la demande, revérifiée sur la fiche, et garde le point de vente et qui l'a
 * faite (contrat demande-operation v11 §12.2 ;
 * docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md).
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'v11-caisse'
const STORE = 'v11-boutique'
const request = (data) => ({ auth: { uid: UID }, data })
const HIER = Date.UTC(2026, 11, 4, 10, 42)

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const DEMANDEUR = { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' }

const MULTI = {
  nom: 'OUEDRAOGO', prenom: 'Issa', codeAgent: '1234567', numeroAgent: '', orange: '1234567', telephone: '0102',
  sims: [{ id: 'principale', codeAgent: '1234567', numeroAgent: '' }, { id: 's2', codeAgent: '', numeroAgent: '76445566' }],
  identifiantsAgent: ['1234567', '76445566'],
}

const demande = (over = {}) => ({
  distributeurId: 'c2egf', compteOxygen: 'ox-3', liaisonId: 'L3', clientId: 'c3',
  agent: { nom: 'OUEDRAOGO', prenom: 'Issa', code: '76445566' },
  boutiqueId: STORE, boutiqueNom: 'Boutique V', sens: 'depot', reseau: 'Orange', montant: 30000,
  saisieLe: Timestamp.fromMillis(HIER), etat: 'en_attente', creeLe: Timestamp.fromMillis(HIER),
  reponduLe: null, reponduPar: null, operationId: null,
  code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR,
  ...over,
})

const credit = (over = {}) => ({
  type: 'Dépôt', montant: 20_000, clientId: 'c3', client: { nom: 'OUEDRAOGO', prenom: 'Issa' }, code: '76445566',
  reseau: 'Orange', statut: 'Non Terminées', storeId: STORE, createdAt: Timestamp.fromMillis(HIER), ...over,
})

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc(`users/${UID}`).set({ role: 'member', active: true, storeId: STORE, name: 'Caissière', email: 'c@c2egf.test' }),
    db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique V' }),
    db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 100_000, liquidite: 50_000 } } }),
    db.doc('globalClients/c3').set(MULTI),
    db.doc(`clients/${STORE}/demandesAgent/d-op`).set(demande()),
    db.doc(`clients/${STORE}/drafts/op-1`).set(credit()),
    db.doc(`clients/${STORE}/demandesAgent/r-1`).set(demande({ montant: 5000, nature: 'remboursement', cibleId: 'op-1', mode: 'Cash' })),
    db.doc(`clients/${STORE}/demandesAgent/s-1`).set(demande({ montant: 3000, nature: 'remb_siege', cibleId: null, mode: 'Cash' })),
  ])
}, 30000)

const call = (data) => storeTransactionCommandHandler(request(data), { db, FieldValue, logWriter: () => {} })
const accepter = (demandeId, statut = 'Validée') => call({ action: 'acceptAgentRequest', demandeId, statut })
const lire = async (chemin) => (await db.doc(`clients/${STORE}/${chemin}`).get()).data()
const audits = async () => (await db.collection(`clients/${STORE}/auditLogs`).get()).docs.map((d) => d.data())

describe('TC-437 — accepter une demande v11', () => {
  it('[TC-437-01] l’opération prend la SIM de la demande, et garde le point de vente et qui l’a faite', async () => {
    await accepter('d-op')
    expect(await lire('history/d-op')).toMatchObject({
      code: '76445566',
      client: { nom: 'OUEDRAOGO', prenom: 'Issa', codeAgent: '', numeroAgent: '76445566', orange: '76445566', simId: 's2' },
      pointDeVente: 'Tanghin 2',
      demandeur: DEMANDEUR,
    })
  })

  it('[TC-437-02] la SIM a quitté la fiche entre-temps : Accepter refusé, la demande attend, Rejeter marche', async () => {
    await db.doc('globalClients/c3').update({ sims: [MULTI.sims[0]], identifiantsAgent: ['1234567'] })
    await expect(accepter('d-op')).rejects.toMatchObject({
      code: 'STORE_TRANSACTION_INVALID', message: 'Cette SIM n’est plus sur la fiche : rejetez la demande.',
    })
    expect((await lire('demandesAgent/d-op')).etat).toBe('en_attente')
    await call({ action: 'rejectAgentRequest', demandeId: 'd-op' })
    expect((await lire('demandesAgent/d-op')).etat).toBe('rejetee')
  })

  it('[TC-437-03] un remboursement : la tranche garde qui l’a demandé', async () => {
    await accepter('r-1')
    expect((await lire('drafts/op-1')).reglements).toEqual([
      expect.objectContaining({ montant: 5000, mode: 'Cash', demandeId: 'r-1', demandeur: DEMANDEUR }),
    ])
  })

  it('[TC-437-04] un remboursement siège : la ligne prend la SIM, le point de vente et qui l’a demandé', async () => {
    await accepter('s-1')
    expect(await lire('drafts/s-1')).toMatchObject({ code: '76445566', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
  })

  it('[TC-437-05] une Non terminée née d’une demande, validée puis rouverte, garde le point de vente et qui l’a faite', async () => {
    await accepter('d-op', 'Non Terminées')
    expect(await lire('drafts/d-op')).toMatchObject({ pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    const { historyId } = await call({ action: 'validateDraft', draftId: 'd-op', direct: true })
    expect(await lire(`history/${historyId}`)).toMatchObject({ pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    const { draftId } = await call({ action: 'reopenHistory', historyId })
    expect(await lire(`drafts/${draftId}`)).toMatchObject({ demandeId: 'd-op', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
  })

  it('[TC-437-06] aucun journal ne garde le point de vente ni qui a demandé', async () => {
    await accepter('d-op')
    await accepter('r-1')
    await accepter('s-1')
    const journal = JSON.stringify(await audits())
    expect(journal).not.toContain('Tanghin')
    expect(journal).not.toContain('Ouédraogo')
    expect(journal).not.toContain('ox-g1')
  })

  it('[TC-437-08] les gestes suivants de la caissière ne le recopient pas non plus dans le journal', async () => {
    // Une Non terminée née d'une demande : modifiée, validée, corrigée, rouverte, mise à la corbeille.
    await accepter('d-op', 'Non Terminées')
    await call({ action: 'updateDraft', draftId: 'd-op', updates: { montant: 25_000 } })
    const { historyId } = await call({ action: 'validateDraft', draftId: 'd-op', direct: true })
    const { historyId: corrigee } = await call({ action: 'correctHistory', historyId, updates: { montant: 24_000 } })
    const { draftId } = await call({ action: 'reopenHistory', historyId: corrigee })
    await call({ action: 'trashDraft', draftId })
    // Une autre, supprimée tout de suite.
    await db.doc(`clients/${STORE}/demandesAgent/d-op2`).set(demande())
    await accepter('d-op2', 'Non Terminées')
    await call({ action: 'deleteDraft', draftId: 'd-op2' })
    // Un remboursement au siège : modifié, puis annulé.
    await accepter('s-1')
    await call({ action: 'updateSiegeRepayment', draftId: 's-1', updates: { montant: 2_500 } })
    await call({ action: 'trashSiegeRepayment', draftId: 's-1' })
    // Une ligne soldée par le remboursement d'un agent : sa tranche garde qui l'a demandé.
    // (Une vraie ligne porte sa date de saisie ; la réouverture la recopie.)
    await db.doc(`clients/${STORE}/drafts/op-1`).update({ date: '04/12/2026' })
    await db.doc(`clients/${STORE}/demandesAgent/r-tout`).set(demande({ montant: 20_000, nature: 'remboursement', cibleId: 'op-1', mode: 'Cash' }))
    await accepter('r-tout')
    await call({ action: 'reopenHistory', historyId: 'op-1' })

    const faits = (await audits()).map((a) => a.action)
    for (const geste of ['updateDraft', 'correctHistory', 'reopenHistory', 'trashDraft', 'deleteDraft', 'updateSiegeRepayment', 'trashSiegeRepayment']) {
      expect(faits).toContain(geste)
    }
    const journal = JSON.stringify(await audits())
    expect(journal).not.toContain('Tanghin')
    expect(journal).not.toContain('Ouédraogo')
    expect(journal).not.toContain('Gérante')
    expect(journal).not.toContain('ox-g1')
  })

  it('[TC-437-07] une demande d’avant la v11, sans code, s’accepte comme avant : la SIM principale', async () => {
    const { code: _code, pointDeVente: _pointDeVente, demandeur: _demandeur, ...ancienne } = demande({
      agent: { nom: 'OUEDRAOGO', prenom: 'Issa', code: '1234567' },
    })
    await db.doc(`clients/${STORE}/demandesAgent/d-ancienne`).set(ancienne)
    await accepter('d-ancienne')
    const operation = await lire('history/d-ancienne')
    expect(operation).toMatchObject({ code: '1234567', client: { codeAgent: '1234567', orange: '1234567' } })
    expect(operation).not.toHaveProperty('demandeur')
    expect(operation).not.toHaveProperty('pointDeVente')
  })
})

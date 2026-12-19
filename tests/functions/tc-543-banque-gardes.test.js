import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { addTransactionPaymentHandler } from '../../functions/src/settlements/addTransactionPayment.js'
import { addTransactionRefundHandler } from '../../functions/src/settlements/addTransactionRefund.js'
import { MESSAGE_GESTE_BANQUE, PAS_UNE_BANQUE } from '../../functions/src/storeTransactions/banque.js'

/**
 * TC-543 — les gestes génériques face à une ligne de banque
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « Les gardes »).
 *
 * Calqué sur TC-406 : un poste pas encore rechargé peut proposer « Modifier »,
 * « Annuler », « Valider » ou « Encaisser » d'agent sur cette ligne. Chacun
 * refuse par un code métier — définitif pour la file — sans toucher aux soldes
 * ni aux lignes. Et les commandes de la banque refusent toute autre ligne.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'bg-gerant'
const STORE = 'bg-boutique'
const DEPART = { stock: 300_000, liquidite: 1_250_000 }

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${UID}`).set({ role: 'store_admin', active: true, storeId: STORE, name: 'Awa', email: 'awa@c2egf.test' })
  await db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique BG', adminUid: UID, transfertsArgent: true })
  await db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { ...DEPART } } })
})

const deps = { db, FieldValue, logWriter: () => {} }
const call = data => storeTransactionCommandHandler({ auth: { uid: UID }, data }, { ...deps, db })
const payer = data => addTransactionPaymentHandler({ auth: { uid: UID }, data }, { ...deps, db })
const rembourser = data => addTransactionRefundHandler({ auth: { uid: UID }, data }, { ...deps, db })
const soldes = async () => (await db.doc(`clients/${STORE}/networkBalances/current`).get()).data().balances.Orange
const doc = async (sous, id) => (await db.doc(`clients/${STORE}/${sous}/${id}`).get())

const BANQUE = {
  type: 'Banque',
  operation: 'depot',
  montant: 500_000,
  montantTraite: 0,
  resteATraiter: 500_000,
  tranches: [],
  reseau: 'Orange',
  statut: 'Non Terminées',
  storeId: STORE,
}
/** Un dépôt en banque en attente du stock : `drafts/bq-1`. */
const poserBrouillon = () => db.doc(`clients/${STORE}/drafts/bq-1`).set(BANQUE)
/** Un dépôt en banque terminé : `history/bq-2`. */
const poserValidee = () => db.doc(`clients/${STORE}/history/bq-2`).set({ ...BANQUE, statut: 'Validée', montantTraite: 500_000, resteATraiter: 0 })

/** Un refus métier : le code dit à la file de ne pas renvoyer. */
const refusMetier = async (promesse) => {
  const erreur = await promesse.then(() => null, (e) => e)
  expect(erreur).toBeInstanceOf(Error)
  expect(erreur.code).toBe('STORE_TRANSACTION_INVALID')
  return erreur
}
const brouillonIntact = async () => {
  expect((await doc('drafts', 'bq-1')).data()).toMatchObject({ statut: 'Non Terminées', montant: 500_000, resteATraiter: 500_000 })
  expect(await soldes()).toEqual(DEPART)
}
const valideeIntacte = async () => {
  expect((await doc('history', 'bq-2')).data().statut).toBe('Validée')
  expect(await soldes()).toEqual(DEPART)
}

describe('TC-543 — les gestes génériques refusent une ligne de banque', () => {
  it('[TC-543-01] sur une ligne en attente : updateDraft, deleteDraft, validateDraft, trashDraft', async () => {
    await poserBrouillon()
    for (const data of [
      { action: 'updateDraft', draftId: 'bq-1', updates: { montant: 400_000 } },
      { action: 'deleteDraft', draftId: 'bq-1' },
      { action: 'validateDraft', draftId: 'bq-1' },
      { action: 'trashDraft', draftId: 'bq-1' },
    ]) {
      const erreur = await refusMetier(call(data))
      expect(erreur.message, data.action).toBe(MESSAGE_GESTE_BANQUE)
      await brouillonIntact()
    }
  })

  it('[TC-543-02] sur une ligne validée : cancelHistory, trashHistory, reopenHistory, correctHistory', async () => {
    await poserValidee()
    for (const data of [
      { action: 'cancelHistory', historyId: 'bq-2' },
      { action: 'trashHistory', historyId: 'bq-2' },
      { action: 'reopenHistory', historyId: 'bq-2' },
      { action: 'correctHistory', historyId: 'bq-2', updates: { montant: 400_000 } },
    ]) {
      const erreur = await refusMetier(call(data))
      expect(erreur.message, data.action).toBe(MESSAGE_GESTE_BANQUE)
      await valideeIntacte()
    }
  })

  it('[TC-543-03] les règlements d’agent : addTransactionPayment, addTransactionRefund', async () => {
    await poserBrouillon()
    expect((await refusMetier(payer({ draftId: 'bq-1', amount: 10_000, paymentMethod: 'Orange Money', idempotencyKey: 'k-1' }))).message).toBe(MESSAGE_GESTE_BANQUE)
    await brouillonIntact()
    expect((await refusMetier(rembourser({ draftId: 'bq-1', amount: 10_000, paymentMethod: 'Orange Money', idempotencyKey: 'k-2' }))).message).toBe(MESSAGE_GESTE_BANQUE)
    await brouillonIntact()
  })

  it('[TC-543-04] les autres familles refusent la banque, la banque refuse les autres', async () => {
    await poserBrouillon()
    await refusMetier(call({ action: 'settleMoneyTransfer', draftId: 'bq-1', amount: 10_000 }))
    await refusMetier(call({ action: 'trashMoneyTransfer', draftId: 'bq-1' }))
    await refusMetier(call({ action: 'sendToSiege', draftId: 'bq-1', amount: 10_000 }))
    await brouillonIntact()

    await db.doc(`clients/${STORE}/drafts/agent-1`).set({ type: 'Dépôt', clientId: 'agent-1', reseau: 'Orange', montant: 50_000, statut: 'Non Terminées', storeId: STORE })
    await db.doc(`clients/${STORE}/drafts/ta-1`).set({ type: 'Transfert argent', operation: 'transfert', balanceType: 'liquidite', montant: 50_000, montantTraite: 0, resteATraiter: 50_000, tranches: [], reseau: 'Orange', statut: 'Non Terminées', storeId: STORE })
    for (const draftId of ['agent-1', 'ta-1']) {
      expect((await refusMetier(call({ action: 'settleBankOperation', draftId, amount: 10_000 }))).message).toBe(PAS_UNE_BANQUE)
      expect((await refusMetier(call({ action: 'updateBankOperation', draftId, updates: { montant: 10_000 } }))).message).toBe(PAS_UNE_BANQUE)
      expect((await refusMetier(call({ action: 'trashBankOperation', draftId }))).message).toBe(PAS_UNE_BANQUE)
    }
    expect(await soldes()).toEqual(DEPART)
  })

  it('[TC-543-05] `add` refuse le type « Banque » : il n’est pas dans le profil', async () => {
    await refusMetier(call({ action: 'add', transaction: { clientId: 'agent-1', type: 'Banque', reseau: 'Orange', montant: 100_000, statut: 'Non Terminées' } }))
    expect(await soldes()).toEqual(DEPART)
  })
})

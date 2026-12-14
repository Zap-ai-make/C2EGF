/**
 * TC-461 — Une saisie renvoyée après que sa ligne a quitté les non terminées
 * ne s'applique pas deux fois (audit du 14 décembre, BUG-10).
 *
 * La garde de rejeu ne lisait que la ligne, sous `commandeId`. Or une ligne
 * part : réglée en entier, elle passe dans l'historique ; annulée, elle part
 * sous un autre identifiant. Le renvoi d'une saisie dont la réponse s'était
 * perdue la recréait alors, et rejouait son impact sur les soldes.
 *
 * La garde lit maintenant le journal de la commande, `auditLogs/cmd_{commandeId}`,
 * qui ne bouge jamais : une lecture, comme avant (décision G4 n° 2).
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'
import { addTransactionPaymentHandler } from '../../functions/src/settlements/addTransactionPayment.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'rj-gerant'
const STORE = 'rj-boutique'

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
// 30 s : le premier passage attend le démarrage de firebase-admin (comme TC-458).
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${UID}`).set({ role: 'store_admin', active: true, storeId: STORE, name: 'Awa', email: 'awa@c2egf.test' })
  await db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique RJ', adminUid: UID, transfertsArgent: true })
  await db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 500_000, liquidite: 300_000 } } })
}, 30000)

const deps = () => ({ db, FieldValue, logWriter: () => {} })
const commande = (data) => storeTransactionCommandHandler({ auth: { uid: UID }, data }, deps())
const payer = (data) => addTransactionPaymentHandler({ auth: { uid: UID }, data }, deps())
const soldes = async () => (await db.doc(`clients/${STORE}/networkBalances/current`).get()).data().balances.Orange
const compter = async (sous) => (await db.collection(`clients/${STORE}/${sous}`).get()).size

const credit = { clientId: 'client-1', client: { nom: 'Ouedraogo', prenom: 'Kader' }, type: 'Dépôt', reseau: 'Orange', code: '000111', montant: 100_000, statut: 'Non Terminées' }
// Le renvoi d'une réponse perdue : la file retente après 30 s.
const RENVOI = { ageMs: 45_000 }

describe('TC-461 — le rejeu d’une saisie dont la ligne est partie', () => {
  it('[TC-461-01] encaissée en entier ailleurs, puis la saisie renvoyée : rien ne bouge', async () => {
    const saisie = { action: 'add', transaction: credit, commandeId: 'cmd-s' }
    await commande(saisie)
    await payer({ draftId: 'cmd-s', amount: 100_000, paymentMethod: 'Cash', idempotencyKey: 'tout' })
    const avant = await soldes()
    expect(avant).toEqual({ stock: 400_000, liquidite: 400_000 })

    expect(await commande({ ...saisie, ...RENVOI })).toEqual({ id: 'cmd-s', idempotent: true })
    expect(await commande(saisie)).toEqual({ id: 'cmd-s', idempotent: true })
    expect(await soldes()).toEqual(avant)
    expect(await compter('drafts')).toBe(0)
  })

  it('[TC-461-02] annulée, puis la saisie renvoyée : elle ne revient pas', async () => {
    const saisie = { action: 'add', transaction: credit, commandeId: 'cmd-a' }
    await commande(saisie)
    await commande({ action: 'trashDraft', draftId: 'cmd-a' })
    expect(await soldes()).toEqual({ stock: 500_000, liquidite: 300_000 })

    expect(await commande({ ...saisie, ...RENVOI })).toEqual({ id: 'cmd-a', idempotent: true })
    expect(await soldes()).toEqual({ stock: 500_000, liquidite: 300_000 })
    expect(await compter('drafts')).toBe(0)
  })

  it('[TC-461-03] un transfert d’argent traité en entier, puis la saisie renvoyée : rien ne bouge', async () => {
    const saisie = {
      action: 'addMoneyTransfer', commandeId: 'cmd-t',
      transaction: { service: 'Western Union', operation: 'transfert', nomClient: 'DIALLO Awa', montant: 50_000, balanceType: 'stock' },
    }
    await commande(saisie)
    await commande({ action: 'settleMoneyTransfer', draftId: 'cmd-t', amount: 50_000, commandeId: 'cmd-t1' })
    const avant = await soldes()

    expect(await commande({ ...saisie, ...RENVOI })).toEqual({ id: 'cmd-t', idempotent: true })
    expect(await soldes()).toEqual(avant)
    expect(await compter('drafts')).toBe(0)
  })

  it('[TC-461-04] un remboursement au siège envoyé en entier, puis la saisie renvoyée : rien ne bouge', async () => {
    const saisie = {
      action: 'addSiegeRepayment', commandeId: 'cmd-r',
      transaction: { client: { id: 'agent-1', nom: 'KABORE', prenom: 'Issa' }, clientId: 'agent-1', code: '1234567', montant: 100_000, balanceType: 'liquidite', statut: 'Non Terminées' },
    }
    await commande(saisie)
    await commande({ action: 'sendToSiege', draftId: 'cmd-r', amount: 100_000 })
    const avant = await soldes()

    expect(await commande({ ...saisie, ...RENVOI })).toEqual({ id: 'cmd-r', idempotent: true })
    expect(await soldes()).toEqual(avant)
    expect(await compter('drafts')).toBe(0)
  })

  it('[TC-461-05] le journal de la commande porte son numéro : c’est lui que la garde lit', async () => {
    await commande({ action: 'add', transaction: credit, commandeId: 'cmd-j' })
    const journal = await db.doc(`clients/${STORE}/auditLogs/cmd_cmd-j`).get()
    expect(journal.exists).toBe(true)
    expect(journal.data()).toMatchObject({ action: 'add', transactionId: 'cmd-j', uid: UID })
  })

  it('[TC-461-06] transition : une saisie appliquée avant ce correctif, sans journal numéroté, renvoyée en retard, ne s’applique pas deux fois', async () => {
    // Ce que le serveur d'avant laissait : la ligne, sans `auditLogs/cmd_…`.
    await db.doc(`clients/${STORE}/drafts/cmd-old`).set({ ...credit, storeId: STORE })
    expect(await commande({ action: 'add', transaction: credit, commandeId: 'cmd-old', ...RENVOI })).toEqual({ id: 'cmd-old', idempotent: true })
    expect(await soldes()).toEqual({ stock: 500_000, liquidite: 300_000 })
  })
})

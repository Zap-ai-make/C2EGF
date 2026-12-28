/**
 * TC-574 — Une opération ne recopie jamais le bloc oxygen (vérifier mon compte,
 *   relecture de la branche, I-3).
 *
 * `cleanTransaction` range le `client` tel que le navigateur l'envoie. Un poste
 * resté sur l'ancien écran (PWA pas rechargée) recopierait la fiche entière :
 * le numéro de CNIB, la date de naissance et les positions partiraient dans
 * l'historique et le journal d'audit, et y resteraient. La garde est au serveur.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const UID = 'caisse-ox'
const STORE = 'boutique-ox'

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
  return db.doc('chauffe/x').get()
}, 60000)
afterAll(async () => { await deleteApp(app) })

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${UID}`).set({ role: 'store_admin', active: true, storeId: STORE, name: 'Gérant', email: 'g@c2egf.test' })
  await db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique OX', adminUid: UID })
  await db.doc(`clients/${STORE}/networkBalances/current`).set({ balances: { Orange: { stock: 500, liquidite: 20 } } })
}, 30000)

const call = (data) => storeTransactionCommandHandler({ auth: { uid: UID }, data }, { db, FieldValue, logWriter: () => {} })

const CLIENT_ANCIEN_POSTE = {
  id: 'client-a', nom: 'TRAORE', prenom: 'Awa', codeAgent: '1234567',
  sims: [{ id: 'principale', codeAgent: '1234567' }], identifiantsAgent: ['1234567'],
  oxygen: { lecture: { numero: 'B12345678', naissance: '1990-05-14' }, positions: {} },
  personneAPrevenir: { nom: 'ZONGO ADAMA', numero: '70556677' },
}

describe('TC-574 — le client d’une opération, sans le bloc de la fiche', () => {
  it('[TC-574-01] ni oxygen, ni la liste des SIM, ni les identifiants, ni la personne à prévenir : ni sur l’opération, ni au journal', async () => {
    const { id } = await call({
      action: 'add',
      transaction: { clientId: 'client-a', client: CLIENT_ANCIEN_POSTE, type: 'Dépôt', reseau: 'Orange', montant: 100, statut: 'Non Terminées' },
    })
    const operation = (await db.doc(`clients/${STORE}/drafts/${id}`).get()).data()
    expect(operation.client).toMatchObject({ id: 'client-a', nom: 'TRAORE', prenom: 'Awa', codeAgent: '1234567' })
    for (const cle of ['oxygen', 'sims', 'identifiantsAgent', 'personneAPrevenir']) expect(operation.client).not.toHaveProperty(cle)
    const journal = JSON.stringify((await db.collection(`clients/${STORE}/auditLogs`).get()).docs.map((d) => d.data()))
    expect(journal).not.toContain('B12345678')
    expect(journal).not.toContain('1990-05-14')
    expect(journal).not.toMatch(/ZONGO|70556677/)
  })
})

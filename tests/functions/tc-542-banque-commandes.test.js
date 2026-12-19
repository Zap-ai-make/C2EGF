import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { storeTransactionCommandHandler } from '../../functions/src/storeTransactions/storeTransactionCommand.js'

/**
 * TC-542 — les quatre commandes de la banque
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md, « Les commandes
 * du serveur » et « Tests d'acceptation »).
 *
 * Soldes de départ : stock 300 000, liquidité 1 250 000.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const A = { uid: 'bq-gerant-a', store: 'bq-boutique-a' }

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.doc(`users/${A.uid}`).set({ role: 'store_admin', active: true, storeId: A.store, name: 'Awa', email: `${A.uid}@c2egf.test` })
  await db.doc(`stores/${A.store}`).set({ active: true, name: A.store, adminUid: A.uid })
  await db.doc(`clients/${A.store}/networkBalances/current`).set({ balances: { Orange: { stock: 300_000, liquidite: 1_250_000 } } })
})

const call = (data) => storeTransactionCommandHandler({ auth: { uid: A.uid }, data }, { db, FieldValue, logWriter: () => {} })
const soldes = async () => (await db.doc(`clients/${A.store}/networkBalances/current`).get()).data().balances.Orange
const lire = async (sous, id) => (await db.doc(`clients/${A.store}/${sous}/${id}`).get())
const refus = async promesse => promesse.then(() => { throw new Error('Aucun refus') }, e => e)
const ajouter = (operation, montant, statut = 'Non Terminées', extra = {}) =>
  call({ action: 'addBankOperation', transaction: { operation, montant }, statut, ...extra })
const encaisser = (draftId, amount, extra = {}) => call({ action: 'settleBankOperation', draftId, amount, ...extra })

describe('TC-542 — la saisie', () => {
  it('[TC-542-01] D1 : dépôt 500 000 validé, droit dans l’historique, sans champ d’agent', async () => {
    const { id } = await ajouter('depot', 500_000, 'Validée')
    expect(await soldes()).toEqual({ stock: 800_000, liquidite: 750_000 })
    expect((await lire('drafts', id)).exists).toBe(false)
    const ligne = (await lire('history', id)).data()
    expect(ligne).toMatchObject({
      type: 'Banque', operation: 'depot', montant: 500_000, montantTraite: 500_000, resteATraiter: 0,
      tranches: [], reseau: 'Orange', statut: 'Validée', storeId: A.store, operatorId: A.uid,
    })
    expect(ligne.validatedAt).toBeTruthy()
    expect(ligne).not.toHaveProperty('client')
    expect(ligne).not.toHaveProperty('clientId')
    expect(ligne).not.toHaveProperty('code')
  })

  it('[TC-542-02] D2 : dépôt en non terminée, puis encaissé en entier', async () => {
    const { id } = await ajouter('depot', 500_000)
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 750_000 })
    expect((await lire('drafts', id)).data()).toMatchObject({ type: 'Banque', statut: 'Non Terminées', montantTraite: 0, resteATraiter: 500_000 })
    const r = await encaisser(id, 500_000)
    expect(r).toMatchObject({ settled: true, resteATraiter: 0, historyId: id })
    expect(await soldes()).toEqual({ stock: 800_000, liquidite: 750_000 })
    expect((await lire('drafts', id)).exists).toBe(false)
    expect((await lire('history', id)).data()).toMatchObject({ statut: 'Validée', montantTraite: 500_000, resteATraiter: 0 })
  })

  it('[TC-542-03] D3 : encaissé en deux tranches', async () => {
    const { id } = await ajouter('depot', 500_000)
    await encaisser(id, 200_000)
    expect(await soldes()).toEqual({ stock: 500_000, liquidite: 750_000 })
    expect((await lire('drafts', id)).data()).toMatchObject({ montantTraite: 200_000, resteATraiter: 300_000 })
    await encaisser(id, 300_000)
    expect(await soldes()).toEqual({ stock: 800_000, liquidite: 750_000 })
    expect((await lire('history', id)).data().tranches).toHaveLength(2)
  })

  it('[TC-542-04] D4 : dépôt plus gros que l’espèce, refusé', async () => {
    const erreur = await refus(ajouter('depot', 2_000_000))
    expect(erreur.message).toMatch(/insuffisant/i)
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
    expect((await db.collection(`clients/${A.store}/drafts`).get()).size).toBe(0)
  })

  it('[TC-542-05] R1 : retrait 200 000 validé', async () => {
    await ajouter('retrait', 200_000, 'Validée')
    expect(await soldes()).toEqual({ stock: 100_000, liquidite: 1_450_000 })
  })

  it('[TC-542-06] R2 : retrait en non terminée, puis encaissé', async () => {
    const { id } = await ajouter('retrait', 200_000)
    expect(await soldes()).toEqual({ stock: 100_000, liquidite: 1_250_000 })
    await encaisser(id, 200_000)
    expect(await soldes()).toEqual({ stock: 100_000, liquidite: 1_450_000 })
  })

  it('[TC-542-07] R3 : retrait plus gros que le stock, refusé', async () => {
    const erreur = await refus(ajouter('retrait', 400_000))
    expect(erreur.message).toMatch(/stock/i)
    expect(erreur.message).toMatch(/insuffisant/i)
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
  })

  it('[TC-542-13] saisie invalide refusée', async () => {
    for (const [transaction, statut] of [
      [{ operation: 'virement', montant: 1000 }, 'Non Terminées'],
      [{ operation: 'depot', montant: 0 }, 'Non Terminées'],
      [{ operation: 'depot', montant: 1000 }, 'Annulée'],
      [null, 'Validée'],
    ]) {
      const erreur = await refus(call({ action: 'addBankOperation', transaction, statut }))
      expect(erreur.code).toBe('STORE_TRANSACTION_INVALID')
    }
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
  })
})

describe('TC-542 — encaisser, modifier, annuler', () => {
  it('[TC-542-08] A1/A2 : annuler défait tout, en attente comme validée', async () => {
    const { id } = await ajouter('depot', 500_000)
    await encaisser(id, 200_000)
    const r = await call({ action: 'trashBankOperation', draftId: id })
    expect(r.trashed).toBe(true)
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
    expect((await lire('drafts', id)).exists).toBe(false)
    expect((await lire('history', r.historyId)).data()).toMatchObject({ type: 'Banque', statut: 'Supprimée', origin: 'draft' })

    const { id: valide } = await ajouter('retrait', 200_000, 'Validée')
    await call({ action: 'trashBankOperation', historyId: valide, commandeId: 'annule-r1' })
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
    expect((await lire('history', valide)).data()).toMatchObject({ statut: 'Supprimée', origin: 'history' })
    // Rejouée : reconnue. Une autre fois : refusée.
    expect(await call({ action: 'trashBankOperation', historyId: valide, commandeId: 'annule-r1' })).toMatchObject({ idempotent: true })
    expect((await refus(call({ action: 'trashBankOperation', historyId: valide }))).code).toBe('STORE_TRANSACTION_INVALID')
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
  })

  it('[TC-542-09] deux tranches qui dépassent ensemble le reste : la seconde est refusée', async () => {
    const { id } = await ajouter('depot', 500_000)
    await encaisser(id, 300_000, { commandeId: 'poste-1' })
    const erreur = await refus(encaisser(id, 300_000, { commandeId: 'poste-2' }))
    expect(erreur.message).toMatch(/Montant supérieur au reste/)
    expect(await soldes()).toEqual({ stock: 600_000, liquidite: 750_000 })
  })

  it('[TC-542-10] modifier le montant avant la première tranche, jamais après', async () => {
    const { id } = await ajouter('depot', 500_000)
    await call({ action: 'updateBankOperation', draftId: id, updates: { montant: 300_000 } })
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 950_000 })
    const ligne = (await lire('drafts', id)).data()
    expect(ligne).toMatchObject({ montant: 300_000, resteATraiter: 300_000, operation: 'depot' })
    expect(ligne.modifications).toHaveLength(1)
    // La nature ne se modifie pas.
    await call({ action: 'updateBankOperation', draftId: id, updates: { montant: 300_000, operation: 'retrait' } })
    expect((await lire('drafts', id)).data().operation).toBe('depot')

    await encaisser(id, 100_000)
    const erreur = await refus(call({ action: 'updateBankOperation', draftId: id, updates: { montant: 200_000 } }))
    expect(erreur.code).toBe('SETTLED_DRAFT_IMMUTABLE')
  })

  it('[TC-542-11] annuler un dépôt encaissé quand le stock a été dépensé depuis : refus', async () => {
    const { id } = await ajouter('depot', 500_000, 'Validée')
    await db.doc(`clients/${A.store}/networkBalances/current`).set({ balances: { Orange: { stock: 100_000, liquidite: 750_000 } } })
    const erreur = await refus(call({ action: 'trashBankOperation', historyId: id }))
    expect(erreur.message).toMatch(/insuffisant/i)
    expect(await soldes()).toEqual({ stock: 100_000, liquidite: 750_000 })
    expect((await lire('history', id)).data().statut).toBe('Validée')
  })

  it('[TC-542-12] chaque commande rejouée avec son commandeId ne bouge les soldes qu’une fois', async () => {
    const saisie = await ajouter('depot', 500_000, 'Non Terminées', { commandeId: 'saisie-1' })
    expect(await ajouter('depot', 500_000, 'Non Terminées', { commandeId: 'saisie-1' })).toMatchObject({ id: saisie.id, idempotent: true })
    await call({ action: 'updateBankOperation', draftId: saisie.id, updates: { montant: 400_000 }, commandeId: 'modif-1' })
    expect(await call({ action: 'updateBankOperation', draftId: saisie.id, updates: { montant: 400_000 }, commandeId: 'modif-1' })).toMatchObject({ idempotent: true })
    await encaisser(saisie.id, 100_000, { commandeId: 'tranche-1' })
    expect(await encaisser(saisie.id, 100_000, { commandeId: 'tranche-1' })).toMatchObject({ idempotent: true })
    expect(await soldes()).toEqual({ stock: 400_000, liquidite: 850_000 })
    await encaisser(saisie.id, 300_000, { commandeId: 'tranche-2' })
    // Rejouée après la tranche qui a soldé la ligne : reconnue dans l'historique.
    expect(await encaisser(saisie.id, 300_000, { commandeId: 'tranche-2' })).toMatchObject({ idempotent: true, historyId: saisie.id })
    expect(await soldes()).toEqual({ stock: 700_000, liquidite: 850_000 })

    const valide = await ajouter('retrait', 100_000, 'Validée', { commandeId: 'saisie-2' })
    expect(await ajouter('retrait', 100_000, 'Validée', { commandeId: 'saisie-2' })).toMatchObject({ id: valide.id, idempotent: true })
    expect(await soldes()).toEqual({ stock: 600_000, liquidite: 950_000 })
  })

  it('[TC-542-14] encaisser plus que le reste, ou une ligne absente : refus', async () => {
    const { id } = await ajouter('retrait', 200_000)
    expect((await refus(encaisser(id, 250_000))).message).toMatch(/Montant supérieur au reste/)
    expect((await refus(encaisser('absente', 1000))).code).toBe('SETTLEMENT_DRAFT_NOT_FOUND')
    expect(await soldes()).toEqual({ stock: 100_000, liquidite: 1_250_000 })
  })
})

// Les trois scénarios de la relecture finale (M-7), repris de son banc jetable.
describe('TC-542 — deux postes, et la file rejouée', () => {
  // ⚠ L'ÉMULATEUR FERME PARFOIS L'UNE DES DEUX TRANSACTIONS sous contention
  //   (« Transaction is invalid or closed », voir IDEM-08 dans tc-351) au lieu
  //   de la rejouer : vu en suite complète, jamais seul. Ce n'est pas un refus
  //   métier, la file la renverra. Ce que ce test fige : jamais les deux
  //   tranches, et au renvoi l'une est « déjà faite », l'autre refusée.
  it('[TC-542-15] deux tranches VRAIMENT simultanées qui dépassent ensemble le reste : une seule passe', async () => {
    const { id } = await ajouter('depot', 500_000)
    const issues = await Promise.allSettled([
      encaisser(id, 300_000, { commandeId: 'poste-1' }),
      encaisser(id, 300_000, { commandeId: 'poste-2' }),
    ])
    expect(issues.filter((i) => i.status === 'fulfilled').length).toBeLessThanOrEqual(1)
    for (const i of issues.filter((x) => x.status === 'rejected')) {
      expect(i.reason.message).toMatch(/Montant supérieur au reste|Transaction is invalid or closed/)
    }
    // Les deux renvois, comme le ferait la file de chaque poste.
    const renvois = []
    for (const commandeId of ['poste-1', 'poste-2']) renvois.push(await encaisser(id, 300_000, { commandeId }).catch((e) => e))
    expect(renvois.filter((r) => r instanceof Error).map((e) => e.message)).toEqual([expect.stringMatching(/Montant supérieur au reste/)])
    expect(await soldes()).toEqual({ stock: 600_000, liquidite: 750_000 })
    expect((await lire('drafts', id)).data()).toMatchObject({ montantTraite: 300_000, resteATraiter: 200_000 })
  }, 40000)

  it('[TC-542-16] saisie puis annulation hors connexion, chacune rejouée : les soldes reviennent une fois', async () => {
    // La file nomme la ligne par son commandeId, et l'annulation par `banque-annulation-<id>`.
    const saisie = { action: 'addBankOperation', transaction: { operation: 'depot', montant: 500_000 }, statut: 'Non Terminées', commandeId: 'op-1', ageMs: 20_000 }
    const annulation = { action: 'trashBankOperation', draftId: 'op-1', commandeId: 'banque-annulation-op-1', ageMs: 20_000 }
    await call(saisie)
    expect(await call(saisie)).toMatchObject({ idempotent: true })
    await call(annulation)
    // L'annulation rejouée est reconnue par history/{commandeId}, la saisie rejouée en retard aussi.
    expect(await call(annulation)).toMatchObject({ idempotent: true })
    expect(await call(saisie)).toMatchObject({ idempotent: true })
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
    expect((await lire('drafts', 'op-1')).exists).toBe(false)
    expect((await lire('history', 'banque-annulation-op-1')).data()).toMatchObject({ statut: 'Supprimée', type: 'Banque', origin: 'draft' })
  })

  it('[TC-542-17] validée hors connexion, annulée, puis la saisie rejouée en retard : rien ne revient', async () => {
    const saisie = { action: 'addBankOperation', transaction: { operation: 'retrait', montant: 200_000 }, statut: 'Validée', commandeId: 'op-2', ageMs: 20_000 }
    await call(saisie)
    await call({ action: 'trashBankOperation', historyId: 'op-2', commandeId: 'banque-annulation-op-2' })
    expect(await call(saisie)).toMatchObject({ idempotent: true, historyId: 'op-2' })
    expect(await soldes()).toEqual({ stock: 300_000, liquidite: 1_250_000 })
    expect((await lire('history', 'op-2')).data().statut).toBe('Supprimée')
  })
})

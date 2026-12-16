/**
 * TC-495 — listClientHistory, mode `credits` : le crédit d'un agent dans tout le réseau.
 *   Handler integration avec Firestore Emulator, { db } injecté.
 *
 * Comportement protégé (spec 2026-12-15-credits-reseau) :
 *   autorisation : mêmes refus que l'historique — dealer, profil inactif,
 *                  boutique désactivée.
 *   demande      : `clientId` et/ou `codes`, rien d'autre ; 29 codes au plus,
 *                  chiffres et espaces seulement.
 *   lecture      : dépôts non terminés au reste dû > 0, de toutes les boutiques,
 *                  regroupés par boutique ; le nom vient de la non terminée, pas
 *                  de `stores` (aucune lecture de plus).
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Filter, Timestamp } from 'firebase-admin/firestore'
import { listClientHistoryHandler } from '../../functions/src/clients/listClientHistory.js'

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (!PROJECT_ID) throw new Error('SÉCURITÉ : GCLOUD_PROJECT non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Reçu : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

// Toute la base : les crédits se lisent dans toutes les boutiques, une non
// terminée laissée par un autre fichier ressortirait ici (voir TC-256).
const viderLaBase = () => fetch(
  `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
  { method: 'DELETE' },
)

const CAISSIERE = { uid: 'u-caissiere', role: 'member', storeId: 'store-a', active: true, name: 'Awa' }
const DEALER = { uid: 'u-dealer', role: 'dealer', active: true, name: 'Le dealer' }
const INACTIVE = { uid: 'u-inactive', role: 'member', storeId: 'store-a', active: false, name: 'Ex' }
const FERMEE = { uid: 'u-fermee', role: 'member', storeId: 'store-c', active: true, name: 'Boutique fermée' }
const PATRON = { uid: 'u-patron', role: 'system_manager', active: true, name: 'Le patron' }

const appel = (uid, data) => listClientHistoryHandler({ auth: { uid }, data: { mode: 'credits', ...data } }, { db, Filter })

const poser = (chemin, id, donnees) => db.doc(`${chemin}/${id}`).set(donnees)

beforeEach(async () => {
  await viderLaBase()
  await Promise.all([
    ...[CAISSIERE, DEALER, INACTIVE, FERMEE].map((p) => db.doc(`users/${p.uid}`).set(p)),
    db.doc('stores/store-a').set({ name: 'C2EGF OUAGA', active: true }),
    // Le document `stores` dit autre chose que la non terminée : si l'alerte
    // affiche « NOUVEAU NOM », c'est qu'elle a lu `stores`.
    db.doc('stores/store-b').set({ name: 'NOUVEAU NOM', active: true }),
    db.doc('stores/store-c').set({ name: 'C2EGF FERMÉE', active: false }),
  ])
}, 30000)

const depot = (over = {}) => ({
  clientId: 'c1', code: '4082311', type: 'Dépôt', montant: 10000, statut: 'Non Terminées',
  createdAt: Timestamp.fromMillis(Date.UTC(2026, 11, 15, 8, 0)), operatorName: 'Awa',
  ...over,
})
const depotA = (over = {}) => depot({ storeName: 'C2EGF OUAGA', ...over })
const depotB = (over = {}) => depot({ storeName: 'C2EGF BOBO', ...over })

describe('TC-495 — autorisation', () => {
  it('[TC-495-01] mêmes refus que l’historique : dealer, profil inactif, boutique désactivée', async () => {
    await expect(appel('u-dealer', { clientId: 'c1' })).rejects.toMatchObject({ code: 'HISTORY_ROLE_FORBIDDEN' })
    await expect(appel('u-inactive', { clientId: 'c1' })).rejects.toMatchObject({ code: 'PROFILE_INACTIVE' })
    await expect(appel('u-fermee', { clientId: 'c1' })).rejects.toMatchObject({ code: 'STORE_INACTIVE' })
  })

  it('[TC-495-02] une demande mal formée est refusée', async () => {
    const refusee = (data) => expect(
      listClientHistoryHandler({ auth: { uid: 'u-caissiere' }, data }, { db, Filter }),
    // Une demande mal formée est une erreur de SAISIE (400), pas une panne du
    // serveur : un code absent de HTTP_CODES partirait en 500 « internal ».
    ).rejects.toMatchObject({ code: 'INVALID_CREDITS_REQUEST', httpCode: 'invalid-argument' })

    await refusee({ mode: 'credits' })
    await refusee({ mode: 'credits', codes: '4082311' })
    await refusee({ mode: 'credits', codes: Array.from({ length: 30 }, (_, i) => String(4000000 + i)) })
    await refusee({ mode: 'credits', codes: ['12a4567'] })
    await refusee({ mode: 'autre', clientId: 'c1' })
    // Une clé de l'historique n'a rien à faire ici : la liste blanche la refuse,
    // avec le code de toutes les listes blanches du dépôt.
    await expect(listClientHistoryHandler(
      { auth: { uid: 'u-caissiere' }, data: { mode: 'credits', clientId: 'c1', curseur: { chemin: 'clients/store-a/history/h1' } } },
      { db },
    )).rejects.toMatchObject({ code: 'INVALID_REQUEST_ID' })
  })
})

describe('TC-495 — les crédits du réseau', () => {
  it('[TC-495-03] les dépôts non terminés des deux boutiques, regroupés et nommés par la non terminée', async () => {
    await Promise.all([
      poser('clients/store-b/drafts', 'b1', depotB({ montant: 40000 })),
      poser('clients/store-b/drafts', 'b2', depotB({ montant: 10000 })),
      poser('clients/store-a/drafts', 'a1', depotA({ montant: 25000 })),
    ])

    const reponse = await appel('u-caissiere', { clientId: 'c1' })
    expect(reponse.credits).toEqual([
      { storeId: 'store-b', storeName: 'C2EGF BOBO', reste: 50000, nombre: 2, ici: false },
      { storeId: 'store-a', storeName: 'C2EGF OUAGA', reste: 25000, nombre: 1, ici: true },
    ])
    expect(reponse.total).toBe(75000)
  })

  it('[TC-495-04] ni retrait, ni autre client, ni dépôt soldé, ni remboursement au siège', async () => {
    await Promise.all([
      poser('clients/store-a/drafts', 'r1', depotA({ type: 'Retrait' })),
      poser('clients/store-a/drafts', 'x1', depotA({ clientId: 'c2', code: '5999999' })),
      poser('clients/store-b/drafts', 's1', depotB({ remainingAmount: 0 })),
      poser('clients/store-b/drafts', 'rs1', depotB({ type: 'Remb. siège' })),
    ])

    const reponse = await appel('u-caissiere', { clientId: 'c1' })
    expect(reponse.credits).toEqual([])
    expect(reponse.total).toBe(0)
  })

  it('[TC-495-05] un dépôt pris « sans client enregistré » remonte par son code', async () => {
    // La forme réelle d'une saisie « Non enregistré » : `clientDeLaTransaction`
    // (src/utils/preparationTransaction.js) lui donne cet identifiant-là.
    await poser('clients/store-b/drafts', 'm1', depotB({ clientId: 'manual-Orange-4082311', code: '4082311', montant: 15000 }))

    const parLaFiche = await appel('u-caissiere', { clientId: 'c1', codes: ['4082311'] })
    expect(parLaFiche.credits).toEqual([
      { storeId: 'store-b', storeName: 'C2EGF BOBO', reste: 15000, nombre: 1, ici: false },
    ])

    const parLeCodeSeul = await appel('u-caissiere', { codes: ['4082311'] })
    expect(parLeCodeSeul.total).toBe(15000)
  })

  it('[TC-495-06] un dépôt qui répond à la fiche ET au code n’est compté qu’une fois', async () => {
    await poser('clients/store-b/drafts', 'b1', depotB({ montant: 20000 }))

    const reponse = await appel('u-caissiere', { clientId: 'c1', codes: ['4082311', '70112233'] })
    expect(reponse.credits).toEqual([
      { storeId: 'store-b', storeName: 'C2EGF BOBO', reste: 20000, nombre: 1, ici: false },
    ])
  })

  it('[TC-495-07] un crédit payé en partie montre ce qui reste, pas le montant d’origine', async () => {
    await poser('clients/store-b/drafts', 'b1', depotB({ montant: 100000, remainingAmount: 30000 }))

    const reponse = await appel('u-caissiere', { clientId: 'c1' })
    expect(reponse.credits[0].reste).toBe(30000)
    expect(reponse.total).toBe(30000)
  })

  it('[TC-495-09] le patron, sans boutique, lit les crédits : aucune n’est « ici »', async () => {
    await Promise.all([
      db.doc(`users/${PATRON.uid}`).set(PATRON),
      poser('clients/store-a/drafts', 'a1', depotA({ montant: 25000 })),
      poser('clients/store-b/drafts', 'b1', depotB({ montant: 40000 })),
    ])

    const reponse = await appel(PATRON.uid, { clientId: 'c1' })
    expect(reponse.credits.map((c) => [c.storeId, c.ici])).toEqual([['store-b', false], ['store-a', false]])
    expect(reponse.total).toBe(65000)
  })

  it('[TC-495-08] sans `mode`, l’historique répond comme avant', async () => {
    await poser('clients/store-b/drafts', 'b1', depotB())

    const reponse = await listClientHistoryHandler({ auth: { uid: 'u-caissiere' }, data: { clientId: 'c1' } }, { db, Filter })
    expect(reponse.enCours.map((l) => l.id)).toEqual(['b1'])
    expect(reponse).toHaveProperty('lignes')
    expect(reponse).toHaveProperty('totaux')
    expect(reponse).not.toHaveProperty('credits')
  })
})

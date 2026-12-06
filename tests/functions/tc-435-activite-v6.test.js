/**
 * TC-435 — `lireActivite` en liaison v6, et `liaison_remplacee` partout.
 *   Handlers avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 6, §10.3 ;
 * demande-operation.md, version 11, §12.2 ; corrections B, C, D du CRM
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md).
 *
 * Comportement protégé :
 *   codes      : rendus en première page d'une liaison active ; en entrée,
 *                seules les lignes de ces SIM, une ligne au code d'aucune SIM
 *                comptée à la principale ; forme fausse en 400.
 *   depuis     : le premier remplissage, ET ses pages suivantes, ne
 *                descendent pas sous `depuis` ; avec un curseur, 400.
 *   trace      : `pointDeVente` et `demandeur` sur la ligne, `demandeur` sur
 *                la tranche.
 *   remplacée  : une liaison fermée avec `remplaceePar` au même compte répond
 *                `liaison_remplacee` dans toutes les actions qui en reçoivent une.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { traiterDemandeOxygen } from '../../functions/src/oxygen/pointEntreeOxygen.js'

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Reçu : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

const COLLECTIONS = [
  'globalClients', 'liaisonsOxygen', 'stores', 'clients/b1/demandesAgent',
  'clients/store-a/history', 'clients/store-a/drafts',
]

const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

const H = 3_600_000
const T0 = Date.UTC(2026, 11, 5, 9, 0)
let maintenantMs = T0
const maintenant = () => maintenantMs
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' }
const ts = (ms) => Timestamp.fromMillis(ms)

const appel = (corps) => traiterDemandeOxygen(corps, { db, Timestamp, maintenant, oxygen: OXYGEN })

const MULTI = {
  nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '2345678', numeroAgent: '70998877', orange: '2345678',
  sims: [
    { id: 'principale', codeAgent: '2345678', numeroAgent: '70998877' },
    { id: 's2', codeAgent: '', numeroAgent: '76445566' },
  ],
  identifiantsAgent: ['2345678', '70998877', '76445566'],
}
const CODES_MULTI = [{ code: '2345678', numero: '70998877' }, { numero: '76445566' }]

const liaison = (over = {}) => ({
  distributeurId: 'c2egf', clientId: 'f-multi', compteOxygen: 'cpt-1', debutLe: ts(T0), finLe: null, ...over,
})

const ligne = (over = {}) => ({
  clientId: 'f-multi', type: 'Dépôt', montant: 1000, statut: 'Validée', storeName: 'C2EGF OUAGA', reseau: 'Orange',
  createdAt: ts(T0 + H), updatedAt: ts(T0 + H), ...over,
})

const DEMANDEUR = { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' }

beforeEach(async () => {
  maintenantMs = T0 + 10 * H
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    db.doc('globalClients/f-multi').set(MULTI),
    db.doc('liaisonsOxygen/L1').set(liaison()),
    db.doc('stores/b1').set({ active: true, name: 'Boutique 1' }),
    db.doc('clients/store-a/history/h-p').set(ligne({ code: '2345678' })),
    db.doc('clients/store-a/history/h-s2').set(ligne({ code: '76445566' })),
    // Un code corrigé depuis sur la fiche : il n'est plus à aucune SIM.
    db.doc('clients/store-a/history/h-corrige').set(ligne({ code: '5550000' })),
    db.doc('clients/store-a/history/h-sans').set(ligne()),
    db.doc('clients/store-a/drafts/d-p').set(ligne({ code: '2345678', statut: 'Non Terminées' })),
    db.doc('clients/store-a/drafts/d-s2').set(ligne({ code: '76445566', statut: 'Non Terminées' })),
  ])
}, 30000)

const lire = (liaisonId, { curseur, codes, depuis, compteOxygen = 'cpt-1' } = {}) => appel({
  action: 'lireActivite', distributeurId: 'c2egf', compteOxygen, liaison: liaisonId,
  ...(curseur ? { curseur } : {}), ...(codes ? { codes } : {}), ...(depuis !== undefined ? { depuis } : {}),
})

const ids = (lignes) => lignes.map((l) => l.id).sort()

describe('TC-435 — lireActivite, une fiche à plusieurs SIM', () => {
  it('[TC-435-01] la première page d’une liaison active rend les SIM de la fiche ; une liaison fermée, non', async () => {
    const { statut, corps } = await lire('L1')
    expect(statut).toBe(200)
    expect(corps.codes).toEqual(CODES_MULTI)

    await db.doc('liaisonsOxygen/Lfermee').set(liaison({ finLe: ts(T0 + 5 * H) }))
    const fermee = (await lire('Lfermee')).corps
    expect(fermee.ok).toBe(true)
    expect(fermee).not.toHaveProperty('codes')
  })

  it('[TC-435-02] codes en entrée : seules ces SIM ; une ligne au code d’aucune SIM compte à la principale', async () => {
    const s2 = (await lire('L1', { codes: ['76445566'] })).corps
    expect(ids(s2.lignes)).toEqual(['h-s2'])
    expect(ids(s2.nonTerminees)).toEqual(['d-s2'])

    // Par le NUMÉRO de la principale (correction B).
    const principale = (await lire('L1', { codes: ['70998877'] })).corps
    expect(ids(principale.lignes)).toEqual(['h-corrige', 'h-p', 'h-sans'])
    expect(ids(principale.nonTerminees)).toEqual(['d-p'])
  })

  it('[TC-435-03] un code qui n’est pas sur la fiche ne rend rien, sans refus', async () => {
    const { statut, corps } = await lire('L1', { codes: ['9999999'] })
    expect(statut).toBe(200)
    expect(corps).toMatchObject({ ok: true, lignes: [], nonTerminees: [] })
  })

  it('[TC-435-04] codes mal formés : une panne de l’appelant', async () => {
    for (const codes of [[], Array.from({ length: 21 }, (_, i) => String(1000000 + i)), ['12a'], 'x', [1234567]]) {
      expect((await lire('L1', { codes })).statut, JSON.stringify(codes)).toBe(400)
    }
  })

  it('[TC-435-05] depuis : le premier remplissage et ses pages suivantes restent après ce moment', async () => {
    const depuis = T0 + 2 * H
    await Promise.all(Array.from({ length: 51 }, (_, i) =>
      db.doc(`clients/store-a/history/n${String(i).padStart(2, '0')}`).set(ligne({ code: '2345678', createdAt: ts(depuis + i * 1000) }))))

    const page1 = (await lire('L1', { depuis })).corps
    expect(page1.lignes).toHaveLength(50)
    expect(page1.encore).toBe(true)
    // La page suivante se demande sans `depuis` : le curseur en garde la borne.
    const page2 = (await lire('L1', { curseur: page1.curseur })).corps
    expect(page2.lignes).toHaveLength(1)
    const toutes = [...page1.lignes, ...page2.lignes]
    expect(toutes.every((l) => l.createdAt >= depuis)).toBe(true)
    expect(new Set(toutes.map((l) => l.id)).size).toBe(51)
  })

  it('[TC-435-06] depuis avec un curseur, ou mal formé : 400', async () => {
    expect((await lire('L1', { curseur: { mode: 'modification', depuisMs: T0 }, depuis: T0 })).statut).toBe(400)
    expect((await lire('L1', { depuis: -1 })).statut).toBe(400)
    expect((await lire('L1', { depuis: '2026' })).statut).toBe(400)
  })

  it('[TC-435-07] une ligne née d’une demande rend le point de vente et qui l’a faite ; la tranche, qui l’a faite', async () => {
    await Promise.all([
      db.doc('clients/store-a/history/h-dem').set(ligne({
        code: '76445566', demandeId: 'k-9', pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR,
      })),
      db.doc('clients/store-a/drafts/d-tranche').set(ligne({
        code: '76445566', statut: 'Non Terminées', paidAmount: 500,
        reglements: [{ montant: 500, mode: 'Cash', le: ts(T0 + 2 * H), demandeId: 'k-8', demandeur: DEMANDEUR }],
      })),
    ])
    const { corps } = await lire('L1')
    expect(corps.lignes.find((l) => l.id === 'h-dem')).toMatchObject({ pointDeVente: 'Tanghin 2', demandeur: DEMANDEUR })
    expect(corps.nonTerminees.find((l) => l.id === 'd-tranche').reglements)
      .toEqual([{ montant: 500, mode: 'Cash', le: T0 + 2 * H, demandeur: DEMANDEUR }])
    const saisie = corps.lignes.find((l) => l.id === 'h-p')
    expect(saisie).not.toHaveProperty('pointDeVente')
    expect(saisie).not.toHaveProperty('demandeur')
  })
})

describe('TC-435 — une liaison remplacée', () => {
  const commun = { distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison: 'Lold' }
  const actions = [
    { action: 'lireActivite', ...commun },
    { action: 'listerBoutiques', ...commun },
    { action: 'demander', ...commun, boutiqueId: 'b1', sens: 'depot', reseau: 'Orange', montant: 5000, saisieLe: T0, cle: 'k-1' },
    { action: 'etatDemande', ...commun, boutiqueId: 'b1', demandeId: 'k-1' },
    { action: 'annuler', ...commun, boutiqueId: 'b1', demandeId: 'k-1' },
    { action: 'lireDemandes', ...commun },
  ]

  it('[TC-435-08] remplacée par une liaison du même compte : liaison_remplacee, dans chaque action', async () => {
    await Promise.all([
      db.doc('liaisonsOxygen/Lold').set(liaison({ finLe: ts(T0 + 5 * H), remplaceePar: 'Lnew' })),
      db.doc('liaisonsOxygen/Lnew').set(liaison({ debutLe: ts(T0 + 5 * H) })),
    ])
    for (const corps of actions) {
      expect(await appel(corps), corps.action)
        .toEqual({ statut: 200, corps: { ok: false, raison: 'liaison_remplacee', remplaceePar: 'Lnew' } })
    }
  })

  it('[TC-435-09] remplacée par la liaison d’un autre compte : comme aujourd’hui', async () => {
    await Promise.all([
      db.doc('liaisonsOxygen/Lold').set(liaison({ finLe: ts(T0 + 5 * H), remplaceePar: 'Lnew' })),
      db.doc('liaisonsOxygen/Lnew').set(liaison({ compteOxygen: 'cpt-2', debutLe: ts(T0 + 5 * H) })),
    ])
    expect((await appel(actions[0])).corps).toMatchObject({ ok: true })
    expect((await appel(actions[2])).corps).toEqual({ ok: false, raison: 'liaison_fermee' })
  })

  it('[TC-435-10] un identifiant que le CRM a rendu dans codes, même court ou long, se relit sans panne', async () => {
    await db.doc('globalClients/f-multi').update({
      sims: [...MULTI.sims, { id: 's3', codeAgent: '123', numeroAgent: '2260076445566778' }],
      identifiantsAgent: [...MULTI.identifiantsAgent, '123', '2260076445566778'],
    })
    await db.doc('clients/store-a/history/h-s3').set(ligne({ code: '123' }))
    const rendus = (await lire('L1')).corps.codes.at(-1)
    expect(rendus).toEqual({ code: '123', numero: '2260076445566778' })
    for (const identifiant of [rendus.code, rendus.numero]) {
      const { statut, corps } = await lire('L1', { codes: [identifiant] })
      expect(statut, identifiant).toBe(200)
      expect(ids(corps.lignes)).toEqual(['h-s3'])
    }
  })
})

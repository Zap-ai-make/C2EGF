/**
 * TC-447 — lireActivite rend les SIM parties et leurs anciennes lignes (spec
 * docs/superpowers/specs/2026-12-07-sim-partie-oxygen-design.md).
 *
 * Comportement protégé : la première page d'une liaison active rend
 * `anciennesSims`, même si la fiche n'existe plus ; une ligne au code d'une
 * SIM partie compte à elle, plus à la principale ; rien de nouveau ne part
 * avec une SIM partie, sauf le remboursement d'un ancien crédit.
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
  'globalClients', 'liaisonsOxygen', 'stores', 'journalSims',
  'clients/b1/demandesAgent', 'clients/b1/drafts', 'clients/store-a/history', 'clients/store-a/drafts',
]
const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

const H = 3_600_000
const T0 = Date.UTC(2026, 11, 6, 9, 0)
let maintenantMs = T0
const OXYGEN = { actif: true, distributeurId: 'c2egf', nom: 'C2EGF', remboursement: true }
const ts = (ms) => Timestamp.fromMillis(ms)
const appel = (corps) => traiterDemandeOxygen(corps, { db, Timestamp, maintenant: () => maintenantMs, oxygen: OXYGEN })

// La fiche après le départ de sa SIM 3 (5550001), déplacée chez une autre personne à T0 + 2 h.
const MULTI = {
  nom: 'OUEDRAOGO', prenom: 'Awa', codeAgent: '2345678', numeroAgent: '70998877', orange: '2345678',
  sims: [
    { id: 'principale', codeAgent: '2345678', numeroAgent: '70998877' },
    { id: 's2', codeAgent: '', numeroAgent: '76445566' },
  ],
  identifiantsAgent: ['2345678', '70998877', '76445566'],
}
const CODES_MULTI = [{ code: '2345678', numero: '70998877' }, { numero: '76445566' }]
const DEPART = {
  commandeId: 'd1', action: 'deplacer', clientId: 'f-b', sourceId: 'f-multi', simId: 'n1', sourceSimId: 's3',
  avant: { id: 's3', codeAgent: '5550001', numeroAgent: '' }, apres: { id: 'n1', codeAgent: '5550001', numeroAgent: '' },
  heure: ts(T0 + 2 * H),
}

const liaison = (over = {}) => ({ distributeurId: 'c2egf', clientId: 'f-multi', compteOxygen: 'cpt-1', debutLe: ts(T0), finLe: null, ...over })
const ligne = (over = {}) => ({
  clientId: 'f-multi', type: 'Dépôt', montant: 1000, statut: 'Validée', storeName: 'C2EGF OUAGA', reseau: 'Orange',
  createdAt: ts(T0 + H), updatedAt: ts(T0 + H), ...over,
})

beforeEach(async () => {
  maintenantMs = T0 + 10 * H
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    db.doc('globalClients/f-multi').set(MULTI),
    db.doc('liaisonsOxygen/L1').set(liaison()),
    db.doc('stores/b1').set({ active: true, name: 'Boutique 1' }),
    db.doc('journalSims/d1').set(DEPART),
    db.doc('clients/store-a/history/h-p').set(ligne({ code: '2345678' })),
    db.doc('clients/store-a/history/h-parti').set(ligne({ code: '5550001' })),
  ])
}, 30000)

const lire = (liaisonId, { codes } = {}) => appel({
  action: 'lireActivite', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison: liaisonId, ...(codes ? { codes } : {}),
})
const ids = (lignes) => lignes.map((l) => l.id).sort()

/** Le même `db`, qui compte les lectures du journal des SIM (le quota gratuit, relecture du plan 6). */
const compterJournal = () => {
  const compte = { n: 0 }
  const espion = new Proxy(db, {
    get(cible, nom) {
      if (nom === 'collection') {
        return (chemin) => {
          if (chemin === 'journalSims') compte.n += 1
          return cible.collection(chemin)
        }
      }
      const valeur = Reflect.get(cible, nom, cible)
      return typeof valeur === 'function' ? valeur.bind(cible) : valeur
    },
  })
  return { espion, compte }
}

describe('TC-447 — les SIM parties dans lireActivite', () => {
  it('[TC-447-01] la première page rend la SIM partie dans anciennesSims, plus dans codes', async () => {
    const { statut, corps } = await lire('L1')
    expect(statut).toBe(200)
    expect(corps.codes).toEqual(CODES_MULTI)
    expect(corps.anciennesSims).toEqual([{ code: '5550001', partieLe: T0 + 2 * H }])
  })

  it('[TC-447-02] codes d’une SIM partie : ses anciennes lignes ; codes de la principale : plus elles', async () => {
    expect(ids((await lire('L1', { codes: ['5550001'] })).corps.lignes)).toEqual(['h-parti'])
    expect(ids((await lire('L1', { codes: ['70998877'] })).corps.lignes)).toEqual(['h-p'])
  })

  it('[TC-447-03] la fiche n’existe plus : anciennesSims rendu, les anciennes lignes se lisent par codes', async () => {
    await db.doc('globalClients/f-multi').delete()
    const { corps } = await lire('L1')
    expect(corps.anciennesSims).toEqual([{ code: '5550001', partieLe: T0 + 2 * H }])
    expect(corps).not.toHaveProperty('codes')
    expect(ids((await lire('L1', { codes: ['5550001'] })).corps.lignes)).toEqual(['h-parti'])
  })

  it('[TC-447-04] une liaison fermée ne reçoit pas anciennesSims', async () => {
    await db.doc('liaisonsOxygen/Lfermee').set(liaison({ finLe: ts(T0 + 5 * H) }))
    const { corps } = await lire('Lfermee')
    expect(corps.ok).toBe(true)
    expect(corps).not.toHaveProperty('anciennesSims')
  })

  it('[TC-447-05] rien de nouveau avec une SIM partie, sauf rembourser un ancien crédit', async () => {
    const commun = { distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison: 'L1', boutiqueId: 'b1' }
    const demande = await appel({
      action: 'demander', ...commun, sens: 'depot', reseau: 'Orange', montant: 5000, saisieLe: maintenantMs - 5000, cle: 'k-1', code: '5550001',
    })
    expect(demande.corps).toEqual({ ok: false, raison: 'code_inconnu' })

    await db.doc('clients/b1/drafts/op-parti').set({
      type: 'Dépôt', montant: 20_000, clientId: 'f-multi', reseau: 'Orange', statut: 'Non Terminées',
      createdAt: ts(T0 + H), storeId: 'b1', code: '5550001',
    })
    const remboursement = await appel({
      action: 'rembourser', ...commun, operationId: 'op-parti', montant: 1000, mode: 'Cash', saisieLe: maintenantMs - 2000, cle: 'r-1', code: '5550001',
    })
    expect(remboursement).toMatchObject({ statut: 200, corps: { ok: true } })
  })

  it('[TC-447-06] une page filtrée dont toutes les lignes sont sur la fiche ne lit pas le journal des SIM (quota)', async () => {
    await db.doc('clients/store-a/history/h-parti').delete()
    await db.doc('liaisonsOxygen/Lfermee').set(liaison({ finLe: ts(T0 + 5 * H) }))
    const { espion, compte } = compterJournal()
    const { corps } = await traiterDemandeOxygen(
      { action: 'lireActivite', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison: 'Lfermee', codes: ['70998877'] },
      { db: espion, Timestamp, maintenant: () => maintenantMs, oxygen: OXYGEN },
    )
    expect(ids(corps.lignes)).toEqual(['h-p'])
    expect(compte.n).toBe(0)
  })

  it('[TC-447-07] une page filtrée qui porte un code hors de la fiche lit le journal, et range la ligne sous la SIM partie', async () => {
    await db.doc('liaisonsOxygen/Lfermee').set(liaison({ finLe: ts(T0 + 5 * H) }))
    expect(ids((await lire('Lfermee', { codes: ['5550001'] })).corps.lignes)).toEqual(['h-parti'])
    expect(ids((await lire('Lfermee', { codes: ['70998877'] })).corps.lignes)).toEqual(['h-p'])
  })

  it('[TC-447-08] un retrait compte ; un déplacement ENTRANT et un ajout ne sont pas des départs', async () => {
    await Promise.all([
      db.doc('journalSims/r1').set({ action: 'retirer', clientId: 'f-multi', simId: 's4', avant: { id: 's4', codeAgent: '6660001', numeroAgent: '' }, apres: null, heure: ts(T0 + 3 * H) }),
      db.doc('journalSims/e1').set({ action: 'deplacer', clientId: 'f-multi', sourceId: 'f-x', simId: 'n9', sourceSimId: 'p', avant: { id: 'p', codeAgent: '7770001', numeroAgent: '' }, apres: { id: 'n9', codeAgent: '7770001', numeroAgent: '' }, heure: ts(T0 + 4 * H) }),
      db.doc('journalSims/a1').set({ action: 'ajouter', clientId: 'f-multi', simId: 's5', avant: null, apres: { id: 's5', codeAgent: '8880001', numeroAgent: '' }, heure: ts(T0 + 4 * H) }),
    ])
    expect((await lire('L1')).corps.anciennesSims).toEqual([
      { code: '6660001', partieLe: T0 + 3 * H },
      { code: '5550001', partieLe: T0 + 2 * H },
    ])
  })

  it('[TC-447-09] fiche supprimée : rembourser un ancien crédit garde le nom et le code de la ligne pour la caissière', async () => {
    await db.doc('globalClients/f-multi').delete()
    await db.doc('clients/b1/drafts/op-parti').set({
      type: 'Dépôt', montant: 20_000, clientId: 'f-multi', client: { nom: 'OUEDRAOGO', prenom: 'Awa' }, reseau: 'Orange',
      statut: 'Non Terminées', createdAt: ts(T0 + H), storeId: 'b1', code: '5550001',
    })
    const { corps } = await appel({
      action: 'rembourser', distributeurId: 'c2egf', compteOxygen: 'cpt-1', liaison: 'L1', boutiqueId: 'b1',
      operationId: 'op-parti', montant: 1000, mode: 'Cash', saisieLe: maintenantMs - 2000, cle: 'r-2',
    })
    expect(corps.ok).toBe(true)
    const demande = (await db.doc(`clients/b1/demandesAgent/${corps.demande.id}`).get()).data()
    expect(demande.agent).toEqual({ nom: 'OUEDRAOGO', prenom: 'Awa', code: '5550001' })
  })
})

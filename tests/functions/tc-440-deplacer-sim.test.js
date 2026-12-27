/**
 * TC-440 — commandeSim déplace une SIM d'une fiche à une autre (spec
 * docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md).
 *
 * Comportement protégé :
 *   toute caissière déplace, quelle que soit la boutique de la SIM ou de la
 *   fiche ; les deux fiches s'écrivent dans la même transaction, la source
 *   disparaît avec sa dernière SIM ; un journal ; le rejeu rend le même
 *   résultat ; les refus n'écrivent rien.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { commandeSimHandler, COLLECTION_JOURNAL_SIMS } from '../../functions/src/clients/commandeSim.js'
import { MAX_SIMS, appliquerGeste } from '../../functions/src/clients/simsFiche.js'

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

const COLLECTIONS = ['users', 'globalClients', COLLECTION_JOURNAL_SIMS]
const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

const T0 = Date.UTC(2026, 11, 6, 9, 0)
const deps = () => ({ db, Timestamp, maintenant: () => T0 })

const CAISSIERE_A = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF SANKARIARE', active: true }
const CAISSIERE_B = { uid: 'u-b', role: 'member', storeId: 'store-b', storeName: 'C2EGF 10YAAR', active: true }
const PATRON = { uid: 'u-patron', role: 'system_manager', active: true, name: 'Le patron' }

const FICHE_MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
// Moussa avec une deuxième SIM, enregistrée par SA boutique (store-a).
const MOUSSA_DEUX_SIM = appliquerGeste(FICHE_MOUSSA, {
  action: 'ajouter', simId: 's2', dateAjout: '02/06/2026',
  sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' },
}, { boutique: { storeId: 'store-a', storeName: 'C2EGF SANKARIARE' } }).fiche
// Fiche d'avant la séparation, créée par store-b : tout dans `orange`.
const FICHE_ALI = { nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }

beforeEach(async () => {
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    // SEC-18 : les callables relisent la boutique du compte, active.
    ...['store-a', 'store-b'].map((id) => db.doc(`stores/${id}`).set({ active: true })),
    ...[CAISSIERE_A, CAISSIERE_B, PATRON].map((p) => db.doc(`users/${p.uid}`).set(p)),
    db.doc('globalClients/f1').set(MOUSSA_DEUX_SIM),
    db.doc('globalClients/f2').set(FICHE_ALI),
    db.doc('globalClients/f3').set({ nom: 'SAWADOGO', prenom: 'Inès', codeAgent: '5550001', orange: '5550001', registeredStoreId: 'store-a' }),
  ])
}, 30000)

const appel = (uid, data) => commandeSimHandler({ auth: uid ? { uid } : null, data }, deps())
const deplacer = (uid, over = {}) => appel(uid, {
  commandeId: 'd1', action: 'deplacer', clientId: 'f2', simId: 'n1', sourceId: 'f1', sourceSimId: 's2', sim: {}, dateAjout: '06/12/2026', ...over,
})
const lire = async (id) => (await db.doc(`globalClients/${id}`).get()).data()
const journaux = async () => (await db.collection(COLLECTION_JOURNAL_SIMS).get()).docs.map((d) => d.data())

describe('TC-440 — déplacer une SIM', () => {
  it('[TC-440-01] une caissière d’une autre boutique déplace la SIM 2 de Moussa vers Ali : deux fiches écrites, une entrée de journal', async () => {
    const r = await deplacer('u-b')
    expect(r).toEqual({ success: true, clientId: 'f2', simId: 'n1', sourceId: 'f1', sourceSupprimee: false })

    const moussa = await lire('f1')
    expect(moussa.sims.map((s) => s.id)).toEqual(['principale'])
    expect(moussa.identifiantsAgent).not.toContain('4082311')
    const ali = await lire('f2')
    expect(ali.sims.map((s) => s.id)).toEqual(['principale', 'n1'])
    expect(ali.sims[1]).toMatchObject({ codeAgent: '4082311', localite: 'Tanghin' })
    expect(ali.identifiantsAgent).toContain('4082311')

    const [journal] = await journaux()
    expect(journal).toMatchObject({
      commandeId: 'd1', action: 'deplacer', clientId: 'f2', sourceId: 'f1', simId: 'n1', sourceSimId: 's2',
      avant: { id: 's2', codeAgent: '4082311' }, apres: { id: 'n1', codeAgent: '4082311' },
      storeId: 'store-b', storeName: 'C2EGF 10YAAR', uid: 'u-b', role: 'member',
      resultat: r,
    })
    expect(journal.identifiants).toContain('4082311')
    expect(journal.heure.toMillis()).toBe(T0)
  })

  it('[TC-440-02] la dernière SIM d’une fiche créée par une autre boutique : déplacée, la fiche source supprimée', async () => {
    const r = await deplacer('u-a', { clientId: 'f1', sourceId: 'f2', sourceSimId: 'principale' })
    expect(r).toMatchObject({ sourceId: 'f2', sourceSupprimee: true })
    expect(await lire('f2')).toBeUndefined()
    expect((await lire('f1')).sims.at(-1)).toMatchObject({ id: 'n1', codeAgent: '3981120', registeredStoreId: 'store-a' })
    // Relecture finale, I2 : la fiche d'une autre boutique, effacée, se retrouve dans le journal.
    const [journal] = await journaux()
    expect(journal.ficheSupprimee).toEqual(FICHE_ALI)
  })

  it('[TC-440-03] la SIM arrive avec la boutique de la caissière, la date du geste, et la localité tapée', async () => {
    await deplacer('u-b', { sim: { localite: 'Kossodo' } })
    expect((await lire('f2')).sims[1]).toMatchObject({
      registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '06/12/2026',
      localite: 'Kossodo', agentCommercial: 'OUÉDRAOGO Paul',
    })
  })

  it('[TC-440-04] refus : cible = source, cible absente, cible pleine (14 SIM), le patron — et rien d’écrit', async () => {
    await expect(deplacer('u-b', { clientId: 'f1' })).rejects.toMatchObject({
      code: 'INVALID_COMMANDE', message: 'Une SIM ne se déplace pas vers sa propre fiche.',
    })
    await expect(deplacer('u-b', { clientId: 'f9' })).rejects.toMatchObject({ code: 'CLIENT_NOT_FOUND', message: 'Fiche introuvable.' })
    await expect(deplacer('u-patron')).rejects.toMatchObject({ code: 'ROLE_FORBIDDEN' })

    let pleine = FICHE_ALI
    for (let n = 2; n <= MAX_SIMS; n += 1) {
      pleine = appliquerGeste(pleine, { action: 'ajouter', simId: `s${n}`, dateAjout: '01/12/2026', sim: { codeAgent: `60900${String(n).padStart(2, '0')}` } }, { boutique: { storeId: 'store-b', storeName: 'B' } }).fiche
    }
    await db.doc('globalClients/f2').set(pleine)
    await expect(deplacer('u-b')).rejects.toMatchObject({ code: 'TROP_DE_SIM' })

    expect(await journaux()).toEqual([])
    expect((await lire('f1')).sims).toHaveLength(2)
  })

  it('[TC-440-05] la même SIM déplacée deux fois vers deux fiches : la seconde est refusée SIM_INCONNUE', async () => {
    await deplacer('u-b')
    await expect(deplacer('u-a', { commandeId: 'd2', clientId: 'f3', simId: 'n2' })).rejects.toMatchObject({
      code: 'SIM_INCONNUE', message: 'Cette SIM n’est plus sur la fiche.',
    })
    expect((await lire('f3')).sims).toBeUndefined()
    expect((await lire('f2')).sims.map((s) => s.id)).toEqual(['principale', 'n1'])
  })

  it('[TC-440-06] le même commandeId renvoyé rend le même résultat, sans rien réécrire', async () => {
    const premier = await deplacer('u-b')
    const second = await deplacer('u-b')
    expect(second).toEqual(premier)
    expect((await lire('f2')).sims).toHaveLength(2)
    expect(await journaux()).toHaveLength(1)
  })

  it('[TC-440-07] le code est aussi sur une troisième fiche : SIM_DEJA_PRISE avec son nom, rien d’écrit', async () => {
    await db.doc('globalClients/f3').set({ nom: 'SANOU', prenom: 'Issa', codeAgent: '4082311', orange: '4082311', registeredStoreId: 'store-a' })
    await expect(deplacer('u-b')).rejects.toMatchObject({ code: 'SIM_DEJA_PRISE', message: expect.stringContaining('SANOU') })
    expect(await journaux()).toEqual([])
    expect((await lire('f2')).sims).toBeUndefined()
  })

  it('[TC-440-08] un déplacement qui a supprimé la source, renvoyé : le même résultat, pas un refus', async () => {
    const premier = await deplacer('u-a', { clientId: 'f1', sourceId: 'f2', sourceSimId: 'principale' })
    const second = await deplacer('u-a', { clientId: 'f1', sourceId: 'f2', sourceSimId: 'principale' })
    expect(second).toEqual(premier)
    expect((await lire('f1')).sims).toHaveLength(3)
    expect(await journaux()).toHaveLength(1)
  })

  it('[TC-440-09] vers une fiche créée sans code (« Créer la fiche avec cette SIM ») : la SIM devient sa première', async () => {
    await db.doc('globalClients/f4').set({ nom: 'SANOU', prenom: 'Issa', codeAgent: '', numeroAgent: '', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' })
    await deplacer('u-b', { clientId: 'f4' })
    const issa = await lire('f4')
    expect(issa.sims.map((s) => s.id)).toEqual(['n1'])
    expect(issa).toMatchObject({ codeAgent: '4082311', localite: 'Tanghin', identifiantsAgent: ['4082311'] })
  })
})

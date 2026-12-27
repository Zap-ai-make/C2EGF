/**
 * TC-425 — commandeSim : ajouter, modifier, retirer une SIM d'une fiche.
 *   Handler avec l'émulateur Firestore, { db } et l'horloge injectés.
 *
 * Spec : docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Les gestes ».
 *
 * Comportement protégé :
 *   gestes    : la liste des SIM et les miroirs écrits par le serveur seul ; la
 *               boutique d'une SIM ajoutée vient du profil ; la dernière SIM
 *               retirée supprime la fiche ;
 *   doublon   : une valeur portée par une autre fiche (quatre chemins : code,
 *               numéro, vieux `orange`, `identifiantsAgent` en chiffres) ou par
 *               une autre SIM de la même fiche est refusée, porteur nommé ;
 *   rejeu     : le même `commandeId` ne refait rien et rend le même résultat ;
 *   droits    : retirer = boutique de la SIM ou patron de C2EGF ; ajouter et
 *               modifier = comptes de boutique ; charge en liste blanche ;
 *   journal   : `journalSims/{commandeId}`, identifiants en chiffres seuls.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { commandeSimHandler, COLLECTION_JOURNAL_SIMS } from '../../functions/src/clients/commandeSim.js'
import { MAX_SIMS } from '../../functions/src/clients/simsFiche.js'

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

const COLLECTIONS = ['users', 'globalClients', COLLECTION_JOURNAL_SIMS]

const effacer = async (chemin) => {
  const snap = await db.collection(chemin).get()
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
}

const T0 = Date.UTC(2026, 11, 4, 9, 0)
const deps = () => ({ db, Timestamp, maintenant: () => T0 })

const CAISSIERE_A = { uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF SANKARIARE', active: true }
const CAISSIERE_B = { uid: 'u-b', role: 'member', storeId: 'store-b', storeName: 'C2EGF 10YAAR', active: true }
const PATRON = { uid: 'u-patron', role: 'system_manager', active: true, name: 'Le patron' }
const DEALER = { uid: 'u-dealer', role: 'dealer', active: true }

const FICHE_MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}

beforeEach(async () => {
  await Promise.all(COLLECTIONS.map(effacer))
  await Promise.all([
    // SEC-18 : les callables relisent la boutique du compte, active.
    ...['store-a', 'store-b'].map((id) => db.doc(`stores/${id}`).set({ active: true })),
    ...[CAISSIERE_A, CAISSIERE_B, PATRON, DEALER].map((p) => db.doc(`users/${p.uid}`).set(p)),
    db.doc('globalClients/f1').set(FICHE_MOUSSA),
    // Fiche d'avant la séparation : tout dans `orange`.
    db.doc('globalClients/f2').set({ nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF SIEGE' }),
  ])
}, 30000)

let numero = 0
const appel = (uid, data) => commandeSimHandler({ auth: uid ? { uid } : null, data }, deps())
const nouvelleCommande = () => `cmd-${++numero}`

const ajouter = (uid, sim, { clientId = 'f1', simId = 's2', commandeId = nouvelleCommande() } = {}) =>
  appel(uid, { commandeId, action: 'ajouter', clientId, simId, sim: { codeAgent: '', numeroAgent: '', localite: '', agentCommercial: '', ...sim }, dateAjout: '02/06/2026' })

const lire = async (id) => (await db.doc(`globalClients/${id}`).get()).data()

describe('TC-425 — gestes', () => {
  it('[TC-425-01] ajoute une SIM : sims, miroirs, boutique du profil, journal', async () => {
    const r = await appel('u-b', {
      commandeId: 'c1', action: 'ajouter', clientId: 'f1', simId: 's2',
      sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' },
      dateAjout: '02/06/2026',
    })
    expect(r).toEqual({ success: true, clientId: 'f1', simId: 's2', supprimee: false })

    const f = await lire('f1')
    expect(f.sims.map((s) => s.id)).toEqual(['principale', 's2'])
    expect(f.sims[1]).toMatchObject({ registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '02/06/2026', localite: 'Tanghin' })
    expect(f.sims[0].registeredStoreId).toBe('store-a')
    expect(f.identifiantsAgent).toEqual(['4082157', '07123456', '4082311'])
    expect(f.codeAgent).toBe('4082157')
    expect(f.registeredStoreId).toBe('store-a')

    const journal = (await db.doc(`${COLLECTION_JOURNAL_SIMS}/c1`).get()).data()
    expect(journal).toMatchObject({
      commandeId: 'c1', action: 'ajouter', clientId: 'f1', simId: 's2', avant: null,
      storeId: 'store-b', storeName: 'C2EGF 10YAAR', uid: 'u-b', role: 'member', identifiants: ['4082311'],
      resultat: { success: true, clientId: 'f1', simId: 's2', supprimee: false },
    })
    expect(journal.heure.toMillis()).toBe(T0)
  })

  it('[TC-425-02] le même commandeId rejoué ne crée pas une deuxième SIM et rend le même résultat', async () => {
    const premier = await ajouter('u-b', { codeAgent: '4082311' }, { commandeId: 'c-rejeu' })
    const second = await ajouter('u-b', { codeAgent: '4082311' }, { commandeId: 'c-rejeu' })
    expect(second).toEqual(premier)
    expect((await lire('f1')).sims).toHaveLength(2)
  })

  it('[TC-425-03] modifier la principale sans changer son code passe (la fiche ne se refuse pas à elle-même)', async () => {
    await ajouter('u-b', { codeAgent: '4082311' })
    await appel('u-b', { commandeId: nouvelleCommande(), action: 'modifier', clientId: 'f1', simId: 'principale', sim: { codeAgent: '4082157', localite: 'Kossodo' } })
    const f = await lire('f1')
    expect(f.localite).toBe('Kossodo')
    expect(f.sims[0].localite).toBe('Kossodo')
  })

  it('[TC-425-04] modifier une fiche à une SIM écrit les champs du haut, sans créer sims', async () => {
    await appel('u-b', { commandeId: nouvelleCommande(), action: 'modifier', clientId: 'f1', simId: 'principale', sim: { agentCommercial: 'KABORÉ Fatim' } })
    const f = await lire('f1')
    expect(f).not.toHaveProperty('sims')
    expect(f.agentCommercial).toBe('KABORÉ Fatim')
  })

  it('[TC-425-05] refuse la quinzième SIM (TROP_DE_SIM)', async () => {
    for (let n = 2; n <= MAX_SIMS; n += 1) {
      await ajouter('u-b', { codeAgent: `40900${String(n).padStart(2, '0')}` }, { simId: `s${n}` })
    }
    await expect(ajouter('u-b', { codeAgent: '4090099' }, { simId: 's99' })).rejects.toMatchObject({ code: 'TROP_DE_SIM', message: '14 SIM au plus par fiche.' })
  })

  it('[TC-425-06] refuse une SIM inconnue et une SIM sans identifiant', async () => {
    await expect(appel('u-b', { commandeId: nouvelleCommande(), action: 'modifier', clientId: 'f1', simId: 'nulle-part', sim: {} }))
      .rejects.toMatchObject({ code: 'SIM_INCONNUE' })
    await expect(ajouter('u-b', {})).rejects.toMatchObject({ code: 'SIM_SANS_IDENTIFIANT' })
  })

  it('[TC-425-07] refuse une fiche introuvable', async () => {
    await expect(ajouter('u-b', { codeAgent: '4082311' }, { clientId: 'f-fantome' })).rejects.toMatchObject({ code: 'CLIENT_NOT_FOUND' })
  })
})

describe('TC-425 — anti-doublon', () => {
  it('[TC-425-10] refuse une SIM déjà portée par une autre fiche, en nommant le porteur (vieux champ orange)', async () => {
    await expect(ajouter('u-b', { codeAgent: '3981120' })).rejects.toMatchObject({
      code: 'SIM_DEJA_PRISE',
      message: expect.stringContaining('KONÉ Ali'),
    })
    expect(await lire('f1')).not.toHaveProperty('sims')
  })

  it('[TC-425-11] refuse une valeur portée par le numéro agent d\'une autre fiche', async () => {
    await db.doc('globalClients/f3').set({ nom: 'ZONGO', prenom: 'Awa', codeAgent: '', numeroAgent: '05110872', orange: '05110872', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' })
    await expect(ajouter('u-b', { numeroAgent: '05110872' })).rejects.toMatchObject({ code: 'SIM_DEJA_PRISE' })
  })

  it('[TC-425-12] trouve un doublon écrit autrement grâce à identifiantsAgent (06 45 67 89 / 06456789)', async () => {
    await ajouter('u-b', { codeAgent: '4090012', numeroAgent: '06456789' }, { simId: 's3' })
    await db.doc('globalClients/f4').set({ nom: 'SANOU', prenom: 'Issa', codeAgent: '4100587', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' })
    await expect(ajouter('u-b', { numeroAgent: '06 45 67 89' }, { clientId: 'f4', simId: 'x' })).rejects.toMatchObject({ code: 'SIM_DEJA_PRISE' })
  })

  it('[TC-425-13] refuse une valeur déjà sur une autre SIM de la même fiche', async () => {
    await ajouter('u-b', { codeAgent: '4082311' })
    await expect(ajouter('u-b', { numeroAgent: '07123456' }, { simId: 's3' })).rejects.toMatchObject({
      code: 'SIM_DEJA_PRISE',
      message: expect.stringContaining('autre SIM de cette fiche'),
    })
    await expect(appel('u-b', { commandeId: nouvelleCommande(), action: 'modifier', clientId: 'f1', simId: 's2', sim: { codeAgent: '4082157' } }))
      .rejects.toMatchObject({ code: 'SIM_DEJA_PRISE' })
  })
})

describe('TC-425 — retirer', () => {
  it('[TC-425-20] refusé à une autre boutique, permis à la boutique de la SIM', async () => {
    await ajouter('u-b', { codeAgent: '4082311' })
    await expect(appel('u-b', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 'principale' }))
      .rejects.toMatchObject({ code: 'RETRAIT_INTERDIT' })
    await appel('u-b', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 's2' })
    expect((await lire('f1')).sims.map((s) => s.id)).toEqual(['principale'])
  })

  it('[TC-425-21] le patron de C2EGF retire n\'importe quelle SIM', async () => {
    await ajouter('u-b', { codeAgent: '4082311' })
    await appel('u-patron', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 'principale' })
    const f = await lire('f1')
    expect(f.sims.map((s) => s.id)).toEqual(['s2'])
    expect(f.codeAgent).toBe('4082311')
  })

  it('[TC-425-23] la dernière SIM ne se retire que par la boutique d\'origine de la fiche, ou le patron', async () => {
    // Revue finale, I2 : retirer la dernière SIM SUPPRIME la fiche, et la spec
    // réserve la suppression d'une fiche à sa boutique d'origine.
    await ajouter('u-b', { codeAgent: '4082311' })
    await appel('u-a', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 'principale' })
    await expect(appel('u-b', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 's2' }))
      .rejects.toMatchObject({ code: 'RETRAIT_INTERDIT', message: expect.stringContaining('créé cette fiche') })
    expect((await db.doc('globalClients/f1').get()).exists).toBe(true)
    await appel('u-a', { commandeId: nouvelleCommande(), action: 'retirer', clientId: 'f1', simId: 's2' })
    expect((await db.doc('globalClients/f1').get()).exists).toBe(false)
  })

  it('[TC-425-22] retirer la dernière SIM supprime la fiche et le journalise', async () => {
    const r = await appel('u-a', { commandeId: 'c-fin', action: 'retirer', clientId: 'f1', simId: 'principale' })
    expect(r).toEqual({ success: true, clientId: 'f1', simId: 'principale', supprimee: true })
    expect((await db.doc('globalClients/f1').get()).exists).toBe(false)
    expect((await db.doc(`${COLLECTION_JOURNAL_SIMS}/c-fin`).get()).data()).toMatchObject({
      action: 'retirer', apres: null, avant: { codeAgent: '4082157' }, identifiants: ['4082157', '07123456'],
    })
  })
})

describe('TC-425 — droits et charge', () => {
  it('[TC-425-30] refuse un appel sans authentification', async () => {
    await expect(ajouter(null, { codeAgent: '4082311' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('[TC-425-31] refuse un dealer, et le patron pour ajouter ou modifier', async () => {
    await expect(ajouter('u-dealer', { codeAgent: '4082311' })).rejects.toMatchObject({ code: 'ROLE_FORBIDDEN' })
    await expect(ajouter('u-patron', { codeAgent: '4082311' })).rejects.toMatchObject({ code: 'ROLE_FORBIDDEN' })
  })

  it('[TC-425-32] refuse une clé inconnue, une action inconnue, un identifiant qui serait un chemin', async () => {
    await expect(appel('u-b', { commandeId: 'c', action: 'ajouter', clientId: 'f1', simId: 's2', sim: {}, storeId: 'store-z' }))
      .rejects.toMatchObject({ code: 'INVALID_REQUEST_ID' })
    await expect(appel('u-b', { commandeId: 'c', action: 'fusionner', clientId: 'f1', simId: 's2' }))
      .rejects.toMatchObject({ code: 'INVALID_COMMANDE' })
    await expect(appel('u-b', { commandeId: 'c', action: 'retirer', clientId: 'f1/x/y', simId: 's2' }))
      .rejects.toMatchObject({ code: 'INVALID_CLIENT_ID' })
    await expect(appel('u-b', { commandeId: 'a/b', action: 'retirer', clientId: 'f1', simId: 's2' }))
      .rejects.toMatchObject({ code: 'INVALID_COMMANDE' })
  })

  it('[TC-425-33] refuse un champ de SIM inconnu (la boutique ne se choisit pas)', async () => {
    await expect(appel('u-b', { commandeId: 'c', action: 'ajouter', clientId: 'f1', simId: 's2', sim: { codeAgent: '4082311', registeredStoreId: 'store-z' } }))
      .rejects.toMatchObject({ code: 'INVALID_COMMANDE' })
  })
})

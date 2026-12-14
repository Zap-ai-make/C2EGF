/**
 * TC-464 — Une boutique désactivée perd aussi les SIM, le code de liaison,
 * l'historique d'un agent et la mesure de sa position (audit du 14 décembre,
 * SEC-18).
 *
 * SEC-05 : une boutique passée à `active: false` perd ses accès, même si ses
 * comptes restent actifs. Ces quatre callables lisaient le profil, jamais la
 * boutique : un compte resté actif ajoutait, déplaçait ou effaçait des SIM.
 *
 * Le même compte, la même charge : refusé quand sa boutique est désactivée,
 * accepté quand elle est active. Le patron, sans boutique, n'est pas concerné.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { commandeSimHandler } from '../../functions/src/clients/commandeSim.js'
import { genererCodeLiaisonHandler } from '../../functions/src/oxygen/genererCodeLiaison.js'
import { listClientHistoryHandler } from '../../functions/src/clients/listClientHistory.js'
import { positionParTelephoneHandler } from '../../functions/src/boutiques/positionParTelephone.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const FICHE = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', registeredStoreId: 'store-a', registeredStoreName: 'Boutique A', dateAjout: '14/03/2026',
}

// 30 s : le premier passage attend le démarrage de firebase-admin (comme TC-458).
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    db.doc('users/u-a').set({ role: 'store_admin', active: true, storeId: 'store-a', storeName: 'Boutique A', name: 'Awa' }),
    db.doc('users/u-patron').set({ role: 'system_manager', active: true, name: 'Le patron' }),
    db.doc('stores/store-a').set({ active: true, name: 'Boutique A' }),
    db.doc('globalClients/f1').set(FICHE),
  ])
}, 30000)

const desactiver = () => db.doc('stores/store-a').update({ active: false })
const refus = async (promesse) => promesse.then(() => { throw new Error('Aucun refus') }, (e) => e)

const T0 = Date.UTC(2026, 11, 14, 9, 0)
let numero = 0
const ajouterSim = (uid = 'u-a') => commandeSimHandler(
  { auth: { uid }, data: { commandeId: `c-${++numero}`, action: 'ajouter', clientId: 'f1', simId: `s-${numero}`, sim: { codeAgent: `40823${numero}0`, numeroAgent: '', localite: '', agentCommercial: '' }, dateAjout: '14/12/2026' } },
  { db, Timestamp, maintenant: () => T0, signalerSims: async () => {} },
)
const retirerSim = (uid) => commandeSimHandler(
  { auth: { uid }, data: { commandeId: `c-${++numero}`, action: 'retirer', clientId: 'f1', simId: 's-deja' } },
  { db, Timestamp, maintenant: () => T0, signalerSims: async () => {} },
)
const genererCode = () => genererCodeLiaisonHandler(
  { auth: { uid: 'u-a' }, data: { clientId: 'f1' } },
  { db, Timestamp, maintenant: () => T0, oxygen: { actif: true, distributeurId: 'c2egf', nom: 'C2EGF' } },
)
const historique = (uid = 'u-a') => listClientHistoryHandler({ auth: { uid }, data: { clientId: 'f1' } }, { db })
const ouvrirMesure = () => positionParTelephoneHandler({ auth: { uid: 'u-a' }, data: { action: 'ouvrir' } }, { db, Timestamp, maintenant: () => T0 })

describe('TC-464 — une boutique désactivée et les callables', () => {
  it('[TC-464-01] commandeSim : refusé, et la fiche ne bouge pas ; accepté une fois la boutique active', async () => {
    await desactiver()
    expect((await refus(ajouterSim()))?.code).toBe('STORE_INACTIVE')
    expect((await db.doc('globalClients/f1').get()).data().sims).toBeUndefined()

    await db.doc('stores/store-a').update({ active: true })
    expect(await ajouterSim()).toMatchObject({ success: true, clientId: 'f1' })
  })

  it('[TC-464-02] commandeSim : le patron, sans boutique, n’est pas concerné', async () => {
    await desactiver()
    // Le refus vient de la SIM inconnue, pas d'une boutique qu'il n'a pas.
    expect((await refus(retirerSim('u-patron')))?.code).not.toBe('STORE_INACTIVE')
  })

  it('[TC-464-03] genererCodeLiaison : refusé, aucun code écrit', async () => {
    await desactiver()
    expect((await refus(genererCode()))?.code).toBe('STORE_INACTIVE')
    expect((await db.doc('codesLiaisonOxygen/f1').get()).exists).toBe(false)

    await db.doc('stores/store-a').update({ active: true })
    expect(await genererCode()).toMatchObject({ success: true })
  })

  it('[TC-464-04] listClientHistory : refusé ; le patron lit toujours', async () => {
    await desactiver()
    expect((await refus(historique()))?.code).toBe('STORE_INACTIVE')
    expect(await historique('u-patron')).toHaveProperty('lignes')

    await db.doc('stores/store-a').update({ active: true })
    expect(await historique()).toHaveProperty('lignes')
  })

  it('[TC-464-05] positionParTelephone, ouvrir : refusé, aucun jeton écrit', async () => {
    await desactiver()
    expect((await refus(ouvrirMesure()))?.code).toBe('STORE_INACTIVE')
    expect((await db.collection('jetonsPosition').get()).size).toBe(0)

    await db.doc('stores/store-a').update({ active: true })
    expect(await ouvrirMesure()).toHaveProperty('jeton')
  })

  // Relecture du lot E2, m4 : ce que le plan annonçait sans le tester.
  it('[TC-464-07] commandeSim : un rejeu après la désactivation est refusé, sans rien écrire', async () => {
    const geste = { commandeId: 'c-rejeu', action: 'ajouter', clientId: 'f1', simId: 's-rejeu', sim: { codeAgent: '4082399', numeroAgent: '', localite: '', agentCommercial: '' }, dateAjout: '14/12/2026' }
    const envoyer = () => commandeSimHandler({ auth: { uid: 'u-a' }, data: geste }, { db, Timestamp, maintenant: () => T0, signalerSims: async () => {} })
    await envoyer()
    const avant = (await db.doc('globalClients/f1').get()).data()

    await desactiver()
    expect((await refus(envoyer()))?.code).toBe('STORE_INACTIVE')
    expect((await db.doc('globalClients/f1').get()).data()).toEqual(avant)
  })

  it('[TC-464-08] commandeSim, deplacer : refusé, les deux fiches ne bougent pas', async () => {
    await ajouterSim()
    const source = (await db.doc('globalClients/f1').get()).data()
    await db.doc('globalClients/f2').set({ ...FICHE, nom: 'KONÉ', prenom: 'Ali', codeAgent: '3981120', numeroAgent: '', orange: '3981120' })
    const deplacer = () => commandeSimHandler(
      { auth: { uid: 'u-a' }, data: { commandeId: 'c-dep', action: 'deplacer', clientId: 'f2', simId: 'n1', sourceId: 'f1', sourceSimId: source.sims[1].id, sim: {}, dateAjout: '14/12/2026' } },
      { db, Timestamp, maintenant: () => T0, signalerSims: async () => {} },
    )

    await desactiver()
    expect((await refus(deplacer()))?.code).toBe('STORE_INACTIVE')
    expect((await db.doc('globalClients/f1').get()).data()).toEqual(source)
    expect((await db.doc('globalClients/f2').get()).data().sims).toBeUndefined()

    await db.doc('stores/store-a').update({ active: true })
    expect(await deplacer()).toMatchObject({ success: true })
  })

  it('[TC-464-06] une boutique absente vaut une boutique désactivée', async () => {
    await db.doc('stores/store-a').delete()
    expect((await refus(ajouterSim()))?.code).toBe('STORE_INACTIVE')
    expect((await refus(genererCode()))?.code).toBe('STORE_INACTIVE')
    expect((await refus(historique()))?.code).toBe('STORE_INACTIVE')
    expect((await refus(ouvrirMesure()))?.code).toBe('STORE_INACTIVE')
  })
})

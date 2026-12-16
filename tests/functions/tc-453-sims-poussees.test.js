/**
 * TC-453 — Les SIM poussées à Oxygen après chaque geste de `commandeSim`.
 *   Handlers avec l'émulateur Firestore ; l'envoi du signal est injecté.
 *
 * Spec : docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * « Les SIM poussées à Oxygen (2026-12-10) ». Contrat Oxygen : liaison-agent §10.6.5.
 *
 * Comportement protégé :
 *   un signal par liaison ACTIVE de chaque fiche touchée (départ et arrivée
 *   d'un déplacement), rejeu compris ;
 *   { action: 'signal', liaison, codes?, anciennesSims } — le contenu de la
 *   première page de `lireActivite` : `anciennesSims` depuis le début des
 *   périodes de CE compte ; fiche supprimée, `codes` absent ;
 *   `etatLe` : l'instant de la lecture, pour qu'Oxygen ignore un état plus ancien ;
 *   un envoi ou une lecture qui échoue est journalisé, et le geste réussit.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { commandeSimHandler } from '../../functions/src/clients/commandeSim.js'
import { pousserSimsAOxygen } from '../../functions/src/oxygen/simsPoussees.js'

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

const H = 3_600_000
const T0 = Date.UTC(2026, 11, 10, 9, 0)
const ts = (ms) => Timestamp.fromMillis(ms)

let signaux
let journal
let signaler
const logWriter = (entree) => journal.push(entree)
const deps = () => ({ db, Timestamp, maintenant: () => T0, signalerSims: signaler, logWriter })
const appel = (data, uid = 'u-a') => commandeSimHandler({ auth: { uid }, data }, deps())

const ajouter = (over = {}) => appel({
  commandeId: 'c1', action: 'ajouter', clientId: 'f-a', simId: 's2',
  sim: { codeAgent: '4082311', numeroAgent: '', localite: '', agentCommercial: '' }, dateAjout: '10/12/2026', ...over,
})
const parLiaison = () => Object.fromEntries(signaux.map((s) => [s.liaison, s]))

const liaison = (compteOxygen, clientId, debutMs, over = {}) => ({
  compteOxygen, distributeurId: 'c2egf', clientId, debutLe: ts(debutMs), finLe: null, ...over,
})

beforeEach(async () => {
  signaux = []
  journal = []
  signaler = async (corps) => { signaux.push(corps) }
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await Promise.all([
    // SEC-18 : les callables relisent la boutique du compte, active.
    ...['store-a', 'store-b'].map((id) => db.doc(`stores/${id}`).set({ active: true })),
    db.doc('users/u-a').set({ uid: 'u-a', role: 'store_admin', storeId: 'store-a', storeName: 'C2EGF SANKARIARE', active: true }),
    db.doc('users/u-b').set({ uid: 'u-b', role: 'member', storeId: 'store-b', storeName: 'C2EGF 10YAAR', active: true }),
    db.doc('globalClients/f-a').set({
      nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
      registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
    }),
    db.doc('globalClients/f-b').set({ nom: 'KONÉ', prenom: 'Ali', orange: '3981120', registeredStoreId: 'store-a' }),
    db.doc('globalClients/f-src').set({
      nom: 'SAWADOGO', prenom: 'Issa', codeAgent: '5550001', numeroAgent: '', orange: '5550001', registeredStoreId: 'store-b',
      sims: [{ id: 'p', codeAgent: '5550001', numeroAgent: '', registeredStoreId: 'store-b' }], identifiantsAgent: ['5550001'],
    }),
    db.doc('liaisonsOxygen/L1').set(liaison('cpt-1', 'f-a', T0 - 3 * H)),
    db.doc('liaisonsOxygen/Lfermee').set(liaison('cpt-9', 'f-a', T0 - 5 * H, { finLe: ts(T0 - 4 * H) })),
    db.doc('liaisonsOxygen/Ls').set(liaison('cpt-s', 'f-src', T0 - 2 * H)),
  ])
}, 30000)

describe('TC-453 — les SIM poussées à Oxygen', () => {
  it('[TC-453-01] une SIM ajoutée : un signal à la liaison active, ses codes, aucun à la fermée', async () => {
    expect(await ajouter()).toMatchObject({ success: true })
    expect(signaux).toEqual([{
      action: 'signal', liaison: 'L1',
      codes: [{ code: '4082157', numero: '07123456' }, { code: '4082311' }],
      anciennesSims: [], etatLe: T0,
    }])
  })

  it('[TC-453-02] une fiche sans liaison active : aucun signal', async () => {
    expect(await ajouter({ clientId: 'f-b' })).toMatchObject({ success: true })
    expect(signaux).toEqual([])
  })

  it('[TC-453-03] la dernière SIM déplacée : l’arrivée la reçoit, le départ (fiche supprimée) la voit partie', async () => {
    const r = await appel({
      commandeId: 'd1', action: 'deplacer', clientId: 'f-a', simId: 'n1', sourceId: 'f-src', sourceSimId: 'p', sim: {}, dateAjout: '10/12/2026',
    })
    expect(r).toMatchObject({ success: true, sourceSupprimee: true })
    const { L1, Ls } = parLiaison()
    expect(L1.codes).toEqual([{ code: '4082157', numero: '07123456' }, { code: '5550001' }])
    expect(Ls).toEqual({ action: 'signal', liaison: 'Ls', anciennesSims: [{ code: '5550001', partieLe: T0 }], etatLe: T0 })
    expect(signaux).toHaveLength(2)
  })

  it('[TC-453-04] deux comptes sur la fiche : chacun ses SIM parties, depuis le début de ses périodes', async () => {
    await Promise.all([
      db.doc('liaisonsOxygen/L2').set(liaison('cpt-2', 'f-a', T0 - H)),
      db.doc('journalSims/r0').set({
        action: 'retirer', clientId: 'f-a', simId: 's9', avant: { id: 's9', codeAgent: '6660001', numeroAgent: '' }, apres: null, heure: ts(T0 - 2 * H),
      }),
    ])
    await ajouter()
    const { L1, L2 } = parLiaison()
    expect(L1.anciennesSims).toEqual([{ code: '6660001', partieLe: T0 - 2 * H }])
    expect(L2.anciennesSims).toEqual([])
    expect(L2.codes).toEqual(L1.codes)
  })

  it('[TC-453-05] un envoi qui échoue : journalisé, le geste réussit quand même', async () => {
    signaler = async () => { throw Object.assign(new Error('Signal Oxygen : envoi 500'), { statut: 500 }) }
    expect(await ajouter()).toMatchObject({ success: true })
    expect((await db.doc('globalClients/f-a').get()).data().sims).toHaveLength(2)
    expect(journal).toEqual([expect.objectContaining({ severity: 'WARNING', event: 'OXYGEN_SIGNAL_SIMS_ECHEC', liaison: 'L1', statut: 500 })])
  })

  // Audit du 14 décembre, RES-02 : un échec du réseau ne gardait que « TypeError ».
  it('[TC-453-05b] un échec du réseau garde son code (cause), sans rien d’autre', async () => {
    signaler = async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' }) }) }
    expect(await ajouter()).toMatchObject({ success: true })
    expect(journal).toEqual([{ severity: 'WARNING', event: 'OXYGEN_SIGNAL_SIMS_ECHEC', liaison: 'L1', erreur: 'TypeError', cause: 'ECONNREFUSED' }])
  })

  it('[TC-453-06] une lecture qui lève : journalisée, rien ne remonte', async () => {
    const enPanne = { collection: () => { throw new Error('quota') }, doc: () => { throw new Error('quota') } }
    await expect(pousserSimsAOxygen(enPanne, ['f-a'], { signaler, logWriter })).resolves.toBeUndefined()
    expect(signaux).toEqual([])
    expect(journal).toEqual([expect.objectContaining({ severity: 'WARNING', event: 'OXYGEN_SIGNAL_SIMS_ECHEC', erreur: 'Error' })])
  })

  it('[TC-453-07] un geste rejoué renvoie le signal ; un code modifié part aussi', async () => {
    await ajouter()
    await ajouter()
    expect(signaux).toHaveLength(2)
    expect(signaux[1]).toEqual(signaux[0])

    await appel({
      commandeId: 'm1', action: 'modifier', clientId: 'f-a', simId: 's2',
      sim: { codeAgent: '4082399', numeroAgent: '', localite: '', agentCommercial: '' },
    })
    expect(signaux.at(-1).codes).toEqual([{ code: '4082157', numero: '07123456' }, { code: '4082399' }])
  })

  // ─── Relecture du plan 11 ─────────────────────────────────────────────────

  it('[TC-453-08] (M1) un rejeu ne signale que la fiche du geste rejoué, pas celle que la requête nomme', async () => {
    await ajouter()
    await ajouter({ clientId: 'f-src' })
    expect(signaux.map((s) => s.liaison)).toEqual(['L1', 'L1'])
  })

  it('[TC-453-09] (Q3) une modification qui ne touche ni le code ni le numéro : aucun signal', async () => {
    await ajouter()
    await appel({
      commandeId: 'm1', action: 'modifier', clientId: 'f-a', simId: 's2',
      sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' },
    })
    expect(signaux).toHaveLength(1)
  })

  it('[TC-453-10] (M3, M4) une fiche illisible n’empêche pas le signal de l’autre ; son code d’erreur est journalisé', async () => {
    const panne = Object.assign(new Error('quota'), { code: 8 })
    const partiel = {
      collection: (chemin) => db.collection(chemin),
      doc: (chemin) => (chemin === 'globalClients/f-src' ? { get: async () => { throw panne } } : db.doc(chemin)),
    }
    await pousserSimsAOxygen(partiel, ['f-a', 'f-src'], { signaler, logWriter })
    expect(signaux.map((s) => s.liaison)).toEqual(['L1'])
    expect(journal).toEqual([expect.objectContaining({ event: 'OXYGEN_SIGNAL_SIMS_ECHEC', clientId: 'f-src', code: 8 })])
  })

  it('[TC-453-11] (T1) un geste refusé n’envoie rien', async () => {
    await expect(ajouter({ sim: { codeAgent: '5550001', numeroAgent: '', localite: '', agentCommercial: '' } }))
      .rejects.toMatchObject({ code: 'SIM_DEJA_PRISE' })
    expect(signaux).toEqual([])
  })

  it('[TC-453-12] (T2) Oxygen éteint dans le profil : aucune lecture, aucun signal', async () => {
    const enPanne = { collection: () => { throw new Error('lu') }, doc: () => { throw new Error('lu') } }
    await pousserSimsAOxygen(enPanne, ['f-a'], { signaler, logWriter, oxygen: { actif: false } })
    expect(signaux).toEqual([])
    expect(journal).toEqual([])
  })

  it('[TC-453-13] (T3) un compte revenu sur la fiche : ses SIM parties depuis sa PREMIÈRE période', async () => {
    await Promise.all([
      db.doc('liaisonsOxygen/L1ancienne').set(liaison('cpt-1', 'f-a', T0 - 6 * H, { finLe: ts(T0 - 5 * H) })),
      db.doc('journalSims/r0').set({
        action: 'retirer', clientId: 'f-a', simId: 's9', avant: { id: 's9', codeAgent: '6660001', numeroAgent: '' }, apres: null, heure: ts(T0 - 4 * H),
      }),
    ])
    await ajouter()
    expect(signaux).toEqual([expect.objectContaining({ liaison: 'L1', anciennesSims: [{ code: '6660001', partieLe: T0 - 4 * H }] })])
  })

  it('[TC-453-14] (T4) la dernière SIM retirée : la fiche supprimée, la SIM partie, sans codes', async () => {
    expect(await appel({ commandeId: 'r1', action: 'retirer', clientId: 'f-src', simId: 'p' }, 'u-b')).toMatchObject({ supprimee: true })
    expect(signaux).toEqual([{ action: 'signal', liaison: 'Ls', anciennesSims: [{ code: '5550001', partieLe: T0 }], etatLe: T0 }])
  })

  it('[TC-453-15] (T5) un rejeu après un changement porte l’état d’après', async () => {
    await ajouter()
    await appel({
      commandeId: 'm1', action: 'modifier', clientId: 'f-a', simId: 's2',
      sim: { codeAgent: '4082399', numeroAgent: '', localite: '', agentCommercial: '' },
    })
    await ajouter()
    expect(signaux.at(-1).codes).toEqual([{ code: '4082157', numero: '07123456' }, { code: '4082399' }])
  })

  it('[TC-453-16] (M2) etatLe : l’heure de la lecture, pour qu’Oxygen ignore un état plus ancien', async () => {
    await pousserSimsAOxygen(db, ['f-a'], { signaler, logWriter, maintenant: () => T0 + 5000 })
    expect(signaux).toEqual([expect.objectContaining({ liaison: 'L1', etatLe: T0 + 5000 })])
  })
})

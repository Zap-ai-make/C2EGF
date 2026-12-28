/**
 * TC-570 — Le répertoire des numéros d'identité (`identitesClients/{cle}`),
 *   entretenu par le déclencheur des fiches, et le statut calculé côté serveur.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.1,
 * §6.6. Contrat : liaison-agent v8 §11.3 (`numeroSurAutreFiche`).
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue, FieldPath } from 'firebase-admin/firestore'
import { majAnnuaireClientsHandler } from '../../functions/src/clients/annuaireClients.js'
import { compterBlocsOxygen } from '../../scripts/lib/identitesClients.mjs'
import {
  COLLECTION_IDENTITES, COLLECTION_JOURNAL_VERIFICATION, porteursDe, verificationDeFiche,
} from '../../functions/src/clients/identitesClients.js'

let adminApp
let db
const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Valeur reçue : "${PROJECT_ID}"`)
  adminApp = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID })
  db = getFirestore(adminApp)
  // La première connexion à l'émulateur est lente : elle ne doit pas compter
  // dans le temps d'un test.
  return db.doc('chauffe/x').get()
}, 60000)

afterAll(async () => {
  if (adminApp) await deleteApp(adminApp)
})

beforeEach(async () => {
  const url = `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Impossible de vider l'émulateur Firestore : HTTP ${res.status}`)
}, 30000)

const deps = () => ({ db, FieldValue, FieldPath })
const instantane = (donnees) => ({ exists: donnees !== null, data: () => donnees ?? undefined })
/** L'événement tel que Firestore le livre : `before` et `after`, l'un ou l'autre absent. */
const evenement = (clientId, avant, apres) => ({ params: { clientId }, data: { before: instantane(avant), after: instantane(apres) } })
const porteurs = async (cle) => (await db.doc(`${COLLECTION_IDENTITES}/${cle}`).get()).data()?.fiches ?? null
const ecrire = (clientId, donnees) => db.doc(`globalClients/${clientId}`).set(donnees)

const FICHE = { nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'b 1234-5678', codeAgent: '1234567', numeroAgent: '' }
const LECTURE_570 = { nom: 'TRAORE', prenoms: 'AWA', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1 }

describe('TC-570 — le déclencheur tient le répertoire', () => {
  it('[TC-570-01] une fiche créée entre sous son numéro normalisé', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    expect(await porteurs('B12345678')).toEqual(['f1'])
  })

  it('[TC-570-02] un numéro changé : retirée de l’ancien, ajoutée au nouveau', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    const apres = { ...FICHE, numeroIdentite: 'B87654321' }
    await ecrire('f1', apres)
    await majAnnuaireClientsHandler(evenement('f1', FICHE, apres), deps())
    expect(await porteurs('B12345678')).toEqual([])
    expect(await porteurs('B87654321')).toEqual(['f1'])
  })

  it('[TC-570-03] une fiche supprimée sort du répertoire', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    await db.doc('globalClients/f1').delete()
    await majAnnuaireClientsHandler(evenement('f1', FICHE, null), deps())
    expect(await porteurs('B12345678')).toEqual([])
  })

  it('[TC-570-04] des événements dans le désordre : la fiche relue fait foi', async () => {
    const a = { ...FICHE, numeroIdentite: 'A1111111' }
    const b = { ...FICHE, numeroIdentite: 'B2222222' }
    const c = { ...FICHE, numeroIdentite: 'C3333333' }
    await ecrire('f1', a)
    await majAnnuaireClientsHandler(evenement('f1', null, a), deps())
    await ecrire('f1', c)
    // B→C livré d'abord, puis A→B en retard.
    await majAnnuaireClientsHandler(evenement('f1', b, c), deps())
    await majAnnuaireClientsHandler(evenement('f1', a, b), deps())
    expect(await porteurs('A1111111')).toEqual([])
    // Le retrait d'une clé jamais écrite laisse au plus une liste vide.
    expect(await porteurs('B2222222') ?? []).toEqual([])
    expect(await porteurs('C3333333')).toEqual(['f1'])
  })

  it('[TC-570-05] le même événement deux fois : un seul identifiant', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    expect(await porteurs('B12345678')).toEqual(['f1'])
  })

  it('[TC-570-06] sans numéro utilisable, aucun document', async () => {
    const { numeroIdentite: _sans, ...sansNumero } = FICHE
    for (const [id, donnees] of [['f1', { ...FICHE, numeroIdentite: '' }], ['f2', { ...FICHE, numeroIdentite: 'NEANT' }], ['f3', sansNumero]]) {
      await ecrire(id, donnees)
      await majAnnuaireClientsHandler(evenement(id, null, donnees), deps())
    }
    expect((await db.collection(COLLECTION_IDENTITES).get()).size).toBe(0)
    expect(await porteursDe(db, db, '')).toEqual([])
    expect(await porteursDe(db, db, 'B00000001')).toEqual([])
  })

  it('[TC-570-12] une fiche perdue de sa clé y revient à sa prochaine écriture, même sans changer de numéro', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler(evenement('f1', null, FICHE), deps())
    // Une exécution perdue, ou deux corrections rapides croisées.
    await db.doc(`${COLLECTION_IDENTITES}/B12345678`).set({ fiches: [] })
    const corrigee = { ...FICHE, prenom: 'AWA MARIAM' }
    await ecrire('f1', corrigee)
    await majAnnuaireClientsHandler(evenement('f1', FICHE, corrigee), deps())
    expect(await porteurs('B12345678')).toEqual(['f1'])
  })

  it('[TC-570-15] un numéro démesuré n’entre pas au répertoire et ne fait pas échouer le déclencheur (réessayé sans fin)', async () => {
    const demesure = { ...FICHE, numeroIdentite: `B${'1'.repeat(2000)}` }
    await ecrire('f1', demesure)
    await expect(majAnnuaireClientsHandler(evenement('f1', null, demesure), deps())).resolves.toBeTruthy()
    expect((await db.collection(COLLECTION_IDENTITES).get()).size).toBe(0)
    const lue = { ...demesure, oxygen: { lecture: { ...LECTURE_570, numero: 'B12345678' }, positions: {} } }
    await expect(verificationDeFiche(db, db, { clientId: 'f1', fiche: lue, maintenantMs: Date.UTC(2026, 11, 23) }))
      .resolves.toMatchObject({ statut: 'nonVerifie' })
  })

  it('[TC-570-14] le déclencheur est réessayé après une panne (il relit la fiche : sans effet en double)', () => {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../functions/src/index.js'), 'utf8')
    // Les options tiennent sur la ligne qui suit l'appel ; `{clientId}` y met une accolade.
    expect(source).toMatch(/majAnnuaireClients = onDocumentWritten\(\s*\{[^\n]*retry: true/)
  })

  it('[TC-570-06b] un événement sans `data` (les tests de l’annuaire) ne casse rien', async () => {
    await ecrire('f1', FICHE)
    await majAnnuaireClientsHandler({ params: { clientId: 'f1' } }, deps())
    expect(await porteurs('B12345678')).toEqual(['f1'])
  })
})

const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA', numero: 'B12345678', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1,
}
const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '' } }
// La personne à prévenir concorde partout ici (v11 §14.4) : elle a ses propres
// cas dans TC-576, et ne doit pas masquer la raison que chaque test regarde.
const PREVENIR = { nom: 'ZONGO ADAMA', numero: '70556677' }
const AVEC_LECTURE = {
  ...FICHE, personneAPrevenir: PREVENIR, oxygen: { lecture: LECTURE, declare: { prevenir: PREVENIR }, positions: { principale: POS } },
}
const MAINTENANT = Date.UTC(2026, 11, 23, 10)

describe('TC-570 — le statut côté serveur', () => {
  beforeEach(() => db.doc('identitesClients/_etat').set({ complet: true }))

  it('[TC-570-10] sans la marque « complet », personne n’est vérifié (fail closed)', async () => {
    await db.doc('identitesClients/_etat').delete()
    await ecrire('f1', AVEC_LECTURE)
    await majAnnuaireClientsHandler(evenement('f1', null, AVEC_LECTURE), deps())
    expect(await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT }))
      .toMatchObject({ statut: 'nonVerifie', raison: 'aucunNumeroSurFiche' })
    await db.doc('identitesClients/_etat').set({ complet: false })
    expect((await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT })).statut).toBe('nonVerifie')
  })

  it('[TC-570-13] une entrée en trop (numéro changé depuis, fiche supprimée) ne fait pas dire « autre fiche »', async () => {
    await ecrire('f1', AVEC_LECTURE)
    await ecrire('fX', { ...FICHE, numeroIdentite: 'B99999999' })
    await db.doc(`${COLLECTION_IDENTITES}/B12345678`).set({ fiches: ['f1', 'fX', 'fY'] })
    expect(await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT }))
      .toEqual({ statut: 'verifie', base: 'pieceEtFiche', calculeLe: MAINTENANT })
    // Une vraie autre fiche, elle, compte toujours.
    await ecrire('fZ', { ...FICHE, nom: 'AUTRE' })
    await db.doc(`${COLLECTION_IDENTITES}/B12345678`).set({ fiches: ['f1', 'fZ'] })
    expect((await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT })).raison).toBe('numeroSurAutreFiche')
  })

  it('[TC-570-11] les blocs oxygen comptés sur les fiches elles-mêmes', async () => {
    await ecrire('f1', AVEC_LECTURE)
    await ecrire('f2', FICHE)
    await ecrire('f3', { ...FICHE, oxygen: { positions: {} } })
    expect(await compterBlocsOxygen(db)).toBe(2)
  })

  it('[TC-570-07] une fiche qui concorde, puis une seconde fiche au même numéro', async () => {
    await ecrire('f1', AVEC_LECTURE)
    await majAnnuaireClientsHandler(evenement('f1', null, AVEC_LECTURE), deps())
    expect(await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT }))
      .toEqual({ statut: 'verifie', base: 'pieceEtFiche', calculeLe: MAINTENANT })

    await ecrire('f2', { ...FICHE, nom: 'AUTRE' })
    await majAnnuaireClientsHandler(evenement('f2', null, { ...FICHE, nom: 'AUTRE' }), deps())
    expect(await verificationDeFiche(db, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT }))
      .toEqual({ statut: 'nonVerifie', raison: 'numeroSurAutreFiche', base: 'pieceEtFiche', calculeLe: MAINTENANT })
  })

  it('[TC-570-08] le numéro de la fiche, différent et porté par 3 fiches : du remplissage', async () => {
    const remplie = { ...AVEC_LECTURE, numeroIdentite: 'PASDECNIB' }
    for (const id of ['f1', 'f2', 'f3']) {
      await ecrire(id, remplie)
      await majAnnuaireClientsHandler(evenement(id, null, remplie), deps())
    }
    expect(await verificationDeFiche(db, db, { clientId: 'f1', fiche: remplie, maintenantMs: MAINTENANT }))
      .toMatchObject({ statut: 'nonVerifie', raison: 'aucunNumeroSurFiche' })
  })

  it('[TC-570-09] dans une transaction aussi', async () => {
    await ecrire('f1', AVEC_LECTURE)
    await majAnnuaireClientsHandler(evenement('f1', null, AVEC_LECTURE), deps())
    const statut = await db.runTransaction((t) => verificationDeFiche(t, db, { clientId: 'f1', fiche: AVEC_LECTURE, maintenantMs: MAINTENANT }))
    expect(statut.statut).toBe('verifie')
    expect(COLLECTION_JOURNAL_VERIFICATION).toBe('journalVerification')
  })
})

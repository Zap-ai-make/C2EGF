/**
 * TC-477 — `scripts/reunirFiches.mjs` sur l'émulateur : le rapport, la fusion
 * et l'annulation (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
 *
 * Le script que l'utilisateur lancera en production. Le rapport ne fait que
 * lire : l'annuaire, puis, pour les seules fiches des groupes, le compte des
 * opérations et les liaisons Oxygen.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { COLLECTION_ANNUAIRE, DOC_ETAT, construireTranches } from '../../functions/src/clients/annuaireClients.js'
import { COLLECTION_LIAISONS } from '../../functions/src/oxygen/genererCodeLiaison.js'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
let dossiers = []

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true })
  await deleteApp(app)
})

const ancienne = (nom, prenom, codeAgent, champs = {}) => ({
  nom, prenom, codeAgent, numeroAgent: '', orange: codeAgent, localite: '', agentCommercial: '',
  registeredStoreId: 'store-a', registeredStoreName: 'Boutique A', dateAjout: '01/10/2026', numeroPersonnel: '', ...champs,
})

/** Deux personnes en double, un numéro de remplissage, une fiche seule. */
const FICHES = {
  f1: ancienne('TRAORE', 'Moussa', '4082157', { numeroPersonnel: '70112233', createdAt: Timestamp.fromMillis(1_000) }),
  f2: ancienne('TRAORE', 'Moussa', '4082311', { numeroPersonnel: '70 11 22 33', registeredStoreId: 'store-b', registeredStoreName: 'Boutique B', createdAt: Timestamp.fromMillis(2_000) }),
  f3: ancienne('KONE', 'Ali', '4090001', { numeroIdentite: 'B12345678' }),
  f4: ancienne('KONE', 'Ali', '4090002', { numeroIdentite: 'b 1234-5678' }),
  f5: ancienne('A', 'X', '4100001', { numeroPersonnel: '70000000' }),
  f6: ancienne('B', 'X', '4100002', { numeroPersonnel: '70000000' }),
  f7: ancienne('C', 'X', '4100003', { numeroPersonnel: '70000000' }),
  f8: ancienne('A', 'X', '4100004', { numeroPersonnel: '70000000' }),
  f9: ancienne('A', 'X', '4100005', { numeroPersonnel: '70000000' }),
  f10: ancienne('SEUL', 'Issa', '4110001', { numeroPersonnel: '76543210' }),
}

const operation = (clientId) => ({ clientId, type: 'Dépôt', montant: 1000, statut: 'Validée', createdAt: Timestamp.now() })

async function semer() {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const ecritures = Object.entries(FICHES).map(([id, donnees]) => db.doc(`globalClients/${id}`).set(donnees))
  const tranches = construireTranches(Object.entries(FICHES).map(([id, donnees]) => ({ id, donnees })))
  for (const [id, entrees] of tranches) ecritures.push(db.doc(`${COLLECTION_ANNUAIRE}/${id}`).set({ entrees }))
  ecritures.push(db.doc(`${COLLECTION_ANNUAIRE}/${DOC_ETAT}`).set({ complet: true }))
  // f1 : 3 opérations ; f2 : 1. f4 : 2 (dont une non terminée) ; f3 : 0.
  for (const [i, id] of ['f1', 'f1', 'f1', 'f2', 'f4'].entries()) ecritures.push(db.doc(`clients/store-a/history/h${i}`).set(operation(id)))
  ecritures.push(db.doc('clients/store-a/drafts/d1').set({ ...operation('f4'), statut: 'Non Terminées' }))
  ecritures.push(db.doc(`${COLLECTION_LIAISONS}/l1`).set({ clientId: 'f1', compteOxygen: 'cpt-1', finLe: null }))
  await Promise.all(ecritures)
}

beforeEach(semer, 60_000)

function lancer(...options) {
  const env = { ...process.env, GCLOUD_PROJECT: PROJECT }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  delete env.AKAYIS_ALLOW_REUNION
  const r = spawnSync(process.execPath, ['scripts/reunirFiches.mjs', ...options], { env, encoding: 'utf8', timeout: 120_000 })
  return { code: r.status, sortie: `${r.stdout}${r.stderr}` }
}

function rapport() {
  const dossier = mkdtempSync(path.join(tmpdir(), 'reunion-'))
  dossiers.push(dossier)
  const resultat = lancer(`--sortie=${dossier}`)
  const lire = (nom) => (existsSync(path.join(dossier, nom)) ? readFileSync(path.join(dossier, nom), 'utf8') : null)
  return { ...resultat, dossier, lire, groupes: () => JSON.parse(lire('groupes.json')) }
}

const compter = async (collection) => (await db.collection(collection).count().get()).data().count

describe('TC-477 — le rapport', () => {
  it('[TC-477-01] deux groupes, les empreintes, et rien d’écrit en base ; aucun nom au terminal', async () => {
    const { code, sortie, groupes, lire } = rapport()
    expect(code, sortie).toBe(0)
    const lus = groupes()
    expect(lus.map((g) => g.fiches.map((f) => f.id))).toEqual(expect.arrayContaining([['f1', 'f2'], ['f3', 'f4']]))
    expect(lus).toHaveLength(2)
    for (const g of lus) for (const f of g.fiches) expect(f.empreinte).toMatch(/^[0-9a-f]{40}$/)
    expect(lire('groupes.csv')).toContain('TRAORE')
    expect(sortie).toMatch(/Groupes : 2 \(dont 0 bloqués\) · fiches à supprimer : 2 · clés écartées : 1/)
    expect(sortie).not.toContain('TRAORE')
    expect(await compter('globalClients')).toBe(10)
    expect(await compter('journalSims')).toBe(0)
  }, 120_000)

  it('[TC-477-02] le numéro de remplissage est écarté, et nommé dans son fichier', () => {
    const { groupes, lire } = rapport()
    expect(lire('ecartes.csv')).toContain('tel:70000000;5;3')
    expect(groupes().flatMap((g) => g.fiches.map((f) => f.id))).not.toContain('f5')
  }, 120_000)

  it('[TC-477-03] la gardée a le plus d’opérations, non terminées comprises ; la liaison est au rapport', () => {
    const { groupes, lire } = rapport()
    const gardees = Object.fromEntries(groupes().map((g) => [g.fiches.map((f) => f.id).join(','), g.gardeeId]))
    expect(gardees).toEqual({ 'f1,f2': 'f1', 'f3,f4': 'f4' })
    expect(lire('groupes.csv')).toMatch(/;f1;oui;TRAORE;Moussa;;70112233;4082157;Boutique A;3;0;cpt-1;/)
    expect(lire('groupes.csv')).toMatch(/;f4;oui;KONE;Ali;b 1234-5678;;4090002;Boutique A;2;1;;/)
  }, 120_000)

  it('[TC-477-04] un annuaire sans son état complet : refus nommé, rien d’écrit', async () => {
    await db.doc(`${COLLECTION_ANNUAIRE}/${DOC_ETAT}`).delete()
    const { code, sortie, lire } = rapport()
    expect(code).toBe(1)
    expect(sortie).toContain('Annuaire incomplet')
    expect(lire('groupes.csv')).toBeNull()
  }, 120_000)
})

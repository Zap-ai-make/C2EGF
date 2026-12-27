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
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { COLLECTION_ANNUAIRE, DOC_ETAT, construireTranches } from '../../functions/src/clients/annuaireClients.js'
import { COLLECTION_LIAISONS } from '../../functions/src/oxygen/genererCodeLiaison.js'
import { departsDuJournal } from '../../functions/src/clients/journalSims.js'
import { simsDe } from '../../functions/src/clients/simsFiche.js'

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
  return { ...resultat, dossier, lire, groupes: () => JSON.parse(lire('groupes.json')).groupes }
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

/** Écrit « oui » dans `valider` sur la ligne gardée de ces fiches, comme l'utilisateur dans Excel. */
function valider(dossier, ...gardees) {
  const fichier = path.join(dossier, 'groupes.csv')
  const lignes = readFileSync(fichier, 'utf8').split('\r\n')
  writeFileSync(fichier, lignes.map((l) => (gardees.some((id) => l.includes(`;${id};oui;`)) ? `${l}oui` : l)).join('\r\n'))
}
const fusionner = (dossier) => lancer('--execute', `--rapport=${dossier}`)
const lireFiche = (id) => db.doc(`globalClients/${id}`).get()

describe('TC-477 — la fusion', () => {
  it('[TC-477-05] un groupe validé : une fiche reste, chaque SIM avec sa boutique et sa date ; le journal dit le départ', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Fusionnés : 1 · sautés : 0 · abandonnés : 0 · déjà faits : 0/)
    expect((await lireFiche('f2')).exists).toBe(false)
    const f1 = (await lireFiche('f1')).data()
    expect(simsDe(f1).map((s) => [s.codeAgent, s.registeredStoreId, s.dateAjout])).toEqual([
      ['4082157', 'store-a', '01/10/2026'],
      ['4082311', 'store-b', '01/10/2026'],
    ])
    expect(f1.identifiantsAgent).toEqual(['4082157', '4082311'])
    expect(f1.anciennesFiches).toEqual(['f2'])
    expect((await departsDuJournal(db, 'f2')).map((d) => d.avant.codeAgent)).toEqual(['4082311'])
    // Le groupe non validé n'a pas bougé.
    expect((await lireFiche('f3')).exists).toBe(true)
    expect((await lireFiche('f4')).exists).toBe(true)
  }, 180_000)

  it('[TC-477-06] un groupe bloqué, même validé, n’est pas fusionné', async () => {
    await db.doc(`${COLLECTION_LIAISONS}/l2`).set({ clientId: 'f2', compteOxygen: 'cpt-2', finLe: null })
    const r = rapport()
    valider(r.dossier, 'f1')
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/bloqué/)
    expect(sortie).toMatch(/Fusionnés : 0/)
    expect((await lireFiche('f2')).exists).toBe(true)
    expect((await lireFiche('f1')).data().sims).toBeUndefined()
  }, 180_000)

  it('[TC-477-07] une fiche modifiée depuis le rapport : le groupe est sauté, rien n’est écrit (Review Focus 2)', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc('globalClients/f2').update({ numeroAgent: '70998877' })
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/a changé depuis le rapport/)
    expect((await lireFiche('f2')).exists).toBe(true)
    expect((await lireFiche('f1')).data().sims).toBeUndefined()
    expect(await compter('journalSims')).toBe(0)
  }, 180_000)

  it('[TC-477-08] une demande d’agent en attente sur une fiche à supprimer : sauté', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc('clients/store-a/demandesAgent/dm1').set({ clientId: 'f2', etat: 'en_attente' })
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/demande d’agent en attente/)
    expect((await lireFiche('f2')).exists).toBe(true)
  }, 180_000)

  it('[TC-477-09] une SIM du groupe aussi portée par une fiche hors du groupe : abandonné, rien n’est écrit', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc('globalClients/f11').set(ancienne('AUTRE', 'Personne', '4082311'))
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/abandonnés : 1/)
    // Aucun numéro de SIM au terminal (relecture de la branche, M7).
    expect(sortie).not.toContain('4082311')
    expect((await lireFiche('f2')).exists).toBe(true)
    expect(await compter('journalSims')).toBe(0)
  }, 180_000)

  it('[TC-477-10] relancée : « déjà fait », le journal ne bouge pas (Review Focus 3)', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    expect(fusionner(r.dossier).code).toBe(0)
    const journal = await compter('journalSims')
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Fusionnés : 0 · sautés : 0 · abandonnés : 0 · déjà faits : 1/)
    expect(await compter('journalSims')).toBe(journal)
  }, 240_000)

  it('[TC-477-11] la copie des fiches du groupe est écrite avant, telle qu’avant', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    expect(fusionner(r.dossier).code).toBe(0)
    const copies = readdirSync(r.dossier).filter((n) => /^copie-.*\.ndjson$/.test(n))
    expect(copies).toHaveLength(1)
    const lignes = readFileSync(path.join(r.dossier, copies[0]), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lignes.map((l) => l.path).sort()).toEqual(['globalClients/f1', 'globalClients/f2'])
    expect(lignes.find((l) => l.path === 'globalClients/f2').data).toMatchObject({ nom: 'TRAORE', codeAgent: '4082311', registeredStoreId: 'store-b' })
    const fusion = readFileSync(path.join(r.dossier, 'fusion.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(fusion).toEqual([expect.objectContaining({ gardeeId: 'f1', supprimees: ['f2'], copie: copies[0] })])
  }, 180_000)

  // Revue de sécurité automatique : le blocage des comptes Oxygen différents
  // n'était vu qu'au rapport. Une liaison créée depuis aurait laissé un compte
  // voir l'activité future des SIM d'un autre.
  it('[TC-477-17] une liaison d’un autre compte Oxygen créée depuis le rapport : le groupe n’est pas fusionné', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc(`${COLLECTION_LIAISONS}/l2`).set({ clientId: 'f2', compteOxygen: 'cpt-2', finLe: null })
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Fusionnés : 0/)
    expect(sortie).toMatch(/liaisons Oxygen de comptes différents/)
    expect((await lireFiche('f2')).exists).toBe(true)
    expect(await compter('journalSims')).toBe(0)
  }, 180_000)

  // ⚠ Ces deux cas nomment la production sans rien pouvoir y faire : aucun
  //   identifiant, l'émulateur de test dans l'environnement, et le refus tombe
  //   avant toute lecture.
  it('[TC-477-12] la production : sans sa variable, refusée en la nommant ; avec un émulateur dans le shell, refusée', () => {
    const versLaProduction = (...options) => {
      const env = { ...process.env, GCLOUD_PROJECT: 'c2egf-b0b5a' }
      delete env.GOOGLE_APPLICATION_CREDENTIALS
      delete env.AKAYIS_ALLOW_REUNION
      const r = spawnSync(process.execPath, ['scripts/reunirFiches.mjs', ...options], { env, encoding: 'utf8', timeout: 60_000 })
      return { code: r.status, sortie: `${r.stdout}${r.stderr}` }
    }
    const sansVariable = versLaProduction('--execute', '--allow-production', '--rapport=x')
    expect(sansVariable.code).toBe(1)
    expect(sansVariable.sortie).toContain("AKAYIS_ALLOW_REUNION='true'")
    const avecEmulateur = versLaProduction()
    expect(avecEmulateur.code).toBe(1)
    expect(avecEmulateur.sortie).toContain('FIRESTORE_EMULATOR_HOST')
    expect(avecEmulateur.sortie).not.toContain('Groupes :')
  }, 120_000)
})

describe('TC-477 — défaire une fusion', () => {
  const fusionFaite = () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    expect(fusionner(r.dossier).code).toBe(0)
    return r.dossier
  }
  const annuler = (dossier, ...options) => lancer(...options, `--annuler=${dossier}`)

  it('[TC-477-13] annulée : les fiches d’avant, à l’identique hors `updatedAt`', async () => {
    const dossier = fusionFaite()
    const { code, sortie } = annuler(dossier, '--execute')
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Annulés : 1 · sautés : 0 · déjà annulés : 0/)
    expect((await lireFiche('f2')).data()).toEqual(FICHES.f2)
    const { updatedAt, ...f1 } = (await lireFiche('f1')).data()
    expect(updatedAt).toBeDefined()
    expect(f1).toEqual(FICHES.f1)
  }, 240_000)

  it('[TC-477-14] la gardée modifiée depuis la fusion, même sa seule localité : sautée, rien n’est écrit', async () => {
    const dossier = fusionFaite()
    await db.doc('globalClients/f1').update({ localite: 'Pissy' })
    const { code, sortie } = annuler(dossier, '--execute')
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toContain('a changé depuis la fusion (localite)')
    expect((await lireFiche('f2')).exists).toBe(false)
  }, 240_000)

  it('[TC-477-15] sans --execute : l’aperçu, rien n’est écrit', async () => {
    const dossier = fusionFaite()
    const { code, sortie } = annuler(dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Seraient annulés : 1/)
    expect((await lireFiche('f2')).exists).toBe(false)
  }, 240_000)

  it('[TC-477-16] le journal dit le retour de chaque SIM vers sa fiche ; relancée, l’annulation ne refait rien', async () => {
    const dossier = fusionFaite()
    expect(annuler(dossier, '--execute').code).toBe(0)
    expect((await departsDuJournal(db, 'f1')).map((d) => d.avant.codeAgent)).toEqual(['4082311'])
    const journal = await compter('journalSims')
    expect(annuler(dossier, '--execute').sortie).toMatch(/Annulés : 0 · sautés : 0 · déjà annulés : 1/)
    expect(await compter('journalSims')).toBe(journal)
  }, 300_000)
})

// Relecture indépendante de la branche (16 décembre).
describe('TC-477 — après la relecture', () => {
  const fusionFaite = () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    expect(fusionner(r.dossier).code).toBe(0)
    return r.dossier
  }

  it('[TC-477-18] I1 : sans fusion.ndjson (arrêt après le commit), l’annulation défait quand même le groupe', async () => {
    const dossier = fusionFaite()
    rmSync(path.join(dossier, 'fusion.ndjson'))
    const { code, sortie } = lancer('--execute', `--annuler=${dossier}`)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Annulés : 1/)
    expect((await lireFiche('f2')).data()).toEqual(FICHES.f2)
  }, 240_000)

  it('[TC-477-19] M4 : la colonne « gardee » déplacée dans le tableur : le groupe est sauté', async () => {
    const r = rapport()
    const fichier = path.join(r.dossier, 'groupes.csv')
    const lignes = readFileSync(fichier, 'utf8').split('\r\n').map((l) => {
      if (l.includes(';f1;oui;')) return l.replace(';f1;oui;', ';f1;;')
      if (l.includes(';f2;;')) return `${l.replace(';f2;;', ';f2;oui;')}oui`
      return l
    })
    writeFileSync(fichier, lignes.join('\r\n'))
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/colonne « gardee »/)
    expect((await lireFiche('f2')).exists).toBe(true)
  }, 180_000)

  it('[TC-477-20] M8 : un groupe annulé ne se refusionne pas dans le même lot, et le script le dit', async () => {
    const dossier = fusionFaite()
    expect(lancer('--execute', `--annuler=${dossier}`).code).toBe(0)
    const { sortie } = fusionner(dossier)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/annulé depuis : refaire un rapport/)
    expect((await lireFiche('f2')).exists).toBe(true)
  }, 300_000)

  it('[TC-477-21] une sous-collection sur une fiche à supprimer : le groupe est sauté', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc('globalClients/f2/notes/n1').set({ texte: 'à garder' })
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/sous-collections/)
  }, 180_000)

  it('[TC-477-22] une supprimée recréée depuis : l’annulation saute le groupe', async () => {
    const dossier = fusionFaite()
    await db.doc('globalClients/f2').set({ nom: 'RECREEE' })
    const { sortie } = lancer('--execute', `--annuler=${dossier}`)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/f2 existe de nouveau/)
  }, 240_000)

  /**
   * Le cas complet : une gardée d'avant les SIM sans code (le plus
   * d'opérations), une fiche à plusieurs SIM, une fiche sans SIM, un code écrit
   * à l'ancienne, et le même compte Oxygen sur deux fiches — qui fusionne.
   */
  it('[TC-477-23] le cas complet se réunit, puis se défait à l’identique', async () => {
    const simDe = (id, codeAgent, dateAjout) => ({ id, codeAgent, numeroAgent: '', localite: 'Gounghin', agentCommercial: 'PAUL', registeredStoreId: 'store-b', registeredStoreName: 'Boutique B', dateAjout })
    const EN_PLUS = {
      g1: ancienne('OUEDRAOGO', 'Awa', '', { orange: '', numeroPersonnel: '77001122', createdAt: Timestamp.fromMillis(500) }),
      g2: {
        ...ancienne('OUEDRAOGO', 'Awa', '4120001', { numeroPersonnel: '77 00 11 22' }),
        sims: [simDe('principale', '4120001', '02/11/2026'), simDe('s2', '4120002', '01/11/2026')],
        identifiantsAgent: ['4120001', '4120002'],
      },
      g3: ancienne('OUEDRAOGO', 'Awa', '', { orange: '', numeroPersonnel: '77001122', numeroIdentite: 'B99887766' }),
      g4: ancienne('OUEDRAOGO', 'A.', '70-55-44-33', { numeroPersonnel: '77001122' }),
    }
    const toutes = { ...FICHES, ...EN_PLUS }
    const tranches = construireTranches(Object.entries(toutes).map(([id, donnees]) => ({ id, donnees })))
    await Promise.all([
      ...Object.entries(EN_PLUS).map(([id, donnees]) => db.doc(`globalClients/${id}`).set(donnees)),
      ...[...tranches].map(([id, entrees]) => db.doc(`${COLLECTION_ANNUAIRE}/${id}`).set({ entrees })),
      ...['h1', 'h2', 'h3'].map((h) => db.doc(`clients/store-b/history/g1${h}`).set(operation('g1'))),
      db.doc(`${COLLECTION_LIAISONS}/lg1`).set({ clientId: 'g1', compteOxygen: 'cpt-9', finLe: null }),
      db.doc(`${COLLECTION_LIAISONS}/lg2`).set({ clientId: 'g2', compteOxygen: 'cpt-9', finLe: null }),
    ])

    const r = rapport()
    expect(r.groupes().find((g) => g.gardeeId === 'g1')?.bloque).toBe(false)
    valider(r.dossier, 'g1')
    const fusion = fusionner(r.dossier)
    expect(fusion.code, fusion.sortie).toBe(0)
    expect(fusion.sortie).toMatch(/Fusionnés : 1 · sautés : 0 · abandonnés : 0/)

    const g1 = (await lireFiche('g1')).data()
    expect(simsDe(g1).map((s) => [s.codeAgent, s.dateAjout])).toEqual([
      ['4120002', '01/11/2026'], ['4120001', '02/11/2026'], ['70554433', '01/10/2026'],
    ])
    expect(g1.numeroIdentite).toBe('B99887766')
    expect(g1.anciennesFiches).toEqual(expect.arrayContaining(['g2', 'g3', 'g4']))
    for (const id of ['g2', 'g3', 'g4']) expect((await lireFiche(id)).exists).toBe(false)

    const annulation = lancer('--execute', `--annuler=${r.dossier}`)
    expect(annulation.code, annulation.sortie).toBe(0)
    for (const id of ['g2', 'g3', 'g4']) expect((await lireFiche(id)).data()).toEqual(EN_PLUS[id])
    const { updatedAt: _u, ...g1Rendue } = (await lireFiche('g1')).data()
    expect(g1Rendue).toEqual(EN_PLUS.g1)
  }, 300_000)

  /**
   * La règle de la SIM (19 décembre), le cas des 26 groupes abandonnés : une
   * vieille fiche au code seul, sans identité ni numéro en commun, et deux
   * récentes de la même personne, dont l'une porte la même SIM avec son numéro.
   */
  it('[TC-477-24] une fiche rattachée par sa SIM : groupée et signalée ; la SIM réunie en une et complétée ; défaite à l’identique', async () => {
    const EN_PLUS = {
      h1: ancienne('ZONGO', 'Ali', '4130001', { numeroAgent: '70445566', numeroPersonnel: '78001122', createdAt: Timestamp.fromMillis(3_000) }),
      h2: ancienne('ZONGO', 'Ali', '4130002', { numeroPersonnel: '78 00 11 22', createdAt: Timestamp.fromMillis(4_000) }),
      h3: ancienne('ZONGO', 'Aly', '4130001', { createdAt: Timestamp.fromMillis(100) }),
    }
    const toutes = { ...FICHES, ...EN_PLUS }
    const tranches = construireTranches(Object.entries(toutes).map(([id, donnees]) => ({ id, donnees })))
    await Promise.all([
      ...Object.entries(EN_PLUS).map(([id, donnees]) => db.doc(`globalClients/${id}`).set(donnees)),
      ...[...tranches].map(([id, entrees]) => db.doc(`${COLLECTION_ANNUAIRE}/${id}`).set({ entrees })),
      ...['h1', 'h2', 'h3'].map((h) => db.doc(`clients/store-a/history/h3${h}`).set(operation('h3'))),
    ])

    const r = rapport()
    expect(r.code, r.sortie).toBe(0)
    const groupe = r.groupes().find((g) => g.gardeeId === 'h3')
    expect(groupe?.fiches.map((f) => f.id)).toEqual(['h1', 'h2', 'h3'])
    expect(groupe.bloque).toBe(false)
    expect(r.lire('groupes.csv')).toContain('Rattachées à la gardée par une SIM seulement (ni même identité, ni même numéro personnel) : h1, h2')
    expect(r.sortie).toMatch(/dont 1 avec une fiche rattachée par une SIM seulement/)
    expect(r.sortie).not.toContain('4130001')

    valider(r.dossier, 'h3')
    const fusion = fusionner(r.dossier)
    expect(fusion.code, fusion.sortie).toBe(0)
    expect(fusion.sortie).toMatch(/Fusionnés : 1 · sautés : 0 · abandonnés : 0/)
    const h3 = (await lireFiche('h3')).data()
    expect(simsDe(h3).map((s) => [s.codeAgent, s.numeroAgent])).toEqual([['4130001', '70445566'], ['4130002', '']])
    expect(h3.identifiantsAgent).toEqual(['4130001', '70445566', '4130002'])
    for (const id of ['h1', 'h2']) expect((await lireFiche(id)).exists).toBe(false)
    // Oxygen voit la SIM quitter la fiche supprimée, comme un déplacement.
    expect((await departsDuJournal(db, 'h1')).map((d) => d.avant.codeAgent)).toEqual(['4130001'])
    const depuisH1 = (await db.collection('journalSims').where('sourceId', '==', 'h1').get()).docs.map((d) => d.data())
    expect(depuisH1).toEqual([expect.objectContaining({ action: 'deplacer', clientId: 'h3', simId: 'principale', doublon: true })])

    const annulation = lancer('--execute', `--annuler=${r.dossier}`)
    expect(annulation.code, annulation.sortie).toBe(0)
    for (const id of ['h1', 'h2']) expect((await lireFiche(id)).data()).toEqual(EN_PLUS[id])
    const { updatedAt: _u, ...h3Rendue } = (await lireFiche('h3')).data()
    expect(h3Rendue).toEqual(EN_PLUS.h3)
  }, 300_000)

  /** Sème des fiches de plus, l'annuaire avec, et 3 opérations sur la gardée voulue. */
  async function semerEnPlus(enPlus, gardeeId) {
    const tranches = construireTranches(Object.entries({ ...FICHES, ...enPlus }).map(([id, donnees]) => ({ id, donnees })))
    await Promise.all([
      ...Object.entries(enPlus).map(([id, donnees]) => db.doc(`globalClients/${id}`).set(donnees)),
      ...[...tranches].map(([id, entrees]) => db.doc(`${COLLECTION_ANNUAIRE}/${id}`).set({ entrees })),
      ...['o1', 'o2', 'o3'].map((h) => db.doc(`clients/store-a/history/${gardeeId}${h}`).set(operation(gardeeId))),
    ])
  }

  // Deux fiches à supprimer portent la même SIM, absente de la gardée : la
  // première l'ajoute, la seconde la complète. Défaite, la gardée ne doit la
  // voir partir qu'une fois (relecture de la règle de la SIM, M2).
  it('[TC-477-25] M2 : défaite, une SIM en double ne part qu’une fois de la gardée', async () => {
    const EN_PLUS = {
      k1: ancienne('SAWADOGO', 'Issa', '4140001', { numeroPersonnel: '79001122' }),
      k2: ancienne('SAWADOGO', 'Issa', '4140002', { numeroPersonnel: '79 00 11 22' }),
      k3: ancienne('SAWADOGO', 'Issa', '4140002', { numeroAgent: '70222333' }),
    }
    await semerEnPlus(EN_PLUS, 'k1')
    const r = rapport()
    valider(r.dossier, 'k1')
    const fusion = fusionner(r.dossier)
    expect(fusion.sortie).toMatch(/Fusionnés : 1 · sautés : 0 · abandonnés : 0/)
    expect(simsDe((await lireFiche('k1')).data()).map((s) => [s.codeAgent, s.numeroAgent])).toEqual([['4140001', ''], ['4140002', '70222333']])

    const annulation = lancer('--execute', `--annuler=${r.dossier}`)
    expect(annulation.code, annulation.sortie).toBe(0)
    expect((await departsDuJournal(db, 'k1')).map((d) => d.avant.codeAgent)).toEqual(['4140002'])
    for (const id of ['k2', 'k3']) expect((await lireFiche(id)).data()).toEqual(EN_PLUS[id])
  }, 300_000)

  // La SIM de la gardée écrite « 408 3157 », celle de la fiche hors du groupe
  // « 4083157 » : la garde cherche les deux formes (relecture, M1).
  it('[TC-477-26] M1 : une SIM en double écrite avec des espaces sur la gardée, aussi sur une fiche hors du groupe : abandonné', async () => {
    await semerEnPlus({
      m1: ancienne('BARRY', 'Oumar', '408 3157', { numeroPersonnel: '79112233' }),
      m2: ancienne('BARRY', 'Oumar', '4083157', { numeroPersonnel: '79112233' }),
    }, 'm1')
    const r = rapport()
    valider(r.dossier, 'm1')
    await db.doc('globalClients/m3').set(ancienne('AUTRE', 'Personne', '4083157'))
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/abandonnés : 1/)
    expect(sortie).not.toContain('4083157')
    expect((await lireFiche('m2')).exists).toBe(true)
  }, 300_000)
})

// Revue de sécurité automatique du 21 décembre : une liaison d'un seul compte,
// apparue entre le rapport et la fusion, passait. La validation s'était faite
// sans le signal « liaison Oxygen active » ; sur un groupe rattaché par une SIM
// seulement, le compte relié aurait vu l'activité d'un autre agent.
describe('TC-477 — les liaisons Oxygen depuis le rapport', () => {
  it('[TC-477-27] le rapport garde les comptes reliés à chaque fiche', () => {
    const fiches = rapport().groupes().flatMap((g) => g.fiches)
    expect(fiches.find((f) => f.id === 'f1').liaisons).toEqual(['cpt-1'])
    expect(fiches.find((f) => f.id === 'f2').liaisons).toEqual([])
  }, 120_000)

  it('[TC-477-28] une liaison apparue depuis le rapport, même d’un seul compte : le groupe est sauté, rien n’est écrit', async () => {
    const r = rapport()
    valider(r.dossier, 'f4')
    await db.doc(`${COLLECTION_LIAISONS}/l3`).set({ clientId: 'f3', compteOxygen: 'cpt-3', finLe: null })
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Fusionnés : 0 · sautés : 1/)
    expect(sortie).toMatch(/liaison Oxygen apparue sur f3 depuis le rapport/)
    expect((await lireFiche('f3')).exists).toBe(true)
    expect(await compter('journalSims')).toBe(0)
  }, 180_000)

  it('[TC-477-29] une liaison terminée depuis le rapport ne fait rien sauter : elle retire un danger', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    await db.doc(`${COLLECTION_LIAISONS}/l1`).update({ finLe: Timestamp.now() })
    const { code, sortie } = fusionner(r.dossier)
    expect(code, sortie).toBe(0)
    expect(sortie).toMatch(/Fusionnés : 1 · sautés : 0/)
  }, 180_000)

  it('[TC-477-30] un rapport d’avant, sans les liaisons de ses fiches : sauté, refaire le rapport', async () => {
    const r = rapport()
    valider(r.dossier, 'f1')
    const fichier = path.join(r.dossier, 'groupes.json')
    const json = JSON.parse(readFileSync(fichier, 'utf8'))
    for (const g of json.groupes) for (const f of g.fiches) delete f.liaisons
    writeFileSync(fichier, JSON.stringify(json))
    const { sortie } = fusionner(r.dossier)
    expect(sortie).toMatch(/sautés : 1/)
    expect(sortie).toMatch(/rapport sans les liaisons Oxygen/)
    expect((await lireFiche('f2')).exists).toBe(true)
  }, 180_000)
})

// Les décisions de l'utilisateur du 27 décembre sur les groupes bloqués.
describe('TC-477 — les décisions du 27 décembre', () => {
  it('[TC-477-31] un même numéro agent sous deux codes : le second code devient une SIM à part ; défaite à l’identique', async () => {
    const EN_PLUS = {
      p1: ancienne('KABORE', 'Issa', '4150001', { numeroAgent: '70123456', numeroPersonnel: '79223344' }),
      p2: ancienne('KABORE', 'Issa', '4150002', {
        numeroAgent: '70 12 34 56', numeroPersonnel: '79 22 33 44', registeredStoreId: 'store-b', registeredStoreName: 'Boutique B', dateAjout: '05/12/2026',
      }),
    }
    const tranches = construireTranches(Object.entries({ ...FICHES, ...EN_PLUS }).map(([id, donnees]) => ({ id, donnees })))
    await Promise.all([
      ...Object.entries(EN_PLUS).map(([id, donnees]) => db.doc(`globalClients/${id}`).set(donnees)),
      ...[...tranches].map(([id, entrees]) => db.doc(`${COLLECTION_ANNUAIRE}/${id}`).set({ entrees })),
      ...['o1', 'o2', 'o3'].map((h) => db.doc(`clients/store-a/history/p1${h}`).set(operation('p1'))),
    ])

    const r = rapport()
    expect(r.code, r.sortie).toBe(0)
    const groupe = r.groupes().find((g) => g.gardeeId === 'p1')
    expect(groupe?.fiches.map((f) => f.id)).toEqual(['p1', 'p2'])
    expect(groupe.bloque).toBe(false)
    expect(r.lire('groupes.csv')).toContain('Même numéro agent sous un autre code : ce code devient une SIM à part : 4150002')
    expect(r.lire('groupes.csv')).toContain(';4150001 n° 70123456;')
    expect(r.sortie).not.toMatch(/4150001|4150002|70123456/)

    valider(r.dossier, 'p1')
    const fusion = fusionner(r.dossier)
    expect(fusion.code, fusion.sortie).toBe(0)
    expect(fusion.sortie).toMatch(/Fusionnés : 1 · sautés : 0 · abandonnés : 0/)
    const p1 = (await lireFiche('p1')).data()
    expect(simsDe(p1).map((s) => [s.codeAgent, s.numeroAgent])).toEqual([['4150001', '70123456'], ['4150002', '']])
    expect(simsDe(p1)[1]).toMatchObject({ registeredStoreId: 'store-b', registeredStoreName: 'Boutique B', dateAjout: '05/12/2026' })
    expect(p1.identifiantsAgent).toEqual(['4150001', '70123456', '4150002'])
    expect((await lireFiche('p2')).exists).toBe(false)
    // Un déplacement ordinaire vers une SIM nouvelle, pas un doublon.
    const depuisP2 = (await db.collection('journalSims').where('sourceId', '==', 'p2').get()).docs.map((d) => d.data())
    expect(depuisP2).toHaveLength(1)
    expect(depuisP2[0]).toMatchObject({ action: 'deplacer', clientId: 'p1', apres: expect.objectContaining({ codeAgent: '4150002', numeroAgent: '' }) })
    expect(depuisP2[0].doublon).toBeUndefined()

    const annulation = lancer('--execute', `--annuler=${r.dossier}`)
    expect(annulation.code, annulation.sortie).toBe(0)
    expect((await lireFiche('p2')).data()).toEqual(EN_PLUS.p2)
    const { updatedAt: _u, ...p1Rendue } = (await lireFiche('p1')).data()
    expect(p1Rendue).toEqual(EN_PLUS.p1)
    // Le second code repart de la gardée, une fois.
    expect((await departsDuJournal(db, 'p1')).map((d) => d.avant.codeAgent)).toEqual(['4150002'])
  }, 300_000)
})

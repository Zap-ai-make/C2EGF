/**
 * TC-466-E — `scripts/effacerCodesTransfert.mjs` sur l'émulateur
 * (audit du 14 décembre, SEC-21).
 *
 * Le script que l'utilisateur lancera en production pour les lignes closes
 * avant SEC-21. En aperçu, il compte et n'écrit rien ; avec `--execute`, il
 * efface les codes des transferts clos et de leurs journaux, et rien d'autre.
 * Dans les deux cas, il n'affiche jamais un code.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const STORE = 'ec-boutique'
const CODE = 'MTCN 4455667788'
const CODE_MODIFIE = 'MTCN 99887766'

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })

const transfert = (statut) => ({ type: 'Transfert argent', service: 'Ria', operation: 'retrait', nomClient: 'DIALLO Awa', telephone: '70123456', codeTransfert: CODE, montant: 50_000, statut })

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  const base = `clients/${STORE}`
  await Promise.all([
    db.doc(`stores/${STORE}`).set({ active: true, name: 'Boutique EC' }),
    db.doc(`${base}/history/validee`).set(transfert('Validée')),
    db.doc(`${base}/history/annulee`).set(transfert('Supprimée')),
    db.doc(`${base}/history/depot`).set({ type: 'Dépôt', code: '4082157', montant: 10_000, statut: 'Validée' }),
    db.doc(`${base}/drafts/en-cours`).set(transfert('Non Terminées')),
    db.doc(`${base}/auditLogs/modif`).set({ action: 'updateMoneyTransfer', before: { codeTransfert: CODE, montant: 50_000 }, after: { codeTransfert: CODE_MODIFIE, montant: 60_000 } }),
    db.doc(`${base}/auditLogs/corbeille`).set({ action: 'trashMoneyTransfer', before: { codeTransfert: CODE, nomClient: 'DIALLO Awa' } }),
    db.doc(`${base}/auditLogs/saisie`).set({ action: 'addMoneyTransfer', operation: 'retrait' }),
  ])
}, 30000)

function lancer(...options) {
  const env = { ...process.env, GCLOUD_PROJECT: PROJECT }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  const r = spawnSync(process.execPath, ['scripts/effacerCodesTransfert.mjs', ...options], { env, encoding: 'utf8', timeout: 60_000 })
  return { code: r.status, sortie: `${r.stdout}${r.stderr}` }
}
const lire = async (chemin) => (await db.doc(`clients/${STORE}/${chemin}`).get()).data()

describe('TC-466-E — le script des codes de retrait', () => {
  it('[TC-466-E1] en aperçu : il compte, n’écrit rien, n’affiche aucun code', async () => {
    const { code, sortie } = lancer()
    expect(code).toBe(0)
    expect(sortie).toMatch(/2 ligne/)
    expect(sortie).toMatch(/2 journa/)
    expect(sortie).not.toContain(CODE)
    expect(sortie).not.toContain(CODE_MODIFIE)
    expect((await lire('history/validee')).codeTransfert).toBe(CODE)
    expect((await lire('auditLogs/modif')).before.codeTransfert).toBe(CODE)
  }, 90_000)

  it('[TC-466-E2] avec --execute : les codes des lignes closes et des journaux s’effacent, rien d’autre', async () => {
    const { code, sortie } = lancer('--execute')
    expect(code).toBe(0)
    expect(sortie).not.toContain(CODE)

    for (const id of ['validee', 'annulee']) {
      const ligne = await lire(`history/${id}`)
      expect(ligne).not.toHaveProperty('codeTransfert')
      expect(ligne).toMatchObject({ nomClient: 'DIALLO Awa', telephone: '70123456', montant: 50_000 })
    }
    expect(await lire('auditLogs/modif')).toEqual({ action: 'updateMoneyTransfer', before: { montant: 50_000 }, after: { montant: 60_000 } })
    expect(await lire('auditLogs/corbeille')).toEqual({ action: 'trashMoneyTransfer', before: { nomClient: 'DIALLO Awa' } })

    // La ligne en cours garde son code ; le reste ne bouge pas.
    expect((await lire('drafts/en-cours')).codeTransfert).toBe(CODE)
    expect(await lire('history/depot')).toEqual({ type: 'Dépôt', code: '4082157', montant: 10_000, statut: 'Validée' })
    expect(await lire('auditLogs/saisie')).toEqual({ action: 'addMoneyTransfer', operation: 'retrait' })

    // Relancé : plus rien à effacer.
    expect(lancer().sortie).toMatch(/0 ligne/)
  }, 90_000)

  // Relecture du lot E2, m1.
  it('[TC-466-E4] une boutique sans fiche `stores` est lue aussi', async () => {
    await db.doc('clients/orpheline/history/vieille').set(transfert('Validée'))
    expect(lancer().sortie).toMatch(/3 ligne/)

    expect(lancer('--execute').code).toBe(0)
    const ligne = (await db.doc('clients/orpheline/history/vieille').get()).data()
    expect(ligne).not.toHaveProperty('codeTransfert')
    expect(ligne.nomClient).toBe('DIALLO Awa')
  }, 90_000)

  // ⚠ Ces deux cas nomment la production sans rien pouvoir y faire : aucun
  //   identifiant, l'émulateur de test dans l'environnement, et le refus tombe
  //   avant toute lecture.
  const versLaProduction = (...options) => {
    const env = { ...process.env, GCLOUD_PROJECT: 'c2egf-b0b5a' }
    delete env.GOOGLE_APPLICATION_CREDENTIALS
    delete env.AKAYIS_ALLOW_EFFACER_CODES
    const r = spawnSync(process.execPath, ['scripts/effacerCodesTransfert.mjs', ...options], { env, encoding: 'utf8', timeout: 60_000 })
    return { code: r.status, sortie: `${r.stdout}${r.stderr}` }
  }

  it('[TC-466-E5] la production avec un émulateur resté dans le shell est refusée, même en aperçu', () => {
    const { code, sortie } = versLaProduction()
    expect(code).toBe(1)
    expect(sortie).toContain('FIRESTORE_EMULATOR_HOST')
    expect(sortie).not.toContain('Total')
  }, 90_000)

  it('[TC-466-E6] sans son verrou, le refus nomme AKAYIS_ALLOW_EFFACER_CODES, pas celui de la remise à zéro', () => {
    const { code, sortie } = versLaProduction('--execute', '--allow-production')
    expect(code).toBe(1)
    expect(sortie).toContain("AKAYIS_ALLOW_EFFACER_CODES='true'")
    expect(sortie).not.toContain('AKAYIS_ALLOW_PRODUCTION_RESET')
  }, 90_000)

  it('[TC-466-E3] un projet qui n’est ni la production ni un demo-* est refusé', () => {
    const env = { ...process.env, GCLOUD_PROJECT: 'un-autre-projet' }
    delete env.GOOGLE_APPLICATION_CREDENTIALS
    const r = spawnSync(process.execPath, ['scripts/effacerCodesTransfert.mjs'], { env, encoding: 'utf8', timeout: 60_000 })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('Projet refusé : « un-autre-projet »')
  }, 90_000)
})

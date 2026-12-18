import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { ajouterMesure } from '../../functions/src/clients/statsClient.js'
import { avecMesure, preparerReglement, preparerRetrait } from '../../functions/src/clients/statsClientTransaction.js'

/**
 * TC-531 — la fiche de statistiques lue et écrite dans une transaction
 * (docs/superpowers/specs/2026-12-18-statistiques-client-design.md §8).
 *
 * Exécution : émulateur Firestore, projet demo-akayis-test.
 */

let app
let db
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
const MIN = 60_000
const H = 60 * MIN
const FIN = new Date('2026-12-18T10:42:00Z')

beforeAll(() => {
  if (PROJECT !== 'demo-akayis-test' || !/^(127\.0\.0\.1|localhost):\d+$/.test(HOST || '')) throw new Error('Émulateur demo requis')
  app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT })
  db = getFirestore(app)
})
afterAll(async () => { await deleteApp(app) })
beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
})

const depot = (extra = {}) => ({
  type: 'Dépôt',
  clientId: 'f1',
  createdAt: Timestamp.fromDate(new Date('2026-12-18T10:00:00Z')),
  paymentMethod: 'Cash',
  paidAmount: 5000,
  montant: 5000,
  ...extra,
})
const mesure = (ms, extra = {}) => ({ fiche: 'f1', type: 'depot', ms, jour: '2026-12-18', mois: '2026-12', modes: { Cash: 1000 }, ...extra })
const statsDe = async (fiche = 'f1') => (await db.doc(`statsClients/${fiche}`).get())
const regler = (ligne) => db.runTransaction(async (t) => {
  const p = await preparerReglement(t, db, ligne, FIN)
  p.ecrire(t)
  return p
})
const retirer = (ligne, chemin) => db.runTransaction(async (t) => {
  const p = await preparerRetrait(t, db, ligne, { chemin, maintenant: FIN })
  p.ecrire(t)
})

describe('TC-531 — règlement', () => {
  it('[TC-531-01] un règlement crée la fiche et rend la mesure', async () => {
    const { mesureLigne } = await regler(depot())
    expect(mesureLigne).toEqual({ fiche: 'f1', type: 'depot', ms: 2_520_000, jour: '2026-12-18', mois: '2026-12', modes: { Cash: 5000 } })
    const fiche = (await statsDe()).data()
    expect(fiche.jours['2026-12-18'].depot).toMatchObject({ n: 1, sommeMs: 2_520_000, minMs: 2_520_000, maxMs: 2_520_000 })
    expect(fiche.mois['2026-12'].depot.n).toBe(1)
  })

  it('[TC-531-02] une ligne qui porte déjà sa mesure ne lit ni n’écrit rien', async () => {
    const marque = mesure(10 * MIN)
    const { mesureLigne } = await regler(depot({ statsMesure: marque, reopenedFromHistoryId: 'h1' }))
    expect(mesureLigne).toEqual(marque)
    expect((await statsDe()).exists).toBe(false)
  })

  it('[TC-531-03] un type changé retire l’ancienne mesure', async () => {
    const marque = mesure(10 * MIN)
    await db.doc('statsClients/f1').set(ajouterMesure(null, marque, FIN))
    const { mesureLigne } = await regler(depot({ type: 'Retrait', statsMesure: marque, reopenedFromHistoryId: 'h1' }))
    expect(mesureLigne).toBeNull()
    expect((await statsDe()).exists).toBe(false)
  })
})

describe('TC-531 — retrait', () => {
  it('[TC-531-04] retirer le plus long recalcule sur les lignes restantes, sauf celle retirée', async () => {
    const courte = mesure(20 * MIN)
    const longue = mesure(3 * H)
    await db.doc('statsClients/f1').set([courte, longue].reduce((s, m) => ajouterMesure(s, m, FIN), null))
    await db.doc('clients/store-a/history/h1').set({ ...depot(), statsMesure: courte })
    await db.doc('clients/store-b/history/h2').set({ ...depot(), statsMesure: longue })

    await retirer({ ...depot(), statsMesure: longue }, 'clients/store-b/history/h2')

    const fiche = (await statsDe()).data()
    expect(fiche.jours['2026-12-18'].depot).toMatchObject({ n: 1, sommeMs: 20 * MIN, minMs: 20 * MIN, maxMs: 20 * MIN })
    expect(fiche.mois['2026-12'].depot).toMatchObject({ n: 1, minMs: 20 * MIN, maxMs: 20 * MIN })
  })

  it('[TC-531-07] une panne du recalcul ne bloque pas le retrait : le plus court et le plus long restent périmés', async () => {
    const courte = mesure(20 * MIN)
    const longue = mesure(3 * H)
    await db.doc('statsClients/f1').set([courte, longue].reduce((s, m) => ajouterMesure(s, m, FIN), null))
    // Un index absent ou pas encore « Activé » : la requête est refusée (FAILED_PRECONDITION).
    const requeteEnPanne = { where: () => requeteEnPanne, get: () => Promise.reject(Object.assign(new Error('The query requires an index.'), { code: 9 })) }
    const enPanne = new Proxy(db, {
      get: (cible, cle) => {
        if (cle === 'collectionGroup') return () => requeteEnPanne
        const valeur = Reflect.get(cible, cle)
        return typeof valeur === 'function' ? valeur.bind(cible) : valeur
      },
    })

    await db.runTransaction(async (t) => {
      const p = await preparerRetrait(t, enPanne, { ...depot(), statsMesure: longue }, { chemin: 'clients/store-b/history/h2', maintenant: FIN })
      p.ecrire(t)
    })

    const fiche = (await statsDe()).data()
    expect(fiche.jours['2026-12-18'].depot).toMatchObject({ n: 1, sommeMs: 20 * MIN, minMs: 20 * MIN, maxMs: 3 * H })
    expect(fiche.mois['2026-12'].depot).toMatchObject({ n: 1, sommeMs: 20 * MIN })
  })

  it('[TC-531-08] une non terminée rouverte qui porte sa mesure reste comptée au recalcul', async () => {
    const rouverte = mesure(10 * MIN)
    const moyenne = mesure(40 * MIN)
    const longue = mesure(5 * H)
    await db.doc('statsClients/f1').set([rouverte, moyenne, longue].reduce((s, m) => ajouterMesure(s, m, FIN), null))
    // Rouverte par un ancien poste (`reopenHistory`) : sa marque est dans les non terminées.
    await db.doc('clients/store-a/drafts/d1').set({ ...depot(), statsMesure: rouverte, reopenedFromHistoryId: 'h0' })
    await db.doc('clients/store-a/history/h1').set({ ...depot(), statsMesure: moyenne })
    await db.doc('clients/store-b/history/h2').set({ ...depot(), statsMesure: longue })

    await retirer({ ...depot(), statsMesure: longue }, 'clients/store-b/history/h2')

    const fiche = (await statsDe()).data()
    expect(fiche.jours['2026-12-18'].depot).toMatchObject({ n: 2, sommeMs: 50 * MIN, minMs: 10 * MIN, maxMs: 40 * MIN })
  })

  it('[TC-531-05] une ligne sans marque : rien n’est lu, rien n’est écrit', async () => {
    const avant = ajouterMesure(null, mesure(20 * MIN), FIN)
    await db.doc('statsClients/f1').set(avant)
    await retirer(depot(), 'clients/store-a/history/h1')
    expect((await statsDe()).data()).toEqual(avant)
  })

  it('[TC-531-06] avecMesure pose ou retire la clé', () => {
    const marque = mesure(5 * MIN)
    expect(avecMesure({ a: 1 }, marque)).toEqual({ a: 1, statsMesure: marque })
    const sans = avecMesure({ a: 1, statsMesure: marque }, null)
    expect(sans).toEqual({ a: 1 })
    expect(Object.hasOwn(sans, 'statsMesure')).toBe(false)
  })
})

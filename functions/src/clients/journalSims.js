/**
 * journalSims.js — le journal des SIM : une entrée par geste de `commandeSim`,
 * clé de rejeu et trace. Ici, ce que la liaison Oxygen en lit.
 *
 * ⚠ MODULE FEUILLE. `commandeSim` et `pointEntreeOxygen` le lisent tous deux,
 *   et `commandeSim` pousse les SIM à Oxygen (`simsPoussees.js`) : placé dans
 *   l'un ou l'autre, ce code ferait tourner les imports en rond.
 */

import { enMs } from '../oxygen/liaison.js'

export const COLLECTION_JOURNAL_SIMS = 'journalSims'

/** Les entrées du journal des SIM lues par requête : une fiche en a quelques-unes. */
const LIMITE_JOURNAL_SIMS = 100

/**
 * Les départs de SIM d'une fiche, dans le journal des SIM : ses retraits, et
 * les déplacements depuis elle. Ni ses ajouts, ni les déplacements vers elle.
 * Index : `journalSims (clientId, action)` (firestore.indexes.json).
 */
export async function departsDuJournal(db, clientId) {
  const journal = db.collection(COLLECTION_JOURNAL_SIMS)
  const [retraits, departs] = await Promise.all([
    journal.where('clientId', '==', clientId).where('action', '==', 'retirer').limit(LIMITE_JOURNAL_SIMS).get(),
    journal.where('sourceId', '==', clientId).limit(LIMITE_JOURNAL_SIMS).get(),
  ])
  return [...retraits.docs, ...departs.docs]
    .map((d) => d.data())
    .filter((j) => j.action === 'retirer' || j.action === 'deplacer')
    .map((j) => ({ avant: j.avant, heureMs: enMs(j.heure) }))
}

/**
 * simsPoussees.js — les SIM d'une fiche poussées à Oxygen après chaque geste
 * de `commandeSim`.
 *
 * Spec : docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md,
 * « Les SIM poussées à Oxygen (2026-12-10) » ; contrat Oxygen liaison-agent §10.6.5.
 *
 * POURQUOI POUSSER
 * ────────────────
 * Oxygen relisait la fiche toutes les 6 h : une SIM ajoutée arrivait dans
 * l'app jusqu'à 6 h plus tard. Relire plus souvent coûtait des centaines de
 * lectures par liaison et par jour, sur le quota gratuit. Un geste sur une SIM
 * est rare : le signal ne coûte qu'à lui.
 *
 * ⚠ MEILLEUR EFFORT. Un envoi, jamais rejoué ; un échec est journalisé et ne
 *   remonte jamais au geste, qui a déjà réussi. Oxygen rattrape un signal
 *   perdu (l'agent tire l'accueil, ou une demande revient `code_inconnu`).
 *
 * ⚠ CHAQUE FICHE, CHAQUE LIAISON POUR ELLE-MÊME (relecture, M3). Une lecture
 *   en panne ne prive que son signal : dans un déplacement, la fiche de départ
 *   illisible n'empêche pas celle d'arrivée de recevoir le sien.
 */

import { write } from 'firebase-functions/logger'
import { departsDuJournal } from '../clients/journalSims.js'
import { COLLECTION_LIAISONS, OXYGEN_DU_PROFIL } from './genererCodeLiaison.js'
import { enMs } from './liaison.js'
import { causeReseau, envoyerSignal } from './signal.js'
import { codesDeFiche, simsPartiesDe } from './simsOxygen.js'

/**
 * Un signal par liaison ACTIVE de la fiche : `codes` et `anciennesSims`, comme
 * la première page de `lireActivite` pour cette liaison, sans le nom.
 *
 * ⚠ `anciennesSims` DEPUIS LE DÉBUT DES PÉRIODES DE CE COMPTE sur la fiche,
 *   comme `lireActivite` : deux comptes reliés à la même fiche n'ont pas le
 *   même passé, et un compte revenu garde le sien.
 *
 * `etatLe` : l'heure prise juste avant de lire la fiche. Un signal lent peut
 * arriver après un plus récent ; Oxygen ignore un état qui n'est pas plus
 * récent que le dernier appliqué (relecture, M2).
 *
 * Coût : une requête des liaisons ; quand il y en a une active, la fiche, deux
 * requêtes du journal, et une requête des périodes par liaison.
 *
 * @param {(ou: object, error: unknown) => void} journaliser  une liaison illisible
 * @returns {Promise<{action: 'signal', liaison: string, codes?: object[], anciennesSims: object[], etatLe: number}[]>}
 */
async function signauxDeLaFiche(db, clientId, journaliser, maintenant) {
  const actives = (await db.collection(COLLECTION_LIAISONS)
    .where('clientId', '==', clientId)
    .where('finLe', '==', null)
    .get()).docs
  if (actives.length === 0) return []

  const etatLe = maintenant()
  const [ficheSnap, departs] = await Promise.all([db.doc(`globalClients/${clientId}`).get(), departsDuJournal(db, clientId)])
  // Supprimée avec sa dernière SIM : plus de `codes`, ses SIM parties restent.
  const fiche = ficheSnap.exists ? ficheSnap.data() : null

  const parLiaison = await Promise.allSettled(actives.map(async (liaison) => {
    const periodes = (await db.collection(COLLECTION_LIAISONS)
      .where('compteOxygen', '==', liaison.get('compteOxygen'))
      .where('clientId', '==', clientId)
      .get()).docs
    const debutMin = Math.min(...periodes.map((p) => enMs(p.get('debutLe'))))
    return {
      action: 'signal',
      liaison: liaison.id,
      ...(fiche ? { codes: codesDeFiche(fiche) } : {}),
      anciennesSims: simsPartiesDe(departs, fiche, debutMin),
      etatLe,
    }
  }))
  return parLiaison.flatMap((issue, i) => {
    if (issue.status === 'fulfilled') return [issue.value]
    journaliser({ liaison: actives[i].id }, issue.reason)
    return []
  })
}

/**
 * Construit et envoie les signaux des fiches touchées par un geste. Ne lève
 * jamais : une lecture ou un envoi qui échoue est journalisé
 * (`OXYGEN_SIGNAL_SIMS_ECHEC`, avec le code de l'erreur — gRPC pour une
 * lecture, HTTP pour un envoi —, jamais de donnée de la fiche).
 */
export async function pousserSimsAOxygen(db, clientIds, { signaler = envoyerSignal, logWriter = write, oxygen = OXYGEN_DU_PROFIL, maintenant = Date.now } = {}) {
  if (!oxygen.actif) return
  const journaliser = (ou, error) => logWriter({
    severity: 'WARNING', event: 'OXYGEN_SIGNAL_SIMS_ECHEC', ...ou,
    ...(error?.statut ? { statut: error.statut } : {}),
    ...(error?.code !== undefined ? { code: error.code } : {}),
    erreur: error?.name || 'Error',
    ...causeReseau(error),
  })

  await Promise.all([...new Set(clientIds)].map(async (clientId) => {
    let signaux
    try {
      signaux = await signauxDeLaFiche(db, clientId, journaliser, maintenant)
    } catch (error) {
      journaliser({ clientId }, error)
      return
    }
    await Promise.all(signaux.map(async (signal) => {
      try {
        await signaler(signal)
      } catch (error) {
        journaliser({ liaison: signal.liaison }, error)
      }
    }))
  }))
}

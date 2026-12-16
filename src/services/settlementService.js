/**
 * settlementService.js — Appels aux Cloud Functions de règlement.
 *
 * Couche cliente mince : délègue à `addTransactionPayment` / `addTransactionRefund`
 * (us-central1, lot C1). La clé d'idempotence DOIT être fournie par l'appelant.
 *
 * Pattern idempotence client :
 *   L'appelant génère une clé stable par action utilisateur (voir TransactionTable.jsx).
 *   La clé est conservée dans un useRef pour les retries réseau et les re-renders.
 *   Elle est supprimée après succès confirmé.
 *   Un nouveau payload (montant ou méthode différent) doit utiliser une nouvelle clé.
 */

import { httpsCallable } from 'firebase/functions'
import { functions } from '../config/firebase'
import { erreurCallable } from './erreurCallable.js'

const enveloppe = (callable, repli) => (payload) => callable(payload).catch((error) => { throw erreurCallable(error, repli) })
const callPayment = enveloppe(httpsCallable(functions, 'addTransactionPayment'), 'Le règlement n’a pas pu être enregistré.')
const callRefund  = enveloppe(httpsCallable(functions, 'addTransactionRefund'), 'Le remboursement n’a pas pu être enregistré.')

/**
 * Génère une clé d'idempotence aléatoire.
 * À appeler UNE SEULE FOIS par action utilisateur, puis stocker le résultat.
 */
export function generateIdempotencyKey() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

/**
 * Enregistre un paiement (total ou partiel) sur un draft.
 *
 * `agentCode` est FACULTATIF : le code agent sur lequel l'argent a été envoyé,
 * quand il ne passe pas de la main à la main. Omis, il n'est pas transmis — le
 * serveur refuse tout champ hors liste blanche, et `undefined` traverserait la
 * sérialisation de l'appelable en clé présente mais vide.
 *
 * `ageMs` : l'âge que la file donne à un règlement parti en retard. Le serveur
 * le date alors du moment où il a eu lieu (lot G4a). Il se perdait ici
 * (audit du 14 décembre, BUG-13). Même règle qu'`agentCode` : omis s'il manque.
 *
 * @param {{ draftId: string, amount: number, paymentMethod: string, idempotencyKey: string, agentCode?: string, ageMs?: number }} params
 * @returns {Promise<{ success: boolean, idempotent: boolean, fullySettled: boolean, historyId: string|null }>}
 */
export async function addTransactionPayment({ draftId, amount, paymentMethod, idempotencyKey, agentCode, ageMs }) {
  if (!idempotencyKey) throw new Error('addTransactionPayment: idempotencyKey requis.')
  const result = await callPayment({
    draftId, amount, paymentMethod, idempotencyKey,
    ...(agentCode ? { agentCode } : {}),
    ...(Number.isSafeInteger(ageMs) ? { ageMs } : {}),
  })
  return result.data
}

/**
 * Enregistre un remboursement partiel sur un draft.
 *
 * `agentCode` est FACULTATIF, comme pour le paiement : voir ci-dessus.
 *
 * @param {{ draftId: string, amount: number, paymentMethod: string, idempotencyKey: string, agentCode?: string }} params
 * @returns {Promise<{ success: boolean, idempotent: boolean }>}
 */
export async function addTransactionRefund({ draftId, amount, paymentMethod, idempotencyKey, agentCode }) {
  if (!idempotencyKey) throw new Error('addTransactionRefund: idempotencyKey requis.')
  const result = await callRefund({
    draftId, amount, paymentMethod, idempotencyKey,
    ...(agentCode ? { agentCode } : {}),
  })
  return result.data
}

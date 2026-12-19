/**
 * addTransactionPayment — Handler Cloud Function pour les paiements par tranche.
 *
 * Sécurité :
 *   - storeId issu du profil serveur (jamais du client)
 *   - Double lecture profil (avant + dans transaction)
 *   - allow-list strict des méthodes de paiement
 *   - Idempotence stricte : même clé + payload différent → IDEMPOTENCY_CONFLICT
 *
 * Audit :
 *   - Chaque settlement contient l'état avant/après complet (montants + soldes + statuts)
 *   - Sur paiement final : settlement copié sous history/{historyId}/settlements/
 *   - settlementSummary maintenu incrémentalement sur le draft
 *
 * Annulation multi-tranches :
 *   - settlementSummary sur le doc history contient l'impact net par réseau
 *   - reverseHistoryTransactionImpact l'utilise pour inverser exactement ce qui a été fait
 */

import { write } from 'firebase-functions/logger'
import { DealerRequestError, estPannePassagere } from '../errors.js'
import { buildSafeUnexpectedErrorLog, writeSafeAuditLog, writeSafeErrorLog } from '../logging.js'
import { estRembSiege, MESSAGE_GESTE_GENERIQUE } from '../storeTransactions/rembSiege.js'
import { estTransfertArgent, MESSAGE_GESTE_TRANSFERT } from '../storeTransactions/transfertArgent.js'
import { estBanque, MESSAGE_GESTE_BANQUE } from '../storeTransactions/banque.js'
import {
  readValidatedProfile,
  validateAuthUid,
  validateInputPayload,
} from '../dealerRequests/shared.js'
import {
  validateSettlementProfile,
} from './profileValidation.js'
import {
  buildSettlementAuditBase,
  readIdempotentSettlement,
  readSettlementTransactionContext,
  cleanSettlementAgentCode,
} from './settlementShared.js'
import { calculerTranche, ecrireTranche, historyRefDe } from './tranche.js'
import { preparerReglement } from '../clients/statsClientTransaction.js'
import { STORE_PAYMENT_METHODS } from '../config/storeProfile.js'
import { instantDeLaCaisse } from '../instantDeLaCaisse.js'

export async function addTransactionPaymentHandler(request, { db, FieldValue, logWriter = write }) {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const actorUid = validateAuthUid(request.auth?.uid)

  // ── 2. Payload shape ──────────────────────────────────────────────────────
  const payload = validateInputPayload(request.data, ['draftId', 'amount', 'paymentMethod', 'idempotencyKey', 'agentCode', 'ageMs'])
  const { draftId, amount, paymentMethod, idempotencyKey } = payload
  // Facultatif : `null` quand la boutique n'a pas note de destination.
  const agentCode = cleanSettlementAgentCode(payload.agentCode)
  // Partie en retard, la validation garde l'instant où elle a eu lieu (lot G4a).
  const faitLe = instantDeLaCaisse(payload.ageMs)

  // ── 3. Field validation ───────────────────────────────────────────────────
  if (typeof draftId !== 'string' || !draftId.trim()) {
    throw new DealerRequestError('SETTLEMENT_DATA_INVALID', 'draftId manquant ou invalide.')
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new DealerRequestError('INVALID_SETTLEMENT_AMOUNT', 'Montant invalide (entier strictement positif requis).')
  }
  if (!STORE_PAYMENT_METHODS.includes(paymentMethod)) {
    throw new DealerRequestError('INVALID_PAYMENT_METHOD', `Méthode non autorisée : ${paymentMethod}`)
  }
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new DealerRequestError('SETTLEMENT_DATA_INVALID', 'Clé d\'idempotence manquante.')
  }

  const trimmedKey = idempotencyKey.trim()

  // ── 4. Pré-validation profil ──────────────────────────────────────────────
  const { validationResult: preStoreId } = await readValidatedProfile(
    db,
    actorUid,
    (profile) => validateSettlementProfile(profile, 'des règlements'),
  )

  // ── 5. ID de settlement déterministe ──────────────────────────────────────
  const settlementId = `pmt_${draftId}_${actorUid}_${trimmedKey}`

  // ── 6. Transaction atomique ───────────────────────────────────────────────
  // Détail d'un éventuel conflit d'idempotence, capturé DANS la transaction mais journalisé
  // UNE SEULE FOIS hors transaction (le corps peut être rejoué sur contention).
  let idempotencyConflictLog = null
  let txResult
  try {
    txResult = await db.runTransaction(async (t) => {
      const {
        txProfile,
        storeId,
        draftSnap,
        settlementSnap,
        balanceSnap,
      } = await readSettlementTransactionContext({
        db,
        transaction: t,
        actorUid,
        preStoreId,
        draftId,
        settlementId,
      })

      // ── Idempotence stricte ───────────────────────────────────────────────
      const existingData = readIdempotentSettlement({
        settlementSnap,
        amount,
        paymentMethod,
        agentCode,
        action: 'addTransactionPayment',
        actorUid,
        storeId,
        settlementId,
        recordConflict: (conflict) => { idempotencyConflictLog = conflict },
      })
      if (existingData) {
        return { idempotent: true, fullySettled: existingData.fullySettled ?? false }
      }

      if (!draftSnap.exists) {
        throw new DealerRequestError('SETTLEMENT_DRAFT_NOT_FOUND', 'Transaction introuvable.')
      }

      const draft = draftSnap.data()
      // Un remboursement au siège ne se règle pas par tranche client : son envoi
      // sort du stock, quand une tranche de dépôt y entre (TC-381).
      if (estRembSiege(draft)) throw new DealerRequestError('STORE_TRANSACTION_INVALID', MESSAGE_GESTE_GENERIQUE)
      if (estTransfertArgent(draft)) throw new DealerRequestError('STORE_TRANSACTION_INVALID', MESSAGE_GESTE_TRANSFERT)
      if (estBanque(draft)) throw new DealerRequestError('STORE_TRANSACTION_INVALID', MESSAGE_GESTE_BANQUE)

      // La tranche elle-même, partagée avec l'acceptation d'un remboursement
      // demandé par l'agent (contrat Oxygen v10 §11.3) : tranche.js.
      const calcul = calculerTranche({
        draft,
        amount,
        paymentMethod,
        agentCode,
        balances: balanceSnap.exists ? balanceSnap.data() : {},
        le: faitLe ?? new Date(),
      })

      // Déplacée vers l'historique, la ligne prend l'identifiant de la non terminée.
      // Hors connexion, la caissière peut annuler ou corriger un encaissement qui
      // attend le réseau : la file doit pouvoir viser sa ligne d'avance (lot G4a).
      //
      // ⚠ Ce numéro, le navigateur l'a choisi à la saisie, et `add` ne le cherche
      //   que parmi les non terminées. S'il porte déjà une ligne d'historique, l'écrire
      //   l'écraserait (TC-357 [IDEM-14]). Lu AVANT la première écriture, comme toute
      //   lecture de transaction, et seulement quand la ligne part.
      if (calcul.fullySettled && (await t.get(historyRefDe(db, storeId, draftId))).exists) {
        throw new DealerRequestError('IDEMPOTENCY_CONFLICT', 'Ce numéro de transaction est déjà pris par une autre ligne.')
      }

      // Les statistiques du client (spec 2026-12-18-statistiques-client) : lues
      // ici, avant la première écriture, et seulement quand la ligne part.
      const stats = calcul.fullySettled
        ? await preparerReglement(t, db, { ...draft, reglements: calcul.reglements, paymentMethod, paidAmount: calcul.paidAmount }, faitLe ?? new Date())
        : null

      const auditBase = buildSettlementAuditBase({
        agentCode,
        settlementId,
        draftId,
        storeId,
        draft,
        amount,
        paymentMethod,
        affectedNetwork: calcul.affectedNetwork,
        trimmedKey,
        actorUid,
        txProfile,
        paidAmount: calcul.paidAmount,
        refundedAmount: calcul.refundedAmount,
        remainingAmount: calcul.remainingAmount,
      })

      const ecrit = ecrireTranche(t, {
        db, storeId, draftId, draft, calcul, paymentMethod, settlementId, auditBase, faitLe,
        now: FieldValue.serverTimestamp(),
        ...(stats ? { statsMesure: stats.mesureLigne } : {}),
      })
      stats?.ecrire(t)
      return { idempotent: false, ...ecrit }
    })
  } catch (err) {
    // Conflit d'idempotence : log d'audit serveur émis UNE SEULE fois, hors transaction.
    if (idempotencyConflictLog) writeSafeAuditLog(logWriter, idempotencyConflictLog)
    if (err instanceof DealerRequestError) throw err
    // Une panne passagère (contention, délai, indisponibilité) remonte telle
    // quelle : `wrapCallable` la journalise et la rend en `internal`, sans code,
    // et la file d'envoi la retente sous la même clé d'idempotence. Rhabillée en
    // refus métier, elle était abandonnée sans trace (audit du 14 décembre, BUG-12).
    // Le code gRPC (un entier, sans donnée) dit laquelle (relecture du lot E1, M4).
    const grpcCode = Number.isSafeInteger(err?.code) ? err.code : null
    if (estPannePassagere(err)) {
      writeSafeAuditLog(logWriter, { event: 'SETTLEMENT_PANNE_PASSAGERE', action: 'addTransactionPayment', actorUid, draftId, grpcCode })
      throw err
    }
    // Le reste ne se retente pas, mais se journalise : rien ne le disait.
    writeSafeErrorLog(logWriter, { ...buildSafeUnexpectedErrorLog({ action: 'addTransactionPayment', actorUid, error: err }), ...(grpcCode === null ? {} : { grpcCode }) })
    throw new DealerRequestError('TRANSACTION_FAILED', 'La transaction a échoué. Veuillez réessayer.')
  }

  return {
    success:      true,
    idempotent:   txResult.idempotent  ?? false,
    fullySettled: txResult.fullySettled ?? false,
    historyId:    txResult.historyId   ?? null,
  }
}

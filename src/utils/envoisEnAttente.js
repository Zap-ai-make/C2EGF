/**
 * envoisEnAttente.js — ce que les opérations de la file changent à l'écran
 * (lots G3c et G4c, docs/rester-dans-le-quota-gratuit.md §G3 et §G4).
 *
 * Une opération en attente n'existe pas encore au serveur : ni dans les listes, ni
 * dans les soldes. Sans ce module, une saisie faite hors ligne disparaîtrait de
 * l'écran jusqu'au retour du réseau, et la caissière ne pourrait ni la voir, ni
 * l'encaisser, ni la corriger.
 *
 * ⚠ LA FILE SE REJOUE DANS L'ORDRE, COMME AU SERVEUR. Les opérations se suivent :
 *   saisir, modifier, encaisser, puis annuler visent la même ligne, et chacune part
 *   de ce que la précédente a laissé.
 *
 * ⚠ LES SOLDES QUI EN SORTENT SONT PROVISOIRES, ET L'ÉCRAN DOIT LE DIRE. Ils
 *   ajoutent à ceux du serveur l'effet des opérations en attente, calculé par
 *   les fonctions du navigateur qui suivent celles du serveur. Une opération
 *   que ces fonctions refusent (solde insuffisant) n'y entre pas : le serveur
 *   la refusera aussi.
 */

import { Timestamp } from 'firebase/firestore'
import { FIRESTORE_CONFIG } from '../constants/firestoreConstants.js'
import {
  ANNULATION,
  CIBLE_NON_TERMINEE,
  CIBLE_RETOUR,
  CLIENT,
  CORRECTION,
  EN_ATTENTE,
  MODIFICATION,
  RAVITAILLEMENT,
  REGLEMENT,
  REMBOURSEMENT,
  REMB_SIEGE,
  RETOUR,
  SAISIE,
  SIM,
  TRANSFERT_ARGENT,
  BANQUE,
} from '../services/fileEnvoi.js'
import { appliquerGeste, deplacerSim } from './simsFiche.js'
import {
  adjustBalanceValue,
  applyInitialTransactionImpact,
  applyLiquidityDelta,
  applySettlementImpact,
  isDepositType,
  isPendingStatus,
  isWithdrawalType,
  mapPaymentMethodToNetwork,
  reverseHistoryTransactionImpact,
  reverseInitialTransactionImpact,
} from './financialImpact.js'
import { TYPE_RAVITAILLEMENT, TYPE_RETOUR } from './ravitaillement.js'
import { TYPE_REMB_SIEGE, effetRembSiegeSurLesSoldes } from './rembSiege.js'
import { TYPE_TRANSFERT_ARGENT, effetTransfertSurLesSoldes, sansCodeDeRetrait } from './transfertArgent.js'
import { TYPE_BANQUE, effetBanqueSurLesSoldes } from './banque.js'

const FUSEAU = 'Africa/Ouagadougou'
const { PENDING, VALIDATED, DELETED } = FIRESTORE_CONFIG.STATUS
const jourFr = (ms) => new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU }).format(new Date(ms))
const etatEnvoi = (op) => ({ etat: op.etat, erreur: op.erreur ?? null })

// Ce qu'une correction peut changer : la liste blanche de `cleanTransaction`, sans
// le statut, que le serveur décide.
const CHAMPS_CORRIGEABLES = ['client', 'clientId', 'type', 'reseau', 'code', 'montant']
const champsCorriges = (updates = {}) => Object.fromEntries(
  CHAMPS_CORRIGEABLES.filter((champ) => updates[champ] !== undefined).map((champ) => [champ, updates[champ]]),
)

const statutRegle = (type, paymentMethod) => {
  if (isDepositType(type)) return `Encaissé par ${paymentMethod}`
  return isWithdrawalType(type) ? `Payé par ${paymentMethod}` : `Remboursé par ${paymentMethod}`
}

/** Ce qu'une ligne a laissé dans les soldes : de quoi le défaire, sans réseau. */
export function resumeLigne(ligne) {
  if (!ligne) return null
  const { type, montant, reseau, statut, balanceType, replenishmentId, paymentMethod, effectiveNetwork, settlementSummary, directValidation, liquiditySplit, validatedAt } = ligne
  return {
    type,
    montant,
    reseau,
    statut,
    ...(balanceType ? { balanceType } : {}),
    ...(replenishmentId ? { replenishmentId } : {}),
    paymentMethod: paymentMethod ?? null,
    effectiveNetwork: effectiveNetwork ?? null,
    ...(settlementSummary?.netByNetwork ? { settlementSummary: { netByNetwork: settlementSummary.netByNetwork } } : {}),
    directValidation: directValidation === true,
    ...(liquiditySplit ? { liquiditySplit } : {}),
    // Seule sa présence compte pour défaire une ligne, et un horodatage ne se
    // garde pas tel quel dans IndexedDB.
    validatedAt: Boolean(validatedAt),
  }
}

/**
 * La revalidation rejouera-t-elle les deux jambes ? Pour l'affichage seulement : au
 * serveur, c'est `portaitSesDeuxJambes` qui décide, sur le document qu'il a lu.
 */
const portaitSesDeuxJambes = (ligne) => !ligne.paymentMethod && (ligne.directValidation === true || !ligne.validatedAt)

/** Une saisie de la file, sous la forme que le serveur lui donnera. */
function ligneDeSaisie(op) {
  const { transaction } = op.charge
  const validee = !isPendingStatus(transaction.statut)
  return {
    ...transaction,
    // Le `commandeId` deviendra l'identifiant du document (lot G3a) : la
    // ligne garde le sien quand le serveur la renvoie.
    id: op.id,
    date: jourFr(op.creeLe),
    createdAt: Timestamp.fromMillis(op.creeLe),
    // De quoi la défaire avant son départ. Au serveur, la répartition se calcule sur
    // les réseaux qu'il voit ; C2EGF n'en opère qu'un.
    ...(validee ? { directValidation: true } : {}),
    ...(validee && isWithdrawalType(transaction.type) ? { liquiditySplit: { [transaction.reseau]: transaction.montant } } : {}),
    envoi: etatEnvoi(op),
  }
}

/** Une ligne qui attend, marquée comme telle. Celle d'une saisie l'est déjà. */
const marquee = (ligne, op) => ({ ...ligne, envoi: ligne.envoi ?? etatEnvoi(op) })

/**
 * Une non terminée, avec l'effet d'un règlement qui l'attend : le reste dû baisse
 * d'un règlement et remonte d'un remboursement, comme au serveur.
 *
 * ⚠ SANS CE RESTE, UNE TRANCHE HORS LIGNE EN AUTORISERAIT UNE SECONDE AU-DELÀ
 *   DU DÛ. Le plafond de `verifierMontantReglement` lit `remainingAmount` : la
 *   caissière pourrait encaisser deux fois le même reste, et le serveur
 *   refuserait la seconde après coup.
 *
 * Réglée en entier, la ligne passe dans l'historique, sous le même identifiant :
 * c'est ce que le serveur fera d'elle (lot G4a), et là qu'elle se corrige.
 */
function regler(op, nonTerminees, historique) {
  const { draftId, amount, paymentMethod } = op.charge ?? {}
  const ligne = nonTerminees.get(draftId)
  if (!ligne) return
  // `le` : l'instant de la saisie, pour « Encaissé à … ? » (`encaisseApres`, BUG-15).
  const resume = { id: op.id, type: op.type, amount, paymentMethod, etat: op.etat, erreur: op.erreur ?? null, le: op.creeLe }
  const reglementsEnAttente = [...(ligne.reglementsEnAttente ?? []), resume]
  if (op.etat !== EN_ATTENTE) {
    nonTerminees.set(draftId, { ...ligne, reglementsEnAttente })
    return
  }

  const montant = Number(amount) || 0
  const paye = op.type === REGLEMENT ? montant : 0
  const rendu = op.type === REMBOURSEMENT ? montant : 0
  const reste = Math.max(0, (Number(ligne.remainingAmount ?? ligne.montant) || 0) - paye + rendu)
  const reseau = mapPaymentMethodToNetwork(paymentMethod)
  const net = ligne.settlementSummary?.netByNetwork ?? {}
  const avantSurCeReseau = net[reseau] ?? { paid: 0, refunded: 0 }
  const reglee = {
    ...ligne,
    reglementsEnAttente,
    paidAmount: (Number(ligne.paidAmount) || 0) + paye,
    refundedAmount: (Number(ligne.refundedAmount) || 0) + rendu,
    remainingAmount: reste,
    settlementStatus: reste > 0 ? 'partial' : 'settled',
    settlementSummary: {
      ...ligne.settlementSummary,
      netByNetwork: { ...net, [reseau]: { paid: avantSurCeReseau.paid + paye, refunded: avantSurCeReseau.refunded + rendu } },
    },
  }
  if (reste > 0) {
    nonTerminees.set(draftId, reglee)
    return
  }
  nonTerminees.delete(draftId)
  historique.set(draftId, marquee({
    ...reglee,
    statut: statutRegle(ligne.type, paymentMethod),
    paymentMethod,
    effectiveNetwork: reseau,
    originalAmount: ligne.montant,
    settlementAmount: ligne.montant,
    validatedAt: Timestamp.fromMillis(op.creeLe),
  }, op))
}

/** La ligne qu'une correction laissera : la forme de `correctHistory`. */
function ligneCorrigee(ligne, op) {
  const { settlementSummary: _tranchesOubliees, ...reste } = ligne
  const corrigee = { ...reste, ...champsCorriges(op.charge.updates) }
  const paymentMethod = ligne.paymentMethod ?? null
  const direct = portaitSesDeuxJambes(ligne)
  return marquee({
    ...corrigee,
    id: op.id,
    statut: paymentMethod ? statutRegle(corrigee.type, paymentMethod) : VALIDATED,
    paymentMethod,
    effectiveNetwork: paymentMethod ? mapPaymentMethodToNetwork(paymentMethod) : null,
    settlementAmount: corrigee.montant,
    originalAmount: corrigee.montant,
    paidAmount: corrigee.montant,
    refundedAmount: 0,
    remainingAmount: 0,
    settlementStatus: 'settled',
    validatedAt: Timestamp.fromMillis(op.creeLe),
    reopenedFromHistoryId: ligne.id,
    ...(direct ? { directValidation: true } : {}),
    ...(direct && isWithdrawalType(corrigee.type) ? { liquiditySplit: { [corrigee.reseau]: corrigee.montant } } : {}),
  }, op)
}

/** Une livraison dont le reste dû vient de bouger. */
function livraisonApres(livraison, rendu) {
  const remainingAmount = (Number(livraison.remainingAmount) || 0) - rendu
  return {
    ...livraison,
    returnedAmount: Math.max(0, (Number(livraison.returnedAmount) || 0) + rendu),
    remainingAmount,
    replenishmentStatus: remainingAmount > 0 ? 'open' : 'settled',
  }
}

/**
 * Ce que chaque opération fait aux deux listes. Une ligne déjà rendue par le serveur
 * sous l'identifiant de l'opération dit qu'elle a eu lieu : le serveur l'emporte, et
 * rien n'est appliqué une seconde fois.
 */
const EFFETS_SUR_LES_LIGNES = {
  [SAISIE](op, nonTerminees, historique) {
    if (!op.charge?.transaction || nonTerminees.has(op.id) || historique.has(op.id)) return
    const liste = isPendingStatus(op.charge.transaction.statut) ? nonTerminees : historique
    liste.set(op.id, ligneDeSaisie(op))
  },
  [REGLEMENT]: regler,
  [REMBOURSEMENT]: regler,
  [MODIFICATION](op, nonTerminees) {
    const ligne = nonTerminees.get(op.charge.draftId)
    if (!ligne || ligne.derniereCommande === op.id) return
    nonTerminees.set(ligne.id, marquee({ ...ligne, ...champsCorriges(op.charge.updates) }, op))
  },
  [CORRECTION](op, _nonTerminees, historique) {
    const ligne = historique.get(op.charge.historyId)
    if (!ligne || historique.has(op.id)) return
    historique.delete(ligne.id)
    historique.set(op.id, ligneCorrigee(ligne, op))
  },
  [ANNULATION](op, nonTerminees, historique) {
    const { cible, cibleId } = op.charge
    const deletedAt = new Date(op.creeLe)
    if (cible === CIBLE_NON_TERMINEE) {
      const ligne = nonTerminees.get(cibleId)
      if (!ligne || historique.has(op.id)) return
      nonTerminees.delete(cibleId)
      historique.set(op.id, marquee({ ...ligne, id: op.id, statut: DELETED, origin: 'draft', deletedAt }, op))
      return
    }
    const ligne = historique.get(cibleId)
    if (!ligne || ligne.deletedAt) return
    historique.set(cibleId, marquee({ ...ligne, statut: DELETED, origin: cible === CIBLE_RETOUR ? 'return' : 'history', deletedAt }, op))
    const livraison = cible === CIBLE_RETOUR && historique.get(ligne.replenishmentId)
    if (livraison) historique.set(livraison.id, livraisonApres(livraison, -(Number(ligne.montant) || 0)))
  },
  [RAVITAILLEMENT](op, _nonTerminees, historique) {
    if (historique.has(op.id)) return
    const { amount, balanceType, expediteur, note } = op.charge.commande
    historique.set(op.id, marquee({
      id: op.id,
      type: TYPE_RAVITAILLEMENT,
      montant: amount,
      reseau: op.charge.reseau,
      balanceType,
      expediteur,
      returnedAmount: 0,
      remainingAmount: amount,
      replenishmentStatus: 'open',
      statut: VALIDATED,
      note: note ?? '',
      date: jourFr(op.creeLe),
      createdAt: Timestamp.fromMillis(op.creeLe),
      validatedAt: Timestamp.fromMillis(op.creeLe),
    }, op))
  },
  [RETOUR](op, _nonTerminees, historique) {
    if (historique.has(op.id)) return
    const { replenishmentId, amount, balanceType, note } = op.charge.commande
    const livraison = historique.get(replenishmentId)
    if (livraison) historique.set(replenishmentId, livraisonApres(livraison, amount))
    historique.set(op.id, marquee({
      id: op.id,
      type: TYPE_RETOUR,
      montant: amount,
      reseau: op.charge.reseau,
      balanceType,
      replenishmentId,
      expediteur: livraison?.expediteur ?? '',
      statut: 'Validee',
      note: note ?? '',
      date: jourFr(op.creeLe),
      createdAt: Timestamp.fromMillis(op.creeLe),
      validatedAt: Timestamp.fromMillis(op.creeLe),
    }, op))
  },
  // Défini plus bas, avec ses quatre commandes ; lu à l'appel, pas au chargement.
  [REMB_SIEGE](op, nonTerminees, historique) {
    EFFETS_REMB_SIEGE[op.charge?.commande?.action]?.(op, nonTerminees, historique)
  },
  [TRANSFERT_ARGENT](op, nonTerminees, historique) {
    EFFETS_TRANSFERT_ARGENT[op.charge?.commande?.action]?.(op, nonTerminees, historique)
  },
  [BANQUE](op, nonTerminees, historique) {
    EFFETS_BANQUE[op.charge?.commande?.action]?.(op, nonTerminees, historique)
  },
}

// Ce qu'une modification de remboursement au siège peut changer : la liste
// blanche de `updateSiegeRepayment`.
const CHAMPS_REMB_SIEGE = ['client', 'clientId', 'code', 'montant', 'balanceType']

/**
 * Ce que chaque commande du remboursement au siège fait aux deux listes, sous la
 * forme que le serveur leur donnera. Seule la saisie se montre refusée : un
 * envoi, une modification ou une annulation refusés ne changent aucune ligne.
 */
const EFFETS_REMB_SIEGE = {
  addSiegeRepayment(op, nonTerminees, historique) {
    if (nonTerminees.has(op.id) || historique.has(op.id)) return
    const { transaction } = op.charge.commande
    const validee = !isPendingStatus(transaction.statut)
    const liste = validee ? historique : nonTerminees
    liste.set(op.id, {
      ...transaction,
      id: op.id,
      type: TYPE_REMB_SIEGE,
      reseau: op.charge.reseau,
      envoyeAuSiege: validee ? transaction.montant : 0,
      resteAuSiege: validee ? 0 : transaction.montant,
      envoisSiege: [],
      date: jourFr(op.creeLe),
      createdAt: Timestamp.fromMillis(op.creeLe),
      ...(validee ? { directValidation: true, validatedAt: Timestamp.fromMillis(op.creeLe) } : {}),
      envoi: etatEnvoi(op),
    })
  },
  sendToSiege(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, amount } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || (ligne.envoisSiege ?? []).some((e) => e.id === op.id)) return
    const montant = Number(amount) || 0
    const reste = Math.max(0, (Number(ligne.resteAuSiege) || 0) - montant)
    const envoyee = marquee({
      ...ligne,
      envoyeAuSiege: (Number(ligne.envoyeAuSiege) || 0) + montant,
      resteAuSiege: reste,
      envoisSiege: [...(ligne.envoisSiege ?? []), { id: op.id, montant }],
    }, op)
    if (reste > 0) {
      nonTerminees.set(draftId, envoyee)
      return
    }
    nonTerminees.delete(draftId)
    historique.set(draftId, { ...envoyee, statut: VALIDATED, validatedAt: Timestamp.fromMillis(op.creeLe) })
  },
  updateSiegeRepayment(op, nonTerminees) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, updates = {} } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || ligne.derniereCommande === op.id) return
    const retenus = Object.fromEntries(CHAMPS_REMB_SIEGE.filter((champ) => updates[champ] !== undefined).map((champ) => [champ, updates[champ]]))
    const modifiee = { ...ligne, ...retenus }
    nonTerminees.set(draftId, marquee({ ...modifiee, resteAuSiege: Number(modifiee.montant) || 0 }, op))
  },
  trashSiegeRepayment(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, historyId } = op.charge.commande
    const deletedAt = new Date(op.creeLe)
    if (draftId) {
      const ligne = nonTerminees.get(draftId)
      if (!ligne || historique.has(op.id)) return
      nonTerminees.delete(draftId)
      historique.set(op.id, marquee({ ...ligne, id: op.id, statut: DELETED, origin: 'draft', deletedAt }, op))
      return
    }
    const ligne = historique.get(historyId)
    if (!ligne || ligne.deletedAt) return
    historique.set(historyId, marquee({ ...ligne, statut: DELETED, origin: 'history', deletedAt }, op))
  },
}

// Ce qu'une modification de transfert peut changer : la liste blanche de
// `updateMoneyTransfer`. Jamais l'opération.
const CHAMPS_TRANSFERT = ['service', 'servicePrecise', 'nomClient', 'telephone', 'codeTransfert', 'montant', 'balanceType']

/**
 * Ce que chaque commande d'un transfert d'argent fait aux deux listes, sous la
 * forme que le serveur leur donnera. Même schéma que le remboursement au siège.
 */
const EFFETS_TRANSFERT_ARGENT = {
  addMoneyTransfer(op, nonTerminees, historique) {
    if (nonTerminees.has(op.id) || historique.has(op.id)) return
    const { transaction } = op.charge.commande
    nonTerminees.set(op.id, {
      ...transaction,
      id: op.id,
      type: TYPE_TRANSFERT_ARGENT,
      reseau: op.charge.reseau,
      statut: PENDING,
      montantTraite: 0,
      resteATraiter: transaction.montant,
      tranches: [],
      date: jourFr(op.creeLe),
      createdAt: Timestamp.fromMillis(op.creeLe),
      envoi: etatEnvoi(op),
    })
  },
  settleMoneyTransfer(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, amount } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || (ligne.tranches ?? []).some((t) => t.id === op.id)) return
    const montant = Number(amount) || 0
    const reste = Math.max(0, (Number(ligne.resteATraiter) || 0) - montant)
    const traitee = marquee({
      ...ligne,
      montantTraite: (Number(ligne.montantTraite) || 0) + montant,
      resteATraiter: reste,
      tranches: [...(ligne.tranches ?? []), { id: op.id, montant }],
    }, op)
    if (reste > 0) {
      nonTerminees.set(draftId, traitee)
      return
    }
    nonTerminees.delete(draftId)
    historique.set(draftId, { ...sansCodeDeRetrait(traitee), statut: VALIDATED, validatedAt: Timestamp.fromMillis(op.creeLe) })
  },
  updateMoneyTransfer(op, nonTerminees) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, updates = {} } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || ligne.derniereCommande === op.id) return
    const retenus = Object.fromEntries(CHAMPS_TRANSFERT.filter((champ) => updates[champ] !== undefined).map((champ) => [champ, updates[champ]]))
    const modifiee = { ...ligne, ...retenus }
    nonTerminees.set(draftId, marquee({ ...modifiee, resteATraiter: Number(modifiee.montant) || 0 }, op))
  },
  trashMoneyTransfer(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, historyId } = op.charge.commande
    const deletedAt = new Date(op.creeLe)
    if (draftId) {
      const ligne = nonTerminees.get(draftId)
      if (!ligne || historique.has(op.id)) return
      nonTerminees.delete(draftId)
      historique.set(op.id, marquee({ ...sansCodeDeRetrait(ligne), id: op.id, statut: DELETED, origin: 'draft', deletedAt }, op))
      return
    }
    const ligne = historique.get(historyId)
    if (!ligne || ligne.deletedAt) return
    historique.set(historyId, marquee({ ...sansCodeDeRetrait(ligne), statut: DELETED, origin: 'history', deletedAt }, op))
  },
}

/**
 * Ce que chaque commande de la banque fait aux deux listes, sous la forme que
 * le serveur leur donnera. Même schéma que les transferts ; une saisie validée
 * d'un coup va droit dans l'historique.
 */
const EFFETS_BANQUE = {
  addBankOperation(op, nonTerminees, historique) {
    if (nonTerminees.has(op.id) || historique.has(op.id)) return
    const { transaction = {}, statut } = op.charge.commande
    const valide = statut === VALIDATED
    const ligne = {
      operation: transaction.operation,
      montant: transaction.montant,
      id: op.id,
      type: TYPE_BANQUE,
      reseau: op.charge.reseau,
      statut: valide ? VALIDATED : PENDING,
      montantTraite: valide ? transaction.montant : 0,
      resteATraiter: valide ? 0 : transaction.montant,
      tranches: [],
      date: jourFr(op.creeLe),
      createdAt: Timestamp.fromMillis(op.creeLe),
      envoi: etatEnvoi(op),
    }
    if (valide) historique.set(op.id, { ...ligne, validatedAt: Timestamp.fromMillis(op.creeLe) })
    else nonTerminees.set(op.id, ligne)
  },
  settleBankOperation(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, amount } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || (ligne.tranches ?? []).some((t) => t.id === op.id)) return
    const montant = Number(amount) || 0
    const reste = Math.max(0, (Number(ligne.resteATraiter) || 0) - montant)
    const traitee = marquee({
      ...ligne,
      montantTraite: (Number(ligne.montantTraite) || 0) + montant,
      resteATraiter: reste,
      tranches: [...(ligne.tranches ?? []), { id: op.id, montant }],
    }, op)
    if (reste > 0) {
      nonTerminees.set(draftId, traitee)
      return
    }
    nonTerminees.delete(draftId)
    historique.set(draftId, { ...traitee, statut: VALIDATED, validatedAt: Timestamp.fromMillis(op.creeLe) })
  },
  updateBankOperation(op, nonTerminees) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, updates = {} } = op.charge.commande
    const ligne = nonTerminees.get(draftId)
    if (!ligne || ligne.derniereCommande === op.id) return
    // Le montant seulement : la nature ne change pas, comme au serveur.
    const montant = Number(updates.montant ?? ligne.montant) || 0
    nonTerminees.set(draftId, marquee({ ...ligne, montant, resteATraiter: montant }, op))
  },
  trashBankOperation(op, nonTerminees, historique) {
    if (op.etat !== EN_ATTENTE) return
    const { draftId, historyId } = op.charge.commande
    const deletedAt = new Date(op.creeLe)
    if (draftId) {
      const ligne = nonTerminees.get(draftId)
      if (!ligne || historique.has(op.id)) return
      nonTerminees.delete(draftId)
      historique.set(op.id, marquee({ ...ligne, id: op.id, statut: DELETED, origin: 'draft', deletedAt }, op))
      return
    }
    const ligne = historique.get(historyId)
    if (!ligne || ligne.deletedAt) return
    historique.set(historyId, marquee({ ...ligne, statut: DELETED, origin: 'history', deletedAt }, op))
  },
}

/** Refusées, elles se lisent encore sur leur ligne, avec leur raison. */
const VISIBLES_REFUSEES = [SAISIE, REGLEMENT, REMBOURSEMENT, REMB_SIEGE, TRANSFERT_ARGENT, BANQUE]

/**
 * Les lignes du serveur, après tout ce qui attend le réseau.
 *
 * Sans opération sur une ligne, les listes du serveur reviennent telles quelles, sans
 * copie ni nouveau tri. Une opération refusée, à part la saisie et le règlement, ne
 * change aucune ligne : la liste des envois la montre avec sa raison.
 *
 * @param {object[]} nonTerminees celles du serveur
 * @param {object[]} historique celui du serveur
 * @param {object[]} operations la file, dans l'ordre de saisie
 * @param {{ trierNonTerminees?: Function, trierHistorique?: Function }} [tris]
 * @returns {{ nonTerminees: object[], historique: object[] }}
 */
export function appliquerFile(nonTerminees, historique, operations = [], { trierNonTerminees = (l) => l, trierHistorique = (l) => l } = {}) {
  const utiles = operations.filter((op) => op.type !== CLIENT && (op.etat === EN_ATTENTE || VISIBLES_REFUSEES.includes(op.type)))
  if (utiles.length === 0) return { nonTerminees, historique }
  const nt = new Map(nonTerminees.map((l) => [l.id, l]))
  const hist = new Map(historique.map((l) => [l.id, l]))
  for (const op of utiles) EFFETS_SUR_LES_LIGNES[op.type]?.(op, nt, hist)
  return { nonTerminees: trierNonTerminees([...nt.values()]), historique: trierHistorique([...hist.values()]) }
}

/** Les fiches pas encore envoyées, pour la liste des clients. */
export function clientsEnAttente(operations = []) {
  return operations
    .filter((op) => op.type === CLIENT && op.etat === EN_ATTENTE)
    .map((op) => ({ id: op.id, ...op.charge.donnees, enAttente: true }))
}

/**
 * Les fiches telles que les gestes sur les SIM en attente les laisseront.
 *
 * ⚠ LE MÊME `appliquerGeste` QUE LE SERVEUR (sa jumelle, TC-424). Une SIM
 *   ajoutée hors ligne s'affiche donc tout de suite, comme le serveur l'écrira.
 *   Un geste que ce calcul refuse est laissé de côté : le serveur le refusera
 *   aussi, et la liste des envois dira pourquoi.
 *
 * L'ordre des fiches est gardé ; celle dont la dernière SIM est retirée — ou
 * déplacée — sort. Un déplacement dont une des deux fiches manque ici est
 * laissé au serveur.
 */
export function appliquerSimsEnAttente(fiches = [], operations = []) {
  const gestes = operations.filter((op) => op.type === SIM && op.etat === EN_ATTENTE)
  if (gestes.length === 0) return fiches
  const parId = new Map(fiches.map((fiche) => [fiche.id, fiche]))
  for (const { charge } of gestes) {
    const { commande, boutique } = charge ?? {}
    const fiche = parId.get(commande?.clientId)
    if (!fiche) continue
    try {
      if (commande.action === 'deplacer') {
        const source = parId.get(commande.sourceId)
        if (!source) continue
        const { source: restante, cible } = deplacerSim(source, fiche, commande, { boutique })
        if (restante === null) parId.delete(source.id)
        else parId.set(source.id, { ...restante, id: source.id })
        parId.set(fiche.id, { ...cible, id: fiche.id })
        continue
      }
      const { fiche: suivante } = appliquerGeste(fiche, commande, { boutique })
      if (suivante === null) parId.delete(fiche.id)
      else parId.set(fiche.id, { ...suivante, id: fiche.id })
    } catch {
      // Refusé par le calcul local, il le sera par le serveur.
    }
  }
  return fiches.map((fiche) => parId.get(fiche.id)).filter(Boolean)
}

/** Le remboursement défait ce qu'un règlement a fait : le signe inverse. */
function rembourser(soldes, type, montant, paymentMethod) {
  const reseau = mapPaymentMethodToNetwork(paymentMethod)
  const delta = isWithdrawalType(type) ? montant : -montant
  return reseau === 'Liquidite' ? applyLiquidityDelta(soldes, delta) : adjustBalanceValue(soldes, reseau, 'stock', delta)
}

/** Rouvrir, corriger, revalider : les trois temps de `correctHistory`. */
function corriger(soldes, avant, updates) {
  const brouillon = { ...avant, statut: PENDING }
  const rouverts = applyInitialTransactionImpact(reverseHistoryTransactionImpact(soldes, avant), brouillon)
  const nouveau = { ...brouillon, ...champsCorriges(updates) }
  const corriges = applyInitialTransactionImpact(reverseInitialTransactionImpact(rouverts, brouillon), nouveau)
  if (avant.paymentMethod) return applySettlementImpact(corriges, nouveau, avant.paymentMethod)
  if (!portaitSesDeuxJambes(avant)) return corriges
  return applyInitialTransactionImpact(reverseInitialTransactionImpact(corriges, nouveau), { ...nouveau, statut: VALIDATED })
}

/** Ce qu'une opération fait aux soldes, ou `null` si la charge ne permet pas de le dire. */
function effetSurLesSoldes(soldes, op, brouillons) {
  const { charge } = op
  switch (op.type) {
    case SAISIE:
      return applyInitialTransactionImpact(soldes, charge.transaction)
    case REGLEMENT:
    case REMBOURSEMENT: {
      const type = charge.type ?? brouillons.get(charge.draftId)?.type
      if (!type) return null
      return op.type === REGLEMENT
        ? applySettlementImpact(soldes, { type, montant: charge.amount }, charge.paymentMethod)
        : rembourser(soldes, type, charge.amount, charge.paymentMethod)
    }
    case RAVITAILLEMENT:
      return adjustBalanceValue(soldes, charge.reseau, charge.commande.balanceType, charge.commande.amount)
    case RETOUR:
      return adjustBalanceValue(soldes, charge.reseau, charge.commande.balanceType, -charge.commande.amount)
    case MODIFICATION: {
      if (!charge.avant) return null
      const brouillon = { ...charge.avant, statut: PENDING }
      return applyInitialTransactionImpact(reverseInitialTransactionImpact(soldes, brouillon), { ...brouillon, ...champsCorriges(charge.updates) })
    }
    case CORRECTION:
      return charge.avant ? corriger(soldes, charge.avant, charge.updates) : null
    case ANNULATION: {
      const { avant, cible } = charge
      if (!avant) return null
      if (cible === CIBLE_NON_TERMINEE) return reverseInitialTransactionImpact(soldes, { ...avant, statut: PENDING })
      if (cible === CIBLE_RETOUR) return adjustBalanceValue(soldes, avant.reseau, avant.balanceType, avant.montant)
      return reverseHistoryTransactionImpact(soldes, avant)
    }
    case REMB_SIEGE:
      return effetRembSiegeSurLesSoldes(soldes, charge.reseau, charge.commande, charge.avant ?? null)
    case TRANSFERT_ARGENT:
      return effetTransfertSurLesSoldes(soldes, charge.reseau, charge.commande, charge.avant ?? null)
    case BANQUE:
      return effetBanqueSurLesSoldes(soldes, charge.reseau, charge.commande, charge.avant ?? null)
    default:
      return null
  }
}

/**
 * Les soldes du serveur, plus l'effet des opérations en attente.
 *
 * @param {object} soldes ceux du serveur
 * @param {object[]} operations la file
 * @param {Map<string, object>} brouillons les non terminées connues, par identifiant :
 *   un règlement prend son sens (dépôt ou retrait) de la ligne qu'il règle,
 *   quand sa charge ne le porte pas déjà (`type`, posé à la mise en file)
 * @returns {{ soldes: object, appliquees: number }}
 */
export function soldesProvisoires(soldes, operations = [], brouillons = new Map()) {
  let resultat = soldes
  let appliquees = 0
  for (const op of operations) {
    if (op.etat !== EN_ATTENTE) continue
    try {
      const suivant = effetSurLesSoldes(resultat, op, brouillons)
      if (suivant === null) continue
      resultat = suivant
      appliquees += 1
    } catch {
      // Refusée par le calcul local, elle le sera par le serveur : elle
      // n'entre pas dans le provisoire.
    }
  }
  return { soldes: resultat, appliquees }
}

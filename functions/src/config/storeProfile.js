/**
 * storeProfile.js — axes BOUTIQUE du profil client, côté Cloud Functions.
 * ─────────────────────────────────────────────────────────────────────────────
 * ⚠ FICHIER GÉNÉRÉ par scripts/generate-functions-config.mjs depuis le profil client
 * (config/clients/<id>.js). NE PAS ÉDITER À LA MAIN.
 *
 * Alimente les collaborations inter-boutiques et les dettes internes :
 *   • STORE_NETWORKS           — réseaux opérés par les boutiques. Le réseau d'une
 *     collaboration est RÉSOLU ici, jamais accepté du client. Sert aussi à décider
 *     si un règlement déplace du stock (méthode mappée sur un réseau) ou non.
 *   • COLLABORATIONS_ENABLED   — false ⇒ tous les callables du module refusent.
 *   • DEBT_SETTLEMENT_METHODS  — méthodes déclarables pour rembourser une dette
 *     (méthodes du profil + « Banque »). Volontairement distinct des méthodes de
 *     règlement d'une transaction client.
 *
 *   • STORE_REPLENISHMENT_SENDERS — expéditeurs prédéfinis d'un ravitaillement.
 *     Liste OUVERTE : la boutique peut ajouter un nom, qui est alors mémorisé sur
 *     son document « stores/<storeId> ». Cette liste-ci n'est donc pas un
 *     garde-fou d'autorisation — un expéditeur est une étiquette, pas une
 *     permission —, seulement le vocabulaire commun qui évite que trois
 *     orthographes d'un même nom deviennent trois créanciers.
 *
 *   • STORE_TIME_ZONE          — fuseau de référence de la boutique. Horodate les
 *     lignes à la date que la boutique lit, et tranche l'appartenance d'une
 *     clôture à la journée en cours — jamais le fuseau de la machine qui
 *     exécute la fonction, qui n'est celui de personne.
 *
 *   • SIEGE_REPAYMENT_ENABLED  — false ⇒ les quatre commandes du remboursement au
 *     siège (addSiegeRepayment, sendToSiege, updateSiegeRepayment,
 *     trashSiegeRepayment) refusent.
 *
 *   • MONEY_TRANSFER_ENABLED   — false ⇒ les commandes des transferts d'argent
 *     (updateStoreSettings, addMoneyTransfer, settleMoneyTransfer,
 *     updateMoneyTransfer, trashMoneyTransfer) refusent.
 *
 *   • BANK_OPERATIONS_ENABLED  — false ⇒ les quatre commandes de la banque
 *     (addBankOperation, settleBankOperation, updateBankOperation,
 *     trashBankOperation) refusent.
 *
 * ⚠ Ces méthodes ne sont validées qu'à la DÉCLARATION d'une tranche, jamais à sa
 * confirmation : une tranche portant un ancien code doit rester confirmable.
 */
export const STORE_NETWORKS = ['Orange']

export const STORE_TRANSACTION_TYPES = ['Dépôt', 'Retrait']

export const STORE_PAYMENT_METHODS = ['Orange Money', 'Cash']

export const CASHIER_CAN_EDIT_BALANCES = false

export const COLLABORATIONS_ENABLED = true

export const DEBT_SETTLEMENT_METHODS = ['Orange Money', 'Cash', 'Banque']

export const STORE_REPLENISHMENT_SENDERS = ['Patron', 'Mme Sawadogo', 'Mohamed', 'DG', 'Maï', 'Yasmine']

export const STORE_TIME_ZONE = 'Africa/Ouagadougou'

export const SIEGE_REPAYMENT_ENABLED = true

export const MONEY_TRANSFER_ENABLED = true

export const BANK_OPERATIONS_ENABLED = true

/**
 * Codes d'erreur métier et leur correspondance HttpsError.
 * Les handlers lancent DealerRequestError ; index.js les convertit en HttpsError.
 */

export const HTTP_CODES = {
  UNAUTHENTICATED:          'unauthenticated',
  PROFILE_NOT_FOUND:        'permission-denied',
  PROFILE_INACTIVE:         'permission-denied',
  ROLE_FORBIDDEN:           'permission-denied',
  STORE_ID_REQUIRED:        'permission-denied',
  INVALID_REQUEST_ID:       'invalid-argument',
  REQUEST_NOT_FOUND:        'not-found',
  REQUEST_NOT_PENDING:      'failed-precondition',
  REQUEST_STORE_MISMATCH:   'permission-denied',
  INVALID_REQUEST_DATA:     'failed-precondition',
  INVALID_REJECTION_REASON: 'invalid-argument',
  BALANCE_NOT_FOUND:        'failed-precondition',
  INVALID_BALANCE_DATA:     'internal',
  BALANCE_OVERFLOW:         'failed-precondition',
  TRANSACTION_FAILED:       'internal',
  STORE_TRANSACTION_INVALID: 'invalid-argument',
  STORE_TRANSACTION_NOT_FOUND: 'not-found',
  SETTLED_DRAFT_IMMUTABLE: 'failed-precondition',
  BALANCE_EDIT_FORBIDDEN: 'permission-denied',
  // Clôtures Dealer
  STORE_NOT_FOUND:              'not-found',
  STORE_INACTIVE:               'failed-precondition',
  INVALID_CLOSURE_DATA:         'invalid-argument',
  INVALID_CLOSURE_ID:           'invalid-argument',
  REASON_REQUIRED:              'invalid-argument',
  CLOSURE_ALREADY_EXISTS:       'failed-precondition',
  CLOSURE_NOT_FOUND:            'not-found',
  CLOSURE_STORE_MISMATCH:       'permission-denied',
  CLOSURE_NOT_PENDING:          'failed-precondition',
  // Règlements (settlements)
  SETTLEMENT_DRAFT_NOT_FOUND:   'not-found',
  SETTLEMENT_ALREADY_SETTLED:   'failed-precondition',
  SETTLEMENT_EXCEEDS_REMAINING: 'failed-precondition',
  REFUND_EXCEEDS_PAID:          'failed-precondition',
  INVALID_SETTLEMENT_AMOUNT:    'invalid-argument',
  INVALID_PAYMENT_METHOD:       'invalid-argument',
  SETTLEMENT_STORE_MISMATCH:    'permission-denied',
  SETTLEMENT_DATA_INVALID:      'invalid-argument',
  // Même clé d'idempotence, payload différent (montant ou méthode)
  IDEMPOTENCY_CONFLICT:         'failed-precondition',
  // Transferts boutique → dealer (retours de stock / liquidité)
  INVALID_TRANSFER_TYPE:        'invalid-argument',
  INVALID_TRANSFER_AMOUNT:      'invalid-argument',
  INVALID_TRANSFER_ID:          'invalid-argument',
  INVALID_TRANSFER_DATA:        'failed-precondition',
  TRANSFER_NOT_FOUND:           'not-found',
  TRANSFER_NOT_PENDING:         'failed-precondition',
  TRANSFER_DEALER_MISMATCH:     'permission-denied',
  INSUFFICIENT_STORE_BALANCE:   'failed-precondition',
  // Demande d'agent déjà fermée : annulée par l'agent, rejetée ou acceptée.
  DEMANDE_CLOSE:                'failed-precondition',
  DEALER_NOT_FOUND:             'failed-precondition',
  MULTIPLE_DEALERS_ACTIVE:      'failed-precondition',
  // Approvisionnement de l'inventaire dealer
  INVALID_INVENTORY_RESOURCE:   'invalid-argument',
  INSUFFICIENT_DEALER_BALANCE:  'failed-precondition',
  // Dépôt partenaire (sous-dealer hors boîte)
  INVALID_PARTNER:              'invalid-argument',
  // Collaborations inter-boutiques
  // Le module entier est opt-in par profil : un client qui ne l'a pas souscrit
  // est refusé jusqu'au serveur, pas seulement masqué dans l'UI.
  COLLABORATIONS_DISABLED:       'failed-precondition',
  INVALID_COLLABORATION_ID:      'invalid-argument',
  INVALID_OPERATION_TYPE:        'invalid-argument',
  INVALID_COLLABORATION_AMOUNT:  'invalid-argument',
  INVALID_COLLABORATION_NETWORK: 'invalid-argument',
  INVALID_STORE_ID:              'invalid-argument',
  INVALID_CLIENT_ID:             'invalid-argument',
  // Historique d'un agent, toutes boutiques
  INVALID_HISTORY_CURSOR:        'invalid-argument',
  INVALID_CREDITS_REQUEST:       'invalid-argument',
  HISTORY_ROLE_FORBIDDEN:        'permission-denied',
  SAME_STORE_COLLABORATION:      'invalid-argument',
  CLIENT_NOT_FOUND:              'not-found',
  SUPPLIER_STORE_NOT_FOUND:      'not-found',
  // Mono-réseau : toute boutique active opère le réseau, donc l'éligibilité d'une
  // fournisseuse se réduit à « elle existe et elle est active ». C'est l'analogue
  // du SUPPLIER_NOT_PROVIDER d'un profil multi-réseaux.
  SUPPLIER_STORE_INACTIVE:       'failed-precondition',
  INSUFFICIENT_SUPPLIER_BALANCE: 'failed-precondition',
  COLLABORATION_NOT_FOUND:       'not-found',
  COLLABORATION_NOT_PENDING:     'failed-precondition',
  COLLABORATION_STORE_MISMATCH:  'permission-denied',
  // Dettes internes et règlements par tranche
  INVALID_DEBT_ID:                 'invalid-argument',
  INVALID_SETTLEMENT_ID:           'invalid-argument',
  INVALID_SETTLEMENT_METHOD:       'invalid-argument',
  INVALID_IDEMPOTENCY_KEY:         'invalid-argument',
  INVALID_DEBT_DATA:               'failed-precondition',
  DEBT_NOT_FOUND:                  'not-found',
  DEBT_ALREADY_SETTLED:            'failed-precondition',
  DEBT_STORE_MISMATCH:             'permission-denied',
  SETTLEMENT_NOT_FOUND:            'not-found',
  SETTLEMENT_NOT_DECLARED:         'failed-precondition',
  SETTLEMENT_INSUFFICIENT_BALANCE: 'failed-precondition',
  // Compensation d'une dette contre la dette opposée
  INVALID_OPPOSITE_DEBT:           'invalid-argument',
  NOT_OPPOSITE_PAIR:               'failed-precondition',
  COMPENSATION_EXCEEDS_REMAINING:  'failed-precondition',
  // Création d'une boutique par le patron
  INVALID_STORE_NAME:              'invalid-argument',
  INVALID_EMAIL:                   'invalid-argument',
  INVALID_PASSWORD:                'invalid-argument',
  EMAIL_ALREADY_USED:              'already-exists',
  STORE_NAME_TAKEN:                'already-exists',
  // Liaison à l'app agent Oxygen
  OXYGEN_DISABLED:                 'failed-precondition',
  AGENT_SANS_IDENTIFIANT:          'failed-precondition',
  // Les SIM d'une fiche (commandeSim)
  INVALID_COMMANDE:                'invalid-argument',
  GESTE_INCONNU:                   'invalid-argument',
  SIM_INCONNUE:                    'failed-precondition',
  SIM_DEJA_PRISE:                  'failed-precondition',
  TROP_DE_SIM:                     'failed-precondition',
  SIM_SANS_IDENTIFIANT:            'invalid-argument',
  SIM_INVALIDE:                    'invalid-argument',
  RETRAIT_INTERDIT:                'permission-denied',
  // La position de la boutique mesurée par un téléphone (positionParTelephone)
  JETON_INVALIDE:                  'failed-precondition',
  POSITION_INVALIDE:               'invalid-argument',
  TROP_DE_DEPOTS:                  'resource-exhausted',
}

export class DealerRequestError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DealerRequestError'
    this.code = code
    this.httpCode = HTTP_CODES[code] ?? 'internal'
  }
}

/**
 * Une panne PASSAGÈRE de Firestore : son code gRPC (CANCELLED 1, UNKNOWN 2,
 * DEADLINE_EXCEEDED 4, RESOURCE_EXHAUSTED 8, ABORTED 10, INTERNAL 13,
 * UNAVAILABLE 14, UNAUTHENTICATED 16), ceux que le SDK retente lui-même dans
 * une transaction (relecture du lot E1, M3). Elle se
 * retente telle quelle : `wrapCallable` la rend en `internal`, sans code, et la
 * file d'envoi la renvoie sous la même clé. Toute autre erreur imprévue (un
 * type de ligne inconnu, un bug) ne se retente pas : la file est ordonnée, et
 * elle bloquerait tout derrière elle (audit du 14 décembre, BUG-12).
 */
const CODES_PASSAGERS = new Set([1, 2, 4, 8, 10, 13, 14, 16])
// Une transaction fermée sous contention (l'émulateur) ou expirée (la
// production) porte un code qui n'est pas de ceux du SDK : son message la
// reconnaît. Rejouée, la commande, idempotente, ne s'applique qu'une fois
// (relecture du lot E4 ; TC-351 IDEM-08).
const TRANSACTION_PERIMEE = /transaction is invalid or closed|transaction has expired|transaction .*no longer valid/i
export function estPannePassagere(erreur) {
  return CODES_PASSAGERS.has(erreur?.code) || TRANSACTION_PERIMEE.test(String(erreur?.message ?? ''))
}

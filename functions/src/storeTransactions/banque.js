/**
 * banque.js — l'arithmétique des opérations de la boutique avec la banque,
 * côté serveur.
 *
 * La boutique va à la banque : elle y verse des espèces pour recevoir du stock,
 * ou elle y envoie du stock pour recevoir des espèces
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md).
 *
 *   Dépôt   : les espèces partent (− liquidité), le stock arrive (+ stock).
 *   Retrait : le stock part (− stock), les espèces arrivent (+ liquidité).
 *
 * LE SENS INVERSE DES AGENTS, EN UN OU DEUX TEMPS
 * ───────────────────────────────────────────────
 * Laissée en non terminée, la réserve qui part bouge à la saisie, celle qui
 * arrive à chaque « Encaisser ». « Valider » fait les deux d'un coup. Chaque
 * jambe est un `applyReplenishmentImpact` (+) ou un
 * `applyReplenishmentReturnImpact` (−), déjà éprouvés ; le moteur des dépôts et
 * retraits d'agent n'est pas touché.
 *
 * ⚠ LE + D'ABORD. `adjustBalanceValue` refuse tout delta négatif qui passerait
 *   sous zéro : seul le net doit pouvoir refuser (voir rembSiege.js).
 *
 * PUR : aucune lecture ni écriture Firestore.
 */

import { applyReplenishmentImpact, applyReplenishmentReturnImpact } from '../settlements/financialUtils.js'
import { STORE_TIME_ZONE } from '../config/storeProfile.js'

export const TYPE_BANQUE = 'Banque'
export const OPERATIONS_BANQUE = Object.freeze(['depot', 'retrait'])

/** Le refus des gestes génériques (Modifier, Annuler, Encaisser…) sur cette ligne. */
export const MESSAGE_GESTE_BANQUE = 'Une ligne de banque se traite par ses propres boutons.'
/** Le refus des quatre commandes de la banque sur une autre ligne. */
export const PAS_UNE_BANQUE = 'Cette ligne n’est pas une opération en banque.'

export const estBanque = (doc) => doc?.type === TYPE_BANQUE

// « en-CA » écrit AAAA-MM-JJ, dans le fuseau de la boutique : la même clé que
// `cleJour` de `clients/statsClient.js`. Pas d'import de là-bas :
// `historiqueClient.js`, qu'il importe, importe déjà ce fichier. TC-550-08
// compare les deux.
const FORMAT_JOUR = new Intl.DateTimeFormat('en-CA', {
  timeZone: STORE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
})

/**
 * La marque d'un passage à la banque, posée à la saisie, comptée par le tableau
 * réseau du patron (spec 2026-12-19-tableau-reseau) : le jour et le mois de la
 * caisse, et `depot` en 1 / 0 pour que `sum` donne les dépôts sans une requête
 * de plus. Retirée à l'annulation.
 */
export function marquePassage(operation, instant) {
  const jour = FORMAT_JOUR.format(instant)
  return { jour, mois: jour.slice(0, 7), depot: operation === 'depot' ? 1 : 0 }
}

const entre = (balances, network, reserve, montant) => applyReplenishmentImpact(balances, network, reserve, montant)
const sort = (balances, network, reserve, montant) => applyReplenishmentReturnImpact(balances, network, reserve, montant)

/** La réserve qui part : l'espèce pour un dépôt, le stock pour un retrait. */
const quiPart = (operation) => (operation === 'retrait' ? 'stock' : 'liquidite')
/** La réserve qui arrive : l'autre. */
const quiArrive = (operation) => (operation === 'retrait' ? 'liquidite' : 'stock')

/** La saisie laissée en non terminée : seule la réserve qui part bouge. */
export function impactSaisieBanque(balances, network, { operation, montant }) {
  return sort(balances, network, quiPart(operation), montant)
}

/** Une tranche encaissée : la réserve qui arrive monte. */
export function impactEncaissementBanque(balances, network, { operation }, montant) {
  return entre(balances, network, quiArrive(operation), montant)
}

/** « Valider » d'un coup : les deux jambes, le + d'abord. */
export function impactValidationBanque(balances, network, { operation, montant }) {
  return sort(entre(balances, network, quiArrive(operation), montant), network, quiPart(operation), montant)
}

/**
 * Avant toute tranche : l'ancienne saisie revient, la nouvelle part. La nature
 * ne change pas (le serveur la refuse dans les modifications).
 */
export function impactModificationBanque(balances, network, avant, apres) {
  return sort(entre(balances, network, quiPart(avant.operation), avant.montant), network, quiPart(apres.operation), apres.montant)
}

/**
 * « Cette opération n'a pas eu lieu » : toutes les jambes sont défaites, le +
 * d'abord. Un montant encaissé nul n'est pas un mouvement.
 */
export function impactAnnulationBanque(balances, network, { operation, montant, montantTraite }) {
  const traite = Number(montantTraite) || 0
  const rendu = entre(balances, network, quiPart(operation), montant)
  return traite > 0 ? sort(rendu, network, quiArrive(operation), traite) : rendu
}

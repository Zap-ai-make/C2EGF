import { activeProfile } from '../config/activeClientProfile.js'
import { adjustBalanceValue } from './financialImpact.js'
import { parseFcfaAmount } from './fcfaAmount.js'
import { formatCurrency } from './formatCurrency.js'

/**
 * Les opérations de la boutique avec la banque, côté navigateur.
 *
 * La boutique y verse des espèces pour du stock (dépôt), ou y envoie du stock
 * pour des espèces (retrait) : le sens inverse des agents
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md).
 *
 * Ces fonctions sont PURES. Elles disent ce que l'onglet permet et préparent ce
 * qui part au serveur ; le serveur reste le garant
 * (functions/src/storeTransactions/banque.js, dont les soldes provisoires
 * ci-dessous recopient l'arithmétique — `functions/` ne peut rien importer
 * d'ici, ni l'inverse).
 */

export const TYPE_BANQUE = 'Banque'
export const OPERATIONS_BANQUE = Object.freeze(['depot', 'retrait'])

/** Le drapeau du profil : l'onglet n'est proposé que s'il est allumé. */
export const BANQUE_ACTIVE = activeProfile.bankOperations?.enabled === true

export const estBanque = (ligne) => ligne?.type === TYPE_BANQUE

/** « Dépôt » ou « Retrait » : le type interne (« Banque ») va dans la colonne du client. */
export const libelleBanque = (ligne) => (ligne?.operation === 'retrait' ? 'Retrait' : 'Dépôt')

/** La réserve qui part : l'espèce pour un dépôt, le stock pour un retrait. */
const quiPart = (operation) => (operation === 'retrait' ? 'stock' : 'liquidite')
/** La réserve qui arrive : l'autre. */
const quiArrive = (operation) => (operation === 'retrait' ? 'liquidite' : 'stock')

/** Les deux refus qui font rougir le montant, comme le stock manquant dans l'onglet Agent. */
export const STOCK_INSUFFISANT = 'Stock insuffisant.'
export const ESPECE_INSUFFISANTE = 'Espèce insuffisante.'

/**
 * Ce que l'onglet permet, et la première raison de son refus — dite dans le
 * bandeau de l'onglet, comme pour un agent.
 *
 * @param {object} p
 * @param {number} p.stock      le stock du réseau
 * @param {number} p.liquidite  l'espèce du réseau
 * @returns {{ ok: boolean, raison: string }}
 */
export function evaluerBanque({ operation, montant, stock, liquidite }) {
  const refus = (raison) => ({ ok: false, raison })
  const vide = typeof montant !== 'string' ? montant == null : montant.trim() === ''
  if (!OPERATIONS_BANQUE.includes(operation) || vide) return refus('Veuillez remplir tous les champs requis')
  const valeur = parseFcfaAmount(montant)
  if (valeur === null) return refus('Montant invalide (entier supérieur à 0).')
  const disponible = Number(operation === 'retrait' ? stock : liquidite) || 0
  if (valeur > disponible) return refus(operation === 'retrait' ? STOCK_INSUFFISANT : ESPECE_INSUFFISANTE)
  return { ok: true, raison: '' }
}

/**
 * L'opération prête à partir : la charge exacte de `addBankOperation`. Jamais
 * de `client`, `clientId` ni `code` : ils désignent un agent.
 *
 * @returns {{ok: true, transaction: object, details: object} | {ok: false, raison: string}}
 */
export function preparerBanque(champs) {
  const evaluation = evaluerBanque(champs)
  if (!evaluation.ok) return evaluation
  const valeur = parseFcfaAmount(champs.montant)
  return {
    ok: true,
    transaction: { operation: champs.operation, montant: valeur },
    details: { clientName: 'Banque', type: libelleBanque(champs), amount: valeur.toLocaleString('fr-FR') },
  }
}

const resteDe = (ligne) => {
  const reste = Number(ligne?.resteATraiter)
  if (ligne?.resteATraiter != null && Number.isFinite(reste)) return Math.max(0, reste)
  return Math.max(0, (Number(ligne?.montant) || 0) - (Number(ligne?.montantTraite) || 0))
}

/** Le montant proposé pour « Encaisser », en texte pour le champ : tout le reste. */
export function montantEncaissementPropose(ligne) {
  const reste = resteDe(ligne)
  return reste > 0 ? String(reste) : ''
}

/**
 * Une tranche encaissée, ou le plafond qui bloque. Seul le reste plafonne :
 * l'encaissement fait monter une réserve, il ne vide rien.
 *
 * @returns {{ok: true, valeur: number} | {ok: false, motif: 'montant'|'reste', raison: string}}
 */
export function verifierEncaissementBanque({ ligne, montant }) {
  const valeur = parseFcfaAmount(montant)
  if (valeur === null) return { ok: false, motif: 'montant', raison: 'Montant invalide (entier supérieur à 0).' }
  const reste = resteDe(ligne)
  if (valeur > reste) return { ok: false, motif: 'reste', raison: `Supérieur au reste (${formatCurrency(reste)}).` }
  return { ok: true, valeur }
}

const fcfa = (montant) => `${(Number(montant) || 0).toLocaleString('fr-FR')} FCFA`

/** Ce qu'une annulation fera à la caisse, dit avant de confirmer. */
export function consequenceAnnulationBanque(ligne) {
  const traite = Number(ligne?.montantTraite) || 0
  if (ligne?.operation === 'retrait') {
    const suite = traite > 0 ? ` ; les ${fcfa(traite)} déjà encaissés sortiront de l’espèce` : ''
    return `Les ${fcfa(ligne?.montant)} envoyés reviendront au stock${suite}.`
  }
  const suite = traite > 0 ? ` ; les ${fcfa(traite)} déjà encaissés sortiront du stock` : ''
  return `Les ${fcfa(ligne?.montant)} versés reviendront à l’espèce${suite}.`
}

/** Ce qu'une ligne a laissé dans les soldes : de quoi l'encaisser ou la défaire, sans réseau. */
export const resumeBanque = (ligne) => ({
  operation: ligne?.operation,
  montant: ligne?.montant,
  montantTraite: Number(ligne?.montantTraite) || 0,
})

const entre = (soldes, reseau, reserve, montant) => adjustBalanceValue(soldes, reseau, reserve, montant)
const sort = (soldes, reseau, reserve, montant) => adjustBalanceValue(soldes, reseau, reserve, -montant)

/**
 * Ce qu'une commande en attente fait aux soldes, pour les soldes provisoires.
 * Mêmes jambes, dans le même ordre que le serveur : le + d'abord.
 *
 * @param {object} commande  l'une des quatre commandes du serveur
 * @param {{ operation, montant, montantTraite } | null} avant
 *   la ligne visée (`resumeBanque`), pour un encaissement, une modification ou une annulation
 * @returns {object|null} les soldes, ou `null` si la charge ne permet pas de le dire
 */
export function effetBanqueSurLesSoldes(soldes, reseau, commande, avant) {
  switch (commande?.action) {
    case 'addBankOperation': {
      const { operation, montant } = commande.transaction ?? {}
      if (commande.statut === 'Validée') return sort(entre(soldes, reseau, quiArrive(operation), montant), reseau, quiPart(operation), montant)
      return sort(soldes, reseau, quiPart(operation), montant)
    }
    case 'settleBankOperation':
      return avant ? entre(soldes, reseau, quiArrive(avant.operation), commande.amount) : null
    case 'updateBankOperation': {
      if (!avant) return null
      const montant = commande.updates?.montant ?? avant.montant
      return sort(entre(soldes, reseau, quiPart(avant.operation), avant.montant), reseau, quiPart(avant.operation), montant)
    }
    case 'trashBankOperation': {
      if (!avant) return null
      const traite = Number(avant.montantTraite) || 0
      const rendu = entre(soldes, reseau, quiPart(avant.operation), avant.montant)
      return traite > 0 ? sort(rendu, reseau, quiArrive(avant.operation), traite) : rendu
    }
    default:
      return null
  }
}

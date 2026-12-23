/**
 * demande.js — la demande d'opération lancée par l'agent, sans Firestore.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\demande-operation.md, version 4, §8 ;
 * précisé par docs/superpowers/specs/2026-11-17-demandes-agent-design.md.
 *
 * PUR : aucune I/O. Le point d'entrée Oxygen (qui crée, annule et lit les
 * demandes) et `storeTransactionCommand` (où la caissière y répond) lisent la
 * même demande : ses états, sa forme rendue et la fiche de l'agent ne vivent
 * qu'ici, pour que les deux côtés ne divergent pas.
 */

import { champsAgentFiche, enMs } from './liaison.js'
import { estMultiSim } from '../clients/simsFiche.js'
import { codeDeSim } from './simsOxygen.js'
import { STORE_NETWORKS, STORE_PAYMENT_METHODS } from '../config/storeProfile.js'
import { mapPaymentMethodToNetwork } from '../settlements/financialUtils.js'

/** Une collection par boutique : `clients/{boutiqueId}/demandesAgent/{cle}`. */
export const COLLECTION_DEMANDES = 'demandesAgent'

/**
 * Des valeurs machine, distinctes des statuts d'opération : « Annulée » est
 * déjà le statut d'une opération que la caissière a annulée.
 */
export const ETATS_DEMANDE = Object.freeze({
  EN_ATTENTE: 'en_attente',
  VALIDEE: 'validee',
  REJETEE: 'rejetee',
  ANNULEE_AGENT: 'annulee_agent',
})

/**
 * Ce que l'agent demande (contrat v10 §11.2). Une demande d'avant ce champ est
 * une opération : `nature` absent se lit `'operation'`.
 */
export const NATURES_DEMANDE = Object.freeze({
  OPERATION: 'operation',
  REMBOURSEMENT: 'remboursement',
  REMB_SIEGE: 'remb_siege',
})

/**
 * Les modes d'un remboursement : les méthodes de règlement du profil, celles
 * que l'acceptation passe à « Encaisser ». Une liste à part finirait par
 * accepter des demandes que l'acceptation refuserait.
 */
export const MODES_REMBOURSEMENT = Object.freeze([...STORE_PAYMENT_METHODS])

/** La réserve où entre un remboursement siège : les espèces en liquidité, le reste en stock. */
export const reserveDuMode = (mode) => (mapPaymentMethodToNetwork(mode) === 'Liquidite' ? 'liquidite' : 'stock')

/**
 * Et l'inverse, pour rendre à l'agent le mode d'un « Remb. siège » (§11.4) :
 * le stock est celui du premier réseau, où la ligne est rangée.
 */
export const modeDeReserve = (balanceType) => {
  const cible = { stock: STORE_NETWORKS[0], liquidite: 'Liquidite' }[balanceType]
  return cible ? (STORE_PAYMENT_METHODS.find((mode) => mapPaymentMethodToNetwork(mode) === cible) ?? null) : null
}

/**
 * Ce que l'agent peut encore rembourser sur une ligne : le reste, moins
 * l'autre demande en attente (§11.1, règle 4). Deux demandes en attente, une
 * par mode, ne dépassent donc jamais le reste à elles deux.
 *
 * @param {{reste: number, autres: number[]}} p  `autres` : les montants des autres demandes en attente
 */
export function plafondRemboursement({ reste, autres = [] }) {
  const engage = autres.reduce((somme, montant) => somme + (Number(montant) || 0), 0)
  return Math.max(0, reste - engage)
}

/** Le sens que l'app envoie, et le type d'opération qu'il devient au CRM. */
export const TYPE_DU_SENS = Object.freeze({ depot: 'Dépôt', retrait: 'Retrait' })

/** Une demande fermée reste lisible par l'agent sept jours (contrat §4.1). */
export const RETENUE_DEMANDES_MS = 7 * 24 * 60 * 60 * 1000

/**
 * ⚠ UNE BORNE DE LECTURE, PAS UNE LIMITE MÉTIER. Un agent peut avoir autant de
 *   demandes en attente qu'il veut (décidé le 2026-11-17) ; ce plafond ne fait
 *   que garder chaque requête dans le quota.
 */
export const LIMITE_DEMANDES = 200

/**
 * Le code de la fiche sur ce réseau : c'est lui que porte le champ `code`
 * d'une opération saisie au formulaire (`preparerTransaction`).
 *
 * ⚠ LE COMPTE ORANGE SE DÉRIVE QUAND IL MANQUE. L'app l'écrit à chaque
 *   enregistrement d'une fiche : le code agent, à défaut le numéro agent
 *   (`normaliserChampsAgent`, src/services/firestore.js). Une fiche écrite hors
 *   de l'app — un script, un import — peut ne pas le porter ; l'agent n'en a
 *   pas moins un compte Orange, et sa demande ne doit pas être refusée.
 */
export function codeReseauDeFiche(fiche, reseau) {
  const cle = String(reseau).toLowerCase()
  const propre = String(fiche?.[cle] ?? '').trim()
  if (propre || cle !== 'orange') return propre
  const { codeAgent, numeroAgent } = champsAgentFiche(fiche)
  return codeAgent || numeroAgent
}

/**
 * Le code d'une SIM sur un réseau (contrat v11 §12.2) : le sien sur Orange —
 * ce que porte `orange` —, celui de la fiche ailleurs.
 */
export const codeReseauDeSim = (fiche, sim, reseau) =>
  (String(reseau).toLowerCase() === 'orange' ? codeDeSim(sim) : codeReseauDeFiche(fiche, reseau))

const CHAMPS_CLIENT = Object.freeze(['nom', 'prenom', 'orange', 'codeAgent', 'numeroAgent'])

/**
 * Le client d'une opération née d'une demande, tiré de la fiche. Liste
 * blanche : la fiche porte aussi des champs que l'opération n'a pas à
 * recopier (téléphone, notes).
 *
 * Avec la SIM de la demande (v11), ses identifiants remplacent ceux du haut
 * de la fiche, qui sont ceux de la principale ; sur une fiche à plusieurs
 * SIM, `simId` dit laquelle, comme une ligne saisie à la caisse.
 */
export function clientDeFiche(clientId, fiche, sim = null) {
  const client = { id: clientId }
  for (const champ of CHAMPS_CLIENT) {
    if (fiche && Object.hasOwn(fiche, champ)) client[champ] = fiche[champ]
  }
  if (sim) {
    Object.assign(client, { codeAgent: sim.codeAgent, numeroAgent: sim.numeroAgent, orange: codeDeSim(sim) })
    if (estMultiSim(fiche)) client.simId = sim.id
  }
  // Le compte Orange, dérivé s'il manque : le formulaire le relit quand la
  // caissière modifie l'opération, et refuserait un client sans lui.
  if (!client.orange) {
    const orange = codeReseauDeFiche(fiche, 'Orange')
    if (orange) client.orange = orange
  }
  return client
}

/**
 * Qui a fait une demande (contrat v11 §12.2), tel qu'il sort du CRM : les
 * quatre champs, rien d'autre ; `null` sans lui. Affichage seulement : il
 * n'autorise rien.
 */
export function demandeurRendu(demandeur) {
  if (!demandeur || typeof demandeur !== 'object' || Array.isArray(demandeur)) return null
  const { compte, personne, nom, titre } = demandeur
  const verification = badgeRendu(demandeur.verification)
  return { compte, personne, nom, titre, ...(verification ? { verification } : {}) }
}

const STATUTS_BADGE = Object.freeze(['verifie', 'nonVerifie'])
const BASES_BADGE = Object.freeze(['pieceSeule', 'pieceEtFiche'])

/**
 * Le badge de qui demande (v14 §15.2), figé à l'arrivée de la demande : le
 * statut et sa base, rien d'autre ; `null` s'il est absent ou mal formé.
 */
function badgeRendu(verification) {
  if (!verification || typeof verification !== 'object') return null
  const { statut, base } = verification
  return STATUTS_BADGE.includes(statut) && BASES_BADGE.includes(base) ? { statut, base } : null
}

/**
 * Le point de vente et qui demande, tels qu'une demande, puis l'opération qui
 * en naît, les portent (v11 §12.2) ; rien pour une demande ou une ligne qui
 * n'en a pas. Jamais dans un journal.
 */
export function traceDeLaDemande(donnees) {
  const demandeur = demandeurRendu(donnees?.demandeur)
  return {
    ...(typeof donnees?.pointDeVente === 'string' && donnees.pointDeVente ? { pointDeVente: donnees.pointDeVente } : {}),
    ...(demandeur ? { demandeur } : {}),
  }
}

/**
 * La ligne telle qu'un journal la garde : sans le point de vente ni qui a
 * demandé, ni sur elle ni sur ses tranches (v11 §12.2 : les journaux du
 * distributeur ne gardent ni le nom ni le titre).
 */
export function sansTraceDeLaDemande(ligne) {
  if (!ligne || typeof ligne !== 'object') return ligne
  const { pointDeVente: _pointDeVente, demandeur: _demandeur, ...reste } = ligne
  if (!Array.isArray(reste.reglements)) return reste
  return {
    ...reste,
    reglements: reste.reglements.map((tranche) => {
      if (!tranche || typeof tranche !== 'object') return tranche
      const { demandeur: _qui, ...sans } = tranche
      return sans
    }),
  }
}

/**
 * La demande telle qu'Oxygen la reçoit, partout. Ni compte, ni liaison, ni
 * fiche : l'app n'a besoin que de ce qu'elle montre.
 */
export function demandeRendue(id, donnees) {
  return {
    id,
    boutiqueId: donnees.boutiqueId,
    boutiqueNom: donnees.boutiqueNom,
    sens: donnees.sens,
    reseau: donnees.reseau,
    montant: donnees.montant,
    etat: donnees.etat,
    creeLe: enMs(donnees.creeLe) || null,
    reponduLe: enMs(donnees.reponduLe) || null,
    operationId: donnees.operationId ?? null,
    nature: donnees.nature ?? NATURES_DEMANDE.OPERATION,
    ...(donnees.cibleId ? { cibleId: donnees.cibleId } : {}),
    ...(donnees.mode ? { mode: donnees.mode } : {}),
    // Contrat v11 §12.2 : tels qu'ils sont arrivés, quand ils sont venus.
    ...(donnees.code ? { code: donnees.code } : {}),
    ...traceDeLaDemande(donnees),
  }
}

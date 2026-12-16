import { STATUTS_DEFAITS, TYPES_HORS_CA } from '../constants/chiffreAffaires.js'
import { businessTimeParts, storedBusinessDateKey } from './businessDate.js'
import { nomDeLigne } from './helpers.js'

/**
 * La journée d'une boutique : chiffre d'affaires, dépôts, retraits, agents
 * servis, plus grosse opération, activité heure par heure et classements.
 *
 * PUR. Les mêmes lignes donnent la même journée, chez la caissière (ce que
 * `useTransactions()` a déjà en mémoire) comme chez le gérant (une lecture de
 * la journée de la boutique). Spec : docs/superpowers/specs/
 * 2026-12-15-tableau-de-bord-design.md §6.
 *
 * ⚠ UNE OPÉRATION EST UNE SEULE FICHE, ET C'EST CE QU'ON COMPTE.
 *   Non terminée (`drafts`) ou validée (`history`) : le serveur passe de l'une
 *   à l'autre dans une seule transaction, en recopiant `montant` et
 *   `createdAt` (`storeTransactionCommand.js:430`, `:875-876`). Les tranches,
 *   encaissements et remboursements vivent dans la sous-collection
 *   `settlements` : ce ne sont jamais des lignes, on ne les voit pas ici.
 *
 * ⚠ MAIS LE TÉLÉPHONE PEUT VOIR LES DEUX UN INSTANT. Deux écoutes, deux
 *   listes : pendant la validation, le brouillon (id A) peut être encore là
 *   quand la ligne validée (id B, `:856-857`) arrive. Même `createdAt` à la
 *   milliseconde, même agent, même type, même montant : c'est la même
 *   opération, et la validée l'emporte. Deux opérations distinctes n'ont
 *   jamais le même horodatage serveur à la milliseconde.
 *
 * ⚠ LE MONTANT COMPTÉ EST `montant`, le montant complet de l'opération —
 *   jamais `paidAmount`, `settlementAmount` ni `remainingAmount`.
 */

const NB_CLASSEMENT = 5

const enMillisecondes = (brut) => {
  if (brut == null) return null
  if (typeof brut.toMillis === 'function') return brut.toMillis()
  const t = (brut instanceof Date ? brut : new Date(brut)).getTime()
  return Number.isFinite(t) ? t : null
}

const montantDe = (ligne) => {
  const n = Number(ligne.montant)
  return Number.isFinite(n) ? n : 0
}

/**
 * La journée d'exploitation de la saisie : `createdAt` d'abord (spec §6.1) —
 * c'est lui que lisent les requêtes du gérant et du réseau, et une écriture à
 * 23:59:59 peut porter `date` = J et `createdAt` = J+1. `date` n'est qu'un
 * repli, pour une ligne sans horodatage.
 */
function jourDe(ligne) {
  const ms = enMillisecondes(ligne.createdAt)
  try {
    if (ms != null) return storedBusinessDateKey(new Date(ms))
    if (typeof ligne.date === 'string' && ligne.date) return storedBusinessDateKey(ligne.date)
  } catch {
    return null
  }
  return null
}

/**
 * L'heure de la saisie : `createdAt` dans le fuseau de la boutique. En
 * production, `date` ne porte pas l'heure (« 15/12/2026 ») ; ses `HH:mm`
 * ne servent que de repli, pour une ligne sans horodatage qui en aurait.
 */
function heureDe(ligne) {
  const ms = enMillisecondes(ligne.createdAt)
  if (ms != null) {
    const { hour, minute } = businessTimeParts(new Date(ms))
    return { heure: hour, minute }
  }
  const lue = typeof ligne.date === 'string' ? /\s(\d{1,2}):(\d{2})/.exec(ligne.date) : null
  return lue ? { heure: Number(lue[1]), minute: Number(lue[2]) } : null
}

const empreinte = (ligne) => {
  const ms = enMillisecondes(ligne.createdAt)
  return ms == null ? null : `${ms}|${ligne.clientId}|${ligne.type}|${montantDe(ligne)}`
}

/** Unique par identifiant à l'intérieur d'une liste ; une ligne sans identifiant reste. */
const uniques = (lignes) => {
  const parId = new Map()
  const sansId = []
  for (const ligne of lignes ?? []) {
    if (!ligne) continue
    if (ligne.id == null) sansId.push(ligne)
    else parId.set(ligne.id, ligne)
  }
  return [...parId.values(), ...sansId]
}

function sansDoublon(nonTerminees, historique) {
  const validees = uniques(historique)
  const ids = new Set(validees.map((l) => l.id).filter((id) => id != null))
  const empreintes = new Set(validees.map(empreinte).filter(Boolean))
  const brouillons = uniques(nonTerminees)
    .filter((l) => !(l.id != null && ids.has(l.id)) && !empreintes.has(empreinte(l)))
  return [...brouillons, ...validees]
}

const compte = (ligne) => !STATUTS_DEFAITS.includes(ligne.statut) && !TYPES_HORS_CA.includes(ligne.type)

const minutesDuJour = (h) => (h ? h.heure * 60 + h.minute : Infinity)

/** Comparaison terme à terme : `a` passe-t-il devant `b` ? */
const passeDevant = (a, b) => {
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

// Égalité : l'autre mesure départage, puis le nom.
const classer = (rangs, mesure, autre) => [...rangs]
  .sort((a, b) => b[mesure] - a[mesure] || b[autre] - a[autre] || a.nom.localeCompare(b.nom, 'fr'))
  .slice(0, NB_CLASSEMENT)

/**
 * @param {{ nonTerminees: object[], historique: object[], jour: string, ignorer?: Set<string> }} entree
 *   `jour` au format 'YYYY-MM-DD' (journée d'exploitation). `ignorer` : les
 *   identifiants de lignes qui n'existent pas au serveur — une saisie que le
 *   serveur a REFUSÉE reste affichée avec sa raison (`envoisEnAttente.js`,
 *   `VISIBLES_REFUSEES`), mais ce n'est pas une opération.
 */
export function calculerJournee({ nonTerminees, historique, jour, ignorer = new Set() }) {
  const depots = { nombre: 0, montant: 0 }
  const retraits = { nombre: 0, montant: 0 }
  const autres = { nombre: 0, montant: 0 }
  const parHeure = Array.from({ length: 24 }, (_, heure) => ({
    heure, depots: 0, retraits: 0, montantDepots: 0, montantRetraits: 0,
  }))
  const agents = new Map()
  let ca = 0
  let plusGrosse = null
  let rangPlusGrosse = null

  for (const ligne of sansDoublon(nonTerminees, historique)) {
    if (ignorer.has(ligne.id) || !compte(ligne) || jourDe(ligne) !== jour) continue
    const montant = montantDe(ligne)
    const h = heureDe(ligne)
    const nom = nomDeLigne(ligne)
    ca += montant

    const sens = ligne.type === 'Dépôt' ? depots : ligne.type === 'Retrait' ? retraits : autres
    sens.nombre += 1
    sens.montant += montant

    if (h && h.heure >= 0 && h.heure < 24 && sens !== autres) {
      const creneau = parHeure[h.heure]
      if (sens === depots) { creneau.depots += 1; creneau.montantDepots += montant }
      else { creneau.retraits += 1; creneau.montantRetraits += montant }
    }

    // Le plus gros montant ; à montant égal, la plus ancienne.
    const rang = [montant, -minutesDuJour(h), -(enMillisecondes(ligne.createdAt) ?? Infinity)]
    if (!rangPlusGrosse || passeDevant(rang, rangPlusGrosse)) {
      rangPlusGrosse = rang
      plusGrosse = { type: ligne.type, montant, nom, heure: h?.heure ?? null, minute: h?.minute ?? null }
    }

    const cle = ligne.clientId ?? `nom:${nom}`
    if (!agents.has(cle)) {
      agents.set(cle, { clientId: ligne.clientId ?? null, nom, depots: { montant: 0, nombre: 0 }, retraits: { montant: 0, nombre: 0 } })
    }
    const agent = agents.get(cle)
    if (sens === depots) { agent.depots.montant += montant; agent.depots.nombre += 1 }
    if (sens === retraits) { agent.retraits.montant += montant; agent.retraits.nombre += 1 }
  }

  const rangsDe = (cote) => [...agents.values()]
    .filter((a) => a[cote].nombre > 0)
    .map((a) => ({ clientId: a.clientId, nom: a.nom, montant: a[cote].montant, nombre: a[cote].nombre }))

  return {
    ca,
    depots,
    retraits,
    autres,
    agentsServis: agents.size,
    plusGrosse,
    parHeure,
    classements: {
      depotsMontant: classer(rangsDe('depots'), 'montant', 'nombre'),
      depotsNombre: classer(rangsDe('depots'), 'nombre', 'montant'),
      retraitsMontant: classer(rangsDe('retraits'), 'montant', 'nombre'),
      retraitsNombre: classer(rangsDe('retraits'), 'nombre', 'montant'),
    },
  }
}

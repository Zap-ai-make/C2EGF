/**
 * statsClient.js — les statistiques d'un client, sans rien lire ni écrire
 * (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md).
 *
 * POURQUOI UNE FICHE PAR CLIENT, TENUE AU RÈGLEMENT
 * ─────────────────────────────────────────────────
 * Recalculer la moyenne, le plus court et le plus long à chaque ouverture
 * coûtait ~15 lectures par client ; le quota gratuit est de 50 000 lectures
 * par jour pour la flotte. Ici, chaque règlement complet ajoute sa durée à des
 * compartiments par jour (31) et par mois (13) : lire la fiche suffit ensuite
 * pour 7 jours, 30 jours et 12 mois.
 *
 * PUR — `fin` et `maintenant` sont des paramètres, jamais l'horloge lue ici.
 * Les fonctions rendent de nouveaux objets et ne modifient pas leur entrée.
 */

import { enMillisecondes, plierType } from './historiqueClient.js'
import { STORE_TIME_ZONE } from '../config/storeProfile.js'

export const COLLECTION_STATS = 'statsClients'
export const JOURS_GARDES = 31
export const MOIS_GARDES = 13

/** Les badges, du meilleur au pire — les mêmes tranches servent à la répartition. */
export const TRANCHES = Object.freeze(['tresBon', 'bon', 'moyen', 'mauvais', 'tresMauvais'])

/**
 * Les bornes HAUTES des quatre premières tranches, incluses : 30 min pile est
 * « Très bon » (décision de l'utilisateur, 2026-12-18 : 0-30 min, 30-60 min,
 * 1-2 h, 2-4 h, au-delà).
 */
export const BORNES_MS = Object.freeze([30 * 60_000, 60 * 60_000, 2 * 3_600_000, 4 * 3_600_000])

const JOUR_MS = 24 * 3_600_000
const TYPES = Object.freeze(['depot', 'retrait'])
const MODES = Object.freeze(['Cash', 'Orange Money'])

export function trancheDe(ms) {
  const i = BORNES_MS.findIndex((borne) => ms <= borne)
  return TRANCHES[i === -1 ? TRANCHES.length - 1 : i]
}

/** `null` reste `null` : aucun remboursement mesuré n'est pas un badge. */
export function badgeDe(moyenneMs) {
  return typeof moyenneMs === 'number' && Number.isFinite(moyenneMs) ? trancheDe(moyenneMs) : null
}

// « en-CA » écrit AAAA-MM-JJ. Le fuseau est celui de la boutique, jamais celui
// de la machine : un conteneur en UTC daterait de la veille les règlements
// d'après minuit ailleurs qu'à Ouagadougou.
const FORMAT_JOUR = new Intl.DateTimeFormat('en-CA', {
  timeZone: STORE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
})

export const cleJour = (date) => FORMAT_JOUR.format(date)
export const cleMois = (date) => cleJour(date).slice(0, 7)

/** Le mois `ecart` mois avant celui de `date`, en « AAAA-MM ». */
function moisAvant(date, ecart) {
  const [annee, mois] = cleMois(date).split('-').map(Number)
  const total = annee * 12 + (mois - 1) - ecart
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v)

/** Les montants par mode, d'un dépôt seulement. Les clés à zéro sont omises. */
function modesDe(ligne) {
  const modes = {}
  const ajouter = (mode, montant) => {
    if (!estNombre(montant) || montant <= 0) return
    const cle = MODES.includes(mode) ? mode : 'nonPrecise'
    modes[cle] = (modes[cle] ?? 0) + montant
  }

  const reglements = Array.isArray(ligne.reglements) ? ligne.reglements : []
  if (reglements.length > 0) {
    for (const r of reglements) ajouter(r?.mode, r?.montant)
  } else if (MODES.includes(ligne.paymentMethod)) {
    ajouter(ligne.paymentMethod, ligne.paidAmount ?? ligne.settlementAmount ?? ligne.montant)
  } else {
    ajouter(null, ligne.montant)
  }
  return modes
}

/** Un identifiant de fiche utilisable comme nom de document. */
const ficheLisible = (fiche) => typeof fiche === 'string' && fiche.length > 0 && !fiche.includes('/')

/**
 * La mesure d'une ligne réglée en entier, ou `null` si elle ne se mesure pas.
 *
 * ⚠ `fin` EST UNE DATE, JAMAIS `validatedAt` TEL QU'ÉCRIT. Au règlement, la
 *   commande pose souvent `validatedAt: serverTimestamp()` — une sentinelle,
 *   pas un instant. L'appelant passe l'instant de la caisse, ou l'heure du
 *   serveur au moment de la transaction.
 */
export function mesureDeLigne(ligne, fin) {
  const type = plierType(ligne?.type)
  if (!TYPES.includes(type)) return null

  const fiche = ligne.clientId
  if (!ficheLisible(fiche)) return null

  const debut = enMillisecondes(ligne.createdAt)
  const ms = (fin instanceof Date ? fin.getTime() : NaN) - debut
  if (!debut || !Number.isFinite(ms) || ms <= 0) return null

  return {
    fiche,
    type,
    ms,
    jour: cleJour(fin),
    mois: cleMois(fin),
    ...(type === 'depot' ? { modes: modesDe(ligne) } : {}),
  }
}

/**
 * Ce qu'un règlement fait aux statistiques.
 *
 * ⚠ UNE LIGNE QUI PORTE DÉJÀ SA MESURE A ÉTÉ COMPTÉE. Rouverte puis
 *   revalidée, elle garde son `createdAt` d'origine : la mesurer à nouveau
 *   compterait comme un remboursement les jours passés « réglée ». Elle garde
 *   sa première mesure — sauf si la correction a changé son type : la mesure
 *   d'un dépôt ne dit rien d'un retrait, elle est retirée.
 *
 * ⚠ CORRIGÉE VERS UN AUTRE AGENT (`clientAvant` différent) : la même mesure
 *   change de fiche. La laisser chez l'ancien agent lui donnerait pendant
 *   30 jours le remboursement d'un autre. Rangée par le rattrapage sous la
 *   fiche gardée d'une réunion, elle ne bouge pas si elle y est déjà.
 *
 * ⚠ ROUVERTE SANS MESURE : réglée avant la mise en service. Son vrai temps
 *   de remboursement est parti avec la ligne d'origine ; on ne l'invente pas.
 *
 * @param {{clientAvant?: string}} [options]  l'agent de la ligne avant une correction
 */
export function effetReglement(ligne, fin, { clientAvant } = {}) {
  const marque = ligne?.statsMesure
  if (marque) {
    if (plierType(ligne.type) !== marque.type) return { ajout: null, retrait: marque, mesureLigne: null }
    const memeAgent = clientAvant === undefined || ligne.clientId === clientAvant || ligne.clientId === marque.fiche
    if (memeAgent) return { ajout: null, retrait: null, mesureLigne: marque }
    if (!ficheLisible(ligne.clientId)) return { ajout: null, retrait: marque, mesureLigne: null }
    const deplacee = { ...marque, fiche: ligne.clientId }
    return { ajout: deplacee, retrait: marque, mesureLigne: deplacee }
  }
  if (ligne?.reopenedFromHistoryId) return { ajout: null, retrait: null, mesureLigne: null }

  const mesure = mesureDeLigne(ligne, fin)
  return { ajout: mesure, retrait: null, mesureLigne: mesure }
}

const tranchesVides = () => Object.fromEntries(TRANCHES.map((t) => [t, 0]))

function ajouterAuCompartiment(compartiment, mesure) {
  const avant = compartiment ?? { n: 0, sommeMs: 0, minMs: mesure.ms, maxMs: mesure.ms, tranches: tranchesVides() }
  const tranche = trancheDe(mesure.ms)
  const suivant = {
    n: avant.n + 1,
    sommeMs: avant.sommeMs + mesure.ms,
    minMs: Math.min(avant.minMs, mesure.ms),
    maxMs: Math.max(avant.maxMs, mesure.ms),
    tranches: { ...tranchesVides(), ...avant.tranches, [tranche]: (avant.tranches?.[tranche] ?? 0) + 1 },
  }
  if (mesure.modes) {
    const modes = { ...(avant.modes ?? {}) }
    for (const [mode, montant] of Object.entries(mesure.modes)) modes[mode] = (modes[mode] ?? 0) + montant
    suivant.modes = modes
  }
  return suivant
}

/** Le compartiment sans cette mesure, ou `null` s'il n'en reste aucune. */
function retirerDuCompartiment(compartiment, mesure) {
  if (!compartiment) return null
  const n = compartiment.n - 1
  if (n <= 0) return null
  const tranche = trancheDe(mesure.ms)
  const suivant = {
    ...compartiment,
    n,
    sommeMs: compartiment.sommeMs - mesure.ms,
    tranches: { ...compartiment.tranches, [tranche]: Math.max(0, (compartiment.tranches?.[tranche] ?? 0) - 1) },
  }
  if (compartiment.modes && mesure.modes) {
    const modes = { ...compartiment.modes }
    for (const [mode, montant] of Object.entries(mesure.modes)) {
      const reste = (modes[mode] ?? 0) - montant
      if (reste > 0) modes[mode] = reste
      else delete modes[mode]
    }
    suivant.modes = modes
  }
  return suivant
}

/** Les bornes des fenêtres gardées, à partir de `maintenant`. */
function bornesGardees(maintenant) {
  return {
    jour: cleJour(new Date(maintenant.getTime() - (JOURS_GARDES - 1) * JOUR_MS)),
    mois: moisAvant(maintenant, MOIS_GARDES - 1),
  }
}

/** Retire les jours et les mois sortis de la fenêtre, et les cases vides. */
function purger(stats, maintenant) {
  const bornes = bornesGardees(maintenant)
  const garder = (cases, borne) => Object.fromEntries(
    Object.entries(cases ?? {}).filter(([cle, contenu]) => cle >= borne && contenu && Object.keys(contenu).length > 0),
  )
  return { jours: garder(stats.jours, bornes.jour), mois: garder(stats.mois, bornes.mois) }
}

/** Remplace, dans une case, le compartiment d'un type ; `null` le retire. */
function avecCompartiment(cases, cle, type, compartiment) {
  const contenu = { ...(cases[cle] ?? {}) }
  if (compartiment) contenu[type] = compartiment
  else delete contenu[type]
  const suivant = { ...cases }
  if (Object.keys(contenu).length > 0) suivant[cle] = contenu
  else delete suivant[cle]
  return suivant
}

const PORTEES = Object.freeze([['jours', 'jour'], ['mois', 'mois']])

export function ajouterMesure(stats, mesure, maintenant) {
  const bornes = bornesGardees(maintenant)
  let suivant = { jours: { ...(stats?.jours ?? {}) }, mois: { ...(stats?.mois ?? {}) } }
  for (const [portee, champ] of PORTEES) {
    const cle = mesure[champ]
    if (cle < bornes[champ]) continue
    const compartiment = ajouterAuCompartiment(suivant[portee][cle]?.[mesure.type], mesure)
    suivant = { ...suivant, [portee]: avecCompartiment(suivant[portee], cle, mesure.type, compartiment) }
  }
  return purger(suivant, maintenant)
}

/**
 * La fiche sans cette mesure, et les compartiments à recalculer.
 *
 * ⚠ LE PLUS COURT ET LE PLUS LONG NE SE DÉFONT PAS PAR SOUSTRACTION. Si la
 *   durée retirée était l'un des deux, on ne sait pas quelle valeur la
 *   remplace : le compartiment part dans `aRecalculer`, et l'appelant le
 *   reconstruit depuis les lignes qui restent. Sans cela, le « plus long »
 *   citerait une opération supprimée.
 */
export function retirerMesure(stats, mesure, maintenant) {
  let suivant = { jours: { ...(stats?.jours ?? {}) }, mois: { ...(stats?.mois ?? {}) } }
  const aRecalculer = []
  for (const [portee, champ] of PORTEES) {
    const cle = mesure[champ]
    const avant = suivant[portee][cle]?.[mesure.type]
    if (!avant) continue
    const apres = retirerDuCompartiment(avant, mesure)
    if (apres && (mesure.ms === avant.minMs || mesure.ms === avant.maxMs)) {
      aRecalculer.push({ portee, cle, type: mesure.type })
    }
    suivant = { ...suivant, [portee]: avecCompartiment(suivant[portee], cle, mesure.type, apres) }
  }
  return { stats: purger(suivant, maintenant), aRecalculer }
}

/** Un compartiment reconstruit depuis des mesures, ou `null` sans mesure. */
export function compartimentDe(mesures = []) {
  return mesures.reduce((compartiment, mesure) => ajouterAuCompartiment(compartiment, mesure), null)
}

export function poserCompartiment(stats, { portee, cle, type }, compartiment) {
  return { ...stats, [portee]: avecCompartiment({ ...(stats?.[portee] ?? {}) }, cle, type, compartiment) }
}

function additionnerCompartiments(a, b) {
  if (!a) return b ?? null
  if (!b) return a
  const somme = {
    n: a.n + b.n,
    sommeMs: a.sommeMs + b.sommeMs,
    minMs: Math.min(a.minMs, b.minMs),
    maxMs: Math.max(a.maxMs, b.maxMs),
    tranches: Object.fromEntries(TRANCHES.map((t) => [t, (a.tranches?.[t] ?? 0) + (b.tranches?.[t] ?? 0)])),
  }
  if (a.modes || b.modes) {
    const modes = { ...(a.modes ?? {}) }
    for (const [mode, montant] of Object.entries(b.modes ?? {})) modes[mode] = (modes[mode] ?? 0) + montant
    somme.modes = modes
  }
  return somme
}

/** Une fiche et ses anciennes fiches (réunion), ramenées à une seule. */
export function additionnerStats(liste = []) {
  const total = { jours: {}, mois: {} }
  for (const stats of liste) {
    if (!stats) continue
    for (const [portee] of PORTEES) {
      for (const [cle, contenu] of Object.entries(stats[portee] ?? {})) {
        for (const type of TYPES) {
          if (!contenu?.[type]) continue
          total[portee][cle] = {
            ...(total[portee][cle] ?? {}),
            [type]: additionnerCompartiments(total[portee][cle]?.[type], contenu[type]),
          }
        }
      }
    }
  }
  return total
}

/** Ce que l'écran affiche pour un type sur une période. */
function resumer(compartiment, type) {
  const n = compartiment?.n ?? 0
  return {
    n,
    moyenneMs: n > 0 ? Math.round(compartiment.sommeMs / n) : null,
    minMs: n > 0 ? compartiment.minMs : null,
    maxMs: n > 0 ? compartiment.maxMs : null,
    tranches: { ...tranchesVides(), ...(compartiment?.tranches ?? {}) },
    ...(type === 'depot' ? { modes: { ...(compartiment?.modes ?? {}) } } : {}),
  }
}

/** La somme des compartiments d'un type, dans les cases dont la clé passe la borne. */
function cumul(cases, borne, type) {
  return Object.entries(cases ?? {})
    .filter(([cle]) => cle >= borne)
    .reduce((somme, [, contenu]) => additionnerCompartiments(somme, contenu?.[type] ?? null), null)
}

/**
 * Les trois périodes et le badge.
 *
 * ⚠ LE BADGE EST CELUI DES 30 JOURS, quelle que soit la période affichée. Il
 *   ne regarde que les remboursements : un agent qui n'a fait que des retraits
 *   n'a pas de badge, et surtout pas « Très bon » par défaut.
 */
export function resumerStats(stats, maintenant) {
  const fenetres = {
    '7j': ['jours', cleJour(new Date(maintenant.getTime() - 6 * JOUR_MS))],
    '30j': ['jours', cleJour(new Date(maintenant.getTime() - 29 * JOUR_MS))],
    '12m': ['mois', moisAvant(maintenant, 11)],
  }
  const periodes = {}
  for (const [periode, [portee, borne]] of Object.entries(fenetres)) {
    periodes[periode] = Object.fromEntries(TYPES.map((type) => [type, resumer(cumul(stats?.[portee], borne, type), type)]))
  }
  return { badge: badgeDe(periodes['30j'].depot.moyenneMs), periodes }
}

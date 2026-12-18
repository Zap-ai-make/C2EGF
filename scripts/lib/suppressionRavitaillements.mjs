/**
 * La logique de `supprimerRavitaillements.mjs` (spec
 * docs/superpowers/specs/2026-12-17-supprimer-ravitaillements-design.md).
 *
 * PUR : aucune base ici. Le script lit Firestore, ce module décide — ce qu'on
 * choisit, ce que deviennent les soldes, ce qu'on écrit à la corbeille — et
 * TC-503 le vérifie sans émulateur.
 *
 * LES SOLDES, DEUX MODES, SANS DÉFAUT
 * ───────────────────────────────────
 *   · `garder` : rien ne bouge. Les ravitaillements de la phase de test ont
 *     été saisis il y a des jours ; les réserves ont été remises justes depuis
 *     (choix A de l'utilisateur, 2026-12-17). Retirer leur argent après coup
 *     fausserait des soldes devenus vrais.
 *   · `corriger` : une erreur récente. Le ravitaillement ressort de la réserve
 *     qu'il avait remplie, et chacun de ses retours ENCORE ACTIFS rend ce qu'il
 *     avait vidé. Les mêmes fonctions que le serveur, donc le même refus quand
 *     une réserve passerait sous zéro.
 */

import { createHash } from 'node:crypto'
import { applyReplenishmentImpact, applyReplenishmentReturnImpact } from '../../functions/src/settlements/financialUtils.js'
import { STORE_NETWORKS } from '../../functions/src/config/storeProfile.js'

export const TYPE_RAVITAILLEMENT = 'Ravitaillement'
export const TYPE_RETOUR = 'Retour'

const JOUR_MS = 24 * 60 * 60 * 1000

/** `AAAA-MM-JJ` → minuit UTC, l'heure de Ouagadougou. Tout autre format est refusé. */
export function borneUtc(jourIso) {
  const texte = String(jourIso ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) throw new Error(`Date attendue au format AAAA-MM-JJ : « ${texte} ».`)
  const date = new Date(`${texte}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== texte) throw new Error(`Date invalide : « ${texte} ».`)
  return date
}

/** L'instant d'un document : Timestamp Firestore, Date ou chaîne. */
export function instantMs(valeur) {
  if (!valeur) return null
  if (typeof valeur.toMillis === 'function') return valeur.toMillis()
  const date = valeur instanceof Date ? valeur : new Date(valeur)
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

/**
 * Les ravitaillements à supprimer : avant une date, ou un jour (et au besoin
 * un montant exact). Jamais un retour, jamais une ligne déjà à la corbeille.
 * Du plus ancien au plus récent.
 */
export function selectionner(lignes = [], { avant = null, jour = null, montant = null } = {}) {
  const debut = jour ? jour.getTime() : null
  return lignes
    .filter((ligne) => ligne?.type === TYPE_RAVITAILLEMENT && !ligne.deletedAt)
    .filter((ligne) => {
      const ms = instantMs(ligne.createdAt)
      if (ms === null) return false
      if (avant && ms >= avant.getTime()) return false
      if (debut !== null && (ms < debut || ms >= debut + JOUR_MS)) return false
      if (montant !== null && Number(ligne.montant) !== Number(montant)) return false
      return true
    })
    .sort((a, b) => instantMs(a.createdAt) - instantMs(b.createdAt))
}

/**
 * Ce qu'on fera d'un ravitaillement, et les soldes qui en sortent.
 *
 * En `corriger`, les retours sont rendus AVANT que le ravitaillement ressorte :
 * c'est le net qui compte. Une réserve à 450 000 qui a reçu 500 000 et en a
 * rendu 100 000 peut perdre les 400 000 restants ; retirer d'abord les 500 000
 * la ferait refuser à tort.
 */
export function planifierLigne({ storeId, storeName = '', ravitaillement, retours = [], soldes = {}, mode, avant = null }) {
  if (mode !== 'garder' && mode !== 'corriger') throw new Error('Mode des soldes : « garder » ou « corriger ».')
  const siens = retours.filter((r) => r?.type === TYPE_RETOUR && r.replenishmentId === ravitaillement.id && !r.deletedAt)
  const reseau = ravitaillement.reseau || STORE_NETWORKS[0]

  let soldesApres = soldes
  let refus = null
  // ⚠ Avant une date, un retour saisi APRÈS elle refuse la ligne (relecture
  //   finale, I3) : une livraison de test a pu recevoir un vrai retour d'argent
  //   au dealer, et `--avant` ne doit pas l'emporter en silence.
  const tardif = avant ? siens.find((r) => (instantMs(r.createdAt) ?? 0) >= avant.getTime()) : null
  if (tardif) {
    refus = `un retour a été saisi le ${dateLisible(instantMs(tardif.createdAt))}, après le ${dateLisible(avant.getTime()).slice(0, 10)} : à traiter à part (--boutique, --jour)`
  } else if (mode === 'corriger') {
    try {
      let suivants = soldes
      for (const r of siens) {
        suivants = applyReplenishmentImpact(suivants, r.reseau || STORE_NETWORKS[0], r.balanceType, Number(r.montant))
      }
      soldesApres = applyReplenishmentReturnImpact(suivants, reseau, ravitaillement.balanceType, Number(ravitaillement.montant))
    } catch (error) {
      refus = error.message
      soldesApres = soldes
    }
  }

  return {
    storeId,
    storeName,
    id: ravitaillement.id,
    createdAtMs: instantMs(ravitaillement.createdAt),
    montant: Number(ravitaillement.montant),
    balanceType: ravitaillement.balanceType,
    reseau,
    expediteur: ravitaillement.expediteur || '',
    reste: Number.isFinite(Number(ravitaillement.remainingAmount)) ? Number(ravitaillement.remainingAmount) : null,
    retoursIds: siens.map((r) => r.id),
    refus,
    soldesAvant: soldes,
    soldesApres,
  }
}

/**
 * L'annulation d'un `corriger` : l'inverse exact. Le ravitaillement rentre
 * d'abord, puis ses retours ressortent — l'ordre qui compte le net, comme à
 * l'aller. Refusée si une réserve passerait sous zéro : l'argent rendu par un
 * retour a pu être dépensé depuis.
 */
export function restaurerSoldes({ soldes = {}, ligne, retours = [] }) {
  try {
    let suivants = applyReplenishmentImpact(soldes, ligne.reseau || STORE_NETWORKS[0], ligne.balanceType, Number(ligne.montant))
    for (const r of retours) {
      suivants = applyReplenishmentReturnImpact(suivants, r.reseau || STORE_NETWORKS[0], r.balanceType, Number(r.montant))
    }
    return { soldesApres: suivants, refus: null }
  } catch (error) {
    return { soldesApres: soldes, refus: error.message }
  }
}

/** Les valeurs dans un ordre stable, les dates en millisecondes. */
function normaliser(valeur) {
  if (valeur === null || typeof valeur !== 'object') return valeur
  if (typeof valeur.toMillis === 'function') return { __ms: valeur.toMillis() }
  if (valeur instanceof Date) return { __ms: valeur.getTime() }
  if (Array.isArray(valeur)) return valeur.map(normaliser)
  return Object.fromEntries(Object.keys(valeur).sort().map((cle) => [cle, normaliser(valeur[cle])]))
}

/**
 * L'empreinte d'un document, hors `updatedAt` : l'effacement saute une ligne
 * qui a bougé depuis le rapport (un retour rendu, un reste qui change).
 */
export function empreinte(donnees) {
  const { updatedAt: _ignore, ...reste } = donnees ?? {}
  return createHash('sha1').update(JSON.stringify(normaliser(reste))).digest('hex')
}

/** Les champs que le script pose en mettant à la corbeille. */
export const CHAMPS_CORBEILLE = Object.freeze(['statut', 'deletedAt', 'deletedBy', 'deletedByName', 'suppressionLot', 'updatedAt', 'replenishmentStatus'])

/**
 * L'empreinte d'un document SANS ce que la corbeille y a posé : l'annulation
 * compare ainsi le document supprimé à sa copie d'avant, et saute la ligne si
 * autre chose a bougé entre-temps (relecture finale, I2).
 */
export function empreinteHorsCorbeille(donnees) {
  const reste = { ...(donnees ?? {}) }
  for (const champ of CHAMPS_CORBEILLE) delete reste[champ]
  return empreinte(reste)
}

const plier = (texte) => String(texte ?? '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase()

/**
 * La boutique désignée par l'utilisateur : son id, ou son nom EXACT (accents,
 * casse et espaces ignorés). Jamais un nom approché : supprimer dans la
 * mauvaise boutique ne se rattrape qu'à la main.
 */
export function resoudreBoutique(boutiques = [], saisie) {
  const liste = boutiques.map((b) => `${b.name || '(sans nom)'} (${b.id})`).join(', ')
  const parId = boutiques.find((b) => b.id === String(saisie ?? '').trim())
  if (parId) return parId.id
  const memes = boutiques.filter((b) => plier(b.name) === plier(saisie))
  if (memes.length === 1) return memes[0].id
  if (memes.length > 1) {
    throw new Error(`Plusieurs boutiques s'appellent « ${saisie} » : ${memes.map((b) => `${b.name} (${b.id})`).join(', ')}. Donner l'id.`)
  }
  throw new Error(`Boutique inconnue : « ${saisie} ». Boutiques : ${liste}.`)
}

/** La corbeille de l'application, signée par le script et son lot. */
export function marquesCorbeille({ lot, faitLe }) {
  return {
    statut: 'Supprimée',
    deletedAt: faitLe,
    deletedBy: 'script',
    deletedByName: 'Script ravitaillements',
    suppressionLot: lot,
    updatedAt: faitLe,
  }
}

const deux = (n) => String(n).padStart(2, '0')

/** `JJ/MM/AAAA HH:MM`, en UTC (Ouagadougou). */
function dateLisible(ms) {
  if (ms === null || ms === undefined) return ''
  const d = new Date(ms)
  return `${deux(d.getUTCDate())}/${deux(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${deux(d.getUTCHours())}:${deux(d.getUTCMinutes())}`
}

/**
 * Un champ de CSV : entre guillemets seulement s'il contient un séparateur.
 *
 * ⚠ L'expéditeur est tapé au comptoir, et le rapport s'ouvre dans Excel : un
 *   texte qui commence par = + - @ (ou une tabulation) y deviendrait une
 *   formule. Une apostrophe en tête le garde en texte.
 */
function champ(valeur) {
  const brut = String(valeur ?? '')
  const texte = /^[=+\-@\t\r]/.test(brut) ? `'${brut}` : brut
  return /[;"\n\r]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte
}

const RESERVES = { stock: 'stock', liquidite: 'espèce' }

/** Le BOM UTF-8, écrit par son code : invisible dans une source, il s'y perdrait. */
export const BOM = String.fromCharCode(0xfeff)

/** Le rapport que l'utilisateur relit avant l'effacement. */
export function rapportCsv(lignes = []) {
  const entete = 'boutique;date;montant;reserve;expediteur;reste;retours;action'
  const corps = lignes.map((l) => [
    l.storeName || l.storeId,
    dateLisible(l.createdAtMs),
    l.montant,
    RESERVES[l.balanceType] ?? l.balanceType ?? '',
    l.expediteur,
    l.reste ?? '',
    l.retoursIds.length,
    l.refus ? `refusé : ${l.refus}` : 'mettre à la corbeille',
  ].map(champ).join(';'))
  // Le BOM : sans lui, Excel ouvre les accents en charabia (comme reunionFiches.mjs).
  return `${BOM}${[entete, ...corps].join('\n')}\n`
}

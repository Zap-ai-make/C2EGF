import { getStorageKey } from '../config/clientIsolation.js'

/**
 * Les chiffres du tableau réseau gardés sur le téléphone du patron, période par
 * période (spec docs/superpowers/specs/2026-12-19-tableau-reseau-design.md) :
 * revenir sur l'onglet, ou sur une période déjà lue, ne repaie pas ≈ 250
 * lectures. Seul « Actualiser » relit.
 *
 * ⚠ UNE COMMODITÉ, PAS UNE VÉRITÉ. Le stockage peut manquer (navigation
 *   privée, données effacées, stockage plein) : chaque accès est dans un
 *   try/catch, et l'écran relit simplement ce qu'il ne trouve pas.
 * ⚠ SEULES LES BOUTIQUES LUES. Une boutique illisible n'est pas gardée : elle
 *   sera relue au prochain affichage plutôt que montrée « Indisponible » toute
 *   la journée.
 * ⚠ UN JOUR NE SERT QUE CE JOUR-LÀ, les mois servent jusqu'à six.
 */

const CLE = getStorageKey('tableau_reseau_v1')
const MOIS_GARDES = 6
const estUnMois = (cle) => /^\d{4}-\d{2}$/.test(cle)

function lireTout() {
  try {
    const brut = globalThis.localStorage?.getItem(CLE)
    const tout = brut ? JSON.parse(brut) : {}
    return tout && typeof tout === 'object' && !Array.isArray(tout) ? tout : {}
  } catch {
    return {}
  }
}

/** Une boutique lue telle que `combinerBoutique` la rend ; tout le reste est écarté. */
const boutiqueLisible = (c) => c?.ok === true && typeof c.paiement === 'object' && c.paiement !== null
  && (c.paiement.moyenneMs === null || Number.isFinite(c.paiement.moyenneMs))

/**
 * ⚠ RIEN N'EST CRU SUR PAROLE (relecture finale, M-4) : une heure illisible
 *   ferait tomber tout l'onglet à l'affichage. Une entrée abîmée vaut « rien en
 *   mémoire », une boutique abîmée est simplement relue.
 *
 * @param {string} periodeCle  « AAAA-MM-JJ » ou « AAAA-MM »
 * @returns {{luLe: number, chiffres: Record<string, object>} | null}
 */
export function lireMemoire(periodeCle) {
  const entree = lireTout()[periodeCle]
  if (!entree || typeof entree !== 'object' || !Number.isFinite(entree.luLe)) return null
  if (!entree.chiffres || typeof entree.chiffres !== 'object') return null
  const chiffres = Object.fromEntries(Object.entries(entree.chiffres).filter(([, c]) => boutiqueLisible(c)))
  return { luLe: entree.luLe, chiffres }
}

/**
 * @param {string} periodeCle
 * @param {{luLe: number, chiffres: Record<string, object>}} lecture
 * @param {string} aujourdhui  « AAAA-MM-JJ » : les autres jours sont purgés
 */
export function ecrireMemoire(periodeCle, { luLe, chiffres }, aujourdhui) {
  const lues = Object.fromEntries(Object.entries(chiffres ?? {}).filter(([, c]) => c?.ok === true))
  const tout = { ...lireTout(), [periodeCle]: { luLe, chiffres: lues } }
  const mois = Object.keys(tout).filter(estUnMois).sort().reverse()
  const gardees = new Set([...mois.slice(0, MOIS_GARDES), aujourdhui])
  const purge = Object.fromEntries(Object.entries(tout).filter(([cle]) => gardees.has(cle)))
  try {
    globalThis.localStorage?.setItem(CLE, JSON.stringify(purge))
  } catch {
    // Stockage absent ou plein : l'écran relira, rien de plus.
  }
}

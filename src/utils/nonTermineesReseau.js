import { estRembSiege } from './rembSiege.js'
import { estTransfertArgent } from './transfertArgent.js'
import { estBanque } from './banque.js'

/**
 * Le crédit et les retraits non payés du réseau, calculés sur le téléphone du
 * patron depuis les non terminées qu'il écoute. Module pur.
 *
 * ⚠ LES RÈGLES SONT CELLES DE `aggregateOutstandingDrafts`
 *   (functions/src/dealerMetrics/listOutstandingDrafts.js), que l'accueil du
 *   dealer lit encore : mêmes exclusions, même montant, même tri. TC-582-01 passe
 *   chaque jeu aux deux ; changer l'une oblige à changer l'autre.
 */

const fini = (v) => typeof v === 'number' && Number.isFinite(v)
const typeNormalise = (v) => String(v ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * @param {Array<{ storeId: string, name: string|null }>} boutiques  les boutiques actives
 * @param {Array<{ storeId: string }>} lignes  les non terminées de tout le réseau
 */
export function agregerNonTerminees(boutiques, lignes) {
  const parId = new Map((boutiques ?? []).map(({ storeId, name }) => [
    storeId, { storeId, name: name ?? null, depots: 0, retraits: 0, dehors: 0 },
  ]))
  let illisibles = 0
  let horsReseau = 0

  for (const ligne of lignes ?? []) {
    if (estRembSiege(ligne) || estTransfertArgent(ligne) || estBanque(ligne)) continue
    const boutique = parId.get(ligne?.storeId)
    if (!boutique) { horsReseau += 1; continue }
    const montant = fini(ligne.remainingAmount) ? ligne.remainingAmount : ligne.montant
    const sens = { depot: 'depots', retrait: 'retraits' }[typeNormalise(ligne.type)]
    if (!fini(montant) || !sens) { illisibles += 1; continue }
    boutique[sens] += montant
  }

  let depots = 0
  let retraits = 0
  const parBoutique = []
  for (const boutique of parId.values()) {
    boutique.dehors = boutique.depots - boutique.retraits
    depots += boutique.depots
    retraits += boutique.retraits
    if (boutique.depots > 0 || boutique.retraits > 0) parBoutique.push(boutique)
  }
  parBoutique.sort((a, b) => b.dehors - a.dehors || String(a.name ?? '').localeCompare(String(b.name ?? ''), 'fr'))
  return { parBoutique, depots, retraits, dehors: depots - retraits, illisibles, horsReseau }
}

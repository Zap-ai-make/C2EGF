import { estRembSiege } from './rembSiege.js'
import { estTransfertArgent } from './transfertArgent.js'
import { estBanque } from './banque.js'
import { nomDeLigne } from './helpers.js'
import { instantDeDepart } from './attente.js'
import { BORNES_BADGE_MS } from './badgeRemboursement.js'

/**
 * Le crédit et les retraits non payés d'UNE boutique, agent par agent : ce que
 * montre la fenêtre que le patron ouvre en touchant une case de l'onglet
 * Boutiques (spec 2026-12-21-credit-et-tableau-patron §1). Module pur ; la
 * lecture est dans `services/enAttenteBoutiqueService.js`.
 *
 * ⚠ LES RÈGLES SONT CELLES DE LA CASE, ET DOIVENT LE RESTER. La case vient de la
 *   callable `listOutstandingDrafts` (`aggregateOutstandingDrafts`) : mêmes
 *   exclusions, même montant, même lecture du type. Si l'une change là-bas, elle
 *   change ici — sinon la fenêtre ouverte depuis « 450 000 FCFA » en
 *   additionnerait un autre. TC-558-11 passe le même jeu aux deux.
 * ⚠ UN MONTANT ILLISIBLE N'ENTRE PAS DANS LE TOTAL, MAIS SE COMPTE : l'écran le
 *   dit, plutôt qu'un total faux en silence.
 */

const MINUTE = 60_000
const HEURE = 60 * MINUTE
const JOUR = 24 * HEURE

/**
 * Au-delà, un agent est « En retard » (spec 2026-12-22-boutiques-actives §1) :
 *   · un crédit, après un jour ;
 *   · un retrait non payé, après 2 h — là où le badge de paiement d'un retrait
 *     devient « Mauvais » : l'agent attend son argent au comptoir.
 */
export const SEUILS_RETARD_MS = Object.freeze({ depot: JOUR, retrait: BORNES_BADGE_MS[2] })

const fini = (v) => typeof v === 'number' && Number.isFinite(v)
const typeNormalise = (v) => String(v ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const montantDe = (l) => (fini(l?.remainingAmount) ? l.remainingAmount : fini(l?.montant) ? l.montant : null)
const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// L'agent : sa fiche, sinon son code, sinon le nom porté par l'opération,
// sinon l'opération seule — jamais deux inconnus fondus en un.
const cleDe = (l, nom) => texte(l.clientId) ?? texte(l.code) ?? (l.client ? texte(nom) : null) ?? `operation:${l.id}`

/**
 * @param {object[]} lignes  les non terminées de la boutique (`{ id, ...data }`)
 * @param {'depot'|'retrait'} sens
 * @param {number} maintenant  en millisecondes
 * @returns {{ agents: Array<{cle: string, nom: string, code: string|null, reste: number, operations: number, depuisMs: number|null}>, total: number, illisibles: number }}
 */
export function regrouperEnAttente(lignes, sens, maintenant) {
  const parAgent = new Map()
  let total = 0
  let illisibles = 0

  for (const l of lignes ?? []) {
    if (estRembSiege(l) || estTransfertArgent(l) || estBanque(l)) continue
    if (typeNormalise(l?.type) !== sens) continue
    const montant = montantDe(l)
    if (montant === null) { illisibles += 1; continue }
    total += montant
    if (montant === 0) continue

    const nom = nomDeLigne(l)
    const cle = cleDe(l, nom)
    const agent = parAgent.get(cle) ?? { cle, nom, code: null, reste: 0, operations: 0, depart: null }
    agent.reste += montant
    agent.operations += 1
    agent.code ??= texte(l.code)
    const depart = instantDeDepart(l)
    if (depart !== null && (agent.depart === null || depart < agent.depart)) agent.depart = depart
    parAgent.set(cle, agent)
  }

  const agents = [...parAgent.values()]
    .map(({ depart, ...agent }) => ({ ...agent, depuisMs: depart === null ? null : Math.max(0, maintenant - depart) }))
    .sort((a, b) => {
      if (a.depuisMs !== b.depuisMs) {
        if (a.depuisMs === null) return 1
        if (b.depuisMs === null) return -1
        return b.depuisMs - a.depuisMs
      }
      return a.nom.localeCompare(b.nom, 'fr')
    })
  return { agents, total, illisibles }
}

/** L'ancienneté dans sa pastille : « 40 min », « 5 h », « 2 jours » ; rien sans date. */
export function ageCourt(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return ''
  if (ms < HEURE) return `${Math.max(1, Math.floor(ms / MINUTE))} min`
  if (ms < JOUR) return `${Math.floor(ms / HEURE)} h`
  const jours = Math.floor(ms / JOUR)
  return `${jours} jour${jours > 1 ? 's' : ''}`
}

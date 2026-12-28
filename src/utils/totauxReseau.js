import { STATUTS_DEFAITS, TYPES_HORS_CA } from '../constants/chiffreAffaires.js'

/**
 * Les totaux du réseau pour le gérant — la partie PURE : quelles agrégations
 * poser, et comment combiner leurs réponses. Le service les exécute
 * (`services/chiffreAffairesService.js`, `totauxReseau`) ; TC-485 les exécute
 * sur l'émulateur. Les deux passent donc par la même arithmétique.
 *
 * ⚠ VALIDÉES ET NON TERMINÉES (spec 2026-12-15 §6.1) : chaque agrégation est
 *   posée sur `history` PUIS sur `drafts`. Une opération est dans l'un ou dans
 *   l'autre, jamais les deux (la validation déplace la fiche en une seule
 *   transaction) ; l'ordre history → drafts fait qu'une validation qui tombe
 *   entre les deux lectures peut manquer, jamais compter double.
 *
 * ⚠ LE CHIFFRE D'AFFAIRES garde l'inclusion-exclusion de `chiffreAffaires`
 *   (son en-tête explique pourquoi ni `in` ni `not-in`) : par groupe,
 *   total − Σ(types hors CA) − Σ(statuts défaits) + Σ(intersections).
 * ⚠ DÉPÔTS ET RETRAITS : par groupe, total du type − annulées − supprimées.
 *   `Dépôt` et `Retrait` ne sont pas dans les types hors CA : aucun recouvrement
 *   avec les termes du chiffre d'affaires.
 */

export const GROUPES = Object.freeze(['history', 'drafts'])
const SENS = Object.freeze({ depots: 'Dépôt', retraits: 'Retrait' })

const cleDe = ({ groupe, type, statut }) => `${groupe}|${type ?? ''}|${statut ?? ''}`

/** Les agrégations à poser, `history` d'abord. Chacune porte `{ nombre: count(), montant: sum('montant') }`. */
export function requetesTotaux() {
  return GROUPES.flatMap((groupe) => [
    { groupe },
    ...TYPES_HORS_CA.map((type) => ({ groupe, type })),
    ...STATUTS_DEFAITS.map((statut) => ({ groupe, statut })),
    ...TYPES_HORS_CA.flatMap((type) => STATUTS_DEFAITS.map((statut) => ({ groupe, type, statut }))),
    ...Object.values(SENS).flatMap((type) => [
      { groupe, type },
      ...STATUTS_DEFAITS.map((statut) => ({ groupe, type, statut })),
    ]),
  ]).map((r) => ({ ...r, cle: cleDe(r) }))
}

const instantDe = (date) => (date instanceof Date ? date.getTime() : date?.toMillis?.() ?? null)

/**
 * Les réponses des agrégations `drafts`, calculées sur les non terminées que
 * l'espace du patron tient déjà en mémoire (`reseauEnDirect.js`) : 27 agrégations
 * de moins, et les mêmes nombres.
 *
 * ⚠ LES RÈGLES SONT CELLES DE FIRESTORE, PAS CELLES DU MÉTIER : égalité exacte
 *   sur `type` et `statut`, une fiche sans `createdAt` ou sans `montant` écartée
 *   (`count()` demandé avec `sum('montant')` l'ignore), un montant non numérique
 *   compté mais jamais sommé.
 *
 * @param {object[]} lignes  toutes les non terminées du réseau
 * @param {{ debut: Date, fin: Date }} bornes
 */
export function resultatsEnMemoire(lignes, { debut, fin }) {
  const duJour = lignes.filter(({ createdAt, montant }) => {
    if (montant === undefined) return false
    const instant = instantDe(createdAt)
    return instant !== null && instant >= debut.getTime() && instant < fin.getTime()
  })
  return new Map(requetesTotaux().filter((r) => r.groupe === 'drafts').map(({ cle, type, statut }) => {
    const retenues = duJour.filter((l) => (!type || l.type === type) && (!statut || l.statut === statut))
    const montant = retenues.reduce((s, l) => s + (Number.isFinite(l.montant) ? l.montant : 0), 0)
    return [cle, { ok: true, nombre: retenues.length, montant }]
  }))
}

/**
 * @param {Map<string, {ok: true, nombre: number, montant: number} | {ok: false, echec: boolean}>} resultats
 *   par `cle` de `requetesTotaux()`.
 * @returns {{ ca: number|null, depots: {nombre, montant}|null, retraits: {nombre, montant}|null, incomplet: boolean }}
 *   Une agrégation en échec → tout à `null`, `incomplet: false` ; une réponse de
 *   forme inattendue → tout à `null`, `incomplet: true`. Jamais un total partiel.
 */
export function combinerTotaux(resultats) {
  const termes = requetesTotaux().map((r) => resultats.get(r.cle))
  const indisponible = (incomplet) => ({ ca: null, depots: null, retraits: null, incomplet })
  if (termes.some((t) => !t || t.echec)) return indisponible(false)
  if (termes.some((t) => !t.ok)) return indisponible(true)

  const v = (groupe, type, statut) => resultats.get(cleDe({ groupe, type, statut }))
  let ca = 0
  const sens = { depots: { nombre: 0, montant: 0 }, retraits: { nombre: 0, montant: 0 } }

  for (const groupe of GROUPES) {
    ca += v(groupe).montant
    for (const type of TYPES_HORS_CA) ca -= v(groupe, type).montant
    for (const statut of STATUTS_DEFAITS) ca -= v(groupe, undefined, statut).montant
    for (const type of TYPES_HORS_CA) for (const statut of STATUTS_DEFAITS) ca += v(groupe, type, statut).montant

    for (const [cle, type] of Object.entries(SENS)) {
      for (const mesure of ['nombre', 'montant']) {
        sens[cle][mesure] += v(groupe, type)[mesure]
          - STATUTS_DEFAITS.reduce((s, statut) => s + v(groupe, type, statut)[mesure], 0)
      }
    }
  }

  return { ca, depots: sens.depots, retraits: sens.retraits, incomplet: false }
}

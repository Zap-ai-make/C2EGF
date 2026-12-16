/**
 * reunionFiches.mjs — réunir sur une fiche les SIM d'une même personne : la
 * logique pure, sans base (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
 *
 * POURQUOI
 * ────────
 * Depuis le 5 décembre, une fiche porte toutes les SIM d'une personne. Les
 * fiches d'avant sont restées une par SIM : un agent à trois SIM apparaît
 * comme trois clients, et son patron doit relier chaque fiche à part dans
 * Oxygen. Le script `scripts/reunirFiches.mjs` les réunit ; ce module décide
 * qui va avec qui, et ce que devient chaque fiche.
 *
 * LA RÈGLE A (décision de l'utilisateur, 2026-12-16)
 * ──────────────────────────────────────────────────
 * Deux fiches sont la même personne si elles ont le même numéro d'identité, ou
 * un numéro personnel en commun. Le nom n'entre pas dans la règle : il est mal
 * orthographié trop souvent (KOANDA/KAONDA), et un numéro personnel ne se
 * répète pas d'une personne à l'autre (décision du 9 décembre).
 *
 * ⚠ UN NUMÉRO DE REMPLISSAGE NE RELIE PERSONNE. En octobre, un même numéro
 *   portait 66 fiches aux 53 noms différents : le téléphone de la boutique, un
 *   70000000. Une clé portée par 5 fiches ou plus, sous 3 noms ou plus, est
 *   écartée (le seuil de `numerosSurRepresentes`) — identités comprises.
 */

import { createHash } from 'node:crypto'
import { cleNumeroIdentite, clesNumerosPersonnels } from '../../src/utils/agentFields.js'
import { numerosPersonnelsDe } from '../../src/utils/simsFiche.js'
import { MAX_SIMS, appliquerGeste, simsDe } from '../../functions/src/clients/simsFiche.js'
import { annotationsDansLeNom, nomComplet } from './doublonsClients.mjs'
import { serializeValue } from './firestoreBackup.mjs'

export const SEUIL_FICHES_REMPLISSAGE = 5
export const SEUIL_NOMS_REMPLISSAGE = 3
export const MAX_NUMEROS_PERSONNELS = 3
/** La gardée et ses anciennes fiches tiennent dans un `in` de Firestore. */
export const MAX_FICHES_PAR_GROUPE = 30

const sha1 = (texte) => createHash('sha1').update(texte).digest('hex')
const texte = (valeur) => String(valeur ?? '').trim()
const chiffres = (valeur) => texte(valeur).replace(/\D/g, '')
const parId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * Les clés d'une fiche : `id:<pièce>` pour l'identité, `tel:<8 chiffres>` pour
 * chaque numéro personnel. Une case « A / B » en porte deux.
 *
 * @param {object} fiche
 * @returns {string[]}
 */
export function clesPersonne(fiche) {
  const cles = new Set()
  const identite = cleNumeroIdentite(fiche?.numeroIdentite)
  if (identite) cles.add(`id:${identite}`)
  for (const numero of numerosPersonnelsDe(fiche)) {
    for (const cle of clesNumerosPersonnels(numero)) cles.add(`tel:${cle}`)
  }
  return [...cles]
}

/**
 * Les clés de remplissage : portées par `SEUIL_FICHES_REMPLISSAGE` fiches ou
 * plus, sous `SEUIL_NOMS_REMPLISSAGE` noms ou plus. Les deux conditions
 * comptent : une famille partage un téléphone sous un ou deux noms.
 *
 * @param {Array<{id: string}>} fiches
 * @returns {{exclues: Set<string>, ecartees: Array<{cle: string, fiches: number, nomsDistincts: number}>}}
 */
export function clesDeRemplissage(fiches = []) {
  const parCle = new Map()
  for (const fiche of fiches) {
    for (const cle of clesPersonne(fiche)) {
      if (!parCle.has(cle)) parCle.set(cle, { fiches: 0, noms: new Set() })
      const entree = parCle.get(cle)
      entree.fiches += 1
      entree.noms.add(nomComplet(fiche))
    }
  }
  const ecartees = [...parCle.entries()]
    .filter(([, e]) => e.fiches >= SEUIL_FICHES_REMPLISSAGE && e.noms.size >= SEUIL_NOMS_REMPLISSAGE)
    .map(([cle, e]) => ({ cle, fiches: e.fiches, nomsDistincts: e.noms.size }))
    .sort((a, b) => b.fiches - a.fiches || a.cle.localeCompare(b.cle))
  return { exclues: new Set(ecartees.map((e) => e.cle)), ecartees }
}

/**
 * Les groupes de fiches d'une même personne : reliées de proche en proche par
 * une clé non écartée. A et B partagent un numéro, B et C une identité : A, B
 * et C forment un groupe.
 *
 * L'identifiant d'un groupe ne dépend que de ses fiches : le rapport et la
 * fusion, lancés à des moments différents, parlent du même groupe.
 *
 * @param {Array<{id: string}>} fiches
 * @param {{exclues?: Set<string>}} options
 * @returns {Array<{id: string, fiches: object[]}>}
 */
export function grouperPersonnes(fiches = [], { exclues = new Set() } = {}) {
  const parent = new Map()
  const racine = (id) => {
    let r = id
    while (parent.get(r) !== r) r = parent.get(r)
    // Compression du chemin : les recherches suivantes vont droit au but.
    let n = id
    while (parent.get(n) !== r) {
      const suivant = parent.get(n)
      parent.set(n, r)
      n = suivant
    }
    return r
  }
  const unir = (a, b) => {
    const ra = racine(a)
    const rb = racine(b)
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb)
  }

  const fichesParId = new Map()
  const premierPorteur = new Map()
  for (const fiche of fiches) {
    if (!fiche?.id) continue
    fichesParId.set(fiche.id, fiche)
    parent.set(fiche.id, fiche.id)
    for (const cle of clesPersonne(fiche)) {
      if (exclues.has(cle)) continue
      if (premierPorteur.has(cle)) unir(premierPorteur.get(cle), fiche.id)
      else premierPorteur.set(cle, fiche.id)
    }
  }

  const composantes = new Map()
  for (const id of fichesParId.keys()) {
    const r = racine(id)
    if (!composantes.has(r)) composantes.set(r, [])
    composantes.get(r).push(fichesParId.get(id))
  }

  return [...composantes.values()]
    .filter((membres) => membres.length >= 2)
    .map((membres) => {
      const tries = [...membres].sort(parId)
      return { id: `g-${sha1(tries.map((f) => f.id).join(',')).slice(0, 8)}`, fiches: tries }
    })
    .sort(parId)
}

/**
 * Une date de création en millisecondes : un `Timestamp` de firebase-admin, sa
 * forme sérialisée, une `Date` ou un nombre. Absente : +∞, après les datées.
 */
function msDe(valeur) {
  if (typeof valeur?.toMillis === 'function') return valeur.toMillis()
  if (typeof valeur?.seconds === 'number') return valeur.seconds * 1000
  if (typeof valeur?._seconds === 'number') return valeur._seconds * 1000
  if (valeur instanceof Date) return valeur.getTime()
  if (typeof valeur === 'number' && Number.isFinite(valeur)) return valeur
  return Infinity
}

const parAnciennete = (a, b) => {
  const ecart = msDe(a.createdAt) - msDe(b.createdAt)
  // Deux fiches sans date : Infinity - Infinity vaut NaN, l'identifiant tranche.
  return (Number.isNaN(ecart) ? 0 : ecart) || parId(a, b)
}

/**
 * La fiche gardée : celle qui a le plus d'opérations (historique et non
 * terminées), la plus ancienne en cas d'égalité, puis le plus petit
 * identifiant — jamais au hasard (spec, « La fiche gardée »).
 *
 * @param {Array<{id: string}>} fiches
 * @param {Map<string, number>} operations
 * @returns {string}
 */
export function choisirGardee(fiches, operations = new Map()) {
  const nombre = (fiche) => operations.get(fiche.id) ?? 0
  return [...fiches].sort((a, b) => nombre(b) - nombre(a) || parAnciennete(a, b))[0].id
}

/** La gardée d'abord, puis les autres de la plus ancienne à la plus récente. */
export function ordreFusion(fiches, gardeeId) {
  const gardee = fiches.find((f) => f.id === gardeeId)
  return [gardee, ...fiches.filter((f) => f.id !== gardeeId).sort(parAnciennete)]
}

/** La forme qu'acceptent les règles Firestore (`numeroPersonnelValide`). */
const FORMAT_NUMERO_PERSONNEL = /^[0-9+\-\s()/]{8,120}$/

/**
 * Les numéros personnels réunis, dans l'ordre des fiches : une écriture est
 * gardée si elle apporte un numéro nouveau (ou, sans numéro reconnaissable, un
 * texte nouveau). Les `MAX_NUMEROS_PERSONNELS` premières restent sur la fiche,
 * les suivantes sont « en trop » : nommées par le rapport, gardées par la copie.
 *
 * ⚠ D'UNE AUTRE FICHE, SEULEMENT UN VRAI NUMÉRO (relecture de la branche, I2) :
 *   une clé qui n'est pas du remplissage, et la forme des règles. « NEANT », le
 *   70000000 ou « 76112233 (mari) » chasseraient un vrai numéro de la fiche —
 *   et une valeur hors règles empêcherait de l'enregistrer depuis le
 *   formulaire. Ceux de la gardée restent tels quels : ils sont déjà à elle.
 *
 * @param {object[]} fichesOrdonnees  la gardée d'abord
 * @param {{exclues?: Set<string>}} options  les clés de remplissage
 * @returns {{gardes: string[], enTrop: string[]}}
 */
export function numerosReunis(fichesOrdonnees, { exclues = new Set() } = {}) {
  const vues = new Set()
  const ecritures = []
  for (const [rang, fiche] of fichesOrdonnees.entries()) {
    for (const ecriture of numerosPersonnelsDe(fiche)) {
      const cles = clesNumerosPersonnels(ecriture)
      if (rang > 0 && (!FORMAT_NUMERO_PERSONNEL.test(ecriture) || !cles.some((cle) => !exclues.has(`tel:${cle}`)))) continue
      const nouvelle = cles.length > 0 ? cles.some((cle) => !vues.has(cle)) : !ecritures.includes(ecriture)
      if (!nouvelle) continue
      cles.forEach((cle) => vues.add(cle))
      ecritures.push(ecriture)
    }
  }
  return { gardes: ecritures.slice(0, MAX_NUMEROS_PERSONNELS), enTrop: ecritures.slice(MAX_NUMEROS_PERSONNELS) }
}

/** Les SIM utiles d'une fiche : celles qui ont un code ou un numéro. */
export const simsUtiles = (fiche) => simsDe(fiche).filter((sim) => chiffres(sim.codeAgent) || chiffres(sim.numeroAgent))

const nomAffiche = (fiche) => `${texte(fiche?.nom)} ${texte(fiche?.prenom)}`.trim()

/**
 * Ce que le rapport dit d'un groupe : la gardée, ce qui est à regarder
 * (`signaux`), et ce qui empêche la fusion (`blocages`).
 *
 * ⚠ DES IDENTITÉS DIFFÉRENTES PASSENT EN TÊTE. Deux pièces différentes sur un
 *   même téléphone, c'est sans doute une famille : la règle A les groupe, et
 *   l'utilisateur doit le voir avant tout le reste. Une identité de
 *   remplissage n'en est pas une.
 *
 * ⚠ CE QUE LA FUSION REFUSERAIT EST BLOQUÉ ICI (relecture de la branche, I4) :
 *   le groupe est réuni en mémoire, et une erreur est nommée au rapport plutôt
 *   que de faire échouer en série des groupes validés.
 *
 * @param {{fiches: object[]}} groupe
 * @param {{operations?: Map<string, number>, nonTerminees?: Map<string, number>, liaisons?: Map<string, Set<string>>, exclues?: Set<string>}} contexte
 * @returns {{gardeeId: string, signaux: string[], blocages: string[]}}
 */
export function analyserGroupe(groupe, { operations = new Map(), nonTerminees = new Map(), liaisons = new Map(), exclues = new Set() } = {}) {
  const { fiches } = groupe
  const gardeeId = choisirGardee(fiches, operations)
  const signaux = []
  const blocages = []

  const identites = new Set(fiches.map((f) => cleNumeroIdentite(f.numeroIdentite)).filter((cle) => cle && !exclues.has(`id:${cle}`)))
  // ⚠ LE CHEMIN DE L'ÉCHEC N° 1 DE LA SPEC, SIGNALÉ AVANT TOUT (réponse de
  //   l'utilisateur, 16 décembre : signaler, pas bloquer). Deux pièces et une
  //   liaison active, où qu'elle soit : si ce sont deux personnes, le compte
  //   relié verrait l'activité de l'autre.
  const relie = fiches.some((f) => (liaisons.get(f.id)?.size ?? 0) > 0)
  if (identites.size > 1 && relie) signaux.push('Identités différentes et liaison Oxygen active : un compte Oxygen verrait l’activité d’une autre personne')
  if (identites.size > 1) signaux.push('Identités différentes : sans doute deux personnes')
  if (new Set(fiches.map(nomComplet)).size > 1) signaux.push('Noms différents')
  for (const fiche of fiches) {
    const racines = annotationsDansLeNom(nomAffiche(fiche))
    if (racines.length > 0) signaux.push(`Consigne dans le nom : ${nomAffiche(fiche)} (${racines.join(', ')})`)
  }
  const { enTrop } = numerosReunis(ordreFusion(fiches, gardeeId), { exclues })
  if (enTrop.length > 0) signaux.push(`Plus de ${MAX_NUMEROS_PERSONNELS} numéros personnels : ${enTrop.join(', ')}`)
  const attente = fiches.filter((f) => f.id !== gardeeId).reduce((n, f) => n + (nonTerminees.get(f.id) ?? 0), 0)
  if (attente > 0) signaux.push(`Non terminées sur une fiche à supprimer : ${attente}`)
  // L'agent relié à une fiche supprimée ne peut plus rien demander tant que
  // son patron ne s'est pas relié à la gardée (relecture de la branche, M10).
  for (const fiche of fiches) {
    if (fiche.id !== gardeeId && (liaisons.get(fiche.id)?.size ?? 0) > 0) signaux.push(`Liaison Oxygen active sur une fiche à supprimer : ${fiche.id}`)
  }

  // La limite d'un `in` : l'historique lit la gardée et ses anciennes fiches.
  if (fiches.length > MAX_FICHES_PAR_GROUPE) blocages.push(`Plus de ${MAX_FICHES_PAR_GROUPE} fiches (${fiches.length})`)
  const nombreSims = fiches.reduce((n, f) => n + simsUtiles(f).length, 0)
  if (nombreSims > MAX_SIMS) blocages.push(`Plus de ${MAX_SIMS} SIM (${nombreSims})`)
  const porteurs = new Map()
  for (const fiche of fiches) {
    for (const sim of simsUtiles(fiche)) {
      for (const identifiant of [chiffres(sim.codeAgent), chiffres(sim.numeroAgent)].filter(Boolean)) {
        if (!porteurs.has(identifiant)) porteurs.set(identifiant, new Set())
        porteurs.get(identifiant).add(fiche.id)
      }
    }
  }
  const doubles = [...porteurs.entries()].filter(([, ids]) => ids.size > 1).map(([identifiant]) => identifiant).sort()
  if (doubles.length > 0) blocages.push(`Une même SIM sur deux fiches : ${doubles.join(', ')}`)
  const comptes = new Set(fiches.flatMap((f) => [...(liaisons.get(f.id) ?? [])]))
  if (comptes.size > 1) blocages.push('Liaisons Oxygen de comptes différents')

  if (blocages.length === 0) {
    let n = 0
    try {
      reunirGroupe(fiches, gardeeId, { nouvelId: () => `essai${++n}`, exclues })
    } catch (erreur) {
      blocages.push(`Fusion impossible : ${erreur.message}`)
    }
  }

  return { gardeeId, signaux, blocages }
}

/**
 * L'empreinte de ce que la fusion lit d'une fiche : la personne et ses SIM.
 * Le rapport la note ; la fusion la recalcule, et saute un groupe dont une
 * fiche a changé entre-temps. `updatedAt` et le reste n'y entrent pas.
 *
 * @param {object} fiche  l'entrée d'annuaire ou la fiche
 * @returns {string}
 */
export function empreinteFiche(fiche) {
  return sha1(JSON.stringify({
    nom: texte(fiche?.nom),
    prenom: texte(fiche?.prenom),
    identite: cleNumeroIdentite(fiche?.numeroIdentite),
    numeros: [...numerosPersonnelsDe(fiche)].sort(),
    sims: simsDe(fiche).map((sim) => [sim.id, sim.codeAgent, sim.numeroAgent, sim.registeredStoreId]),
  }))
}

/** Les clés triées, à toute profondeur : deux lectures d'un même document donnent le même texte. */
const stable = (valeur) => {
  if (Array.isArray(valeur)) return valeur.map(stable)
  if (valeur && typeof valeur === 'object') {
    return Object.fromEntries(Object.keys(valeur).sort().map((cle) => [cle, stable(valeur[cle])]))
  }
  return valeur
}

/**
 * L'empreinte d'un document entier, hors `updatedAt` : ce que la fusion a
 * écrit sur la fiche gardée. L'annulation ne la défait que si elle n'a pas
 * bougé depuis — une localité corrigée après la fusion serait sinon effacée
 * sans un mot.
 *
 * @param {object} donnees  les données d'un document, sans son id
 * @returns {string}
 */
export function empreinteDocument(donnees) {
  const { updatedAt: _updatedAt, ...reste } = donnees ?? {}
  return sha1(JSON.stringify(stable(serializeValue(reste))))
}

/**
 * L'empreinte de chaque champ d'un document, hors `updatedAt`. L'annulation
 * dit ainsi QUELS champs ont bougé depuis la fusion, sans en montrer les
 * valeurs (relecture de la branche, M3).
 *
 * @param {object} donnees
 * @returns {Record<string, string>}
 */
export function empreintesParCle(donnees) {
  const { updatedAt: _updatedAt, ...reste } = donnees ?? {}
  return Object.fromEntries(Object.keys(reste).sort().map((cle) => [cle, sha1(JSON.stringify(stable(serializeValue(reste[cle]))))]))
}

/** Les champs dont l'empreinte diffère, triés. */
export function clesChangees(avant = {}, apres = {}) {
  return [...new Set([...Object.keys(avant), ...Object.keys(apres)])].filter((cle) => avant[cle] !== apres[cle]).sort()
}

/** « jj/mm/aaaa » en « aaaammjj », pour trier ; illisible : en dernier. */
const dateTriable = (dateAjout) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texte(dateAjout))
  return m ? `${m[3]}${m[2]}${m[1]}` : '99999999'
}

/**
 * Les champs de la personne qu'une autre fiche complète quand la gardée les a
 * vides : « vide » et « utilisable » au sens de chacun. Une identité est vide
 * sans clé (« NEANT ») ; elle n'est reprise que vraie et non écartée
 * (relecture de la branche, I3).
 */
const CHAMPS_PERSONNE = Object.freeze({
  nom: { vide: (v) => !texte(v), utilisable: (v) => Boolean(texte(v)) },
  prenom: { vide: (v) => !texte(v), utilisable: (v) => Boolean(texte(v)) },
  numeroIdentite: {
    vide: (v) => !cleNumeroIdentite(v),
    utilisable: (v, exclues) => Boolean(cleNumeroIdentite(v)) && !exclues.has(`id:${cleNumeroIdentite(v)}`),
  },
})

/**
 * Réunir un groupe, en mémoire : ce que la fusion écrira.
 *
 * ⚠ LA SIM NE CHANGE PAS DE MAINS. Contrairement à « Déplacer », la boutique
 *   et la date passées à `appliquerGeste` sont celles de la SIM : c'est la
 *   boutique qui pourra la retirer, et la date dit depuis quand l'agent l'a.
 *
 * ⚠ LE NOM DE LA GARDÉE N'EST JAMAIS REMPLACÉ. « Le plus complet » ferait
 *   gagner « BANQUE RETRAIT DEPOT » sur « MME SAWADOGO » (purge d'octobre,
 *   lot D) : un champ n'est pris ailleurs que s'il est vide.
 *
 * Lève l'erreur de `appliquerGeste` telle quelle (`TROP_DE_SIM`,
 * `SIM_INVALIDE`…) : le script abandonne alors le groupe.
 *
 * @param {Array<{id: string}>} fiches
 * @param {string} gardeeId
 * @param {{nouvelId: () => string, exclues?: Set<string>}} options  l'identifiant de chaque SIM ajoutée ; les clés de remplissage
 * @returns {{gardee: object, supprimees: string[], deplacements: Array<{sourceId: string, sourceSimId: string, simId: string, avant: object, apres: object, derniere: boolean}>, sansSim: string[], numerosEnTrop: string[]}}
 */
export function reunirGroupe(fiches, gardeeId, { nouvelId, exclues = new Set() }) {
  const ordre = ordreFusion(fiches, gardeeId)
  const { id: _gardeeId, ...donneesGardee } = ordre[0]
  let gardee = donneesGardee
  const supprimees = []
  const deplacements = []
  const sansSim = []
  const anciennes = Array.isArray(gardee.anciennesFiches) ? [...gardee.anciennesFiches] : []

  for (const { id: sourceId, ...donnees } of ordre.slice(1)) {
    supprimees.push(sourceId)
    anciennes.push(sourceId, ...(Array.isArray(donnees.anciennesFiches) ? donnees.anciennesFiches : []))
    const utiles = simsUtiles(donnees)
      .map((sim, rang) => ({ sim, rang }))
      .sort((a, b) => dateTriable(a.sim.dateAjout).localeCompare(dateTriable(b.sim.dateAjout)) || a.rang - b.rang)
      .map(({ sim }) => sim)
    if (utiles.length === 0) {
      sansSim.push(sourceId)
      continue
    }

    let source = donnees
    utiles.forEach((sim, i) => {
      const retrait = appliquerGeste(source, { action: 'retirer', simId: sim.id })
      const simId = nouvelId()
      const { avant } = retrait
      const ajout = appliquerGeste(gardee, {
        action: 'ajouter',
        simId,
        // En chiffres seuls, comme `deplacerSim` : une vieille fiche écrite
        // « 70-12-34-56 » se réunit aussi (relecture de la branche, I4).
        sim: { codeAgent: chiffres(avant.codeAgent), numeroAgent: chiffres(avant.numeroAgent), localite: avant.localite, agentCommercial: avant.agentCommercial },
        dateAjout: avant.dateAjout,
      }, { boutique: { storeId: avant.registeredStoreId, storeName: avant.registeredStoreName } })
      source = retrait.fiche
      gardee = ajout.fiche
      deplacements.push({ sourceId, sourceSimId: sim.id, simId, avant, apres: ajout.apres, derniere: i === utiles.length - 1 })
    })
  }

  for (const [champ, { vide, utilisable }] of Object.entries(CHAMPS_PERSONNE)) {
    if (!vide(gardee[champ])) continue
    const autre = ordre.slice(1).find((f) => utilisable(f[champ], exclues))
    if (autre) gardee = { ...gardee, [champ]: texte(autre[champ]) }
  }

  const { gardes, enTrop } = numerosReunis(ordre, { exclues })
  if (gardes.length > 0) {
    gardee = { ...gardee, numeroPersonnel: gardes[0] }
    if (gardes.length > 1 || Array.isArray(gardee.autresNumerosPersonnels)) gardee = { ...gardee, autresNumerosPersonnels: gardes.slice(1) }
  }

  gardee = { ...gardee, anciennesFiches: [...new Set(anciennes)].filter((id) => id !== gardeeId) }
  return { gardee, supprimees, deplacements, sansSim, numerosEnTrop: enTrop }
}

// ─── Le rapport ──────────────────────────────────────────────────────────────

export const COLONNES_RAPPORT = Object.freeze([
  'groupe', 'fiche', 'gardee', 'nom', 'prenom', 'identite', 'numerosPersonnels', 'sims', 'boutique',
  'operations', 'nonTerminees', 'liaisons', 'signaux', 'valider',
])

const BOM = String.fromCharCode(0xfeff)
const SEPARATEUR = ';'
const FIN_DE_LIGNE = '\r\n'

/**
 * Une case de tableur.
 *
 * ⚠ UNE FORMULE EST DÉSARMÉE. Le rapport s'ouvre dans Excel, et un nom saisi
 *   « =… » s'y exécuterait : une apostrophe en tête le garde en texte.
 */
function caseCsv(valeur) {
  let v = String(valeur ?? '')
  if (/^[=+\-@]/.test(v)) v = `'${v}`
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

const ligneCsv = (valeurs) => valeurs.map(caseCsv).join(SEPARATEUR)

/**
 * Le rapport pour l'utilisateur : une ligne par fiche, groupées, la gardée
 * d'abord. Les signaux et blocages du groupe sont sur la ligne gardée, et
 * c'est là que se valide le groupe : `oui` dans `valider`.
 *
 * @param {Array<{id: string, fiches: object[], gardeeId: string, signaux: string[], blocages: string[], operations: Map<string, number>, nonTerminees: Map<string, number>, liaisons: Map<string, Set<string>>}>} groupesAnalyses
 * @returns {string}  UTF-8 avec BOM, séparé par « ; », pour Excel
 */
export function rapportCsv(groupesAnalyses) {
  const lignes = [ligneCsv(COLONNES_RAPPORT)]
  for (const g of groupesAnalyses) {
    const commentaire = [...g.signaux, ...g.blocages.map((b) => `BLOQUÉ : ${b}`)].join(' | ')
    for (const f of ordreFusion(g.fiches, g.gardeeId)) {
      const gardee = f.id === g.gardeeId
      lignes.push(ligneCsv([
        g.id, f.id, gardee ? 'oui' : '', texte(f.nom), texte(f.prenom), texte(f.numeroIdentite),
        numerosPersonnelsDe(f).join(' / '),
        simsUtiles(f).map((sim) => sim.codeAgent || sim.numeroAgent).join(' / '),
        texte(f.registeredStoreName) || texte(f.registeredStoreId),
        g.operations?.get(f.id) ?? 0,
        g.nonTerminees?.get(f.id) ?? 0,
        [...(g.liaisons?.get(f.id) ?? [])].join(' / '),
        gardee ? commentaire : '',
        '',
      ]))
    }
  }
  return BOM + lignes.join(FIN_DE_LIGNE) + FIN_DE_LIGNE
}

/** Les clés écartées comme remplissage, pour que l'utilisateur les voie. */
export function ecartesCsv(ecartees) {
  const lignes = [ligneCsv(['cle', 'fiches', 'nomsDistincts']), ...ecartees.map((e) => ligneCsv([e.cle, e.fiches, e.nomsDistincts]))]
  return BOM + lignes.join(FIN_DE_LIGNE) + FIN_DE_LIGNE
}

/** Les lignes d'un tableur, guillemets respectés. Le séparateur est lu sur l'en-tête. */
function lireCsv(contenu) {
  const brut = String(contenu ?? '').replace(new RegExp(`^${BOM}`), '')
  const premiereLigne = brut.split(/\r?\n/, 1)[0]
  const separateur = premiereLigne.includes(';') ? ';' : ','
  const lignes = []
  let ligne = []
  let valeur = ''
  let entreGuillemets = false
  for (let i = 0; i < brut.length; i += 1) {
    const c = brut[i]
    if (entreGuillemets) {
      if (c === '"' && brut[i + 1] === '"') { valeur += '"'; i += 1 }
      else if (c === '"') entreGuillemets = false
      else valeur += c
    } else if (c === '"') entreGuillemets = true
    else if (c === separateur) { ligne.push(valeur); valeur = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && brut[i + 1] === '\n') i += 1
      ligne.push(valeur)
      lignes.push(ligne)
      ligne = []
      valeur = ''
    } else valeur += c
  }
  if (valeur !== '' || ligne.length > 0) { ligne.push(valeur); lignes.push(ligne) }
  return lignes.filter((l) => l.some((v) => v.trim() !== ''))
}

/**
 * Ce que dit le tableur de chaque groupe : validé (`oui` dans `valider` sur
 * une ligne gardée, casse et espaces ignorés), et les fiches que la colonne
 * `gardee` désigne. La fusion refuse un groupe dont la gardée a été déplacée
 * dans le tableur : elle garderait sans le dire une autre fiche que celle que
 * l'utilisateur a choisie (relecture de la branche, M4).
 *
 * @param {string} contenu  le tableur, tel qu'Excel l'a enregistré
 * @returns {Map<string, {valide: boolean, gardees: string[]}>}
 */
export function lireValidations(contenu) {
  const [entete = [], ...lignes] = lireCsv(contenu)
  const colonne = (nom) => entete.findIndex((c) => c.trim() === nom)
  const [iGroupe, iFiche, iGardee, iValider] = [colonne('groupe'), colonne('fiche'), colonne('gardee'), colonne('valider')]
  const validations = new Map()
  if (iGroupe < 0 || iFiche < 0 || iGardee < 0 || iValider < 0) return validations
  const oui = (v) => String(v ?? '').trim().toLowerCase() === 'oui'
  for (const ligne of lignes) {
    if (!oui(ligne[iGardee])) continue
    const groupe = String(ligne[iGroupe] ?? '').trim()
    if (!validations.has(groupe)) validations.set(groupe, { valide: false, gardees: [] })
    const v = validations.get(groupe)
    v.gardees.push(String(ligne[iFiche] ?? '').trim())
    if (oui(ligne[iValider])) v.valide = true
  }
  return validations
}

/** Les groupes validés. Un `oui` ailleurs que sur une ligne gardée ne compte pas. */
export function groupesValides(contenu) {
  return new Set([...lireValidations(contenu)].filter(([, v]) => v.valide).map(([groupe]) => groupe))
}

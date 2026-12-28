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
 *
 * LA RÈGLE DE LA SIM (décision de l'utilisateur, 2026-12-19)
 * ──────────────────────────────────────────────────────────
 * Une SIM commune relie aussi deux fiches. La première fusion a abandonné 26
 * groupes dont une SIM était aussi sur une fiche sans même identité ni même
 * numéro — sans doute un vieux doublon d'avant le garde-fou. La SIM en double
 * est réunie en une, et le rapport nomme les fiches que seule une SIM
 * rattache à la gardée.
 *
 * ⚠ UNE SIM COMMUNE N'EST PAS TOUJOURS UNE MÊME PERSONNE. L'arbitrage
 *   d'octobre (`arbitrageCodesAgent.mjs`) a vu des codes mal saisis et des
 *   commerces passés de main : deux noms sous un même code. D'où le signal, et
 *   la validation groupe par groupe — jamais en bloc pour ces groupes-là.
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

/** Les clés de la règle A : `id:<pièce>`, et `tel:<8 chiffres>` par numéro personnel. */
function clesIdentite(fiche) {
  const cles = new Set()
  const identite = cleNumeroIdentite(fiche?.numeroIdentite)
  if (identite) cles.add(`id:${identite}`)
  for (const numero of numerosPersonnelsDe(fiche)) {
    for (const cle of clesNumerosPersonnels(numero)) cles.add(`tel:${cle}`)
  }
  return [...cles]
}

/** Le code et le numéro d'une SIM, en chiffres seuls, ceux qui existent. */
const identifiantsDeSim = (sim) => [chiffres(sim?.codeAgent), chiffres(sim?.numeroAgent)].filter(Boolean)

/**
 * Un vrai code (7 chiffres) ou numéro agent (8) : pas « 0 », pas « 00000000 ».
 * Comme une identité ou un numéro personnel, une valeur de remplissage ne
 * relie personne, même sous le seuil (relecture de la règle de la SIM, I1).
 */
const identifiantRetenu = (c) => c.length >= 7 && !/^(\d)\1*$/.test(c)

/**
 * Les SIM d'une fiche telles que la caisse les lit (`simsDe`), plus
 * `identifiantsAgent`, qui nomme toutes celles d'une fiche à plusieurs SIM.
 *
 * ⚠ L'ANCIEN `orange` SEULEMENT LÀ OÙ `champsAgentFiche` LE LIT : sur une fiche
 *   qui n'a ni `codeAgent` ni `numeroAgent`. Ailleurs, il pourrait nommer une
 *   SIM que la fiche n'a plus, et réunir deux personnes (relecture, M4). La
 *   fusion, qui l'interroge partout, abandonnerait alors le groupe : l'échec
 *   sûr.
 */
function clesSim(fiche) {
  const valeurs = [
    ...simsUtiles(fiche).flatMap(identifiantsDeSim),
    ...(Array.isArray(fiche?.identifiantsAgent) ? fiche.identifiantsAgent.map(chiffres) : []),
  ]
  return [...new Set(valeurs.filter(identifiantRetenu))].map((c) => `sim:${c}`)
}

/**
 * Les clés d'une fiche : `id:<pièce>` pour l'identité, `tel:<8 chiffres>` pour
 * chaque numéro personnel (une case « A / B » en porte deux), puis
 * `sim:<chiffres>` pour chaque code et numéro agent.
 *
 * @param {object} fiche
 * @returns {string[]}
 */
export function clesPersonne(fiche) {
  return [...clesIdentite(fiche), ...clesSim(fiche)]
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
 * Les fiches reliées de proche en proche par une clé non écartée, seules
 * comprises : une liste par composante.
 *
 * @param {Array<{id: string}>} fiches
 * @param {(fiche: object) => string[]} clesDe
 * @param {Set<string>} exclues
 * @returns {object[][]}
 */
function composantes(fiches, clesDe, exclues) {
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
    for (const cle of clesDe(fiche)) {
      if (exclues.has(cle)) continue
      if (premierPorteur.has(cle)) unir(premierPorteur.get(cle), fiche.id)
      else premierPorteur.set(cle, fiche.id)
    }
  }

  const parRacine = new Map()
  for (const id of fichesParId.keys()) {
    const r = racine(id)
    if (!parRacine.has(r)) parRacine.set(r, [])
    parRacine.get(r).push(fichesParId.get(id))
  }
  return [...parRacine.values()]
}

/**
 * Les groupes de fiches d'une même personne : reliées de proche en proche par
 * une clé non écartée. A et B partagent un numéro, B et C une identité, C et D
 * une SIM : A, B, C et D forment un groupe.
 *
 * L'identifiant d'un groupe ne dépend que de ses fiches : le rapport et la
 * fusion, lancés à des moments différents, parlent du même groupe.
 *
 * @param {Array<{id: string}>} fiches
 * @param {{exclues?: Set<string>}} options
 * @returns {Array<{id: string, fiches: object[]}>}
 */
export function grouperPersonnes(fiches = [], { exclues = new Set() } = {}) {
  return composantes(fiches, clesPersonne, exclues)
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
  // La règle de la SIM, plus large que la règle A : l'utilisateur voit quelles
  // fiches n'ont avec la gardée ni identité ni numéro personnel en commun.
  const avecLaGardee = composantes(fiches, clesIdentite, exclues).find((membres) => membres.some((f) => f.id === gardeeId))
  const rattachees = fiches.filter((f) => !avecLaGardee.includes(f)).map((f) => f.id)
  if (identites.size > 1 && relie) signaux.push('Identités différentes et liaison Oxygen active : un compte Oxygen verrait l’activité d’une autre personne')
  // Le même échec par l'autre chemin (relecture de la règle de la SIM, I2) :
  // si la SIM commune n'est pas la même personne, le compte relié verrait
  // l'activité des SIM de l'autre.
  if (rattachees.length > 0 && relie) signaux.push('Fiches rattachées par une SIM seulement et liaison Oxygen active : un compte Oxygen verrait l’activité d’une autre personne')
  if (identites.size > 1) signaux.push('Identités différentes : sans doute deux personnes')
  if (rattachees.length > 0) signaux.push(`Rattachées à la gardée par une SIM seulement (ni même identité, ni même numéro personnel) : ${rattachees.join(', ')}`)
  if (new Set(fiches.map(nomComplet)).size > 1) signaux.push('Noms différents')
  for (const fiche of fiches) {
    const racines = annotationsDansLeNom(nomAffiche(fiche))
    if (racines.length > 0) signaux.push(`Consigne dans le nom : ${nomAffiche(fiche)} (${racines.join(', ')})`)
  }
  // Vérifier mon compte (spec 2026-12-23) : la fusion ne sait pas réunir deux
  // lectures de CNIB ni deux jeux de positions. Bloqué, plutôt que perdu.
  if (fiches.some((f) => f.oxygen !== undefined)) blocages.push('Bloc Oxygen : une fiche a déjà une lecture de CNIB ou des positions')
  const { enTrop } = numerosReunis(ordreFusion(fiches, gardeeId), { exclues })
  if (enTrop.length > 0) signaux.push(`Plus de ${MAX_NUMEROS_PERSONNELS} numéros personnels : ${enTrop.join(', ')}`)
  const attente = fiches.filter((f) => f.id !== gardeeId).reduce((n, f) => n + (nonTerminees.get(f.id) ?? 0), 0)
  if (attente > 0) signaux.push(`Non terminées sur une fiche à supprimer : ${attente}`)
  // L'agent relié à une fiche supprimée ne peut plus rien demander tant que
  // son patron ne s'est pas relié à la gardée (relecture de la branche, M10).
  for (const fiche of fiches) {
    if (fiche.id !== gardeeId && (liaisons.get(fiche.id)?.size ?? 0) > 0) signaux.push(`Liaison Oxygen active sur une fiche à supprimer : ${fiche.id}`)
  }

  // Une SIM en double est réunie en une (règle de la SIM) : elle ne compte
  // qu'une fois, et se signale au lieu de bloquer.
  const porteurs = new Map()
  const boutiques = new Map()
  const remplissage = new Set()
  let nombreSims = 0
  for (const fiche of fiches) {
    for (const sim of simsUtiles(fiche)) {
      const identifiants = identifiantsDeSim(sim)
      if (!identifiants.some((identifiant) => porteurs.has(identifiant))) nombreSims += 1
      for (const identifiant of identifiants) {
        if (!porteurs.has(identifiant)) porteurs.set(identifiant, new Set())
        porteurs.get(identifiant).add(fiche.id)
        if (!boutiques.has(identifiant)) boutiques.set(identifiant, new Set())
        if (texte(sim.registeredStoreId)) boutiques.get(identifiant).add(texte(sim.registeredStoreId))
        // Portée aussi hors du groupe : `refuserHorsDuGroupe` l'abandonnerait
        // (relecture, M3). Sur la gardée, elle ne bouge pas.
        if (fiche.id !== gardeeId && exclues.has(`sim:${identifiant}`)) remplissage.add(identifiant)
      }
    }
  }
  const doubles = [...porteurs.entries()].filter(([, ids]) => ids.size > 1).map(([identifiant]) => identifiant).sort()

  // La limite d'un `in` : l'historique lit la gardée et ses anciennes fiches.
  if (fiches.length > MAX_FICHES_PAR_GROUPE) blocages.push(`Plus de ${MAX_FICHES_PAR_GROUPE} fiches (${fiches.length})`)
  if (nombreSims > MAX_SIMS) blocages.push(`Plus de ${MAX_SIMS} SIM (${nombreSims})`)
  if (remplissage.size > 0) blocages.push(`SIM portée aussi par beaucoup d’autres fiches (remplissage) : ${[...remplissage].sort().join(', ')}`)
  const comptes = new Set(fiches.flatMap((f) => [...(liaisons.get(f.id) ?? [])]))
  if (comptes.size > 1) blocages.push('Liaisons Oxygen de comptes différents')

  let essai = null
  if (blocages.length === 0) {
    let n = 0
    try {
      essai = reunirGroupe(fiches, gardeeId, { nouvelId: () => `essai${++n}`, exclues })
    } catch (erreur) {
      blocages.push(`Fusion impossible : ${erreur.message}`)
    }
  }
  // La boutique décide qui peut retirer la SIM : une seule des deux la garde
  // (relecture, I3). Un second code garde la sienne : seules comptent les SIM
  // que l'essai a réunies en une.
  const enUne = essai ? essai.reunies : doubles
  const deuxBoutiques = enUne.filter((identifiant) => boutiques.get(identifiant).size > 1)
  if (deuxBoutiques.length > 0) signaux.push(`Même SIM enregistrée par plusieurs boutiques, une seule la gardera : ${deuxBoutiques.join(', ')}`)
  // « Réunie en une » seulement si le groupe peut l'être (relecture, M5), et
  // d'après ce que l'essai a réuni : un même numéro sous deux codes n'est pas
  // réuni en une, il devient un second code (27 décembre).
  if (essai) {
    if (essai.reunies.length > 0) signaux.push(`Même SIM sur plusieurs fiches, réunie en une : ${essai.reunies.join(', ')}`)
    if (essai.secondsCodes.length > 0) signaux.push(`Même numéro agent sous un autre code : ce code devient une SIM à part : ${essai.secondsCodes.join(', ')}`)
  } else if (doubles.length > 0) {
    signaux.push(`Même SIM sur plusieurs fiches : ${doubles.join(', ')}`)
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

const CHAMPS_SIM = Object.freeze(['codeAgent', 'numeroAgent'])
/** Ce qu'une copie de la SIM apporte à l'autre quand il lui manque (relecture, I3). */
const CHAMPS_TEXTE_SIM = Object.freeze(['localite', 'agentCommercial'])

/** Le message dit le cas, jamais la SIM : c'est un numéro (relecture, M7). */
const simEnDouble = (message) => Object.assign(new Error(`${message} : à réunir à la main`), { code: 'SIM_EN_DOUBLE' })

/** La localité et le commercial que `sim` apporte à `existante`, sans toucher au code ni au numéro. */
const texteQuiManque = (sim, existante) => Object.fromEntries(
  CHAMPS_TEXTE_SIM.filter((champ) => texte(sim[champ]) && !texte(existante[champ])).map((champ) => [champ, texte(sim[champ])]),
)

/**
 * Ce que devient `sim` en arrivant sur la gardée :
 *   - `null` : aucune SIM de la gardée ne l'est, elle est ajoutée ;
 *   - `{ existante, manque }` : c'est déjà `existante`, qui reçoit ce qui lui manque ;
 *   - `{ secondCode: true }` : le numéro est déjà sur la gardée, sous un autre
 *     code ; ce code est ajouté comme une SIM à part, sans le numéro.
 *
 * ⚠ COMPLÉTER, JAMAIS REMPLACER. Une vieille fiche n'a que le code, la récente
 *   a le code et le numéro (26 groupes abandonnés le 19 décembre) : la SIM
 *   gardée reçoit le numéro, la localité ou le commercial qui lui manque. Sa
 *   boutique et sa date restent.
 *
 * ⚠ UN MÊME NUMÉRO SOUS DEUX CODES : UN SECOND CODE AGENT (décision de
 *   l'utilisateur du 27 décembre, « si code différent alors ça devient un
 *   deuxième code agent ») — 250 des 255 groupes bloqués. Le numéro reste sur
 *   la SIM de la gardée, il n'est pas écrit deux fois : la caisse refuse un
 *   même identifiant sur deux SIM.
 *
 * ⚠ UN NUMÉRO TAPÉ DANS LA CASE DU CODE : LA MÊME SIM. Tout ce que porte `sim`
 *   est déjà sur une SIM de la gardée, rangé autrement : rien n'est recopié,
 *   ni ajouté.
 *
 * Restent refusés, faute de décision : un même code sous deux numéros, et une
 * SIM qui en recouvre deux de la gardée sans être un second code déjà réuni.
 */
function simDejaSurLaGardee(gardee, sim) {
  const identifiants = identifiantsDeSim(sim)
  const memes = simsDe(gardee).filter((s) => identifiantsDeSim(s).some((identifiant) => identifiants.includes(identifiant)))
  if (memes.length === 0) return null
  if (memes.length > 1) {
    // Le même couple qu'un second code déjà réuni : son code est sur la SIM
    // ajoutée (sans numéro), son numéro sur celle de la gardée.
    const parCode = memes.find((s) => chiffres(sim.codeAgent) && chiffres(s.codeAgent) === chiffres(sim.codeAgent) && !chiffres(s.numeroAgent))
    const parNumero = memes.find((s) => chiffres(sim.numeroAgent) && chiffres(s.numeroAgent) === chiffres(sim.numeroAgent))
    if (memes.length === 2 && parCode && parNumero && parCode !== parNumero) return { existante: parCode, manque: texteQuiManque(sim, parCode) }
    throw simEnDouble('une SIM correspond à deux SIM de la fiche gardée')
  }
  const [existante] = memes
  if (!CHAMPS_SIM.some((champ) => chiffres(sim[champ]) && chiffres(sim[champ]) === chiffres(existante[champ]))) {
    if (identifiants.every((identifiant) => identifiantsDeSim(existante).includes(identifiant))) return { existante, manque: texteQuiManque(sim, existante) }
    throw simEnDouble('un code agent est le numéro agent d’une autre fiche')
  }
  const contraires = CHAMPS_SIM.filter((champ) => chiffres(sim[champ]) && chiffres(existante[champ]) && chiffres(sim[champ]) !== chiffres(existante[champ]))
  // Un seul champ contraire, le code : le numéro est donc le même.
  if (contraires.length === 1 && contraires[0] === 'codeAgent') return { secondCode: true }
  if (contraires.length > 0) throw simEnDouble('une même SIM a un code ou un numéro différent sur deux fiches')
  const manque = {
    ...Object.fromEntries(CHAMPS_SIM.filter((champ) => chiffres(sim[champ]) && !chiffres(existante[champ])).map((champ) => [champ, chiffres(sim[champ])])),
    ...texteQuiManque(sim, existante),
  }
  return { existante, manque }
}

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
 * ⚠ UNE SIM DÉJÀ SUR LA GARDÉE N'Y EST PAS AJOUTÉE UNE SECONDE FOIS (règle de
 *   la SIM). Son départ reste un déplacement, vers la SIM existante
 *   (`doublon: true`) : le journal le dit, et Oxygen voit la SIM quitter la
 *   fiche supprimée comme les autres.
 *
 * ⚠ UN SECOND CODE EST UNE SIM AJOUTÉE, PAS UN DOUBLON (27 décembre). Son
 *   départ est un déplacement ordinaire vers une SIM nouvelle, sans le numéro
 *   que la gardée porte déjà : l'annulation la retire comme les autres.
 *
 * Lève l'erreur de `appliquerGeste` telle quelle (`TROP_DE_SIM`,
 * `SIM_INVALIDE`…), ou `SIM_EN_DOUBLE` : le script abandonne alors le groupe.
 *
 * @param {Array<{id: string}>} fiches
 * @param {string} gardeeId
 * @param {{nouvelId: () => string, exclues?: Set<string>}} options  l'identifiant de chaque SIM ajoutée ; les clés de remplissage
 * @returns {{gardee: object, supprimees: string[], deplacements: Array<{sourceId: string, sourceSimId: string, simId: string, avant: object, apres: object, derniere: boolean, doublon?: true}>, sansSim: string[], numerosEnTrop: string[], reunies: string[], secondsCodes: string[]}}
 *   `reunies` : les identifiants réunis à une SIM de la gardée ; `secondsCodes` : les codes devenus une SIM à part (pour le rapport)
 */
export function reunirGroupe(fiches, gardeeId, { nouvelId, exclues = new Set() }) {
  // ⚠ RELU À L'EXÉCUTION, PAS SEULEMENT AU RAPPORT : un bloc Oxygen apparu
  //   depuis (une lecture de CNIB, des positions) ne se fusionne pas.
  if (fiches.some((f) => f.oxygen !== undefined)) {
    throw Object.assign(new Error('Bloc Oxygen : une fiche a déjà une lecture de CNIB ou des positions'), { code: 'BLOC_OXYGEN' })
  }
  const ordre = ordreFusion(fiches, gardeeId)
  const { id: _gardeeId, ...donneesGardee } = ordre[0]
  let gardee = donneesGardee
  const supprimees = []
  const deplacements = []
  const sansSim = []
  // Pour le rapport : les identifiants réunis à une SIM de la gardée, et les
  // seconds codes devenus une SIM à part.
  const reunies = []
  const secondsCodes = []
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
      const { avant } = retrait
      source = retrait.fiche
      const derniere = i === utiles.length - 1
      const double = simDejaSurLaGardee(gardee, avant)
      if (double?.existante) {
        const { existante, manque } = double
        const complete = Object.keys(manque).length > 0 ? appliquerGeste(gardee, { action: 'modifier', simId: existante.id, sim: manque }) : null
        gardee = complete?.fiche ?? gardee
        deplacements.push({ sourceId, sourceSimId: sim.id, simId: existante.id, avant, apres: complete?.apres ?? existante, derniere, doublon: true })
        reunies.push(...identifiantsDeSim(avant).filter((identifiant) => identifiantsDeSim(existante).includes(identifiant)))
        return
      }
      const simId = nouvelId()
      const ajout = appliquerGeste(gardee, {
        action: 'ajouter',
        simId,
        // En chiffres seuls, comme `deplacerSim` : une vieille fiche écrite
        // « 70-12-34-56 » se réunit aussi (relecture de la branche, I4). Un
        // second code part sans le numéro, resté sur la SIM de la gardée.
        sim: {
          codeAgent: chiffres(avant.codeAgent),
          numeroAgent: double?.secondCode ? '' : chiffres(avant.numeroAgent),
          localite: avant.localite,
          agentCommercial: avant.agentCommercial,
        },
        dateAjout: avant.dateAjout,
      }, { boutique: { storeId: avant.registeredStoreId, storeName: avant.registeredStoreName } })
      gardee = ajout.fiche
      deplacements.push({ sourceId, sourceSimId: sim.id, simId, avant, apres: ajout.apres, derniere })
      if (double?.secondCode) secondsCodes.push(chiffres(avant.codeAgent))
    })
  }

  for (const [champ, { vide, utilisable }] of Object.entries(CHAMPS_PERSONNE)) {
    if (!vide(gardee[champ])) continue
    const autre = ordre.slice(1).find((f) => utilisable(f[champ], exclues))
    if (autre) gardee = { ...gardee, [champ]: texte(autre[champ]) }
  }

  // La personne à prévenir (contrat Oxygen v11) : le nom et le numéro vont
  // ensemble, jamais l'un d'une fiche et l'autre d'une autre.
  if (!gardee.personneAPrevenir) {
    const autre = ordre.slice(1).find((f) => f.personneAPrevenir)
    if (autre) gardee = { ...gardee, personneAPrevenir: autre.personneAPrevenir }
  }

  const { gardes, enTrop } = numerosReunis(ordre, { exclues })
  if (gardes.length > 0) {
    gardee = { ...gardee, numeroPersonnel: gardes[0] }
    if (gardes.length > 1 || Array.isArray(gardee.autresNumerosPersonnels)) gardee = { ...gardee, autresNumerosPersonnels: gardes.slice(1) }
  }

  gardee = { ...gardee, anciennesFiches: [...new Set(anciennes)].filter((id) => id !== gardeeId) }
  const tries = (liste) => [...new Set(liste)].sort()
  return { gardee, supprimees, deplacements, sansSim, numerosEnTrop: enTrop, reunies: tries(reunies), secondsCodes: tries(secondsCodes) }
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
 * Une SIM au rapport : son code, puis « n° » et son numéro (27 décembre :
 * l'utilisateur tranche sur le numéro, que la colonne taisait). Pas de
 * parenthèses : Excel lirait « (70445566) » comme un nombre négatif.
 */
const simAuRapport = (sim) => [texte(sim.codeAgent), texte(sim.numeroAgent) && `n° ${texte(sim.numeroAgent)}`].filter(Boolean).join(' ')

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
        simsUtiles(f).map(simAuRapport).join(' / '),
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

/**
 * simsFiche.js — une fiche par agent, avec toutes ses SIM.
 *
 * CE QUE CE FICHIER RÉSOUT
 * ────────────────────────
 * Un agent qui tient plusieurs SIM avait une fiche par SIM : plusieurs clients
 * pour une seule personne. Désormais une fiche porte la personne une fois, et
 * chaque SIM avec ce qui lui est propre — code, numéro, localité, commercial,
 * boutique qui l'a enregistrée, date (spec 2026-12-04).
 *
 * ⚠ UNE FICHE À UNE SEULE SIM NE CHANGE PAS EN BASE. C'est presque toute la
 *   base, et rien ne la réécrit : sans `sims`, ses champs d'aujourd'hui se
 *   lisent comme une SIM, d'identifiant `principale`. Même règle que
 *   `champsAgent` : le tri se fait à la lecture.
 *
 * ⚠ SUR UNE FICHE À PLUSIEURS SIM, LES CHAMPS DU HAUT SONT CEUX DE LA
 *   PRINCIPALE (la première). Un poste pas rechargé, l'annuaire, l'export et
 *   tout lecteur d'aujourd'hui y voient donc une fiche cohérente. Seul le
 *   serveur les écrit (`commandeSim`), et les règles refusent qu'un navigateur
 *   y touche.
 *
 * ⚠ CE MODULE A UNE JUMELLE : `functions/src/clients/simsFiche.js`. Les
 *   functions sont un paquet à part et ne lisent pas `src/`. L'écran applique
 *   un geste en attente avec ce module, le serveur l'applique avec l'autre :
 *   s'ils divergeaient, la caisse annoncerait ce que le serveur ne fait pas.
 *   TC-424 les fait tourner sur les mêmes cas.
 *
 * PUR : aucun React, aucun Firebase.
 */

import { champsAgent } from './agentFields.js'

/**
 * Le verrou Oxygen compte la fiche plus deux identifiants par SIM : 1 + 2 × 14
 * ≤ 30 ; les crédits du réseau, 28 codes plus la fiche ≤ 30. Quatorze est le
 * plafond : une quinzième dépasserait les deux (décision de l'utilisateur du
 * 27 décembre, « lève le maximum » ; c'était 10).
 */
export const MAX_SIMS = 14

/** `numeroPersonnel` et deux `autresNumerosPersonnels`. */
export const MAX_NUMEROS_PERSONNELS = 3

/** L'identifiant de la SIM d'une fiche qui n'a pas encore de liste. Il la suit dans `sims`. */
export const ID_SIM_PRINCIPALE = 'principale'

const CHAMPS_SAISIS = Object.freeze(['codeAgent', 'numeroAgent', 'localite', 'agentCommercial'])

/** Code et numéro : des chiffres, des espaces. */
const IDENTIFIANT_VALIDE = /^[0-9\s]{0,20}$/
const LOCALITE_MAX = 100
const COMMERCIAL_MAX = 60

const texte = (valeur) => String(valeur ?? '').trim()
const chiffres = (valeur) => texte(valeur).replace(/\D/g, '')

const refus = (code, message) => Object.assign(new Error(message), { code })

/** Une SIM aux huit champs, chacun une chaîne. */
const simPropre = (brute) => ({
  id: texte(brute?.id),
  codeAgent: texte(brute?.codeAgent),
  numeroAgent: texte(brute?.numeroAgent),
  localite: texte(brute?.localite),
  agentCommercial: texte(brute?.agentCommercial),
  registeredStoreId: texte(brute?.registeredStoreId),
  registeredStoreName: texte(brute?.registeredStoreName),
  dateAjout: texte(brute?.dateAjout),
})

export const estMultiSim = (fiche) => Array.isArray(fiche?.sims)

/**
 * Les SIM d'une fiche, la principale en premier.
 *
 * @returns {Array<{id: string, codeAgent: string, numeroAgent: string, localite: string,
 *   agentCommercial: string, registeredStoreId: string, registeredStoreName: string, dateAjout: string}>}
 */
export function simsDe(fiche) {
  if (!fiche || typeof fiche !== 'object') return []
  if (estMultiSim(fiche)) {
    return fiche.sims.filter((sim) => sim && typeof sim === 'object').map(simPropre)
  }
  return [simPropre({
    ...champsAgent(fiche),
    id: ID_SIM_PRINCIPALE,
    localite: fiche.localite,
    agentCommercial: fiche.agentCommercial,
    registeredStoreId: fiche.registeredStoreId,
    registeredStoreName: fiche.registeredStoreName,
    dateAjout: fiche.dateAjout,
  })]
}

/** Codes et numéros de toutes les SIM, en chiffres seuls, sans vides ni doublons. */
export function identifiantsAgentDe(sims = []) {
  const vus = new Set()
  for (const sim of sims) {
    for (const valeur of [sim?.codeAgent, sim?.numeroAgent]) {
      const c = chiffres(valeur)
      if (c) vus.add(c)
    }
  }
  return [...vus]
}

/** Les champs du haut d'une fiche à plusieurs SIM : ceux de la principale. */
export function miroirsDe(sims = []) {
  const principale = simPropre(sims[0])
  return {
    codeAgent: principale.codeAgent,
    numeroAgent: principale.numeroAgent,
    orange: principale.codeAgent || principale.numeroAgent,
    localite: principale.localite,
    agentCommercial: principale.agentCommercial,
    identifiantsAgent: identifiantsAgentDe(sims),
  }
}

/** Les champs qu'un geste apporte, et eux seuls : une clé absente ne change rien. */
function champsSaisis(sim) {
  const champs = {}
  for (const cle of CHAMPS_SAISIS) {
    if (sim && Object.prototype.hasOwnProperty.call(sim, cle)) champs[cle] = texte(sim[cle])
  }
  return champs
}

/**
 * ⚠ SEULS LES CHAMPS APPORTÉS SONT CONTRÔLÉS. Une vieille fiche peut porter un
 *   code écrit autrement ; corriger sa localité ne doit pas buter sur lui.
 */
function validerChamps(champs) {
  for (const cle of ['codeAgent', 'numeroAgent']) {
    if (cle in champs && !IDENTIFIANT_VALIDE.test(champs[cle])) {
      throw refus('SIM_INVALIDE', 'Code et numéro agent : des chiffres seulement.')
    }
  }
  if ((champs.localite ?? '').length > LOCALITE_MAX || (champs.agentCommercial ?? '').length > COMMERCIAL_MAX) {
    throw refus('SIM_INVALIDE', 'Localité ou commercial trop long.')
  }
}

/**
 * ⚠ UN CODE SE RANGE EN CHIFFRES SEULS. « 4082 311 » et « 4082311 » sont la
 *   même SIM ; rangés différemment, le contrôle de doublon du serveur, qui
 *   compare des chaînes, laisserait passer le second.
 */
function enChiffresSeuls(champs) {
  for (const cle of ['codeAgent', 'numeroAgent']) {
    if (cle in champs) champs[cle] = chiffres(champs[cle])
  }
  return champs
}

function validerIdentifiant(sim) {
  if (!sim.codeAgent && !sim.numeroAgent) {
    throw refus('SIM_SANS_IDENTIFIANT', 'Une SIM a besoin d’un code ou d’un numéro agent.')
  }
}

const avecSims = (fiche, sims) => ({ ...fiche, sims, ...miroirsDe(sims) })

/**
 * ⚠ UNE FICHE SANS CODE NI NUMÉRO N'A PAS DE SIM. `simsDe` lui prête une
 *   principale vide ; la SIM qui arrive (ajoutée, ou déplacée vers une fiche
 *   créée sans code — spec 2026-12-06, ajout du 2026-12-07) prend sa place au
 *   lieu de s'ajouter derrière une carte vide, et garde la localité et le
 *   commercial de la fiche quand elle n'en apporte pas.
 */
const caseVide = (fiche, sims) => (
  !estMultiSim(fiche) && sims.length === 1 && !sims[0].codeAgent && !sims[0].numeroAgent ? sims[0] : null
)

function indexDe(sims, simId) {
  const index = sims.findIndex((sim) => sim.id === texte(simId))
  if (index < 0) throw refus('SIM_INCONNUE', 'Cette SIM n’est plus sur la fiche.')
  return index
}

/**
 * Ce qu'un geste fait d'une fiche.
 *
 * @param {object} fiche   les données de la fiche
 * @param {{action: 'ajouter'|'modifier'|'retirer', simId: string, sim?: object, dateAjout?: string}} geste
 * @param {{boutique?: {storeId: string, storeName: string}}} contexte  la boutique d'une SIM ajoutée
 * @returns {{fiche: object|null, avant: object|null, apres: object|null}}  `fiche: null` : à supprimer
 */
export function appliquerGeste(fiche, geste, { boutique } = {}) {
  const sims = simsDe(fiche)

  if (geste?.action === 'ajouter') {
    const vide = caseVide(fiche, sims)
    const presentes = vide ? [] : sims
    if (presentes.length >= MAX_SIMS) throw refus('TROP_DE_SIM', `${MAX_SIMS} SIM au plus par fiche.`)
    const simId = texte(geste.simId)
    if (!simId || presentes.some((sim) => sim.id === simId)) {
      throw refus('SIM_INVALIDE', 'Identifiant de SIM invalide.')
    }
    const champs = champsSaisis(geste.sim)
    validerChamps(champs)
    enChiffresSeuls(champs)
    if (vide) {
      champs.localite = champs.localite || vide.localite
      champs.agentCommercial = champs.agentCommercial || vide.agentCommercial
    }
    const apres = simPropre({
      ...champs,
      id: simId,
      registeredStoreId: boutique?.storeId,
      registeredStoreName: boutique?.storeName,
      dateAjout: geste.dateAjout,
    })
    validerIdentifiant(apres)
    return { fiche: avecSims(fiche, [...presentes, apres]), avant: null, apres }
  }

  if (geste?.action === 'modifier') {
    const index = indexDe(sims, geste.simId)
    const champs = champsSaisis(geste.sim)
    validerChamps(champs)
    enChiffresSeuls(champs)
    const avant = sims[index]
    const apres = { ...avant, ...champs }
    validerIdentifiant(apres)

    // Une fiche à une SIM le reste : ses champs du haut SONT sa SIM.
    if (!estMultiSim(fiche)) {
      return {
        fiche: {
          ...fiche,
          codeAgent: apres.codeAgent,
          numeroAgent: apres.numeroAgent,
          orange: apres.codeAgent || apres.numeroAgent,
          localite: apres.localite,
          agentCommercial: apres.agentCommercial,
        },
        avant,
        apres,
      }
    }
    return { fiche: avecSims(fiche, sims.map((sim, i) => (i === index ? apres : sim))), avant, apres }
  }

  if (geste?.action === 'retirer') {
    const index = indexDe(sims, geste.simId)
    const avant = sims[index]
    if (sims.length === 1) return { fiche: null, avant, apres: null }
    // ⚠ UNE FICHE REVENUE À UNE SIM GARDE SA LISTE. La défaire recopierait la
    //   SIM restante dans les champs du haut, et sa boutique d'origine — qui
    //   n'est pas forcément celle de la fiche — serait perdue.
    return { fiche: avecSims(fiche, sims.filter((_, i) => i !== index)), avant, apres: null }
  }

  throw refus('GESTE_INCONNU', 'Geste inconnu.')
}

/**
 * Déplacer une SIM d'une fiche à une autre (spec 2026-12-06) : la retirer de
 * la source, l'ajouter à la cible sous un identifiant neuf — `principale`
 * existe déjà sur la cible.
 *
 * ⚠ LA SIM ENTIÈRE, QUEL QUE SOIT L'IDENTIFIANT TAPÉ. Le code et le numéro
 *   viennent toujours de la source ; la localité et le commercial, de ce que
 *   la caissière a rempli, sinon de la source. La boutique et la date sont
 *   celles du geste : la SIM change de mains.
 *
 * @param {object} source  la fiche qui porte la SIM
 * @param {object} cible   la fiche qui la reçoit
 * @param {{simId: string, sourceSimId: string, sim?: object, dateAjout?: string}} geste
 * @param {{boutique?: {storeId: string, storeName: string}}} contexte  la boutique de la caissière
 * @returns {{source: object|null, cible: object, avant: object, apres: object}}  `source: null` : à supprimer
 */
export function deplacerSim(source, cible, { simId, sourceSimId, sim = {}, dateAjout } = {}, { boutique } = {}) {
  const retrait = appliquerGeste(source, { action: 'retirer', simId: sourceSimId })
  const tape = (cle) => texte(sim?.[cle])
  const champs = {
    // En chiffres seuls : une vieille fiche écrite « 70-12-34-56 » se déplace
    // aussi, au lieu d'un refus pour un code que la caissière n'a pas tapé.
    codeAgent: chiffres(retrait.avant.codeAgent),
    numeroAgent: chiffres(retrait.avant.numeroAgent),
    localite: tape('localite') || texte(retrait.avant.localite),
    agentCommercial: tape('agentCommercial') || texte(retrait.avant.agentCommercial),
  }
  const ajout = appliquerGeste(cible, { action: 'ajouter', simId, sim: champs, dateAjout }, { boutique })
  return { source: retrait.fiche, cible: ajout.fiche, avant: retrait.avant, apres: ajout.apres }
}

/** `numeroPersonnel` puis les autres, sans vides. */
export function numerosPersonnelsDe(fiche) {
  const autres = Array.isArray(fiche?.autresNumerosPersonnels) ? fiche.autresNumerosPersonnels : []
  return [fiche?.numeroPersonnel, ...autres].map(texte).filter(Boolean)
}

/**
 * Une ligne par SIM : ce que la liste, la recherche et la saisie manipulent.
 *
 * ⚠ `id` RESTE CELUI DE LA FICHE. `preparerTransaction` en fait le `clientId`
 *   de l'opération, l'historique et le code de liaison le lisent : une SIM n'est
 *   pas un client. La clé d'une ligne est `cle`.
 *
 * ⚠ NI `sims` NI `identifiantsAgent`. L'objet choisi à la saisie est recopié
 *   tel quel sur l'opération (`client`) : la liste des SIM n'a rien à y faire.
 *
 * ⚠ `orange` EST LE CODE DE LA SIM — c'est lui qui devient le `code` de
 *   l'opération. Une fiche sans liste garde le sien, intact : c'est le chemin
 *   d'aujourd'hui, fiches d'avant la séparation comprises.
 */
export function lignesSim(fiches = []) {
  const lignes = []
  for (const fiche of fiches) {
    if (!fiche) continue
    // ⚠ NI `oxygen` (vérifier mon compte) : la ligne choisie devient le
    //   `client` de l'opération ; la CNIB et la date de naissance partiraient
    //   dans l'historique, et chez Oxygen par `lireActivite`.
    // ⚠ NI `personneAPrevenir` : un tiers, qui n'a rien à voir avec l'opération.
    const { sims: _sims, identifiantsAgent: _identifiants, oxygen: _oxygen, personneAPrevenir: _prevenir, ...personne } = fiche
    const sims = simsDe(fiche)
    const multi = estMultiSim(fiche)
    for (const sim of sims) {
      const ligne = {
        ...personne,
        codeAgent: sim.codeAgent,
        numeroAgent: sim.numeroAgent,
        localite: sim.localite,
        agentCommercial: sim.agentCommercial,
        registeredStoreId: sim.registeredStoreId,
        registeredStoreName: sim.registeredStoreName,
        dateAjout: sim.dateAjout,
        simId: sim.id,
        nbSims: sims.length,
        cle: `${fiche.id}:${sim.id}`,
        // La boutique d'origine de la FICHE : c'est elle qui supprime la fiche
        // en retirant sa dernière SIM (`boutiqueQuiRetire`).
        ficheStoreId: String(personne.registeredStoreId ?? '').trim(),
      }
      if (multi) ligne.orange = sim.codeAgent || sim.numeroAgent
      lignes.push(ligne)
    }
  }
  return lignes
}

/**
 * La SIM qui porte déjà cet identifiant, et sa fiche.
 *
 * ⚠ AU MOINS TOUT CE QUE LE SERVEUR REFUSE. Le code ou le numéro de chaque SIM
 *   et le vieux `orange` du haut, comparés en clair ET en chiffres seuls
 *   (`commandeSim`, `_refuserDoublonAgent`). Un avertissement plus permissif
 *   que le refus ferait remplir un formulaire pour le voir rejeté à la fin.
 *   L'inverse est voulu : le serveur compare des chaînes et ne voit pas
 *   « 07 33 21 09 » écrit sur une vieille fiche ; la caisse, qui a toute la
 *   liste en mémoire, le voit, et arrête le doublon avant lui.
 *
 * @param {object[]} fiches
 * @param {string} valeur
 * @param {{ficheId: string, simId: string}|null} exclu  la SIM en cours de modification
 * @param {{saufFiche?: string|null}} [options]  `saufFiche` : toute la fiche en cours de
 *   modification. La passer, plutôt qu'une liste filtrée, garde l'index de la liste.
 * @returns {{fiche: object, sim: object}|null}
 */
export function porteurDe(fiches, valeur, exclu = null, { saufFiche = null } = {}) {
  const cherchee = texte(valeur)
  if (!cherchee || !Array.isArray(fiches)) return null
  const enChiffres = chiffres(cherchee)
  const index = indexDesPorteurs(fiches)
  const entrees = [...(index.get(`t:${cherchee}`) ?? []), ...(enChiffres ? index.get(`c:${enChiffres}`) ?? [] : [])]

  // La première fiche de la liste qui porte la valeur ; dans cette fiche, une
  // SIM par son code ou son numéro, dans l'ordre, avant le vieux `orange`.
  let retenue = null
  for (const entree of entrees) {
    if (saufFiche !== null && entree.fiche.id === saufFiche) continue
    if (exclu && entree.fiche.id === exclu.ficheId && entree.sim.id === exclu.simId) continue
    if (!retenue || avantDans(entree, retenue)) retenue = entree
  }
  return retenue ? { fiche: retenue.fiche, sim: retenue.sim } : null
}

/** `a` passe-t-elle avant `b` ? Le rang de la fiche, puis une SIM avant `orange`, puis l'ordre des SIM. */
const avantDans = (a, b) => ((a.rang - b.rang) || (a.parOrange - b.parOrange) || (a.rangSim - b.rangSim)) < 0

/**
 * ⚠ UN INDEX PAR LISTE, CONSTRUIT UNE FOIS (audit du 14 décembre, PERF-06).
 *   Parcourir les ~15 700 fiches coûtait ~33 ms par valeur, et « Modifier la
 *   fiche » cherche à chaque frappe. La liste du contexte garde son identité
 *   tant qu'elle ne change pas : l'index vit avec elle (`WeakMap`), et part
 *   avec elle. Une liste ne se modifie jamais sur place ici.
 *
 * Clés : `t:` la valeur en clair, `c:` en chiffres seuls (`porteurDe` compare
 * les deux). Chaque entrée garde son rang pour rendre le même porteur que le
 * parcours.
 */
const indexParListe = new WeakMap()
function indexDesPorteurs(fiches) {
  const deja = indexParListe.get(fiches)
  if (deja) return deja
  const index = new Map()
  const ranger = (valeur, entree) => {
    for (const cle of [`t:${texte(valeur)}`, `c:${chiffres(valeur)}`]) {
      if (cle.length === 2) continue
      const liste = index.get(cle)
      if (liste) liste.push(entree)
      else index.set(cle, [entree])
    }
  }
  fiches.forEach((fiche, rang) => {
    if (!fiche || typeof fiche !== 'object') return
    const sims = simsDe(fiche)
    sims.forEach((sim, rangSim) => {
      const entree = { fiche, sim, rang, rangSim, parOrange: 0 }
      for (const v of [sim.codeAgent, sim.numeroAgent]) ranger(v, entree)
    })
    if (sims.length > 0) ranger(fiche.orange, { fiche, sim: sims[0], rang, rangSim: 0, parOrange: 1 })
  })
  indexParListe.set(fiches, index)
  return index
}

/**
 * Le porteur d'une SIM tapée, quand il est une AUTRE fiche que `ficheId` : de
 * quoi proposer « Déplacer vers cette fiche » (spec 2026-12-06). Une SIM sœur
 * de la fiche ouverte ne se déplace pas : `null`, l'alerte reste seule.
 *
 * @param {object[]} fiches
 * @param {{codeAgent?: string, numeroAgent?: string}} valeurs  ce que la caissière a tapé
 * @param {string} ficheId  la fiche ouverte
 * @returns {{fiche: object, sim: object, derniere: boolean}|null}  `derniere` : la fiche porteuse part avec elle
 */
export function porteurAilleurs(fiches, valeurs, ficheId) {
  for (const valeur of [valeurs?.codeAgent, valeurs?.numeroAgent]) {
    const porteur = porteurDe(fiches, valeur)
    if (!porteur) continue
    if (porteur.fiche.id === ficheId) return null
    return { ...porteur, derniere: simsDe(porteur.fiche).length === 1 }
  }
  return null
}

/**
 * La boutique qui peut retirer la SIM d'une ligne.
 *
 * ⚠ LA DERNIÈRE SIM SUIT LA FICHE, PAS ELLE-MÊME. La retirer supprime la fiche,
 *   et la suppression d'une fiche reste à sa boutique d'origine (spec
 *   2026-12-04, « Les gestes ») — même quand cette dernière SIM a été ajoutée
 *   par une autre boutique. `commandeSim` applique la même règle.
 *
 * @param {{nbSims: number, registeredStoreId: string, ficheStoreId?: string}} ligne
 */
export const boutiqueQuiRetire = ({ nbSims, registeredStoreId, ficheStoreId }) => (
  nbSims > 1 ? registeredStoreId : (ficheStoreId ?? registeredStoreId)
)

/** L'identifiant d'une SIM ajoutée, tiré sur l'appareil, réseau ou pas. */
export const nouvelIdSim = () => globalThis.crypto.randomUUID()

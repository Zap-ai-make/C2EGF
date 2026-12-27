/**
 * simsFiche.js — une fiche par agent, avec toutes ses SIM (côté serveur).
 *
 * ⚠ C'EST LA JUMELLE DE `src/utils/simsFiche.js`. Les functions sont un paquet
 *   à part et ne lisent pas `src/` : le module est donc recopié ici, et TC-424
 *   fait tourner les deux sur les mêmes cas. La caisse applique un geste en
 *   attente avec l'autre ; si celui-ci divergeait, elle annoncerait ce que
 *   `commandeSim` ne fait pas. Toute modification se fait dans les deux.
 *
 * Seul ce que le serveur utilise est ici : lire les SIM d'une fiche, calculer
 * ses miroirs, appliquer un geste. Le reste (lignes, porteur) est un besoin
 * d'écran.
 */

import { champsAgentFiche } from '../oxygen/liaison.js'

/** 1 + 2 × 14 ≤ 30 : le verrou Oxygen et les crédits du réseau (voir la jumelle). */
export const MAX_SIMS = 14

export const ID_SIM_PRINCIPALE = 'principale'

const CHAMPS_SAISIS = Object.freeze(['codeAgent', 'numeroAgent', 'localite', 'agentCommercial'])

const IDENTIFIANT_VALIDE = /^[0-9\s]{0,20}$/
const LOCALITE_MAX = 100
const COMMERCIAL_MAX = 60

const texte = (valeur) => String(valeur ?? '').trim()
const chiffres = (valeur) => texte(valeur).replace(/\D/g, '')

const refus = (code, message) => Object.assign(new Error(message), { code })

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

export function simsDe(fiche) {
  if (!fiche || typeof fiche !== 'object') return []
  if (estMultiSim(fiche)) {
    return fiche.sims.filter((sim) => sim && typeof sim === 'object').map(simPropre)
  }
  return [simPropre({
    ...champsAgentFiche(fiche),
    id: ID_SIM_PRINCIPALE,
    localite: fiche.localite,
    agentCommercial: fiche.agentCommercial,
    registeredStoreId: fiche.registeredStoreId,
    registeredStoreName: fiche.registeredStoreName,
    dateAjout: fiche.dateAjout,
  })]
}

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

function champsSaisis(sim) {
  const champs = {}
  for (const cle of CHAMPS_SAISIS) {
    if (sim && Object.prototype.hasOwnProperty.call(sim, cle)) champs[cle] = texte(sim[cle])
  }
  return champs
}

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

/** Voir la jumelle : une fiche sans code ni numéro reçoit sa première SIM. */
const caseVide = (fiche, sims) => (
  !estMultiSim(fiche) && sims.length === 1 && !sims[0].codeAgent && !sims[0].numeroAgent ? sims[0] : null
)

function indexDe(sims, simId) {
  const index = sims.findIndex((sim) => sim.id === texte(simId))
  if (index < 0) throw refus('SIM_INCONNUE', 'Cette SIM n’est plus sur la fiche.')
  return index
}

/** Voir la jumelle : mêmes règles, mêmes refus. */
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

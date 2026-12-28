import { collectionGroup, query } from 'firebase/firestore'
import { db } from '../config/firebase'
import { arreterBoutiquesActives, suivreBoutiquesActives } from './boutiquesActives.js'
import { resilientOnSnapshot } from './resilientOnSnapshot.js'
import { garderReserve, lireReserve, surOubli } from './reservePatron.js'
import { composerCaisses } from '../utils/caissesReseau.js'
import { agregerNonTerminees } from '../utils/nonTermineesReseau.js'

/**
 * Le réseau, en direct : la seule source de l'espace patron pour les soldes, le
 * crédit et les retraits non payés (spec 2026-12-28-patron-instantane §2).
 *
 * Trois écoutes — boutiques actives, soldes, non terminées — ouvertes au premier
 * lecteur, partagées par tous les écrans, fermées quand il n'y en a plus. Avant
 * que le serveur ait répondu, `lireReseau()` rend les chiffres de la dernière
 * ouverture, avec leur heure.
 *
 * ⚠ LE CACHE DE FIRESTORE N'EST JAMAIS SERVI COMME UN TOTAL avant la première
 *   réponse du serveur. Il contient ce que des écrans ont lu un jour : la page
 *   d'une boutique y laisse SES non terminées, et une requête sur tout le réseau
 *   les rendrait seules — un crédit faux, sans le dire. La réserve, elle, n'est
 *   écrite que d'un état complet.
 * ⚠ SANS RÉSERVE NI SERVEUR : les soldes du cache, annoncés (`depuisCache`), et le
 *   crédit en échec. C'est ce que faisait `listNetworkCaisses` hors connexion.
 * ⚠ LA RÉFÉRENCE DES « 24 H » (`luA`) EST L'OUVERTURE DES ÉCOUTES. À l'heure qu'il
 *   est, une boutique quitterait le bilan sous les yeux du patron (TC-563-04).
 * ⚠ UN TÉLÉPHONE GÈLE LES MINUTEURS D'UNE APP CACHÉE. Le retour au premier plan
 *   compare donc l'heure : au-delà de `ARRIERE_PLAN_MS`, les écoutes sont rouvertes
 *   même si le minuteur n'a pas couru.
 */

const ATTENTE_SERVEUR_MS = 10_000
const ARRIERE_PLAN_MS = 30_000
export const ENREGISTREMENT_MS = 2_000

const SOLDES = 'networkBalances'
const LIGNES = 'drafts'
const SOLDES_ILLISIBLES = 'Les soldes des boutiques n’ont pas pu être lus. Vérifiez la connexion.'

const VIDE = Object.freeze({
  // La réponse de `listNetworkCaisses`, `null` tant qu'on ne sait rien.
  caisses: null,
  caissesErreur: null,
  // La réponse de `listOutstandingDrafts`, `null` tant qu'on ne sait rien.
  dehors: null,
  dehorsEnEchec: false,
  // L'instant de référence des « 24 h », et celui où ces chiffres étaient exacts.
  luA: null,
  misAJour: null,
  enDirect: false,
  // Le serveur ne répond pas (ou plus) : hors connexion, ou wifi sans internet.
  sansServeur: false,
  // Une écoute est tombée : ce qui s'affiche ne se met plus à jour.
  echec: false,
})

const abonnes = new Set()
let etat = null
let boutiques = null
let sources = neuves()
let minuteurCache = null
let minuteurPause = null
let minuteurReserve = null
let cacheDepuis = null
// Les non terminées, décodées une fois : chemin → ligne, puis rangées par boutique.
let lignes = null
let parBoutique = null
let toutes = null

/** `docs` : la dernière réponse retenue. `confirmee` : par le serveur, depuis cette ouverture. */
function neuve() {
  return { docs: null, connue: false, confirmee: false, fraiche: false, cache: null, erreur: null, fermer: null }
}
function neuves() {
  return { boutiques: neuve(), [SOLDES]: neuve(), [LIGNES]: neuve(), ouvertes: false, delaiEcoule: false }
}

const horsLigne = () => typeof navigator !== 'undefined' && navigator.onLine === false
const cachee = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
const TROIS = ['boutiques', SOLDES, LIGNES]

function depuisReserve() {
  const reserve = lireReserve('reseau')
  if (!Array.isArray(reserve?.caisses?.caisses) || !reserve.dehors) return VIDE
  return { ...VIDE, ...reserve }
}

function publier(suivant) {
  const cles = Object.keys(suivant)
  if (etat && cles.every((cle) => Object.is(etat[cle], suivant[cle]))) return
  etat = suivant
  abonnes.forEach((rappel) => rappel())
}

const fiches = () => boutiques.map((d) => ({ storeId: d.id, name: d.data()?.name ?? null }))

/** Recalcule ce que `changees` a touché, et publie. */
function composer(changees = TROIS) {
  const avant = lireReseau()
  const s = sources
  const sansServeur = s.delaiEcoule || horsLigne()
  const suivant = { ...avant }
  const touche = (...noms) => noms.some((nom) => changees.includes(nom))

  if (s.boutiques.erreur || s[SOLDES].erreur) {
    if (!avant.caisses) suivant.caissesErreur = SOLDES_ILLISIBLES
  } else {
    suivant.caissesErreur = null
  }

  if (boutiques && s[SOLDES].connue && touche('boutiques', SOLDES)) {
    suivant.caisses = composerCaisses(boutiques, s[SOLDES].docs, { depuisCache: false })
  } else if (boutiques && !s[SOLDES].connue && s[SOLDES].cache && sansServeur && (!avant.caisses || avant.caisses.depuisCache)) {
    suivant.caisses = composerCaisses(boutiques, s[SOLDES].cache, { depuisCache: true })
    suivant.luA = avant.luA ?? Date.now()
  }

  if (boutiques && s[LIGNES].connue && touche('boutiques', LIGNES)) {
    suivant.dehors = agregerNonTerminees(fiches(), toutes)
  }
  suivant.dehorsEnEchec = !suivant.dehors && !s[LIGNES].connue && Boolean(s[LIGNES].erreur || s.boutiques.erreur || sansServeur)

  suivant.echec = TROIS.some((nom) => s[nom].erreur !== null)
  suivant.enDirect = s.ouvertes && !suivant.echec && TROIS.every((nom) => s[nom].confirmee && s[nom].fraiche)
  suivant.sansServeur = s.ouvertes && !suivant.enDirect && sansServeur
  // L'heure des chiffres : la dernière fois que tout était exact. En direct, elle
  // suit chaque réponse ; à la coupure, elle s'arrête.
  if (suivant.enDirect ? changees.length > 0 || !avant.enDirect : avant.enDirect) suivant.misAJour = cacheDepuis ?? Date.now()

  publier(suivant)
  if (suivant.enDirect) enregistrerBientot()
}

/** Un état complet seulement : ce que le serveur a confirmé depuis que l'app est ouverte. */
function enregistrer() {
  clearTimeout(minuteurReserve)
  minuteurReserve = null
  const { caisses, dehors, luA, misAJour, enDirect } = lireReseau()
  if (!toutes || !dehors || !caisses || caisses.depuisCache) return
  garderReserve('reseau', { caisses, dehors, luA, misAJour: enDirect ? Date.now() : misAJour })
}

function enregistrerBientot() {
  minuteurReserve ??= setTimeout(enregistrer, ENREGISTREMENT_MS)
}

// ⚠ SEULES LES LIGNES QUI ONT BOUGÉ SONT DÉCODÉES. Le réseau en compte des
//   centaines ; les relire toutes à chaque opération figerait un petit téléphone.
function ranger(snap, tout) {
  const poser = (d) => lignes.set(d.ref.path, { ...d.data(), id: d.id, storeId: d.ref.parent.parent?.id ?? null })
  if (tout || !lignes) {
    lignes = new Map()
    snap.docs.forEach(poser)
  } else {
    for (const { type, doc } of snap.docChanges()) {
      if (type === 'removed') lignes.delete(doc.ref.path)
      else poser(doc)
    }
  }
  toutes = [...lignes.values()]
  parBoutique = new Map()
  for (const ligne of toutes) {
    if (!parBoutique.has(ligne.storeId)) parBoutique.set(ligne.storeId, [])
    parBoutique.get(ligne.storeId).push(ligne)
  }
}

function surReponse(nom, source) {
  return (snap) => {
    if (sources[nom] !== source) return
    const duServeur = snap.metadata?.fromCache !== true
    // Avant la première réponse du serveur, le cache est mis de côté.
    if (!source.confirmee && !duServeur) {
      source.cache = snap.docs
      composer([])
      return
    }
    const premiere = !source.confirmee
    const change = premiere || snap.docChanges().length > 0
    source.erreur = null
    source.confirmee = true
    source.connue = true
    source.fraiche = duServeur
    if (change) {
      source.docs = snap.docs
      if (nom === LIGNES) ranger(snap, premiere)
    }
    if (premiere && nom === SOLDES) etat = { ...lireReseau(), luA: Date.now() }
    composer(change ? [nom] : [])
  }
}

function ecouter(nom, reprise) {
  const source = { ...neuve(), docs: reprise.docs, connue: reprise.connue }
  sources[nom] = source
  source.fermer = resilientOnSnapshot(query(collectionGroup(db, nom)), {
    snapshotOptions: { includeMetadataChanges: true },
    onNext: surReponse(nom, source),
    onError: (err) => {
      if (sources[nom] !== source) return
      source.erreur = err
      source.fraiche = false
      composer([])
    },
  })
}

function suivreLesBoutiques() {
  const source = neuve()
  sources.boutiques = source
  source.fermer = suivreBoutiquesActives({
    onNext: ({ docs, depuisServeur }) => {
      source.erreur = null
      // La liste du cache nomme les boutiques ; elle ne remplace pas la réserve.
      source.confirmee ||= depuisServeur
      source.fraiche = depuisServeur
      const change = boutiques !== docs
      boutiques = docs
      composer(change ? ['boutiques'] : [])
    },
    onError: (err) => {
      source.erreur = err
      composer([])
    },
  })
}

function ouvrir() {
  if (sources.ouvertes) return
  const precedentes = sources
  sources = { ...neuves(), ouvertes: true }
  minuteurCache = setTimeout(() => {
    sources.delaiEcoule = true
    composer([])
  }, ATTENTE_SERVEUR_MS)
  suivreLesBoutiques()
  ecouter(SOLDES, precedentes[SOLDES])
  ecouter(LIGNES, precedentes[LIGNES])
}

function fermer() {
  if (!sources.ouvertes) return
  clearTimeout(minuteurCache)
  sources.ouvertes = false
  TROIS.forEach((nom) => sources[nom].fermer?.())
  composer([])
  enregistrer()
}

function surVisibilite() {
  clearTimeout(minuteurPause)
  if (cachee()) {
    cacheDepuis ??= Date.now()
    enregistrer()
    minuteurPause = setTimeout(fermer, ARRIERE_PLAN_MS)
    return
  }
  const absence = cacheDepuis === null ? 0 : Date.now() - cacheDepuis
  if (absence >= ARRIERE_PLAN_MS) fermer()
  cacheDepuis = null
  if (abonnes.size > 0) ouvrir()
}

/** Lit le réseau en direct tant que l'abonnement est tenu. */
export function abonnerReseau(rappel) {
  abonnes.add(rappel)
  if (abonnes.size === 1) {
    document.addEventListener('visibilitychange', surVisibilite)
    if (!cachee()) ouvrir()
  }
  return () => {
    if (!abonnes.delete(rappel) || abonnes.size > 0) return
    document.removeEventListener('visibilitychange', surVisibilite)
    clearTimeout(minuteurPause)
    cacheDepuis = null
    fermer()
  }
}

/** L'état affichable, le même objet tant que rien ne change. */
export function lireReseau() {
  etat ??= depuisReserve()
  return etat
}

/** Les non terminées d'une boutique, `null` tant que le serveur n'a pas répondu. */
export function nonTermineesDe(storeId) {
  if (!parBoutique) return null
  if (!parBoutique.has(storeId)) parBoutique.set(storeId, [])
  return parBoutique.get(storeId)
}

/** Les non terminées de tout le réseau, `null` tant que le serveur n'a pas répondu. */
export const toutesNonTerminees = () => toutes

/**
 * Toutes les non terminées, après une seconde d'attente, ou `null` si le direct
 * n'est pas là. Pour un calcul qui vient de lire l'historique au serveur : une
 * opération validée juste avant a quitté les non terminées là-bas, et doit avoir
 * eu le temps de les quitter ici — sinon elle compterait deux fois.
 */
export async function nonTermineesAJour() {
  await new Promise((resolve) => { setTimeout(resolve, 1_000) })
  return lireReseau().enDirect ? toutes : null
}

/** « Réessayer » : tout est relu, les derniers chiffres restent en attendant. */
export function relancerReseau() {
  fermer()
  arreterBoutiquesActives()
  if (abonnes.size > 0) ouvrir()
  composer([])
}

surOubli(() => {
  // D'abord la mémoire : `fermer()` enregistre, et ne doit rien trouver à garder.
  boutiques = null
  lignes = null
  parBoutique = null
  toutes = null
  fermer()
  sources = neuves()
  publier(VIDE)
})

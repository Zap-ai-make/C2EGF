/**
 * pointEntreeOxygen.js — le point d'entrée privé, appelé par le serveur Oxygen.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 5, §5.2 ;
 * version 6, §10 (fiche unique, SIM partagées), avec les corrections du CRM du
 * 2026-12-05 (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md).
 *
 * QUI L'APPELLE
 * ─────────────
 * Le serveur Oxygen (une fonction Supabase), jamais un téléphone. Il présente un
 * jeton d'identité Google émis pour un compte de service DÉDIÉ, qui n'a aucun
 * rôle sur le projet sauf le droit d'appeler ce seul service (`invokerOxygen`).
 * Une requête sans ce jeton est refusée par Google AVANT d'atteindre ce code :
 * aucune instance ne démarre, aucune lecture n'est facturée.
 *
 * Ce module fait donc confiance au `compteOxygen` reçu : c'est le serveur Oxygen
 * qui a vérifié le code secret de l'agent. Il ne connaît ni code secret, ni
 * numéro de téléphone, ni appareil.
 *
 * LA FORME DES RÉPONSES, FIGÉE DES DEUX CÔTÉS
 * ───────────────────────────────────────────
 *   • un refus MÉTIER arrive toujours en 200 (`{ ok: false, raison }`) ;
 *   • tout le reste est une panne : 400 pour une demande mal formée, 403 si le
 *     profil a fermé la liaison, 500 pour l'imprévu. Oxygen dit alors
 *     « distributeur injoignable », JAMAIS « absent » — une panne prise pour une
 *     absence ferait croire à un agent qu'il n'existe pas chez nous.
 *
 * ⚠ AUCUNE LECTURE SANS BORNE. Chaque action coûte quelques lectures, et
 *   l'activité se lit par pages de 50 (docs/rester-dans-le-quota-gratuit.md).
 */

import { enMillisecondes, ligneDeDocument } from '../clients/historiqueClient.js'
import { SIEGE_REPAYMENT_ENABLED, STORE_NETWORKS } from '../config/storeProfile.js'
import { dealerDe, flotteDe } from '../boutiques/numeros.js'
import { positionPourOxygen } from '../boutiques/position.js'
import { estRembSiege } from '../storeTransactions/rembSiege.js'
import { estTransfertArgent } from '../storeTransactions/transfertArgent.js'
import { estBanque } from '../storeTransactions/banque.js'
import {
  COLLECTION_DEMANDES,
  ETATS_DEMANDE,
  LIMITE_DEMANDES,
  MODES_REMBOURSEMENT,
  NATURES_DEMANDE,
  RETENUE_DEMANDES_MS,
  TYPE_DU_SENS,
  codeReseauDeFiche,
  codeReseauDeSim,
  demandeRendue,
  demandeurRendu,
  modeDeReserve,
  plafondRemboursement,
  traceDeLaDemande,
} from './demande.js'
import {
  COLLECTION_CODES,
  COLLECTION_JOURNAL,
  COLLECTION_LIAISONS,
  OXYGEN_DU_PROFIL,
} from './genererCodeLiaison.js'
import { chiffres, cleVerrou, dansLesPeriodes, enMs, hacherCode, nomsAgentFiche, verifierCode } from './liaison.js'
import { simsDe } from '../clients/simsFiche.js'
import {
  FORMAT_CODE_SIM, clesVerrouDe, codesDeFiche, partageUneSim, refusDeNom, simDeCode, simDeLigne, simPartieDe, simsPartiesDe,
} from './simsOxygen.js'
import { departsDuJournal } from '../clients/journalSims.js'
import { COLLECTION_JOURNAL_VERIFICATION, verificationDeFiche } from '../clients/identitesClients.js'
import { identifiantsDeSim } from '../clients/verificationCompte.js'
import { lectureRecue, memePositionSim, positionsRecues, verificationGerantRecue } from './verificationOxygen.js'

/** Le compte de service qui appelle, créé dans CE projet (docs/deployer-les-functions.md §8). */
export const COMPTE_APPELANT = 'oxygen-appel'

/**
 * Qui a le droit d'appeler : le compte de service dédié du projet déployé.
 *
 * ⚠ SANS PROJET CONNU, « private », JAMAIS « public ». Le projet se lit dans
 *   l'environnement que le CLI fournit au chargement ; s'il manquait, mieux vaut
 *   un service que personne ne peut appeler qu'un service ouvert à tous.
 */
export function invokerOxygen(env = process.env) {
  let projet = env.GCLOUD_PROJECT
  if (!projet && env.FIREBASE_CONFIG) {
    try { projet = JSON.parse(env.FIREBASE_CONFIG).projectId } catch { projet = null }
  }
  return typeof projet === 'string' && /^[a-z][a-z0-9-]{4,29}$/.test(projet)
    ? [`${COMPTE_APPELANT}@${projet}.iam.gserviceaccount.com`]
    : ['private']
}

/** Une page d'activité (contrat §5.2, « pages de 50 »). */
export const PAGE_ACTIVITE = 50

/**
 * Le recouvrement d'une synchronisation à la suivante.
 *
 * `updatedAt` est l'heure de VALIDATION d'une écriture. Une transaction lancée
 * juste avant notre lecture peut valider juste après avec une heure un peu plus
 * ancienne que notre départ : repartir deux minutes plus tôt la rattrape. Le prix
 * est de relire ce qui a bougé dans ces deux minutes — quelques lignes.
 */
export const MARGE_SYNCHRO_MS = 2 * 60 * 1000

/** Les trois champs où vit un identifiant agent, comme `_refuserDoublonAgent`. */
const CHAMPS_IDENTIFIANT = Object.freeze(['codeAgent', 'numeroAgent', 'orange'])

/** Au-delà, ce n'est plus un doublon mais une donnée à corriger. Une borne de lecture. */
const MAX_FICHES = 10

// Ce qu'on tape pour se relier. Un code que le CRM a rendu (`codes`) se relit, lui, par FORMAT_CODE_SIM.
const FORMAT_IDENTIFIANT = /^\d{4,15}$/
const FORMAT_CODE = /^\d{6}$/
const FORMAT_COMPTE = /^[A-Za-z0-9_.:-]{1,128}$/
const FORMAT_LIAISON = /^[A-Za-z0-9]{1,128}$/
const FORMAT_CHEMIN = /^clients\/[^/]+\/history\/[^/]+$/

/** Parmi plusieurs refus (fiches jumelles), le plus informatif. */
const PRIORITE_REFUS = Object.freeze(['code_deja_utilise', 'code_expire', 'code_annule', 'code_incorrect'])

class DemandeInvalide extends Error {}

const invalide = (message) => { throw new DemandeInvalide(message) }
const repondre = (corps, statut = 200) => ({ statut, corps })
const fermee = () => repondre({ erreur: 'La liaison Oxygen est fermée chez ce distributeur.' }, 403)

const estObjetSimple = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype

/** Liste blanche des clés, comme `validateInputPayload` : rien d'imprévu n'entre. */
function validerCles(objet, cles) {
  const permises = new Set(cles)
  const propres = Reflect.ownKeys(objet)
  if (propres.some((k) => typeof k !== 'string' || !permises.has(k))) invalide('Champ non autorisé.')
}

const valider = (valeur, format, message) =>
  (typeof valeur === 'string' && format.test(valeur) ? valeur : invalide(message))

function validerDistributeur(corps, oxygen) {
  if (corps.distributeurId !== oxygen.distributeurId) invalide('Distributeur inconnu.')
}

const estInstant = (v) => Number.isSafeInteger(v) && v >= 0

function validerPosition(apres) {
  if (!estObjetSimple(apres)) invalide('Curseur invalide.')
  validerCles(apres, ['s', 'n', 'chemin'])
  const { s, n, chemin } = apres
  if (!Number.isSafeInteger(s) || !Number.isInteger(n) || n < 0 || n > 999_999_999) invalide('Curseur invalide.')
  valider(chemin, FORMAT_CHEMIN, 'Curseur invalide.')
  return { s, n, chemin }
}

/**
 * Le curseur d'activité, ou `null` pour un premier remplissage.
 *
 *   { mode: 'creation', synchroDepuisMs, apres }  — la suite du premier remplissage
 *   { mode: 'modification', depuisMs, apres? }    — la synchronisation
 *
 * ⚠ LA POSITION PORTE SECONDES ET NANOSECONDES. Un curseur en millisecondes
 *   perdrait les lignes de la même milliseconde aux nanosecondes inférieures,
 *   sans erreur (mesuré pour `listClientHistory`). Le chemin départage les ex
 *   æquo, et sert de curseur sans relire le document — qui peut avoir disparu.
 */
function validerCurseurActivite(curseur) {
  if (curseur === undefined || curseur === null) return null
  if (!estObjetSimple(curseur)) invalide('Curseur invalide.')
  if (curseur.mode === 'creation') {
    validerCles(curseur, ['mode', 'synchroDepuisMs', 'apres', 'debutMs'])
    if (!estInstant(curseur.synchroDepuisMs)) invalide('Curseur invalide.')
    if (curseur.debutMs !== undefined && !estInstant(curseur.debutMs)) invalide('Curseur invalide.')
    return {
      mode: 'creation',
      synchroDepuisMs: curseur.synchroDepuisMs,
      apres: validerPosition(curseur.apres),
      ...(curseur.debutMs !== undefined ? { debutMs: curseur.debutMs } : {}),
    }
  }
  if (curseur.mode === 'modification') {
    validerCles(curseur, ['mode', 'depuisMs', 'apres'])
    if (!estInstant(curseur.depuisMs)) invalide('Curseur invalide.')
    return {
      mode: 'modification',
      depuisMs: curseur.depuisMs,
      apres: curseur.apres === undefined ? null : validerPosition(curseur.apres),
    }
  }
  return invalide('Curseur invalide.')
}

/** Au plus, les SIM qu'un appel de `lireActivite` peut viser (contrat v6 §10.3). */
const MAX_CODES_LUS = 20

/**
 * Les SIM que l'appelant veut lire (v6 §10.3) : de 1 à 20 identifiants, code
 * ou numéro agent (correction B) ; `null` sans filtre.
 */
function validerCodes(codes) {
  if (codes === undefined) return null
  if (!Array.isArray(codes) || codes.length < 1 || codes.length > MAX_CODES_LUS) invalide('Codes invalides.')
  return codes.map((code) => valider(code, FORMAT_CODE_SIM, 'Codes invalides.'))
}

/**
 * Le moment d'où part le premier remplissage (v6 §10.3) ; `null` sans lui.
 *
 * ⚠ SANS CURSEUR SEULEMENT (correction D). La page suivante d'un premier
 *   remplissage en garde la borne dans son curseur (`debutMs`) : sans elle,
 *   elle redescendrait jusqu'au début des périodes.
 */
function validerDepuis(depuis, curseur) {
  if (depuis === undefined) return null
  if (curseur || !estInstant(depuis)) invalide('Depuis invalide.')
  return depuis
}

// ─── Les fiches et les codes ──────────────────────────────────────────────────

/**
 * Les fiches qui portent cet identifiant, dans l'un des trois champs, ou sur
 * une SIM qui n'est pas la principale (`identifiantsAgent`, en chiffres seuls).
 */
async function fichesPortant(t, db, identifiant) {
  const fiches = db.collection('globalClients')
  const snaps = await Promise.all([
    ...CHAMPS_IDENTIFIANT.map((champ) => t.get(fiches.where(champ, '==', identifiant).limit(MAX_FICHES))),
    t.get(fiches.where('identifiantsAgent', 'array-contains', identifiant).limit(MAX_FICHES)),
  ])
  const parId = new Map()
  for (const snap of snaps) for (const doc of snap.docs) parId.set(doc.id, doc)
  return [...parId.values()]
}

/** Ce que vaut le code saisi pour chacune de ces fiches. */
async function deciderCodes(t, db, clientIds, { code, compteOxygen, objet, maintenantMs }) {
  if (clientIds.length === 0) return []
  const refs = clientIds.map((id) => db.doc(`${COLLECTION_CODES}/${id}`))
  const snaps = await t.getAll(...refs)
  return snaps.map((snap, i) => {
    const donnees = snap.exists ? snap.data() : null
    return {
      clientId: clientIds[i],
      ref: refs[i],
      donnees,
      decision: verifierCode(donnees, { empreinte: hacherCode(clientIds[i], code), compteOxygen, objet, maintenantMs }),
    }
  })
}

const auteurDuCode = (donnees) => ({
  storeId: donnees?.storeId ?? '', storeName: donnees?.storeName ?? '', uid: donnees?.uid ?? '',
})

/**
 * Écrit ce qu'un refus doit laisser (un échec de plus, l'annulation au
 * cinquième) et rend la raison à donner.
 */
function enregistrerRefus(t, db, decisions, heure) {
  for (const { clientId, ref, donnees, decision } of decisions) {
    if (!decision.echecs) continue
    t.update(ref, { echecs: decision.echecs })
    if (decision.epuise) {
      t.set(db.collection(COLLECTION_JOURNAL).doc(), { issue: 'essais_epuises', clientId, ...auteurDuCode(donnees), heure })
    }
  }
  const raisons = new Set(decisions.map((d) => d.decision.refus))
  return PRIORITE_REFUS.find((r) => raisons.has(r)) ?? 'code_incorrect'
}

const retenue = (decisions) => decisions.find((d) => d.decision.accepte || d.decision.rejoue)

/**
 * ⚠ LA BOUTIQUE QUI A ÉMIS LE CODE, ENCORE ACTIVE (audit du 14 décembre,
 *   SEC-22). Désactivée depuis, son code ne sert plus : il est refusé comme un
 *   code annulé, une raison que le contrat connaît déjà, et n'est pas consommé.
 */
async function emettriceActive(t, db, donnees) {
  if (!donnees?.storeId) return false
  return (await t.get(db.doc(`stores/${donnees.storeId}`))).data()?.active === true
}

// ─── Les actions ──────────────────────────────────────────────────────────────

/** Rend le distributeur si une fiche porte l'identifiant. Rien d'autre. */
async function rechercher(corps, { db, oxygen }) {
  validerCles(corps, ['action', 'identifiant'])
  const identifiant = valider(corps.identifiant, FORMAT_IDENTIFIANT, 'Identifiant invalide.')
  if (!oxygen.actif) return repondre({ trouve: false })

  // Une requête après l'autre, et non les trois ensemble : la plupart des agents
  // sont trouvés par leur code agent, et chaque requête coûte au moins une lecture.
  // Une SIM qui n'est pas la principale en dernier (v6) : les autres SIM ne
  // sont que sur les fiches qui en ont plusieurs.
  const fiches = db.collection('globalClients')
  const requetes = [
    ...CHAMPS_IDENTIFIANT.map((champ) => fiches.where(champ, '==', identifiant)),
    fiches.where('identifiantsAgent', 'array-contains', identifiant),
  ]
  for (const requete of requetes) {
    const snap = await requete.limit(1).get()
    if (!snap.empty) return repondre({ trouve: true, distributeurId: oxygen.distributeurId, nom: oxygen.nom })
  }
  return repondre({ trouve: false })
}

/**
 * Le refus de nom de `relier` (contrat v6 §10.2) : le compte tient-il déjà,
 * par une liaison active, une AUTRE fiche ? Celles qui n'existent plus ne
 * comptent pas.
 *
 * ⚠ SEULEMENT UNE FOIS LE CODE RECONNU BON. Avant, n'importe qui apprendrait
 *   à quel nom est une fiche ; et le refus ne consomme pas le code.
 */
async function refusDuCompte(t, db, liaisons, compteOxygen, fiche) {
  const tenues = await t.get(liaisons.where('compteOxygen', '==', compteOxygen).where('finLe', '==', null).limit(MAX_FICHES))
  const autresIds = [...new Set(tenues.docs.map((d) => d.get('clientId')).filter((id) => id && id !== fiche.id))]
  if (autresIds.length === 0) return null
  const autres = (await t.getAll(...autresIds.map((id) => db.doc(`globalClients/${id}`))))
    .filter((snap) => snap.exists)
    .map((snap) => snap.data())
  return refusDeNom(fiche.data(), autres)
}

/**
 * Relie un compte Oxygen à la fiche du code, en une transaction.
 *
 * ⚠ LE VERROU « UN SEUL COMPTE ACTIF » SE PREND DEUX FOIS : sur la clé tirée de
 *   la fiche (le point de vente, fiches jumelles comprises), ET sur la fiche
 *   elle-même (une boutique a pu corriger son code depuis la dernière liaison).
 */
async function relier(corps, { db, Timestamp, maintenant, oxygen }) {
  validerCles(corps, ['action', 'distributeurId', 'identifiant', 'code', 'compteOxygen'])
  validerDistributeur(corps, oxygen)
  const identifiant = valider(corps.identifiant, FORMAT_IDENTIFIANT, 'Identifiant invalide.')
  const compteOxygen = valider(corps.compteOxygen, FORMAT_COMPTE, 'Compte invalide.')
  if (!oxygen.actif) return fermee()
  // Un code mal tapé n'est qu'un mauvais code : la raison métier, pas une panne.
  if (typeof corps.code !== 'string' || !FORMAT_CODE.test(corps.code)) {
    return repondre({ ok: false, raison: 'code_incorrect' })
  }

  const maintenantMs = maintenant()
  const heure = Timestamp.fromMillis(maintenantMs)
  const liaisons = db.collection(COLLECTION_LIAISONS)

  return repondre(await db.runTransaction(async (t) => {
    const fiches = await fichesPortant(t, db, identifiant)
    if (fiches.length === 0) return { ok: false, raison: 'identifiant_inconnu' }

    const decisions = await deciderCodes(t, db, fiches.map((f) => f.id), {
      code: corps.code, compteOxygen, objet: 'liaison', maintenantMs,
    })
    const gagnante = retenue(decisions)
    if (!gagnante) return { ok: false, raison: enregistrerRefus(t, db, decisions, heure) }
    if (gagnante.decision.rejoue) {
      return gagnante.donnees.resultat ?? { ok: true, liaison: gagnante.donnees.liaisonId, nom: oxygen.nom }
    }

    if (!await emettriceActive(t, db, gagnante.donnees)) return { ok: false, raison: 'code_annule' }

    const fiche = fiches.find((f) => f.id === gagnante.clientId)
    const refusNom = await refusDuCompte(t, db, liaisons, compteOxygen, fiche)
    if (refusNom) return { ok: false, raison: refusNom }

    // Le verrou v6 : la fiche et toutes ses SIM (`clesVerrou`). Les liaisons
    // d'avant n'ont que `cleVerrou` : ses deux requêtes restent.
    const cle = cleVerrou(fiche.data())
    const cles = clesVerrouDe(fiche.id, fiche.data())
    const [parCle, parFiche, parSim] = await Promise.all([
      t.get(liaisons.where('cleVerrou', '==', cle).where('finLe', '==', null)),
      t.get(liaisons.where('clientId', '==', fiche.id).where('finLe', '==', null)),
      t.get(liaisons.where('clesVerrou', 'array-contains-any', cles).where('finLe', '==', null)),
    ])
    const actives = new Map([...parCle.docs, ...parFiche.docs, ...parSim.docs].map((d) => [d.id, d]))

    // ⚠ UNE SIM PARTIE NE COUPE PAS L'ANCIEN TITULAIRE (spec 2026-12-07). Les
    //   clés d'une liaison sont figées à sa naissance : une SIM déplacée ou
    //   retirée depuis y reste. Une liaison d'une AUTRE fiche n'est fermée que
    //   si cette fiche porte encore une SIM de celle-ci — le doublon d'avant
    //   la purge. Supprimée, ou sans SIM commune, elle garde son passé.
    const autresFiches = [...new Set([...actives.values()]
      .map((d) => d.data().clientId)
      .filter((id) => id && id !== fiche.id))]
    const lues = autresFiches.length > 0 ? await t.getAll(...autresFiches.map((id) => db.doc(`globalClients/${id}`))) : []
    const partagent = new Set(lues.filter((snap) => snap.exists && partageUneSim(snap.data(), fiche.data())).map((snap) => snap.id))
    const aFermer = [...actives.values()].filter((d) => {
      const clientId = d.data().clientId
      return !clientId || clientId === fiche.id || partagent.has(clientId)
    })

    const nouvelle = liaisons.doc()
    for (const ancienne of aFermer) t.update(ancienne.ref, { finLe: heure, fermeePar: nouvelle.id })

    // L'ancien titulaire, pour qu'Oxygen le prévienne (règle 8) — pas le compte
    // qui se relie lui-même, il n'a rien à apprendre.
    const ancienCompte = aFermer
      .map((d) => d.data())
      .sort((a, b) => enMs(b.debutLe) - enMs(a.debutLe))
      .find((l) => l.compteOxygen !== compteOxygen)?.compteOxygen

    const auteur = auteurDuCode(gagnante.donnees)
    t.set(nouvelle, {
      distributeurId: oxygen.distributeurId,
      clientId: fiche.id,
      cleVerrou: cle,
      clesVerrou: cles,
      identifiant,
      compteOxygen,
      debutLe: heure,
      finLe: null,
      codeGenerePar: auteur,
    })
    // Le nom et les SIM de la fiche du code sont gardés dans `resultat` : le
    // rejeu les rend aussi.
    const resultat = {
      ok: true,
      liaison: nouvelle.id,
      nom: oxygen.nom,
      ...(ancienCompte ? { ancienCompte } : {}),
      ...nomsAgentFiche(fiche.data()),
      codes: codesDeFiche(fiche.data()),
    }
    t.update(gagnante.ref, { utiliseLe: heure, utilisePar: compteOxygen, objet: 'liaison', liaisonId: nouvelle.id, resultat })
    t.set(db.collection(COLLECTION_JOURNAL).doc(), {
      issue: 'utilise', clientId: fiche.id, ...auteur, heure, liaisonId: nouvelle.id,
    })
    return resultat
  }))
}

/**
 * Un code de liaison autorise le changement du code secret de l'agent.
 *
 * ⚠ SEULEMENT POUR UNE FICHE QUE CE COMPTE TIENT. Les codes cherchés sont ceux
 *   des fiches de ses liaisons ACTIVES : un code généré pour un autre agent ne
 *   vaut rien ici, et la liaison n'est pas touchée.
 */
async function consommerPourCodeSecret(corps, { db, Timestamp, maintenant, oxygen }) {
  validerCles(corps, ['action', 'distributeurId', 'code', 'compteOxygen'])
  validerDistributeur(corps, oxygen)
  const compteOxygen = valider(corps.compteOxygen, FORMAT_COMPTE, 'Compte invalide.')
  if (!oxygen.actif) return fermee()
  if (typeof corps.code !== 'string' || !FORMAT_CODE.test(corps.code)) {
    return repondre({ ok: false, raison: 'code_incorrect' })
  }

  const maintenantMs = maintenant()
  const heure = Timestamp.fromMillis(maintenantMs)

  return repondre(await db.runTransaction(async (t) => {
    const actives = await t.get(db.collection(COLLECTION_LIAISONS)
      .where('compteOxygen', '==', compteOxygen).where('finLe', '==', null))
    const clientIds = [...new Set(actives.docs.map((d) => d.data().clientId))]
    if (clientIds.length === 0) return { ok: false, raison: 'code_incorrect' }

    const decisions = await deciderCodes(t, db, clientIds, { code: corps.code, compteOxygen, objet: 'code_secret', maintenantMs })
    const gagnante = retenue(decisions)
    if (!gagnante) return { ok: false, raison: enregistrerRefus(t, db, decisions, heure) }
    if (gagnante.decision.rejoue) return { ok: true }
    if (!await emettriceActive(t, db, gagnante.donnees)) return { ok: false, raison: 'code_annule' }

    t.update(gagnante.ref, { utiliseLe: heure, utilisePar: compteOxygen, objet: 'code_secret', resultat: { ok: true } })
    t.set(db.collection(COLLECTION_JOURNAL).doc(), {
      issue: 'utilise_code_secret', clientId: gagnante.clientId, ...auteurDuCode(gagnante.donnees), heure,
    })
    return { ok: true }
  }))
}

const position = (doc, champ) => {
  const instant = doc.get(champ)
  return { s: instant.seconds, n: instant.nanoseconds, chemin: doc.ref.path }
}

/**
 * Une page d'historique de la fiche.
 *
 * Premier remplissage : par date de CRÉATION, la plus récente d'abord, à partir
 * du début de la première période (l'index clientId + createdAt existe déjà).
 * Ensuite : par date de MODIFICATION, la plus ancienne d'abord. Sur la date de
 * création, une non terminée validée après coup serait manquée : sa ligne
 * d'historique garde la date du brouillon.
 */
async function lirePage({ db, Timestamp }, clientId, curseur, debutMin, debutAppelMs, debutMs = null) {
  const base = db.collectionGroup('history').where('clientId', '==', clientId)

  if (curseur?.mode !== 'modification') {
    const synchroDepuisMs = curseur?.synchroDepuisMs ?? debutAppelMs - MARGE_SYNCHRO_MS
    let requete = base
      .where('createdAt', '>=', Timestamp.fromMillis(Math.max(debutMin, debutMs ?? 0)))
      .orderBy('createdAt', 'desc')
      .orderBy('__name__', 'desc')
    if (curseur?.apres) {
      requete = requete.startAfter(new Timestamp(curseur.apres.s, curseur.apres.n), db.doc(curseur.apres.chemin))
    }
    const snap = await requete.limit(PAGE_ACTIVITE + 1).get()
    const encore = snap.docs.length > PAGE_ACTIVITE
    const docs = snap.docs.slice(0, PAGE_ACTIVITE)
    return {
      docs,
      encore,
      curseur: encore
        ? { mode: 'creation', synchroDepuisMs, apres: position(docs.at(-1), 'createdAt'), ...(debutMs !== null ? { debutMs } : {}) }
        : { mode: 'modification', depuisMs: synchroDepuisMs },
    }
  }

  let requete = base
    .where('updatedAt', '>=', Timestamp.fromMillis(curseur.depuisMs))
    .orderBy('updatedAt', 'asc')
    .orderBy('__name__', 'asc')
  if (curseur.apres) {
    requete = requete.startAfter(new Timestamp(curseur.apres.s, curseur.apres.n), db.doc(curseur.apres.chemin))
  }
  const snap = await requete.limit(PAGE_ACTIVITE + 1).get()
  const encore = snap.docs.length > PAGE_ACTIVITE
  const docs = snap.docs.slice(0, PAGE_ACTIVITE)
  return {
    docs,
    encore,
    curseur: encore
      ? { mode: 'modification', depuisMs: curseur.depuisMs, apres: position(docs.at(-1), 'updatedAt') }
      : { mode: 'modification', depuisMs: debutAppelMs - MARGE_SYNCHRO_MS },
  }
}

/**
 * L'activité de la fiche, bornée aux périodes de ce compte.
 *
 * Rend à chaque appel la liste COMPLÈTE des non terminées de la période : une
 * opération change de document au cours de sa vie (validée, supprimée,
 * rouverte) et l'ancien est effacé — un effacement ne se voit dans aucune
 * requête. L'app retire donc de son cache toute non terminée absente de la
 * liste, et toute ligne d'historique qu'un `reopenedFromHistoryId` désigne.
 */
/**
 * Ce que l'historique de l'agent lit du règlement d'une ligne (contrat
 * demande-operation v10 §11.4), chaque champ seulement quand la ligne le porte.
 *
 * ⚠ `reglements` ABSENT VEUT DIRE « INCONNU », pas « aucune tranche » : les
 *   lignes d'avant la mise en service ne l'ont pas, et leurs tranches ne sont
 *   pas recopiées. `paidAmount` et `reste` restent justes.
 */
function traceDuReglement(donnees) {
  return {
    ...(donnees.paymentMethod ? { mode: donnees.paymentMethod } : {}),
    ...(donnees.demandeId ? { demandeId: donnees.demandeId } : {}),
    ...(Array.isArray(donnees.reglements)
      ? {
        reglements: donnees.reglements.map((r) => {
          const demandeur = demandeurRendu(r.demandeur)
          return { montant: r.montant, mode: r.mode, le: enMs(r.le) || null, ...(demandeur ? { demandeur } : {}) }
        }),
      }
      : {}),
  }
}

/**
 * Un « Remb. siège » tel que l'agent le lit (§11.4) : réglé dès qu'il existe.
 * Ce qui se passe entre la boutique et le siège ne le concerne pas (règle 7) :
 * liste blanche, sans reste, ni envoi, ni date d'envoi, ni caissière ; le
 * statut ne dit que « Validée », ou « Supprimée » si la boutique l'a annulé.
 */
function rembSiegeRendu(ligne, donnees) {
  const annule = Boolean(ligne.deletedAt) || ['supprimee', 'annulee'].includes(plier(donnees.statut))
  return {
    id: ligne.id,
    source: ligne.source,
    storeId: ligne.storeId,
    storeName: ligne.storeName,
    type: ligne.type,
    montant: ligne.montant,
    mode: modeDeReserve(donnees.balanceType),
    statut: annule ? 'Supprimée' : 'Validée',
    reseau: ligne.reseau,
    code: ligne.code,
    date: ligne.date,
    createdAt: ligne.createdAt,
    updatedAt: enMs(donnees.updatedAt) || null,
    deletedAt: ligne.deletedAt,
    ...(donnees.demandeId ? { demandeId: donnees.demandeId } : {}),
    ...traceDeLaDemande(donnees),
  }
}

async function lireActivite(corps, { db, Timestamp, maintenant, oxygen }) {
  validerCles(corps, ['action', 'distributeurId', 'compteOxygen', 'liaison', 'curseur', 'codes', 'depuis'])
  validerDistributeur(corps, oxygen)
  const compteOxygen = valider(corps.compteOxygen, FORMAT_COMPTE, 'Compte invalide.')
  const liaisonId = valider(corps.liaison, FORMAT_LIAISON, 'Liaison invalide.')
  const curseur = validerCurseurActivite(corps.curseur)
  const codes = validerCodes(corps.codes)
  const depuis = validerDepuis(corps.depuis, curseur)
  if (!oxygen.actif) return fermee()

  const debutAppelMs = maintenant()
  const liaisonSnap = await db.doc(`${COLLECTION_LIAISONS}/${liaisonId}`).get()
  const liaison = liaisonSnap.exists ? liaisonSnap.data() : null
  if (!liaison || liaison.compteOxygen !== compteOxygen || liaison.distributeurId !== oxygen.distributeurId) {
    return repondre({ ok: false, raison: 'liaison_inconnue' })
  }
  const remplacee = await remplacementDe(db, db, liaison, compteOxygen)
  if (remplacee) return repondre(remplacee)

  // Toutes les périodes de CE compte sur CETTE fiche — pas celles d'un autre
  // titulaire entre deux, qui restent fermées (règle 5).
  const periodes = (await db.collection(COLLECTION_LIAISONS)
    .where('compteOxygen', '==', compteOxygen)
    .where('clientId', '==', liaison.clientId)
    .get()).docs.map((d) => d.data())
  const debutMin = Math.min(...periodes.map((p) => enMs(p.debutLe)))

  // Le nom de l'agent, sur la première page seulement (contrat v5) : un
  // téléphone reconnecté ou ajouté la lit sans curseur, et sa liaison existe
  // déjà — le code consommé, `relier` ne le redira plus. Une lecture de plus,
  // pas une par page.
  // ⚠ LIAISON ACTIVE SEULEMENT. Une liaison fermée relit son passé (règle 5),
  //   mais le nom ACTUEL de la fiche n'est plus à elle : la fiche a pu changer
  //   de main (relecture de sécurité du 2026-12-03, TC-377-47).
  const avecNom = !curseur && !liaison.finLe
  // La borne d'un premier remplissage parti de `depuis`, reprise du curseur
  // sur les pages suivantes.
  const debutMs = depuis ?? curseur?.debutMs ?? null
  const [brouillons, page, fiche] = await Promise.all([
    db.collectionGroup('drafts').where('clientId', '==', liaison.clientId).get(),
    lirePage({ db, Timestamp }, liaison.clientId, curseur, debutMin, debutAppelMs, debutMs),
    avecNom || codes ? db.doc(`globalClients/${liaison.clientId}`).get() : null,
  ])
  const ficheLue = fiche?.exists ? fiche.data() : null

  // Les SIM parties (spec 2026-12-07) : retirées de la fiche, ou déplacées
  // depuis elle, d'après le journal des SIM.
  // ⚠ LU SEULEMENT QUAND IL PEUT SERVIR (relecture du plan 6, I1 : le quota).
  //   Oxygen filtre presque chaque lecture par `codes` ; relire le journal à
  //   chacune doublait son coût. Il n'est lu que sur la première page d'une
  //   liaison active — Oxygen y prend `anciennesSims` — ou quand un code
  //   demandé, une ligne ou une non terminée de la page porte un code
  //   qu'aucune SIM de la fiche ne porte.
  const horsFiche = (code) => chiffres(code) !== '' && !simDeCode(ficheLue, code)
  const journalUtile = avecNom || (codes !== null && (
    codes.some(horsFiche) || [...brouillons.docs, ...page.docs].some((d) => horsFiche(d.data()?.code))
  ))
  const parties = journalUtile ? simsPartiesDe(await departsDuJournal(db, liaison.clientId), ficheLue, debutMin) : []

  // Les SIM visées (v6 §10.3). Une ligne au code d'aucune SIM de la fiche est
  // comptée à la principale ; un code qui n'est pas sur la fiche ne vise rien.
  // ⚠ SAUF UNE SIM PARTIE (spec 2026-12-07) : ses anciennes lignes comptent à
  //   elle, pas à la principale — Oxygen les montre sous la SIM grisée.
  const visees = codes ? new Set(codes.map((code) => simDeCode(ficheLue, code)?.id).filter(Boolean)) : null
  const partiesVisees = codes ? new Set(codes.map((code) => simPartieDe(parties, code)).filter(Boolean)) : null
  const estVisee = (ligne) => {
    if (!visees) return true
    const partie = simPartieDe(parties, ligne.code)
    if (partie) return partiesVisees.has(partie)
    return visees.has(simDeLigne(ficheLue, ligne.code)?.id)
  }

  const enLigne = (doc, source) => {
    const donnees = doc.data() ?? {}
    // Le transfert d'argent n'entre pas dans le flux : son client n'est pas un agent (TC-377-TA).
    if (estTransfertArgent(donnees)) return null
    // L'opération en banque non plus : aucun agent n'y est (TC-377-BQ).
    if (estBanque(donnees)) return null
    const ligne = ligneDeDocument({ id: doc.id, chemin: doc.ref.path, donnees, source, nomsDeBoutique: new Map() })
    if (!ligne || !dansLesPeriodes(ligne.createdAt, periodes) || !estVisee(ligne)) return null
    if (estRembSiege(donnees)) return rembSiegeRendu(ligne, donnees)
    // Les boutiques partagent un compte : le nom de la caissière ne sort pas (§11.1, règle 8).
    const { operatorName: _caissiere, ...rendue } = ligne
    return {
      ...rendue,
      updatedAt: enMs(donnees.updatedAt) || null,
      ...(source === 'draft' ? { reopenedFromHistoryId: donnees.reopenedFromHistoryId ?? null } : {}),
      ...traceDuReglement(donnees),
      ...traceDeLaDemande(donnees),
    }
  }

  const nonTerminees = brouillons.docs
    .map((d) => enLigne(d, 'draft'))
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt)
  const lignes = page.docs.map((d) => enLigne(d, 'history')).filter(Boolean)

  // Le statut « Vérifié » (liaison v8 §11.5) : mêmes règles que le nom — première
  // page d'une liaison active, fiche existante. 0 à 2 lectures du répertoire.
  const verification = avecNom && ficheLue
    ? await verificationDeFiche(db, db, { clientId: liaison.clientId, fiche: ficheLue, maintenantMs: debutAppelMs })
    : null

  // Le nom (v5) et les SIM (v6) de la fiche : première page d'une liaison
  // active seulement, et fiche existante.
  return repondre({
    ok: true, nonTerminees, lignes, curseur: page.curseur, encore: page.encore,
    ...(avecNom && ficheLue ? { ...nomsAgentFiche(ficheLue), codes: codesDeFiche(ficheLue) } : {}),
    // Les SIM parties, grisées chez Oxygen : même quand la fiche n'existe plus.
    ...(avecNom ? { anciennesSims: parties } : {}),
    ...(verification ? { verification } : {}),
  })
}

// ─── Les demandes d'opération ─────────────────────────────────────────────────
//
// Contrat : C:\dev\oxygen\docs\contrats\demande-operation.md, version 4, §8 ;
// précisé par docs/superpowers/specs/2026-11-17-demandes-agent-design.md §5.2.
//
// Oxygen crée, annule et relit ; la caissière accepte ou rejette, avec sa
// propre authentification, par `storeTransactionCommand`. Un agent peut avoir
// autant de demandes en attente qu'il veut (décidé le 2026-11-17) : aucun verrou.

/** Le format des identifiants de document : celui de `commandeId`. */
const FORMAT_ID = /^[A-Za-z0-9_-]{1,160}$/
const SENS = Object.freeze(Object.keys(TYPE_DU_SENS))
const CLES_COMMUNES = Object.freeze(['action', 'distributeurId', 'compteOxygen', 'liaison'])

const refDemande = (db, boutiqueId, demandeId) => db.doc(`clients/${boutiqueId}/${COLLECTION_DEMANDES}/${demandeId}`)
const refus = (raison) => ({ ok: false, raison })

// ─── La SIM, le point de vente et qui demande (contrat v11 §12.2) ─────────────

/** Les trois champs de la v11, en entrée de `demander`, `rembourser`, `rembourserSiege`. */
const CHAMPS_V11 = Object.freeze(['code', 'pointDeVente', 'demandeur'])
const TITRES_DEMANDEUR = Object.freeze(['Gérante', 'Gérant', 'Patron'])
const POINT_DE_VENTE_MAX = 40
const NOM_DEMANDEUR_MAX = 80

const textePropre = (valeur) => (typeof valeur === 'string' ? valeur.replace(/\s+/g, ' ').trim() : '')

/**
 * Qui demande : les quatre clés, toutes ; affichage seulement, il n'autorise rien.
 *
 * `avecVerification` (v14 §15.2) : une demande peut porter le badge d'une
 * gérante ou d'un gérant, envoyé par Oxygen, dans sa seule forme permise. Pour
 * le patron, il est retiré SANS contrôle de forme : c'est le CRM qui le pose
 * (`avecBadgeDuPatron`). Ailleurs (`envoyePar` des positions), il est refusé.
 */
function validerDemandeur(demandeur, { avecVerification = false } = {}) {
  if (!estObjetSimple(demandeur)) invalide('Demandeur invalide.')
  validerCles(demandeur, avecVerification ? [...CLES_DEMANDEUR, 'verification'] : CLES_DEMANDEUR)
  const nom = textePropre(demandeur.nom)
  if (!nom || nom.length > NOM_DEMANDEUR_MAX || !TITRES_DEMANDEUR.includes(demandeur.titre)) invalide('Demandeur invalide.')
  const rendu = {
    compte: valider(demandeur.compte, FORMAT_COMPTE, 'Demandeur invalide.'),
    personne: valider(demandeur.personne, FORMAT_COMPTE, 'Demandeur invalide.'),
    nom,
    titre: demandeur.titre,
  }
  if (demandeur.verification === undefined || demandeur.titre === 'Patron') return rendu
  const badge = verificationGerantRecue(demandeur.verification)
  if (!badge.ok) invalide('Demandeur invalide.')
  return { ...rendu, verification: badge.verification }
}

const CLES_DEMANDEUR = Object.freeze(['compte', 'personne', 'nom', 'titre'])

/**
 * Le badge du patron (v14 §15.2) : calculé ici, d'après la fiche lue par la
 * demande, à son arrivée — puis figé. Sans fiche (sa dernière SIM partie), rien.
 * À appeler avant toute écriture de la transaction.
 */
async function avecBadgeDuPatron(t, db, v11, { liaison, fiche, maintenantMs }) {
  if (v11.demandeur?.titre !== 'Patron' || !fiche?.exists) return v11
  const { statut, base } = await verificationDeFiche(t, db, { clientId: liaison.clientId, fiche: fiche.data(), maintenantMs })
  return { ...v11, demandeur: { ...v11.demandeur, verification: { statut, base } } }
}

/**
 * Les champs v11 reçus, dans leur forme ; une forme fausse est une panne de
 * l'appelant (400). Chacun est facultatif : sans eux, une demande se fait
 * comme avant.
 *
 * @returns {{ code?: string, pointDeVente?: string, demandeur?: object }}
 */
function validerV11(corps) {
  const v11 = {}
  if (corps.code !== undefined) v11.code = valider(corps.code, FORMAT_CODE_SIM, 'Code invalide.')
  if (corps.pointDeVente !== undefined) {
    const pointDeVente = textePropre(corps.pointDeVente)
    if (!pointDeVente || pointDeVente.length > POINT_DE_VENTE_MAX) invalide('Point de vente invalide.')
    v11.pointDeVente = pointDeVente
  }
  if (corps.demandeur !== undefined) v11.demandeur = validerDemandeur(corps.demandeur, { avecVerification: true })
  return v11
}

/**
 * Le code de réseau d'une demande (v11 §12.2) : celui de la SIM désignée.
 *
 * ⚠ SANS `code`, COMME AVANT, MAIS SUR UNE FICHE À UNE SIM SEULEMENT. Sur une
 *   fiche qui en porte plusieurs, la caisse enverrait les unités à la
 *   principale : `code_inconnu`.
 *
 * @returns {{ code: string } | { refus: 'code_inconnu' }}
 */
function codeDeLaDemande(fiche, reseau, code) {
  if (code === undefined) {
    return simsDe(fiche).length > 1 ? { refus: 'code_inconnu' } : { code: codeReseauDeFiche(fiche, reseau) }
  }
  const sim = simDeCode(fiche, code)
  return sim ? { code: codeReseauDeSim(fiche, sim, reseau) } : { refus: 'code_inconnu' }
}

/**
 * Le code d'un remboursement : la SIM qui paie (spec 2026-12-10). Toute SIM
 * actuellement sur la fiche — la dette est celle du patron —, ou le code de la
 * ligne elle-même : une SIM partie paie encore son propre crédit.
 *
 * `code` rendu : la SIM de la ligne, comme avant (`agent.code`, ce que la
 * caissière lit). `payePar` : le code de la SIM qui paie, à défaut son numéro
 * (demandé par l'utilisateur le 2026-12-11), quand elle ne porte pas le code
 * de la ligne.
 *
 * @returns {{ code: string, payePar?: string } | { refus: 'code_inconnu' }}
 */
function codeDuRemboursement(fiche, ligne, reseau, code) {
  if (code === undefined) return codeDeLaDemande(fiche, reseau, undefined)
  const payeuse = simDeCode(fiche, code)
  const duCode = chiffres(ligne.code)
  if (!payeuse && chiffres(code) !== duCode) return { refus: 'code_inconnu' }
  const simLigne = simDeLigne(fiche, ligne.code)
  const designee = { code: simLigne ? codeReseauDeSim(fiche, simLigne, reseau) : codeReseauDeFiche(fiche, reseau) }
  const porteLaLigne = payeuse && duCode !== '' && [payeuse.codeAgent, payeuse.numeroAgent].some((v) => chiffres(v) === duCode)
  if (!payeuse || porteLaLigne) return designee
  return { ...designee, payePar: payeuse.codeAgent || payeuse.numeroAgent }
}

/** Les champs communs à toute action sur les demandes, plus ceux de l'action. */
function validerCommun(corps, cles, oxygen) {
  validerCles(corps, [...CLES_COMMUNES, ...cles])
  validerDistributeur(corps, oxygen)
  return {
    compteOxygen: valider(corps.compteOxygen, FORMAT_COMPTE, 'Compte invalide.'),
    liaisonId: valider(corps.liaison, FORMAT_LIAISON, 'Liaison invalide.'),
  }
}

/** La boutique et la demande qu'une action désigne. */
const validerCible = (corps) => ({
  boutiqueId: valider(corps.boutiqueId, FORMAT_ID, 'Boutique invalide.'),
  demandeId: valider(corps.demandeId, FORMAT_ID, 'Demande invalide.'),
})

/**
 * La liaison, si elle appartient à CE compte chez CE distributeur — ouverte ou
 * fermée : c'est à chaque action de dire ce qu'une liaison fermée lui permet.
 */
function liaisonDuCompte(snap, { compteOxygen }, oxygen) {
  const liaison = snap.exists ? snap.data() : null
  return liaison && liaison.compteOxygen === compteOxygen && liaison.distributeurId === oxygen.distributeurId
    ? liaison
    : null
}

/**
 * Une liaison réunie dans une autre (contrat v6 §10.3) : le refus qui dit
 * laquelle la remplace, ou `null`. Seule la fusion des fiches pose
 * `remplaceePar` ; avant elle, aucune liaison n'est remplacée.
 *
 * ⚠ AU MÊME COMPTE SEULEMENT. Une liaison qui passe à un autre compte n'est
 *   pas une réunion : la réponse reste celle d'une liaison fermée.
 *
 * @param {object} lecteur  la transaction, ou `db` hors transaction (les deux ont `getAll`)
 */
async function remplacementDe(lecteur, db, liaison, compteOxygen) {
  const remplaceePar = liaison?.finLe ? liaison.remplaceePar : null
  if (typeof remplaceePar !== 'string' || !FORMAT_LIAISON.test(remplaceePar)) return null
  const [cible] = await lecteur.getAll(db.doc(`${COLLECTION_LIAISONS}/${remplaceePar}`))
  const memeCompte = cible.exists && cible.get('compteOxygen') === compteOxygen && cible.get('distributeurId') === liaison.distributeurId
  return memeCompte ? { ok: false, raison: 'liaison_remplacee', remplaceePar } : null
}

/** Une demande que ce compte peut voir : la sienne, et seulement elle. */
const demandeDuCompte = (snap, { compteOxygen }) => (snap.exists && snap.get('compteOxygen') === compteOxygen ? snap.data() : null)

/**
 * Crée une demande, en attente.
 *
 * ⚠ LE REJEU D'ABORD. Renvoyée après une réponse perdue, la même clé rend la
 *   même demande, quel que soit son état depuis : la liaison a pu se fermer
 *   entre les deux, et l'agent se croirait refusé alors qu'il a bien demandé.
 */
/**
 * Le numéro dealer de la boutique, pour un retrait seulement (contrat §9) :
 * l'app compose aussitôt le code d'envoi des unités vers lui. Sur un dépôt,
 * c'est la boutique qui envoie : rien à composer. Lu sur la fiche au moment
 * de la réponse, jamais recopié dans la demande.
 */
function avecDealer(demande, fiche) {
  const dealer = demande.sens === 'retrait' ? dealerDe(fiche, demande.reseau) : undefined
  return dealer ? { ...demande, dealer } : demande
}

/** Les numéros dealer conformes de la fiche, par réseau ; `undefined` s'il n'y en a aucun. */
function dealersDe(fiche) {
  const dealer = {}
  for (const reseau of STORE_NETWORKS) {
    const numero = dealerDe(fiche, reseau)
    if (numero) dealer[reseau] = numero
  }
  return Object.keys(dealer).length ? dealer : undefined
}

/**
 * La boutique telle que la liste la rend : son numéro flotte s'il en a un.
 *
 * Le numéro dealer, seulement dans la liste complète (`avecDealer`), contrat
 * §9.1 v8 : Oxygen RETIENT le premier numéro vu par boutique et par réseau, et
 * un numéro qui change bloque le retrait chez elle jusqu'au déblocage signé
 * par l'utilisateur. Le numéro n'est montré à l'agent que sur l'écran du retrait.
 */
function boutiqueListee(snap, enPlus = {}, { avecDealer = false } = {}) {
  const flotte = flotteDe(snap.data())
  const dealer = avecDealer ? dealersDe(snap.data()) : undefined
  // La position (accord d'Oxygen du 2026-12-11) : `{ lat, lng }` seulement,
  // absente quand la boutique n'en a pas enregistré.
  const position = positionPourOxygen(snap.data())
  return {
    id: snap.id, nom: snap.get('name') ?? '', ...enPlus,
    ...(flotte ? { flotte } : {}), ...(dealer ? { dealer } : {}), ...(position ? { position } : {}),
  }
}

async function demander(corps, { db, Timestamp, maintenant, oxygen }) {
  const ids = validerCommun(corps, ['boutiqueId', 'sens', 'reseau', 'montant', 'saisieLe', 'cle', ...CHAMPS_V11], oxygen)
  const boutiqueId = valider(corps.boutiqueId, FORMAT_ID, 'Boutique invalide.')
  const cle = valider(corps.cle, FORMAT_ID, 'Clé invalide.')
  if (!SENS.includes(corps.sens)) invalide('Sens invalide.')
  if (!estInstant(corps.saisieLe)) invalide('Moment de saisie invalide.')
  const v11 = validerV11(corps)
  if (!oxygen.actif) return fermee()
  if (!Number.isSafeInteger(corps.montant) || corps.montant <= 0) return repondre(refus('montant_invalide'))
  if (!STORE_NETWORKS.includes(corps.reseau)) return repondre(refus('reseau_invalide'))

  const ref = refDemande(db, boutiqueId, cle)
  const heure = Timestamp.fromMillis(maintenant())

  return repondre(await db.runTransaction(async (t) => {
    const existante = await t.get(ref)
    if (existante.exists) {
      // Une clé est un UUID tiré par l'app : la retrouver sous un autre compte
      // n'est pas un rejeu, c'est une demande mal formée.
      if (existante.get('compteOxygen') !== ids.compteOxygen) invalide('Clé déjà prise.')
      const rejouee = existante.data()
      // Le numéro du MOMENT, relu sur la fiche : la boutique a pu en changer.
      const fiche = rejouee.sens === 'retrait' ? (await t.get(db.doc(`stores/${rejouee.boutiqueId}`))).data() : null
      return { ok: true, demande: avecDealer(demandeRendue(ref.id, rejouee), fiche) }
    }

    const liaison = liaisonDuCompte(await t.get(db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`)), ids, oxygen)
    if (!liaison) return refus('liaison_inconnue')
    const remplacee = await remplacementDe(t, db, liaison, ids.compteOxygen)
    if (remplacee) return remplacee
    if (liaison.finLe) return refus('liaison_fermee')

    const [boutique, fiche] = await t.getAll(db.doc(`stores/${boutiqueId}`), db.doc(`globalClients/${liaison.clientId}`))
    if (!boutique.exists || boutique.get('active') !== true) return refus('boutique_indisponible')
    const designee = codeDeLaDemande(fiche.exists ? fiche.data() : null, corps.reseau, v11.code)
    if (designee.refus) return refus(designee.refus)
    // Sans code sur ce réseau, la caissière ne pourrait jamais la valider : la
    // demande attendrait sans fin. Mieux vaut le dire à l'agent maintenant.
    if (!designee.code) return refus('reseau_invalide')

    const donnees = nouvelleDemande({
      oxygen, ids, liaison, fiche, code: designee.code, boutiqueId, boutique, heure, Timestamp,
      sens: corps.sens, reseau: corps.reseau, montant: corps.montant, saisieLe: corps.saisieLe,
      v11: await avecBadgeDuPatron(t, db, v11, { liaison, fiche, maintenantMs: heure.toMillis() }),
    })
    t.set(ref, donnees)
    return { ok: true, demande: avecDealer(demandeRendue(ref.id, donnees), boutique.data()) }
  }))
}

/**
 * Le document d'une demande, en attente : celle d'une opération comme celle
 * d'un remboursement (`enPlus` : nature, cible, mode).
 */
function nouvelleDemande({ oxygen, ids, liaison, fiche, code, boutiqueId, boutique, heure, Timestamp, sens, reseau, montant, saisieLe, v11 = {}, secours = null, ...enPlus }) {
  return {
    distributeurId: oxygen.distributeurId,
    compteOxygen: ids.compteOxygen,
    liaisonId: ids.liaisonId,
    clientId: liaison.clientId,
    // Une copie, pour que l'écran de la caisse n'ait pas à lire la fiche de
    // chaque demande. La fiche fait foi à la validation.
    // `secours` : la fiche n'existe plus (sa dernière SIM est partie, spec
    // 2026-12-07) ; le nom vient alors de la ligne visée.
    agent: { nom: fiche.get('nom') ?? secours?.nom ?? '', prenom: fiche.get('prenom') ?? secours?.prenom ?? '', code },
    boutiqueId,
    boutiqueNom: boutique.get('name') ?? '',
    sens,
    reseau,
    montant,
    // L'heure du téléphone, pour l'affichage seulement : l'opération sera
    // datée de sa validation, côté serveur.
    saisieLe: Timestamp.fromMillis(saisieLe),
    etat: ETATS_DEMANDE.EN_ATTENTE,
    creeLe: heure,
    reponduLe: null,
    reponduPar: null,
    operationId: null,
    ...enPlus,
    // La SIM (telle qu'Oxygen l'a désignée), le point de vente et qui demande
    // (v11), quand ils sont venus : rendus tels qu'arrivés.
    ...v11,
  }
}

// ─── Le remboursement depuis l'app (contrat v10 §11.2) ────────────────────────
//
// L'agent propose ; la caissière accepte ou rejette, par `acceptAgentRequest` /
// `rejectAgentRequest`. Ici, seulement la demande, en attente.

/** Les deux actions, ouvertes par le profil (`oxygen.remboursement`). */
const ACTIONS_REMBOURSEMENT = Object.freeze(['rembourser', 'rembourserSiege'])

const plier = (valeur) => String(valeur ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/**
 * Seul un Dépôt « Non Terminées » se rembourse (§11.1, règle 3) : ni un
 * retrait — c'est la boutique qui doit —, ni un « Remb. siège », ni un
 * transfert d'argent. Le type ÉPINGLÉ d'abord, comme `calculerTranche`.
 */
const estCreditDeLAgent = (ligne) =>
  plier(ligne.settlementType ?? ligne.type) === 'depot' && plier(ligne.statut) === 'non terminees'

/** Le reste dû, lu comme `calculerTranche` le lit. */
const resteDe = (ligne) => ligne.remainingAmount
  ?? ((ligne.originalAmount ?? ligne.montant) - (ligne.paidAmount ?? 0) + (ligne.refundedAmount ?? 0))

/** La forme commune aux deux actions ; une forme fausse est une panne de l'appelant. */
function validerRemboursement(corps, cles, oxygen) {
  const ids = validerCommun(corps, ['boutiqueId', 'montant', 'mode', 'saisieLe', 'cle', ...CHAMPS_V11, ...cles], oxygen)
  const boutiqueId = valider(corps.boutiqueId, FORMAT_ID, 'Boutique invalide.')
  const cle = valider(corps.cle, FORMAT_ID, 'Clé invalide.')
  if (!estInstant(corps.saisieLe)) invalide('Moment de saisie invalide.')
  return { ids, boutiqueId, cle, v11: validerV11(corps) }
}

/** Le montant et le mode : des refus métier, en 200. `null` s'ils conviennent. */
function refusDeSaisie(corps) {
  if (!Number.isSafeInteger(corps.montant) || corps.montant <= 0) return refus('montant_invalide')
  if (!MODES_REMBOURSEMENT.includes(corps.mode)) return refus('mode_invalide')
  return null
}

/** La même clé rend la même demande, quel que soit son état depuis (comme `demander`). */
async function rejeuDe(t, ref, ids) {
  const existante = await t.get(ref)
  if (!existante.exists) return null
  if (existante.get('compteOxygen') !== ids.compteOxygen) invalide('Clé déjà prise.')
  return { ok: true, demande: demandeRendue(ref.id, existante.data()) }
}

/** La liaison ouverte de ce compte, la boutique active et la fiche ; sinon le refus. */
async function contexteDuRemboursement(t, db, ids, boutiqueId, oxygen, lecturesEnPlus = []) {
  const liaison = liaisonDuCompte(await t.get(db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`)), ids, oxygen)
  if (!liaison) return { refus: refus('liaison_inconnue') }
  const remplacee = await remplacementDe(t, db, liaison, ids.compteOxygen)
  if (remplacee) return { refus: remplacee }
  if (liaison.finLe) return { refus: refus('liaison_fermee') }
  const [boutique, fiche, ...autres] = await t.getAll(
    db.doc(`stores/${boutiqueId}`), db.doc(`globalClients/${liaison.clientId}`), ...lecturesEnPlus,
  )
  if (!boutique.exists || boutique.get('active') !== true) return { refus: refus('boutique_indisponible') }
  return { liaison, boutique, fiche, autres }
}

/**
 * L'agent rembourse son crédit : une demande sur LA ligne « Non Terminées »,
 * réglée à l'acceptation sans doublon (§11.1, règle 2).
 *
 * ⚠ UN AGENT NE REMBOURSE QUE CE QU'IL VOIT. La ligne doit être à lui, et
 *   créée pendant les périodes de CE compte sur CETTE fiche, comme ce que
 *   `lireActivite` lui rend ; sinon `operation_inconnue`.
 */
async function rembourser(corps, { db, Timestamp, maintenant, oxygen }) {
  const { ids, boutiqueId, cle, v11 } = validerRemboursement(corps, ['operationId'], oxygen)
  const operationId = valider(corps.operationId, FORMAT_ID, 'Opération invalide.')
  if (!oxygen.actif) return fermee()
  const saisie = refusDeSaisie(corps)
  if (saisie) return repondre(saisie)

  const ref = refDemande(db, boutiqueId, cle)
  const heure = Timestamp.fromMillis(maintenant())

  return repondre(await db.runTransaction(async (t) => {
    const rejouee = await rejeuDe(t, ref, ids)
    if (rejouee) return rejouee

    const contexte = await contexteDuRemboursement(t, db, ids, boutiqueId, oxygen, [db.doc(`clients/${boutiqueId}/drafts/${operationId}`)])
    if (contexte.refus) return contexte.refus
    const { liaison, boutique, fiche } = contexte
    const ligne = contexte.autres[0].exists ? contexte.autres[0].data() : null
    if (!ligne || ligne.clientId !== liaison.clientId) return refus('operation_inconnue')

    // Toutes les périodes de CE compte sur CETTE fiche, comme `lireActivite`.
    const periodes = (await t.get(db.collection(COLLECTION_LIAISONS)
      .where('compteOxygen', '==', ids.compteOxygen)
      .where('clientId', '==', liaison.clientId))).docs.map((d) => d.data())
    // La date lue comme `lireActivite` la lit (`ligneDeDocument`), chaînes comprises :
    // une ligne que l'agent voit, il peut la rembourser.
    if (!dansLesPeriodes(enMillisecondes(ligne.createdAt), periodes)) return refus('operation_inconnue')
    if (!estCreditDeLAgent(ligne)) return refus('pas_un_credit')

    // Une seule égalité : l'index automatique suffit, `etat` se filtre ici.
    const enAttente = (await t.get(db.collection(`clients/${boutiqueId}/${COLLECTION_DEMANDES}`)
      .where('cibleId', '==', operationId)
      .limit(LIMITE_DEMANDES))).docs
      .map((d) => d.data())
      .filter((d) => d.etat === ETATS_DEMANDE.EN_ATTENTE)
    if (enAttente.some((d) => d.mode === corps.mode)) return refus('deja_en_attente')
    if (corps.montant > plafondRemboursement({ reste: resteDe(ligne), autres: enAttente.map((d) => d.montant) })) {
      return refus('montant_invalide')
    }

    const reseau = ligne.reseau || STORE_NETWORKS[0]
    const designee = codeDuRemboursement(fiche.exists ? fiche.data() : null, ligne, reseau, v11.code)
    if (designee.refus) return refus(designee.refus)
    // ⚠ FICHE SUPPRIMÉE (sa dernière SIM partie) : l'ancien crédit se rembourse
    //   encore (spec 2026-12-07, décision 4). La caissière lit alors le nom et
    //   le code de la ligne elle-même, au lieu d'une demande sans nom ni code.
    const secours = fiche.exists ? null : { nom: ligne.client?.nom ?? '', prenom: ligne.client?.prenom ?? '' }
    const donnees = nouvelleDemande({
      oxygen, ids, liaison, fiche, boutiqueId, boutique, heure, Timestamp, secours,
      code: designee.code || (fiche.exists ? '' : chiffres(ligne.code)),
      sens: 'depot', reseau, montant: corps.montant, saisieLe: corps.saisieLe,
      nature: NATURES_DEMANDE.REMBOURSEMENT, cibleId: operationId, mode: corps.mode,
      v11: await avecBadgeDuPatron(t, db, v11, { liaison, fiche, maintenantMs: heure.toMillis() }),
      ...(designee.payePar ? { payePar: designee.payePar } : {}),
    })
    t.set(ref, donnees)
    return { ok: true, demande: demandeRendue(ref.id, donnees) }
  }))
}

/**
 * L'agent déclare régler dans cette boutique un crédit pris au siège.
 * Aucun contrôle de dette : le crédit de la nuit n'est saisi nulle part
 * (§11.1, règle 6). Fermé par le profil, le remboursement siège est refusé ici
 * plutôt qu'à l'acceptation.
 */
async function rembourserSiege(corps, { db, Timestamp, maintenant, oxygen }) {
  const { ids, boutiqueId, cle, v11 } = validerRemboursement(corps, [], oxygen)
  if (!oxygen.actif) return fermee()
  const saisie = refusDeSaisie(corps)
  if (saisie) return repondre(saisie)

  const ref = refDemande(db, boutiqueId, cle)
  const heure = Timestamp.fromMillis(maintenant())

  return repondre(await db.runTransaction(async (t) => {
    const rejouee = await rejeuDe(t, ref, ids)
    if (rejouee) return rejouee

    const contexte = await contexteDuRemboursement(t, db, ids, boutiqueId, oxygen)
    if (contexte.refus) return contexte.refus
    if (!SIEGE_REPAYMENT_ENABLED) return refus('boutique_indisponible')
    const { liaison, boutique, fiche } = contexte

    const reseau = STORE_NETWORKS[0]
    const designee = codeDeLaDemande(fiche.exists ? fiche.data() : null, reseau, v11.code)
    if (designee.refus) return refus(designee.refus)
    const donnees = nouvelleDemande({
      oxygen, ids, liaison, fiche, boutiqueId, boutique, heure, Timestamp,
      code: designee.code,
      sens: 'depot', reseau, montant: corps.montant, saisieLe: corps.saisieLe,
      nature: NATURES_DEMANDE.REMB_SIEGE, mode: corps.mode,
      v11: await avecBadgeDuPatron(t, db, v11, { liaison, fiche, maintenantMs: heure.toMillis() }),
    })
    t.set(ref, donnees)
    return { ok: true, demande: demandeRendue(ref.id, donnees) }
  }))
}

/** Une seule demande, par son chemin : deux lectures, la liaison et elle. */
async function etatDemande(corps, { db, oxygen }) {
  const ids = validerCommun(corps, ['boutiqueId', 'demandeId'], oxygen)
  const { boutiqueId, demandeId } = validerCible(corps)
  if (!oxygen.actif) return fermee()

  const [liaisonSnap, demandeSnap] = await db.getAll(db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`), refDemande(db, boutiqueId, demandeId))
  const liaison = liaisonDuCompte(liaisonSnap, ids, oxygen)
  if (!liaison) return repondre(refus('liaison_inconnue'))
  const remplacee = await remplacementDe(db, db, liaison, ids.compteOxygen)
  if (remplacee) return repondre(remplacee)
  const donnees = demandeDuCompte(demandeSnap, ids)
  if (!donnees) return repondre(refus('demande_inconnue'))
  return repondre({ ok: true, demande: demandeRendue(demandeId, donnees) })
}

/**
 * L'agent retire sa demande, tant que la caissière n'a pas répondu. Sinon rien
 * ne s'écrit, et l'agent apprend ce qui lui est arrivé.
 */
async function annuler(corps, { db, Timestamp, maintenant, oxygen }) {
  const ids = validerCommun(corps, ['boutiqueId', 'demandeId'], oxygen)
  const { boutiqueId, demandeId } = validerCible(corps)
  if (!oxygen.actif) return fermee()
  const ref = refDemande(db, boutiqueId, demandeId)
  const heure = Timestamp.fromMillis(maintenant())

  return repondre(await db.runTransaction(async (t) => {
    const [liaisonSnap, demandeSnap] = await t.getAll(db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`), ref)
    const liaison = liaisonDuCompte(liaisonSnap, ids, oxygen)
    if (!liaison) return refus('liaison_inconnue')
    const remplacee = await remplacementDe(t, db, liaison, ids.compteOxygen)
    if (remplacee) return remplacee
    const donnees = demandeDuCompte(demandeSnap, ids)
    if (!donnees) return refus('demande_inconnue')
    if (donnees.etat !== ETATS_DEMANDE.EN_ATTENTE) return { ok: true, demande: demandeRendue(demandeId, donnees) }

    const fermeture = { etat: ETATS_DEMANDE.ANNULEE_AGENT, reponduLe: heure }
    t.update(ref, fermeture)
    return { ok: true, demande: demandeRendue(demandeId, { ...donnees, ...fermeture }) }
  }))
}

/** Les dernières opérations de la fiche, d'où l'on tire les boutiques qui ont servi l'agent. */
const LIGNES_SERVIES = 50

const validerDrapeau = (valeur, message) => {
  if (valeur !== undefined && typeof valeur !== 'boolean') invalide(message)
  return valeur === true
}

/**
 * Les boutiques à proposer à l'agent : celles qui l'ont déjà servi, et, quand
 * Oxygen le demande (son cache de 24 h est périmé), toutes les actives.
 *
 * Toute boutique active accepte des demandes (première version, contrat §8).
 * Ni solde ni montant : des identifiants et des noms.
 */
async function listerBoutiques(corps, { db, oxygen }) {
  const ids = validerCommun(corps, ['avecToutes'], oxygen)
  const avecToutes = validerDrapeau(corps.avecToutes, 'avecToutes invalide.')
  if (!oxygen.actif) return fermee()

  const liaison = liaisonDuCompte(await db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`).get(), ids, oxygen)
  if (!liaison) return repondre(refus('liaison_inconnue'))
  const remplacee = await remplacementDe(db, db, liaison, ids.compteOxygen)
  if (remplacee) return repondre(remplacee)
  if (liaison.finLe) return repondre(refus('liaison_fermee'))

  // La requête de `lireActivite`, et son index : au plus 50 lectures.
  const historique = await db.collectionGroup('history')
    .where('clientId', '==', liaison.clientId)
    .orderBy('createdAt', 'desc')
    .limit(LIGNES_SERVIES)
    .get()
  // La boutique se lit sur le CHEMIN de la ligne, qui ne ment jamais : un
  // `storeId` recopié pourrait manquer sur une ligne ancienne.
  const derniere = new Map()
  for (const ligne of historique.docs) {
    const boutiqueId = ligne.ref.parent.parent?.id
    if (boutiqueId && !derniere.has(boutiqueId)) derniere.set(boutiqueId, enMs(ligne.get('createdAt')))
  }
  // Le nom du jour, et une boutique fermée depuis retirée.
  const boutiques = derniere.size ? await db.getAll(...[...derniere.keys()].map((id) => db.doc(`stores/${id}`))) : []
  const servies = boutiques
    .filter((b) => b.exists && b.get('active') === true)
    .map((b) => boutiqueListee(b, { derniereLe: derniere.get(b.id) }))

  // Le drapeau du §11 : sans lui, l'app ne montre rien du remboursement.
  const reponse = { ok: true, servies, reseaux: [...STORE_NETWORKS], ...(oxygen.remboursement === true ? { remboursement: true } : {}) }
  if (avecToutes) {
    const actives = await db.collection('stores').where('active', '==', true).orderBy('name').get()
    reponse.boutiques = actives.docs.map((b) => boutiqueListee(b, {}, { avecDealer: true }))
  }
  return repondre(reponse)
}

/**
 * Les demandes de ce compte : en attente, et fermées depuis moins de sept jours.
 *
 * `enAttente` (demandé par Oxygen le 2026-11-17) ne garde que la première
 * requête : l'Accueil de l'agent la relit toutes les 10 s tant qu'une demande
 * attend, et n'a que faire du fil de la semaine à chaque tour.
 */
async function lireDemandes(corps, { db, Timestamp, maintenant, oxygen }) {
  const ids = validerCommun(corps, ['enAttente'], oxygen)
  const seulementEnAttente = validerDrapeau(corps.enAttente, 'enAttente invalide.')
  if (!oxygen.actif) return fermee()

  const liaison = liaisonDuCompte(await db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`).get(), ids, oxygen)
  if (!liaison) return repondre(refus('liaison_inconnue'))
  const remplacee = await remplacementDe(db, db, liaison, ids.compteOxygen)
  if (remplacee) return repondre(remplacee)

  const duCompte = db.collectionGroup(COLLECTION_DEMANDES).where('compteOxygen', '==', ids.compteOxygen)
  const [enAttente, fermees] = await Promise.all([
    duCompte.where('etat', '==', ETATS_DEMANDE.EN_ATTENTE).limit(LIMITE_DEMANDES).get(),
    seulementEnAttente
      ? null
      : duCompte
        .where('reponduLe', '>=', Timestamp.fromMillis(maintenant() - RETENUE_DEMANDES_MS))
        .orderBy('reponduLe', 'desc')
        .limit(LIMITE_DEMANDES)
        .get(),
  ])

  const parChemin = new Map()
  for (const doc of [...enAttente.docs, ...(fermees?.docs ?? [])]) parChemin.set(doc.ref.path, demandeRendue(doc.id, doc.data()))
  const demandes = [...parChemin.values()].sort((a, b) => (b.creeLe ?? 0) - (a.creeLe ?? 0))
  return repondre({ ok: true, demandes })
}

// ─── Vérifier le compte (contrat de liaison v8 §11) ───────────────────────────
//
// Oxygen dépose la lecture de la CNIB du patron ; le CRM la range dans le bloc
// `oxygen` de la fiche, que seul le serveur écrit, et rend le statut qu'il en
// calcule (`verificationDeFiche`). Le statut n'est jamais stocké.

/** La liaison ouverte de ce compte et la fiche qu'elle désigne ; sinon le refus. */
async function ficheDeLaLiaison(t, db, ids, oxygen) {
  const liaison = liaisonDuCompte(await t.get(db.doc(`${COLLECTION_LIAISONS}/${ids.liaisonId}`)), ids, oxygen)
  if (!liaison) return { refus: refus('liaison_inconnue') }
  const remplacee = await remplacementDe(t, db, liaison, ids.compteOxygen)
  if (remplacee) return { refus: remplacee }
  if (liaison.finLe) return { refus: refus('liaison_fermee') }
  const ficheRef = db.doc(`globalClients/${liaison.clientId}`)
  const fiche = await t.get(ficheRef)
  // La dernière SIM partie (spec 2026-12-07) : la liaison peut survivre à sa fiche.
  if (!fiche.exists) return { refus: refus('fiche_absente') }
  return { liaison, ficheRef, fiche: fiche.data() }
}

/**
 * La lecture de la CNIB du patron (§11.2).
 *
 * ⚠ REJOUABLE : le même `luLe` et le même `numero` ne réécrivent rien — le
 *   serveur Oxygen réessaie après une panne. Une lecture plus ANCIENNE que la
 *   lecture gardée (une retentative en retard) est journalisée sans la remplacer.
 *
 * ⚠ LE JOURNAL NE GARDE NI NOM NI NUMÉRO : la date, le verdict, la raison.
 */
async function deposerLecture(corps, { db, Timestamp, maintenant, oxygen }) {
  const ids = validerCommun(corps, ['lecture', 'declare'], oxygen)
  const recue = lectureRecue(corps)
  if (!recue.ok) invalide(recue.message)
  if (!oxygen.actif) return fermee()

  const ms = maintenant()
  return repondre(await db.runTransaction(async (t) => {
    const contexte = await ficheDeLaLiaison(t, db, ids, oxygen)
    if (contexte.refus) return contexte.refus
    const { liaison, ficheRef, fiche } = contexte

    const gardee = fiche.oxygen?.lecture
    const rejeu = gardee?.luLe === recue.lecture.luLe && gardee?.numero === recue.lecture.numero
    const retenue = !rejeu && !(gardee && recue.lecture.luLe < gardee.luLe)
    const lecture = { ...recue.lecture, recuLe: ms }
    const apres = retenue ? { ...fiche, oxygen: { ...fiche.oxygen, lecture, declare: recue.declare } } : fiche

    // Toutes les lectures avant la première écriture de la transaction.
    const verification = await verificationDeFiche(t, db, { clientId: liaison.clientId, fiche: apres, maintenantMs: ms })
    if (rejeu) return { ok: true, verification }

    if (retenue) {
      t.update(ficheRef, { 'oxygen.lecture': lecture, 'oxygen.declare': recue.declare, updatedAt: Timestamp.fromMillis(ms) })
    }
    t.set(db.collection(COLLECTION_JOURNAL_VERIFICATION).doc(), {
      type: 'lecture',
      clientId: liaison.clientId,
      liaisonId: ids.liaisonId,
      heure: Timestamp.fromMillis(ms),
      luLe: recue.lecture.luLe,
      // La bande ou la saisie à la main (v10 §13.4) ; sans source, la bande.
      source: recue.lecture.source ?? 'bande',
      retenue,
      statut: verification.statut,
      ...(verification.raison ? { raison: verification.raison } : {}),
    })
    return { ok: true, verification }
  }))
}

/**
 * Les positions des SIM, prises par le point de vente qui les tient chez Oxygen
 * (§11.4). Le CRM ne connaît pas les points de vente : seulement des SIM.
 *
 * ⚠ TOUT OU RIEN : un code qui n'est pas une SIM de la fiche refuse l'envoi
 *   entier, avant toute écriture.
 * ⚠ `envoyeLe` DÉCIDE, PAS L'ORDRE D'ARRIVÉE : une retentative en retard ne
 *   remplace pas une position plus récente ; elle est journalisée.
 * ⚠ LE JOURNAL GARDE QUI L'A ENVOYÉE PAR SES IDENTIFIANTS, ni nom ni titre
 *   (v11 §12.2).
 */
async function poserPositions(corps, { db, Timestamp, maintenant, oxygen }) {
  const ids = validerCommun(corps, ['envoyePar', 'envoyeLe', 'positions'], oxygen)
  // La forme stricte de `demandeur` : quatre clés, aucune vérification.
  const envoyePar = validerDemandeur(corps.envoyePar)
  const recues = positionsRecues(corps)
  if (!recues.ok) invalide(recues.message)
  if (!oxygen.actif) return fermee()

  const ms = maintenant()
  return repondre(await db.runTransaction(async (t) => {
    const contexte = await ficheDeLaLiaison(t, db, ids, oxygen)
    if (contexte.refus) return contexte.refus
    const { liaison, ficheRef, fiche } = contexte

    const visees = []
    const simsVues = new Set()
    for (const { code, position } of recues.positions) {
      const sim = simDeCode(fiche, code)
      if (!sim) return { ok: false, raison: 'code_inconnu', code }
      // Le code ET le numéro agent d'une même SIM : deux positions pour elle,
      // dont une seule survivrait. Une forme fausse, comme un code en double.
      if (simsVues.has(sim.id)) invalide('SIM en double.')
      simsVues.add(sim.id)
      visees.push({ sim, code, position })
    }

    const gardees = fiche.oxygen?.positions ?? {}
    const nouvelles = {}
    const entrees = []
    for (const { sim, code, position } of visees) {
      const gardee = gardees[sim.id]
      // Les identifiants de la SIM AUJOURD'HUI : une position ne compte que pour
      // eux (`positionValable`). Une correction de code la rend caduque.
      const identifiants = identifiantsDeSim(sim)
      const memesIdentifiants = gardee?.sim?.codeAgent === identifiants.codeAgent && gardee?.sim?.numeroAgent === identifiants.numeroAgent
      // ⚠ SOUS D'AUTRES IDENTIFIANTS, IL FAUT UN ENVOI STRICTEMENT PLUS RÉCENT : le
      //   même envoi rejoué après une correction de code reprendrait sinon les
      //   nouveaux identifiants pour une position prise sous les anciens.
      if (gardee && (gardee.envoyeLe > recues.envoyeLe || (!memesIdentifiants && gardee.envoyeLe === recues.envoyeLe))) {
        entrees.push({ simId: sim.id, code, position, appliquee: false })
        continue
      }
      if (gardee && memesIdentifiants && memePositionSim(gardee.position, position)) {
        // ⚠ LA MÊME POSITION, ENVOYÉE PLUS TARD, FAIT AVANCER `envoyeLe` (sans
        //   journal : rien n'a changé). Sans cela, un « plus de position » (t1)
        //   confirmé à t3 laisserait passer une position en retard datée t2.
        if (recues.envoyeLe > gardee.envoyeLe) nouvelles[sim.id] = { ...gardee, envoyeLe: recues.envoyeLe }
        continue
      }
      nouvelles[sim.id] = { position, envoyeLe: recues.envoyeLe, recuLe: ms, sim: identifiants }
      entrees.push({ simId: sim.id, code, position, appliquee: true })
    }

    const ecrire = Object.keys(nouvelles).length > 0
    const positions = { ...gardees, ...nouvelles }
    const apres = ecrire ? { ...fiche, oxygen: { ...fiche.oxygen, positions } } : fiche
    const verification = await verificationDeFiche(t, db, { clientId: liaison.clientId, fiche: apres, maintenantMs: ms })

    // La carte entière, relue dans cette transaction : un identifiant de SIM ne
    // passe jamais dans un chemin de champ.
    if (ecrire) t.update(ficheRef, { 'oxygen.positions': positions, updatedAt: Timestamp.fromMillis(ms) })
    for (const entree of entrees) {
      t.set(db.collection(COLLECTION_JOURNAL_VERIFICATION).doc(), {
        type: 'position',
        clientId: liaison.clientId,
        ...entree,
        heure: Timestamp.fromMillis(ms),
        envoyeLe: recues.envoyeLe,
        envoyePar: { compte: envoyePar.compte, personne: envoyePar.personne },
        cause: 'oxygen',
      })
    }
    return { ok: true, verification }
  }))
}

const ACTIONS = Object.freeze({
  rechercher, relier, consommerPourCodeSecret, lireActivite,
  listerBoutiques, demander, annuler, lireDemandes, etatDemande,
  rembourser, rembourserSiege,
  deposerLecture, poserPositions,
})

/**
 * Traite une demande du serveur Oxygen. Rend `{ statut, corps }` ; l'enveloppe
 * HTTP est dans `index.js`.
 *
 * @param {unknown} corps  le JSON reçu
 * ⚠ `Timestamp` EST INJECTÉ, comme `FieldValue` ailleurs : `functions/` a son
 *   propre firebase-admin, et une classe venue d'un autre exemplaire du paquet
 *   est refusée à l'écriture (« doesn't match the expected instance »).
 *
 * @param {{ db: object, Timestamp: Function, maintenant?: () => number, oxygen?: object }} deps
 */
export async function traiterDemandeOxygen(corps, { db, Timestamp, maintenant = Date.now, oxygen = OXYGEN_DU_PROFIL }) {
  try {
    if (!estObjetSimple(corps)) invalide('Corps JSON attendu.')
    if (typeof corps.action !== 'string' || !Object.hasOwn(ACTIONS, corps.action)) invalide('Action inconnue.')
    // Profil fermé : le serveur répond comme avant ces deux actions.
    if (ACTIONS_REMBOURSEMENT.includes(corps.action) && oxygen.remboursement !== true) invalide('Action inconnue.')
    return await ACTIONS[corps.action](corps, { db, Timestamp, maintenant, oxygen })
  } catch (erreur) {
    if (erreur instanceof DemandeInvalide) return repondre({ erreur: erreur.message }, 400)
    throw erreur
  }
}

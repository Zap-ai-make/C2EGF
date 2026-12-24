/**
 * reunirFiches.mjs — réunir sur une fiche les SIM d'une même personne
 * (spec docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
 *
 * RAPPORT PAR DÉFAUT. Sans `--execute`, ce script ne touche à rien : il lit
 * l'annuaire, forme les groupes et écrit un tableur à valider.
 *
 * POURQUOI
 * ────────
 * Les fiches d'avant le 5 décembre sont une par SIM : un agent à trois SIM
 * apparaît comme trois clients. La règle de l'utilisateur (2026-12-16) : deux
 * fiches sont la même personne si elles ont le même numéro d'identité, ou un
 * numéro personnel en commun — et, depuis le 2026-12-19, une SIM en commun :
 * la SIM en double est alors réunie en une. La logique est dans
 * `lib/reunionFiches.mjs`.
 *
 * LES TROIS TEMPS
 * ───────────────
 *   1. Le rapport : `backups/reunion-<horodatage>/groupes.csv` (une ligne par
 *      fiche, la gardée d'abord), `ecartes.csv` (les numéros de remplissage),
 *      `groupes.json` (ce que la fusion relira). Aucune écriture en base.
 *   2. L'utilisateur écrit `oui` dans la colonne `valider` de la ligne gardée
 *      des groupes à réunir.
 *   3. La fusion, groupe validé par groupe validé, une transaction chacun.
 *
 * LES QUATRE VERROUS POUR ÉCRIRE EN PRODUCTION (comme `fusionnerClients.mjs`)
 * ─────────────────────────────────────────────
 *   1. --execute
 *   2. --allow-production
 *   3. AKAYIS_ALLOW_REUNION='true', propre à cette opération
 *   4. le projectId tapé au clavier, sur un vrai terminal
 *
 * LA FUSION, GROUPE PAR GROUPE
 * ────────────────────────────
 *   · un groupe validé mais bloqué au rapport n'est pas fusionné ;
 *   · un groupe dont une fiche a changé depuis le rapport, ou qui a une
 *     demande d'agent en attente sur une fiche à supprimer, est SAUTÉ : il faut
 *     refaire le rapport ;
 *   · la copie de toutes les fiches des groupes retenus est écrite, relue et
 *     comparée AVANT la première écriture ; un écart abandonne tout ;
 *   · puis une transaction par groupe. Une SIM aussi portée par une fiche hors
 *     du groupe l'ABANDONNE, sans rien écrire ;
 *   · le journal des SIM garde, pour chaque SIM, la trace d'un déplacement :
 *     Oxygen et l'historique d'une SIM la lisent comme celle de « Déplacer ».
 *     Un document par groupe (`reunion-<lot>-<groupe>`) dit qu'il est fait :
 *     relancée, la fusion ne le refait pas.
 *
 * Usage :
 *   node scripts/reunirFiches.mjs                                le rapport
 *   node scripts/reunirFiches.mjs --sortie=<dossier>             le rapport, ailleurs
 *   node scripts/reunirFiches.mjs --rapport=<dossier>            ce que ferait la fusion
 *   node scripts/reunirFiches.mjs --rapport=<dossier> --execute --allow-production
 *   node scripts/reunirFiches.mjs --annuler=<dossier>            ce que déferait l'annulation
 *   node scripts/reunirFiches.mjs --annuler=<dossier> --execute --allow-production
 *
 * DÉFAIRE UNE FUSION
 * ──────────────────
 * Groupe par groupe, depuis `fusion.ndjson` et la copie qu'il nomme : la gardée
 * reprend ses données d'avant, les fiches supprimées sont recréées, et le
 * journal dit le retour de chaque SIM. SEULEMENT si la gardée n'a pas bougé
 * depuis la fusion (son document entier, hors `updatedAt`) et si aucune
 * supprimée n'a été recréée entre-temps ; sinon le groupe est sauté.
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { FieldValue, GeoPoint, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { randomBytes } from 'node:crypto'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { NdjsonWriter, readNdjson, reviveValue, serializeValue } from './lib/firestoreBackup.mjs'
import { COLLECTION_ANNUAIRE, DOC_ETAT } from '../functions/src/clients/annuaireClients.js'
import { COLLECTION_JOURNAL_SIMS } from '../functions/src/clients/journalSims.js'
import { identifiantsAgentDe } from '../functions/src/clients/simsFiche.js'
import { COLLECTION_DEMANDES, ETATS_DEMANDE } from '../functions/src/oxygen/demande.js'
import {
  MAX_FICHES_PAR_GROUPE, analyserGroupe, clesChangees, clesDeRemplissage, ecartesCsv, empreinteDocument, empreinteFiche,
  empreintesParCle, grouperPersonnes, lireValidations, rapportCsv, reunirGroupe,
} from './lib/reunionFiches.mjs'

/** Celle de `functions/src/oxygen/genererCodeLiaison.js` ; TC-477 l'importe de là pour s'en assurer. */
const COLLECTION_LIAISONS = 'liaisonsOxygen'

const argv = process.argv.slice(2)
const option = (nom) => {
  const trouvee = argv.find((a) => a.startsWith(`--${nom}=`))
  return trouvee ? trouvee.slice(nom.length + 3) : null
}
const execute = argv.includes('--execute')
const allowProductionFlag = argv.includes('--allow-production')
const sortie = option('sortie')
const dossierRapport = option('rapport')
const dossierAnnulation = option('annuler')

const echouer = (message) => {
  console.error('')
  console.error(message)
  process.exit(1)
}

const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS
let serviceAccount = null

if (serviceAccountPath) {
  try {
    serviceAccount = JSON.parse(await readFile(serviceAccountPath, 'utf8'))
  } catch (error) {
    echouerAvecAide(`Identifiants illisibles :\n  ${serviceAccountPath}\n  (${error.message})`)
  }
} else if (!process.env.GCLOUD_PROJECT) {
  echouerAvecAide('Ni GOOGLE_APPLICATION_CREDENTIALS ni GCLOUD_PROJECT ne sont définis.')
}

let projectId
let isProduction
try {
  ;({ projectId, isProduction } = resolveResetProject({
    serviceAccount,
    envProjectId: process.env.GCLOUD_PROJECT,
    execute,
    allowProductionFlag,
    envAllowProductionReset: process.env.AKAYIS_ALLOW_REUNION,
    operation: 'Réunion des fiches',
    variable: 'AKAYIS_ALLOW_REUNION',
  }))
} catch (error) {
  echouerAvecAide(`Projet refusé : ${error.message}`)
}

if (!isProduction && !projectId.startsWith('demo-')) {
  echouer(`Projet refusé : « ${projectId} ».\nCe script ne touche que la production de ce dépôt ou un projet demo-*.`)
}

if (isProduction && process.env.FIRESTORE_EMULATOR_HOST) {
  echouer(
    'REFUS : FIRESTORE_EMULATOR_HOST est défini, et le projet est la PRODUCTION.\n'
    + 'Fermer ce terminal, ou retirer la variable, avant de relancer.',
  )
}

if (execute && isProduction) {
  if (!process.stdin.isTTY) {
    echouer(
      'REFUS : réunir des fiches en PRODUCTION exige une confirmation tapée au clavier.\n'
      + "Le flux d'entrée n'est pas un terminal (pipe, CI). Opération bloquée.",
    )
  }
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const reponse = await rl.question(
    'ATTENTION : RÉUNION DES FICHES en PRODUCTION.\n'
    + `Tapez exactement le projectId (${PRODUCTION_PROJECT_ID}) pour confirmer : `,
  )
  rl.close()
  if (reponse.trim() !== PRODUCTION_PROJECT_ID) echouer('Confirmation invalide. Aucune écriture effectuée.')
}

initializeApp({ credential: serviceAccount ? cert(serviceAccount) : applicationDefault() })
const db = getFirestore()

console.log(`Projet : ${projectId}${isProduction ? '  (PRODUCTION)' : ''}`)

/** `AAAAMMJJ-HHMMSS`, à l'heure du poste : le nom du dossier d'un rapport. */
function horodatage(date = new Date()) {
  const d2 = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${d2(date.getMonth() + 1)}${d2(date.getDate())}-${d2(date.getHours())}${d2(date.getMinutes())}${d2(date.getSeconds())}`
}

/** Par paquets : une rafale de requêtes ne sature ni la base ni le poste. */
async function parPaquets(elements, taille, traiter) {
  const resultats = []
  for (let i = 0; i < elements.length; i += taille) {
    resultats.push(...await Promise.all(elements.slice(i, i + taille).map(traiter)))
  }
  return resultats
}

/**
 * Toutes les fiches, par l'annuaire : 64 lectures au lieu de 15 700. Il porte
 * déjà le nom, l'identité, les numéros personnels et les SIM.
 *
 * ⚠ SEULEMENT S'IL EST COMPLET. Un annuaire en cours de reconstruction serait
 *   une liste tronquée : des groupes manqueraient sans que rien ne le dise.
 */
async function lireAnnuaire() {
  const snap = await db.collection(COLLECTION_ANNUAIRE).get()
  const etat = snap.docs.find((d) => d.id === DOC_ETAT)?.data()
  if (etat?.complet !== true) {
    echouer("Annuaire incomplet : le reconstruire d'abord (reconstruireAnnuaireClients), puis relancer.")
  }
  return snap.docs
    .filter((d) => d.id !== DOC_ETAT)
    .flatMap((d) => Object.entries(d.data().entrees ?? {}).map(([id, entree]) => ({ id, ...entree })))
}

/** Les opérations et les non terminées de chaque fiche des groupes, par agrégation. */
async function compterOperations(ids) {
  const operations = new Map()
  const nonTerminees = new Map()
  await parPaquets(ids, 20, async (id) => {
    const [historique, attente] = await Promise.all([
      db.collectionGroup('history').where('clientId', '==', id).count().get(),
      db.collectionGroup('drafts').where('clientId', '==', id).count().get(),
    ])
    nonTerminees.set(id, attente.data().count)
    operations.set(id, historique.data().count + attente.data().count)
  })
  return { operations, nonTerminees }
}

/** Les comptes Oxygen reliés à chaque fiche, liaisons actives seulement. */
async function lireLiaisons(ids) {
  const liaisons = new Map()
  const paquets = []
  for (let i = 0; i < ids.length; i += 30) paquets.push(ids.slice(i, i + 30))
  await parPaquets(paquets, 5, async (paquet) => {
    const snap = await db.collection(COLLECTION_LIAISONS).where('clientId', 'in', paquet).get()
    for (const doc of snap.docs) {
      const { clientId, compteOxygen, finLe } = doc.data()
      if (finLe != null) continue
      if (!liaisons.has(clientId)) liaisons.set(clientId, new Set())
      liaisons.get(clientId).add(String(compteOxygen ?? ''))
    }
  })
  return liaisons
}

async function faireLeRapport() {
  console.log('Mode   : rapport (aucune écriture en base)')
  const fiches = await lireAnnuaire()
  const { exclues, ecartees } = clesDeRemplissage(fiches)
  const groupes = grouperPersonnes(fiches, { exclues })
  const ids = groupes.flatMap((g) => g.fiches.map((f) => f.id))
  const [{ operations, nonTerminees }, liaisons] = await Promise.all([compterOperations(ids), lireLiaisons(ids)])
  const contexte = { operations, nonTerminees, liaisons }
  const analyses = groupes.map((g) => ({ ...g, ...analyserGroupe(g, { ...contexte, exclues }), ...contexte }))

  const dossier = sortie ?? path.join('backups', `reunion-${horodatage()}`)
  await mkdir(dossier, { recursive: true })
  await writeFile(path.join(dossier, 'groupes.csv'), rapportCsv(analyses), 'utf8')
  await writeFile(path.join(dossier, 'ecartes.csv'), ecartesCsv(ecartees), 'utf8')
  // Les clés écartées vont avec : la fusion ne doit pas reprendre un numéro de
  // remplissage sur la gardée (relecture de la branche, I2).
  await writeFile(path.join(dossier, 'groupes.json'), `${JSON.stringify({
    exclues: [...exclues].sort(),
    groupes: analyses.map((a) => ({
      id: a.id,
      gardeeId: a.gardeeId,
      bloque: a.blocages.length > 0,
      // Les comptes que la validation a vus : la fusion refuse ceux apparus depuis.
      fiches: a.fiches.map((f) => ({ id: f.id, empreinte: empreinteFiche(f), liaisons: [...(liaisons.get(f.id) ?? [])].sort() })),
    })),
  }, null, 2)}\n`, 'utf8')

  // ⚠ AUCUN NOM AU TERMINAL : il reste dans l'historique du shell. Les noms,
  //   identités et téléphones ne sont que dans le dossier, ignoré par git.
  const bloques = analyses.filter((a) => a.blocages.length > 0)
  const aSupprimer = analyses.filter((a) => a.blocages.length === 0).reduce((n, a) => n + a.fiches.length - 1, 0)
  console.log(`Dossier : ${dossier}`)
  console.log(`Groupes : ${analyses.length} (dont ${bloques.length} bloqués) · fiches à supprimer : ${aSupprimer} · clés écartées : ${ecartees.length}`)
  const parSim = analyses.filter((a) => a.signaux.some((s) => s.startsWith('Rattachées à la gardée par une SIM seulement'))).length
  if (parSim > 0) console.log(`  dont ${parSim} avec une fiche rattachée par une SIM seulement : à regarder (colonne « signaux »)`)
  const raisons = new Map()
  for (const b of bloques.flatMap((a) => a.blocages)) {
    const raison = b.replace(/ :.*$| \(.*$/, '')
    raisons.set(raison, (raisons.get(raison) ?? 0) + 1)
  }
  for (const [raison, nombre] of raisons) console.log(`  bloqués — ${raison} : ${nombre}`)
  console.log('')
  console.log('À faire : ouvrir groupes.csv, écrire « oui » dans « valider » sur la ligne gardée des groupes à réunir.')
}

// ─── La fusion ───────────────────────────────────────────────────────────────

/** Un groupe sauté : rien n'est écrit, il faut refaire le rapport. */
class Saut extends Error {}
/** Un groupe abandonné dans sa transaction : rien n'est écrit. */
class Abandon extends Error {}

const chiffres = (valeur) => String(valeur ?? '').replace(/\D/g, '')
const journalSims = (id) => db.collection(COLLECTION_JOURNAL_SIMS).doc(id)
const marqueDuGroupe = (lot, groupeId) => journalSims(`reunion-${lot}-${groupeId}`)
const marqueDAnnulation = (lot, groupeId) => journalSims(`annulation-${lot}-${groupeId}`)

/**
 * Les boutiques : leurs fiches `stores`, plus les dossiers `clients/{id}` sans
 * fiche (comme `effacerCodesTransfert.mjs`) — une demande peut y dormir.
 */
async function boutiquesConnues() {
  const [stores, dossiers] = await Promise.all([db.collection('stores').get(), db.collection('clients').listDocuments()])
  return [...new Set([...stores.docs.map((d) => d.id), ...dossiers.map((d) => d.id)])]
}

/**
 * Les fiches qui ont une demande d'agent en attente, une requête par boutique.
 *
 * ⚠ UNE FICHE À SUPPRIMER NE DOIT EN AVOIR AUCUNE : à l'acceptation, la caisse
 *   relit la fiche de la demande, qui n'existerait plus (spec du 4 décembre).
 */
async function fichesAvecDemandeEnAttente() {
  const fiches = new Set()
  await parPaquets(await boutiquesConnues(), 10, async (storeId) => {
    const snap = await db.collection(`clients/${storeId}/${COLLECTION_DEMANDES}`).where('etat', '==', ETATS_DEMANDE.EN_ATTENTE).get()
    for (const doc of snap.docs) if (doc.data().clientId) fiches.add(doc.data().clientId)
  })
  return fiches
}

/** Les fiches du groupe, telles qu'en base, si aucune n'a changé depuis le rapport. */
function fichesInchangees(groupe, snaps) {
  return snaps.map((snap, i) => {
    if (!snap.exists) throw new Saut(`${groupe.fiches[i].id} a été supprimée depuis le rapport`)
    const fiche = { id: snap.id, ...snap.data() }
    if (empreinteFiche(fiche) !== groupe.fiches[i].empreinte) throw new Saut(`${snap.id} a changé depuis le rapport`)
    return fiche
  })
}

/**
 * Une SIM réunie ne doit être portée par aucune fiche hors du groupe : les
 * quatre chemins de `refuserDoublons` (`commandeSim.js`). Le message ne montre
 * pas la SIM : c'est un numéro, et le terminal reste dans l'historique du
 * shell (relecture de la branche, M7).
 */
async function refuserHorsDuGroupe(t, deplacements, idsDuGroupe) {
  const fiches = db.collection('globalClients')
  for (const { apres } of deplacements) {
    for (const valeur of [apres.codeAgent, apres.numeroAgent].filter(Boolean)) {
      // Telle qu'écrite ET en chiffres seuls : une SIM en double garde la forme
      // de la gardée, « 408 2157 », et une vieille fiche hors du groupe peut
      // porter « 4082157 » sans `identifiantsAgent` (relecture, M1).
      const formes = [...new Set([valeur, chiffres(valeur)])]
      const requetes = formes.flatMap((forme) => ['codeAgent', 'numeroAgent', 'orange'].map((champ) => fiches.where(champ, '==', forme).limit(3)))
      requetes.push(fiches.where('identifiantsAgent', 'array-contains', chiffres(valeur)).limit(3))
      const docs = (await Promise.all(requetes.map((r) => t.get(r)))).flatMap((s) => s.docs)
      const autre = docs.find((doc) => !idsDuGroupe.includes(doc.id))
      if (autre) throw new Abandon(`une SIM du groupe est aussi sur la fiche ${autre.id}, hors du groupe`)
    }
  }
}

/**
 * Les comptes Oxygen reliés à chaque fiche du groupe, maintenant :
 * `Map<id, Set<compte>>`, liaisons actives seulement. `lire` :
 * `(requete) => requete.get()`, ou `t.get` dans une transaction.
 *
 * ⚠ RELUS À LA FUSION, PAS SEULEMENT AU RAPPORT (revue de sécurité du 16
 *   décembre). Une liaison d'un autre compte créée entre les deux laisserait
 *   ce compte voir l'activité future des SIM d'un autre agent : l'échec que la
 *   spec nomme en premier.
 */
async function liaisonsActives(lire, idsDuGroupe) {
  const snap = await lire(db.collection(COLLECTION_LIAISONS).where('clientId', 'in', idsDuGroupe))
  const parFiche = new Map()
  for (const doc of snap.docs) {
    const { clientId, compteOxygen, finLe } = doc.data()
    if (finLe != null) continue
    if (!parFiche.has(clientId)) parFiche.set(clientId, new Set())
    parFiche.get(clientId).add(String(compteOxygen ?? ''))
  }
  return parFiche
}

const comptesDe = (parFiche) => new Set([...parFiche.values()].flatMap((comptes) => [...comptes]))

/**
 * ⚠ UNE LIAISON APPARUE DEPUIS LE RAPPORT FAIT SAUTER LE GROUPE, MÊME D'UN SEUL
 *   COMPTE (revue de sécurité du 21 décembre). Le rapport l'aurait signalée
 *   (« liaison Oxygen active ») ; la validation s'est faite sans elle. Sur un
 *   groupe rattaché par une SIM seulement, le compte relié verrait l'activité
 *   d'un autre agent. Une liaison terminée depuis ne fait rien sauter : elle
 *   retire un danger.
 */
function refuserLiaisonApparue(groupe, parFiche) {
  for (const fiche of groupe.fiches) {
    if (!Array.isArray(fiche.liaisons)) throw new Saut('rapport sans les liaisons Oxygen de ses fiches : refaire le rapport')
    if ([...(parFiche.get(fiche.id) ?? [])].some((compte) => !fiche.liaisons.includes(compte))) {
      throw new Saut(`liaison Oxygen apparue sur ${fiche.id} depuis le rapport : refaire le rapport`)
    }
  }
}

/**
 * La copie de toutes les fiches des groupes retenus, écrite puis RELUE depuis
 * le disque et comparée, avant la première écriture en base. Un fichier par
 * lancement : une relance n'efface jamais la copie d'avant une fusion faite.
 */
async function ecrireLaCopie(dossier, prets) {
  const nom = `copie-${horodatage()}.ndjson`
  const fichier = path.join(dossier, nom)
  const ecrivain = new NdjsonWriter(fichier)
  const attendu = []
  for (const { fiches } of prets) {
    for (const { id, ...donnees } of fiches) {
      await ecrivain.writeDoc(`globalClients/${id}`, donnees)
      attendu.push(JSON.stringify({ path: `globalClients/${id}`, data: serializeValue(donnees) }))
    }
  }
  await ecrivain.close()
  const relues = (await readNdjson(fichier)).map((ligne) => JSON.stringify(ligne))
  if (relues.length !== attendu.length || relues.some((ligne, i) => ligne !== attendu[i])) {
    echouer(`ABANDON : la copie relue (${fichier}) ne correspond pas aux fiches lues. Aucune écriture effectuée.`)
  }
  console.log(`Copie  : ${fichier} (${attendu.length} fiches, relue et vérifiée)`)
  return nom
}

/** Ce que l'annulation relit d'un groupe fusionné, et rien d'autre. */
const resumeDe = (d) => ({
  groupe: d.groupe,
  gardeeId: d.gardeeId,
  copie: d.copie,
  empreinte: d.empreinte,
  ecrite: d.ecrite,
  ecriteParCle: d.ecriteParCle,
  supprimees: d.supprimees,
  journal: d.journal,
})

const ajouterAFusion = (dossier, resume) => appendFile(path.join(dossier, 'fusion.ndjson'), `${JSON.stringify(resumeDe(resume))}\n`, 'utf8')

/**
 * Un groupe, dans une transaction : relire, réunir en mémoire, refuser une SIM
 * portée hors du groupe, puis supprimer, écrire la gardée et le journal.
 *
 * ⚠ LA MARQUE DU GROUPE PORTE TOUT CE QUE L'ANNULATION RELIT (relecture de la
 *   branche, I1) : la copie, ce qui a été écrit, les supprimées, le journal.
 *   Un arrêt entre le commit et l'ajout à `fusion.ndjson`, ou une réponse
 *   perdue que `runTransaction` rejoue, ne rend plus un groupe impossible à
 *   défaire : l'annulation lit les marques en base.
 *
 * ⚠ L'HEURE DU SERVEUR, PAS CELLE DU POSTE (relecture, M2) : un PC mal réglé
 *   daterait un départ de SIM avant le début d'une liaison, et Oxygen ne le
 *   verrait pas.
 *
 * @returns {Promise<{deja: object} | {resume: object}>}
 */
function fusionnerUnGroupe(lot, groupe, { exclues, attendues, copie }) {
  const marque = marqueDuGroupe(lot, groupe.id)
  const idsDuGroupe = groupe.fiches.map((f) => f.id)
  return db.runTransaction(async (t) => {
    const deja = await t.get(marque)
    if (deja.exists) return { deja: deja.data() }
    const fiches = fichesInchangees(groupe, await t.getAll(...idsDuGroupe.map((id) => db.doc(`globalClients/${id}`))))
    // La copie a été prise avant ; une modification depuis, même hors de
    // l'empreinte du rapport, ne serait pas défaite à l'identique (M1).
    const changee = fiches.find(({ id, ...donnees }) => empreinteDocument(donnees) !== attendues.get(id))
    if (changee) throw new Saut(`${changee.id} a changé depuis la copie`)

    let reunion
    try {
      reunion = reunirGroupe(fiches, groupe.gardeeId, { nouvelId: () => `r${randomBytes(6).toString('hex')}`, exclues })
    } catch (erreur) {
      throw new Abandon(erreur.message)
    }
    if (reunion.gardee.anciennesFiches.length >= MAX_FICHES_PAR_GROUPE) {
      throw new Abandon(`plus de ${MAX_FICHES_PAR_GROUPE} fiches avec ses anciennes`)
    }
    await refuserHorsDuGroupe(t, reunion.deplacements, idsDuGroupe)
    const liaisons = await liaisonsActives((requete) => t.get(requete), idsDuGroupe)
    if (comptesDe(liaisons).size > 1) throw new Abandon('liaisons Oxygen de comptes différents')
    refuserLiaisonApparue(groupe, liaisons)

    const heure = FieldValue.serverTimestamp()
    const donneesDe = (id) => {
      const { id: _id, ...donnees } = fiches.find((f) => f.id === id)
      return donnees
    }
    const commun = { motif: 'reunion', lot, uid: 'script', role: 'script', heure }

    for (const id of reunion.supprimees) t.delete(db.doc(`globalClients/${id}`))
    t.set(db.doc(`globalClients/${groupe.gardeeId}`), { ...reunion.gardee, updatedAt: heure })
    const journal = reunion.deplacements.map((d, rang) => {
      const id = `reunion-${lot}-${groupe.id}-${rang}`
      t.set(journalSims(id), {
        commandeId: id,
        action: 'deplacer',
        clientId: groupe.gardeeId,
        sourceId: d.sourceId,
        simId: d.simId,
        sourceSimId: d.sourceSimId,
        avant: d.avant,
        apres: d.apres,
        identifiants: identifiantsAgentDe([d.avant, d.apres]),
        // La SIM était déjà sur la gardée : réunie à elle, pas ajoutée (règle de la SIM).
        ...(d.doublon ? { doublon: true } : {}),
        ...(d.derniere ? { ficheSupprimee: donneesDe(d.sourceId) } : {}),
        storeId: d.avant.registeredStoreId,
        storeName: d.avant.registeredStoreName,
        ...commun,
        resultat: { success: true, clientId: groupe.gardeeId, simId: d.simId, sourceId: d.sourceId, sourceSupprimee: d.derniere },
      })
      return id
    })
    const resume = {
      groupe: groupe.id,
      gardeeId: groupe.gardeeId,
      copie,
      empreinte: empreinteFiche(reunion.gardee),
      // Ce que l'annulation comparera : le document entier écrit, hors `updatedAt`.
      ecrite: empreinteDocument(reunion.gardee),
      ecriteParCle: empreintesParCle(reunion.gardee),
      supprimees: reunion.supprimees,
      journal,
    }
    t.set(marque, {
      commandeId: marque.id,
      action: 'reunir',
      clientId: groupe.gardeeId,
      ...resume,
      fichesSansSim: reunion.sansSim.map((id) => ({ id, ficheSupprimee: donneesDe(id) })),
      numerosEnTrop: reunion.numerosEnTrop,
      ...commun,
      resultat: { success: true, clientId: groupe.gardeeId, supprimees: reunion.supprimees },
    })
    return { resume }
  })
}

async function reunirLesGroupesValides(dossier) {
  const lot = path.basename(path.resolve(dossier))
  const { exclues: listeExclues = [], groupes } = JSON.parse(await readFile(path.join(dossier, 'groupes.json'), 'utf8'))
  const exclues = new Set(listeExclues)
  const validations = lireValidations(await readFile(path.join(dossier, 'groupes.csv'), 'utf8'))
  const choisis = groupes.filter((g) => validations.get(g.id)?.valide)
  const candidats = choisis.filter((g) => !g.bloque)
  const bilan = { fusionnes: 0, sautes: [], abandonnes: [], dejaFaits: 0 }

  console.log(`Mode   : ${execute ? '⚠ EXECUTE — les groupes validés vont être réunis' : 'aperçu de la fusion (aucune écriture)'}`)
  console.log(`Validés : ${choisis.length} (dont ${choisis.length - candidats.length} bloqués)`)
  for (const g of choisis.filter((g) => g.bloque)) console.log(`  ${g.id} : bloqué au rapport, non fusionné`)

  const enAttente = await fichesAvecDemandeEnAttente()
  const prets = []
  for (const groupe of candidats) {
    if ((await marqueDuGroupe(lot, groupe.id).get()).exists) {
      // Annulé depuis : la marque reste, et « déjà fait » serait trompeur (M8).
      if ((await marqueDAnnulation(lot, groupe.id).get()).exists) {
        bilan.sautes.push([groupe.id, 'annulé depuis : refaire un rapport pour le réunir de nouveau'])
      } else bilan.dejaFaits += 1
      continue
    }
    try {
      // La gardée est celle du rapport ; la déplacer dans le tableur ne la
      // change pas, et la fusion ne le ferait pas sans le dire (M4).
      const { gardees } = validations.get(groupe.id)
      if (gardees.length !== 1 || gardees[0] !== groupe.gardeeId) {
        throw new Saut('la colonne « gardee » a changé dans le tableur : refaire le rapport')
      }
      const fiches = fichesInchangees(groupe, await db.getAll(...groupe.fiches.map((f) => db.doc(`globalClients/${f.id}`))))
      const aSupprimer = fiches.filter((f) => f.id !== groupe.gardeeId)
      const enDemande = aSupprimer.find((f) => enAttente.has(f.id))
      if (enDemande) throw new Saut(`demande d’agent en attente sur ${enDemande.id}`)
      const liaisons = await liaisonsActives((requete) => requete.get(), fiches.map((f) => f.id))
      if (comptesDe(liaisons).size > 1) throw new Saut('liaisons Oxygen de comptes différents depuis le rapport')
      refuserLiaisonApparue(groupe, liaisons)
      for (const f of aSupprimer) {
        // `delete()` ne supprime pas les sous-collections : elles survivraient,
        // invisibles, à leur fiche (purge d'octobre).
        if ((await db.doc(`globalClients/${f.id}`).listCollections()).length > 0) throw new Saut(`${f.id} porte des sous-collections`)
      }
      prets.push({ groupe, fiches })
    } catch (erreur) {
      if (!(erreur instanceof Saut)) throw erreur
      bilan.sautes.push([groupe.id, erreur.message])
    }
  }

  if (execute && prets.length > 0) {
    const copie = await ecrireLaCopie(dossier, prets)
    const attendues = new Map(prets.flatMap(({ fiches }) => fiches.map(({ id, ...donnees }) => [id, empreinteDocument(donnees)])))
    for (const { groupe } of prets) {
      try {
        const fait = await fusionnerUnGroupe(lot, groupe, { exclues, attendues, copie })
        // La marque de CE lancement : une réponse perdue après le commit, que
        // `runTransaction` a rejouée. Le groupe est bien fusionné maintenant.
        if (fait.deja && fait.deja.copie !== copie) {
          bilan.dejaFaits += 1
          continue
        }
        await ajouterAFusion(dossier, fait.deja ?? fait.resume)
        bilan.fusionnes += 1
      } catch (erreur) {
        if (erreur instanceof Saut) bilan.sautes.push([groupe.id, erreur.message])
        else if (erreur instanceof Abandon) bilan.abandonnes.push([groupe.id, erreur.message])
        else throw erreur
      }
    }
  }

  if (!execute) console.log(`Prêts à fusionner : ${prets.length}`)
  console.log(`Fusionnés : ${bilan.fusionnes} · sautés : ${bilan.sautes.length} · abandonnés : ${bilan.abandonnes.length} · déjà faits : ${bilan.dejaFaits}`)
  for (const [id, raison] of bilan.sautes) console.log(`  ${id} sauté : ${raison}`)
  for (const [id, raison] of bilan.abandonnes) console.log(`  ${id} abandonné : ${raison}`)
}

// ─── Défaire une fusion ──────────────────────────────────────────────────────

/**
 * Les fusions d'un lot : LES MARQUES EN BASE D'ABORD (relecture de la branche,
 * I1), puis `fusion.ndjson` pour ce qu'elles ne disent pas. Un groupe fusionné
 * dont la ligne locale manque se défait quand même.
 */
async function fusionsDuLot(dossier, lot) {
  const parGroupe = new Map()
  const marques = await db.collection(COLLECTION_JOURNAL_SIMS).where('lot', '==', lot).where('action', '==', 'reunir').get()
  for (const doc of marques.docs) {
    const marque = doc.data()
    if (marque.groupe && marque.ecrite) parGroupe.set(marque.groupe, resumeDe(marque))
  }
  try {
    for (const ligne of await readNdjson(path.join(dossier, 'fusion.ndjson'))) {
      if (!parGroupe.has(ligne.groupe)) parGroupe.set(ligne.groupe, ligne)
    }
  } catch {
    // Pas de fusion.ndjson : les marques suffisent.
  }
  return [...parGroupe.values()]
}

/** La gardée telle que la fusion l'a écrite, et aucune supprimée recréée depuis. */
function etatDeLaFusion(fusion, gardeeSnap, supprimeesSnaps) {
  if (!gardeeSnap.exists) throw new Saut(`la fiche gardée ${fusion.gardeeId} n’existe plus`)
  if (empreinteDocument(gardeeSnap.data()) !== fusion.ecrite) {
    // Les champs, pas leurs valeurs : de quoi savoir quoi regarder (M3).
    const cles = clesChangees(fusion.ecriteParCle ?? {}, empreintesParCle(gardeeSnap.data()))
    throw new Saut(`${fusion.gardeeId} a changé depuis la fusion (${cles.join(', ')})`)
  }
  const recreee = supprimeesSnaps.find((snap) => snap.exists)
  if (recreee) throw new Saut(`${recreee.id} existe de nouveau`)
}

/**
 * Un groupe, dans une transaction : la gardée reprend ses données d'avant, les
 * supprimées sont recréées, et chaque SIM repart vers sa fiche dans le journal
 * — la trace d'un déplacement, comme à l'aller.
 */
function annulerUnGroupe(lot, fusion, original) {
  const marque = marqueDAnnulation(lot, fusion.groupe)
  const gardeeRef = db.doc(`globalClients/${fusion.gardeeId}`)
  const allers = (fusion.journal ?? []).filter((id) => id !== `reunion-${lot}-${fusion.groupe}`)
  return db.runTransaction(async (t) => {
    if ((await t.get(marque)).exists) return 'deja'
    const [gardeeSnap, ...supprimeesSnaps] = await t.getAll(gardeeRef, ...fusion.supprimees.map((id) => db.doc(`globalClients/${id}`)))
    etatDeLaFusion(fusion, gardeeSnap, supprimeesSnaps)
    const entrees = allers.length > 0 ? await t.getAll(...allers.map(journalSims)) : []

    const heure = FieldValue.serverTimestamp()
    const commun = { motif: 'annulation', lot, uid: 'script', role: 'script', heure }
    t.set(gardeeRef, { ...original(fusion.gardeeId), updatedAt: heure })
    for (const id of fusion.supprimees) t.set(db.doc(`globalClients/${id}`), original(id))
    entrees.forEach((snap, rang) => {
      const aller = snap.data()
      // Une SIM en double ne part pas de la gardée : elle y était avant, ou
      // l'aller de la fiche qui l'a ajoutée a déjà son retour. Écrit, ce retour
      // ferait voir à Oxygen une seconde SIM partie (relecture, M2).
      if (!aller || aller.doublon) return
      const id = `annulation-${lot}-${fusion.groupe}-${rang}`
      t.set(journalSims(id), {
        commandeId: id,
        action: 'deplacer',
        clientId: aller.sourceId,
        sourceId: fusion.gardeeId,
        simId: aller.sourceSimId,
        sourceSimId: aller.simId,
        avant: aller.apres,
        apres: aller.avant,
        identifiants: aller.identifiants,
        storeId: aller.storeId,
        storeName: aller.storeName,
        ...commun,
        resultat: { success: true, clientId: aller.sourceId, simId: aller.sourceSimId, sourceId: fusion.gardeeId, sourceSupprimee: false },
      })
    })
    t.set(marque, {
      commandeId: marque.id,
      action: 'annuler-reunion',
      clientId: fusion.gardeeId,
      recreees: fusion.supprimees,
      ...commun,
      resultat: { success: true, clientId: fusion.gardeeId, recreees: fusion.supprimees },
    })
    return 'fait'
  })
}

async function annulerLesFusions(dossier) {
  const lot = path.basename(path.resolve(dossier))
  const fusions = await fusionsDuLot(dossier, lot)
  if (fusions.length === 0) echouer(`Aucune fusion à défaire pour le lot ${lot}.`)
  const copies = new Map()
  const copieDe = async (nom) => {
    if (!copies.has(nom)) copies.set(nom, new Map((await readNdjson(path.join(dossier, nom))).map((l) => [l.path, l.data])))
    return copies.get(nom)
  }
  const sdk = { Timestamp, GeoPoint, db }
  const bilan = { annules: 0, prets: 0, sautes: [], dejaAnnules: 0 }

  console.log(`Mode   : ${execute ? '⚠ EXECUTE — les fusions vont être défaites' : 'aperçu de l’annulation (aucune écriture)'}`)
  for (const fusion of fusions) {
    try {
      if ((await marqueDAnnulation(lot, fusion.groupe).get()).exists) {
        bilan.dejaAnnules += 1
        continue
      }
      const copie = await copieDe(fusion.copie)
      const original = (id) => {
        const donnees = copie.get(`globalClients/${id}`)
        if (!donnees) throw new Saut(`${id} est absente de ${fusion.copie}`)
        return reviveValue(donnees, sdk)
      }
      // Toutes présentes dans la copie avant d'écrire quoi que ce soit.
      for (const id of [fusion.gardeeId, ...fusion.supprimees]) original(id)
      const [gardeeSnap, ...supprimeesSnaps] = await db.getAll(
        db.doc(`globalClients/${fusion.gardeeId}`), ...fusion.supprimees.map((id) => db.doc(`globalClients/${id}`)),
      )
      etatDeLaFusion(fusion, gardeeSnap, supprimeesSnaps)
      if (!execute) {
        bilan.prets += 1
        continue
      }
      if (await annulerUnGroupe(lot, fusion, original) === 'deja') bilan.dejaAnnules += 1
      else bilan.annules += 1
    } catch (erreur) {
      if (!(erreur instanceof Saut)) throw erreur
      bilan.sautes.push([fusion.groupe, erreur.message])
    }
  }

  const fin = `sautés : ${bilan.sautes.length} · déjà annulés : ${bilan.dejaAnnules}`
  console.log(execute ? `Annulés : ${bilan.annules} · ${fin}` : `Seraient annulés : ${bilan.prets} · ${fin}`)
  for (const [id, raison] of bilan.sautes) console.log(`  ${id} sauté : ${raison}`)
}

if (dossierRapport && dossierAnnulation) echouer('--rapport et --annuler ne vont pas ensemble.')
if (dossierAnnulation) await annulerLesFusions(dossierAnnulation)
else if (dossierRapport) await reunirLesGroupesValides(dossierRapport)
else if (execute) echouer('--execute demande --rapport=<dossier> (fusion) ou --annuler=<dossier> (annulation).')
else await faireLeRapport()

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
 * numéro personnel en commun. La logique est dans `lib/reunionFiches.mjs`.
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
 * Usage :
 *   node scripts/reunirFiches.mjs                       le rapport
 *   node scripts/reunirFiches.mjs --sortie=<dossier>    le rapport, ailleurs
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { COLLECTION_ANNUAIRE, DOC_ETAT } from '../functions/src/clients/annuaireClients.js'
import {
  analyserGroupe, clesDeRemplissage, ecartesCsv, empreinteFiche, grouperPersonnes, rapportCsv,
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
  const analyses = groupes.map((g) => ({ ...g, ...analyserGroupe(g, contexte), ...contexte }))

  const dossier = sortie ?? path.join('backups', `reunion-${horodatage()}`)
  await mkdir(dossier, { recursive: true })
  await writeFile(path.join(dossier, 'groupes.csv'), rapportCsv(analyses), 'utf8')
  await writeFile(path.join(dossier, 'ecartes.csv'), ecartesCsv(ecartees), 'utf8')
  await writeFile(path.join(dossier, 'groupes.json'), `${JSON.stringify(analyses.map((a) => ({
    id: a.id,
    gardeeId: a.gardeeId,
    bloque: a.blocages.length > 0,
    fiches: a.fiches.map((f) => ({ id: f.id, empreinte: empreinteFiche(f) })),
  })), null, 2)}\n`, 'utf8')

  // ⚠ AUCUN NOM AU TERMINAL : il reste dans l'historique du shell. Les noms,
  //   identités et téléphones ne sont que dans le dossier, ignoré par git.
  const bloques = analyses.filter((a) => a.blocages.length > 0)
  const aSupprimer = analyses.filter((a) => a.blocages.length === 0).reduce((n, a) => n + a.fiches.length - 1, 0)
  console.log(`Dossier : ${dossier}`)
  console.log(`Groupes : ${analyses.length} (dont ${bloques.length} bloqués) · fiches à supprimer : ${aSupprimer} · clés écartées : ${ecartees.length}`)
  const raisons = new Map()
  for (const b of bloques.flatMap((a) => a.blocages)) {
    const raison = b.replace(/ :.*$| \(.*$/, '')
    raisons.set(raison, (raisons.get(raison) ?? 0) + 1)
  }
  for (const [raison, nombre] of raisons) console.log(`  bloqués — ${raison} : ${nombre}`)
  console.log('')
  console.log('À faire : ouvrir groupes.csv, écrire « oui » dans « valider » sur la ligne gardée des groupes à réunir.')
}

await faireLeRapport()

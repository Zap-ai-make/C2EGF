/**
 * effacerCodesTransfert.mjs — effacer les codes de retrait des transferts déjà
 * clos (audit du 14 décembre, SEC-21 ; décision de l'utilisateur, §12 point 6).
 *
 * APERÇU PAR DÉFAUT. Sans `--execute`, ce script ne touche à rien : il compte,
 * boutique par boutique, les lignes et les journaux qui gardent un code.
 *
 * POURQUOI
 * ────────
 * Le `codeTransfert` permet de retirer l'argent chez Western Union, Ria ou
 * MoneyGram. Depuis SEC-21, le serveur l'efface quand la ligne est validée ou
 * annulée, et ne le recopie plus dans le journal. Les lignes closes avant, et
 * les journaux `updateMoneyTransfer` et `trashMoneyTransfer`, le gardent.
 *
 * CE QU'IL FAIT, ET RIEN D'AUTRE
 * ──────────────────────────────
 *   · il efface `codeTransfert` des transferts de l'historique (validés ou
 *     annulés), et `before.codeTransfert` / `after.codeTransfert` de leurs
 *     journaux ;
 *   · une ligne en cours (`drafts`) garde son code : la caissière en a besoin ;
 *   · le nom et le téléphone restent ;
 *   · il n'affiche JAMAIS un code, ni en aperçu ni en exécution.
 *
 * ⚠ PAS DE SAUVEGARDE, ET C'EST VOULU : garder les codes ailleurs irait contre
 *   la décision. L'effacement ne se défait pas.
 *
 * LES QUATRE VERROUS POUR ÉCRIRE EN PRODUCTION (comme `fusionnerClients.mjs`)
 * ─────────────────────────────────────────────
 *   1. --execute
 *   2. --allow-production
 *   3. AKAYIS_ALLOW_EFFACER_CODES='true', propre à cette opération
 *   4. le projectId tapé au clavier, sur un vrai terminal
 *
 * Usage :
 *   node scripts/effacerCodesTransfert.mjs
 *   node scripts/effacerCodesTransfert.mjs --execute --allow-production
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { readFile } from 'node:fs/promises'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { ACTIONS_JOURNAL_TRANSFERT, TYPE_TRANSFERT_ARGENT, champsJournal, champsLigne } from './lib/codesTransfert.mjs'

const argv = process.argv.slice(2)
const execute = argv.includes('--execute')
const allowProductionFlag = argv.includes('--allow-production')

const echouer = (message) => {
  console.error('')
  console.error(message)
  process.exit(1)
}

// ── Identifiants ────────────────────────────────────────────────────────────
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
    envAllowProductionReset: process.env.AKAYIS_ALLOW_EFFACER_CODES,
    operation: 'Effacement des codes de retrait',
    variable: 'AKAYIS_ALLOW_EFFACER_CODES',
  }))
} catch (error) {
  echouerAvecAide(`Projet refusé : ${error.message}`)
}

if (!isProduction && !projectId.startsWith('demo-')) {
  echouer(`Projet refusé : « ${projectId} ».\nCe script ne touche que la production de ce dépôt ou un projet demo-*.`)
}

// Un émulateur resté dans le shell : le script lirait et écrirait l'émulateur
// en s'annonçant « PRODUCTION », et dirait « Reste : 0 » de la mauvaise base.
if (isProduction && process.env.FIRESTORE_EMULATOR_HOST) {
  echouer(
    'REFUS : FIRESTORE_EMULATOR_HOST est défini, et le projet est la PRODUCTION.\n'
    + 'Fermer ce terminal, ou retirer la variable, avant de relancer.',
  )
}

// ── Verrou 4 : la confirmation au clavier ───────────────────────────────────
if (execute && isProduction) {
  if (!process.stdin.isTTY) {
    echouer(
      'REFUS : effacer en PRODUCTION exige une confirmation tapée au clavier.\n'
      + "Le flux d'entrée n'est pas un terminal (pipe, CI). Opération bloquée.",
    )
  }
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const reponse = await rl.question(
    'ATTENTION : EFFACEMENT DES CODES DE RETRAIT en PRODUCTION, sans retour possible.\n'
    + `Tapez exactement le projectId (${PRODUCTION_PROJECT_ID}) pour confirmer : `,
  )
  rl.close()
  if (reponse.trim() !== PRODUCTION_PROJECT_ID) echouer('Confirmation invalide. Aucune écriture effectuée.')
}

initializeApp({ credential: serviceAccount ? cert(serviceAccount) : applicationDefault() })
const db = getFirestore()

console.log(`Projet : ${projectId}${isProduction ? '  (PRODUCTION)' : ''}`)
console.log(`Mode   : ${execute ? '⚠ EXECUTE — les codes vont être effacés' : 'aperçu (aucune écriture)'}`)

// ── Lecture : boutique par boutique ─────────────────────────────────────────
/**
 * Les boutiques : leurs fiches `stores`, plus les dossiers `clients/{id}` sans
 * fiche, comme `resetDataToZero.mjs` (relecture du lot E2, m1). Sans eux, leurs
 * lignes garderaient leur code, et la relecture finale dirait « Reste : 0 ».
 */
async function lesBoutiques() {
  const [fiches, dossiers] = await Promise.all([db.collection('stores').get(), db.collection('clients').listDocuments()])
  const noms = new Map(fiches.docs.map((d) => [d.id, d.data()?.name ?? d.id]))
  for (const dossier of dossiers) if (!noms.has(dossier.id)) noms.set(dossier.id, `${dossier.id}, sans fiche`)
  return [...noms].map(([id, nom]) => ({ id, nom }))
}

/** Les documents qui gardent un code, avec les champs à effacer. */
async function aEffacer() {
  const parBoutique = []
  for (const boutique of await lesBoutiques()) {
    const base = `clients/${boutique.id}`
    const [lignes, journaux] = await Promise.all([
      db.collection(`${base}/history`).where('type', '==', TYPE_TRANSFERT_ARGENT).get(),
      db.collection(`${base}/auditLogs`).where('action', 'in', [...ACTIONS_JOURNAL_TRANSFERT]).get(),
    ])
    const garder = (docs, champs) => docs
      .map((d) => ({ ref: d.ref, champs: champs(d.data()) }))
      .filter((d) => d.champs.length > 0)
    parBoutique.push({
      storeId: boutique.id,
      nom: boutique.nom,
      lignes: garder(lignes.docs, champsLigne),
      journaux: garder(journaux.docs, champsJournal),
    })
  }
  return parBoutique
}

const compter = (parBoutique) => ({
  lignes: parBoutique.reduce((n, b) => n + b.lignes.length, 0),
  journaux: parBoutique.reduce((n, b) => n + b.journaux.length, 0),
})

const parBoutique = await aEffacer()
for (const b of parBoutique) {
  if (b.lignes.length + b.journaux.length === 0) continue
  console.log(`  ${b.nom} (${b.storeId}) : ${b.lignes.length} ligne(s), ${b.journaux.length} journal(aux)`)
}
const total = compter(parBoutique)
console.log(`Total  : ${total.lignes} ligne(s) et ${total.journaux} journal(aux) gardent un code de retrait.`)

if (!execute) {
  console.log('Aperçu : rien n’a été effacé.')
  process.exit(0)
}

// ── Écriture : par lots de 400, sous la limite de 500 d'un lot Firestore ────
const documents = parBoutique.flatMap((b) => [...b.lignes, ...b.journaux])
for (let i = 0; i < documents.length; i += 400) {
  const lot = db.batch()
  for (const { ref, champs } of documents.slice(i, i + 400)) {
    lot.update(ref, Object.fromEntries(champs.map((champ) => [champ, FieldValue.delete()])))
  }
  await lot.commit()
}

// La relecture dit ce qui reste, pas ce qu'on croit avoir fait.
const reste = compter(await aEffacer())
console.log(`Effacé : ${documents.length} document(s). Reste : ${reste.lignes} ligne(s), ${reste.journaux} journal(aux).`)
if (reste.lignes + reste.journaux > 0) process.exit(1)

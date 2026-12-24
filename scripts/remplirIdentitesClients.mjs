/**
 * remplirIdentitesClients.mjs — remplir une fois le répertoire des numéros
 * d'identité (vérifier mon compte, spec 2026-12-23 §6.6, §6.10).
 *
 * POURQUOI
 * ────────
 * Le statut « Vérifié » doit savoir si le numéro lu sur une CNIB est déjà sur
 * une autre fiche. Le serveur le lit dans `identitesClients/{cle}`, que le
 * déclencheur des fiches tient à jour depuis son déploiement. Les fiches qui ne
 * changent plus n'y entreraient jamais : ce script les y met, une fois.
 *
 * QUAND
 * ─────
 * Après le déploiement de `majAnnuaireClients`, AVANT de prévenir Oxygen que
 * C2EGF est en service (docs/deployer-les-functions.md §29), et quand personne
 * ne saisit : une fiche modifiée pendant le script peut laisser une entrée en
 * trop. Le calcul l'écarte (il relit les autres porteurs du numéro), et le
 * déclencheur remet à sa clé une fiche qui en manque, à sa prochaine écriture.
 *
 * CE QU'IL FAIT
 * ─────────────
 *   1. Il lit l'annuaire (64 lectures) et vérifie qu'il est complet.
 *   2. Sans `--execute` : un rapport, sans aucune écriture — nombre de fiches,
 *      de numéros, d'écritures prévues, de valeurs de remplissage, et de fiches
 *      qui portent DÉJÀ un bloc `oxygen` (attendu : 0 avant la mise en service).
 *   3. Avec `--execute` : il efface la marque « complet », écrit par lots, en
 *      `arrayUnion` seulement, puis pose la marque. Il refuse s'il trouve déjà
 *      des blocs `oxygen` sur les fiches, sauf avec `--oxygen-vu`.
 *
 * ⚠ AUCUN NOM NI AUCUN NUMÉRO AU TERMINAL : ils resteraient dans l'historique.
 *
 * GARDES (comme reunirFiches.mjs)
 *   1. le projet : la production de ce dépôt ou un projet demo-* ;
 *   2. --allow-production ;
 *   3. AKAYIS_ALLOW_IDENTITES=true ;
 *   4. le projectId tapé au clavier, sur un vrai terminal.
 *
 * UTILISATION
 *   node scripts/remplirIdentitesClients.mjs
 *   node scripts/remplirIdentitesClients.mjs --execute --allow-production
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { readFile } from 'node:fs/promises'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { compterBlocsOxygen, ecrireIdentites, rapportIdentites, repertoireDepuisTranches } from './lib/identitesClients.mjs'

const argv = process.argv.slice(2)
const execute = argv.includes('--execute')
const allowProductionFlag = argv.includes('--allow-production')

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
    envAllowProductionReset: process.env.AKAYIS_ALLOW_IDENTITES,
    operation: 'Remplissage du répertoire des numéros',
    variable: 'AKAYIS_ALLOW_IDENTITES',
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
      'REFUS : remplir le répertoire en PRODUCTION exige une confirmation tapée au clavier.\n'
      + "Le flux d'entrée n'est pas un terminal (pipe, CI). Opération bloquée.",
    )
  }
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const reponse = await rl.question(
    'ATTENTION : REMPLISSAGE DU RÉPERTOIRE DES NUMÉROS en PRODUCTION.\n'
    + `Tapez exactement le projectId (${PRODUCTION_PROJECT_ID}) pour confirmer : `,
  )
  rl.close()
  if (reponse.trim() !== PRODUCTION_PROJECT_ID) echouer('Confirmation invalide. Aucune écriture effectuée.')
}

initializeApp({ credential: serviceAccount ? cert(serviceAccount) : applicationDefault() })
const db = getFirestore()

console.log(`Projet : ${projectId}${isProduction ? '  (PRODUCTION)' : ''}`)
console.log(`Mode   : ${execute ? 'écriture' : 'rapport (aucune écriture en base)'}`)

const annuaire = await db.collection('annuaireClients').get()
const etat = annuaire.docs.find((d) => d.id === '_etat')
if (etat?.get('complet') !== true) {
  echouer("L'annuaire n'est pas complet (`annuaireClients/_etat`). Le reconstruire d'abord (docs/rester-dans-le-quota-gratuit.md §A1).")
}
const tranches = annuaire.docs.filter((d) => d.id !== '_etat').map((d) => d.data())
const repertoire = repertoireDepuisTranches(tranches)
const rapport = rapportIdentites(repertoire, tranches)
const blocsOxygen = await compterBlocsOxygen(db)

console.log(`Lectures : ${annuaire.size} (l'annuaire) + celles des fiches qui portent un bloc oxygen`)
console.log(`Fiches : ${rapport.fiches} · numéros d'identité distincts : ${rapport.numeros} · écritures prévues : ${rapport.ecritures}`)
console.log(`Valeurs portées par 3 fiches ou plus (du remplissage) : ${rapport.remplissage.length}`)
console.log(`Fiches qui portent déjà un bloc oxygen : ${blocsOxygen}${blocsOxygen > 0 ? '  ⚠ attendu : 0 avant la mise en service' : ''}`)

// ⚠ AVANT LA MISE EN SERVICE, UN BLOC OXYGEN N'A PAS ÉTÉ ÉCRIT PAR LE SERVEUR :
//   un poste l'a posé avant les nouvelles règles. Le remplissage s'arrête là ;
//   `--oxygen-vu` le relance une fois les fiches regardées (ou pour une
//   réparation, Oxygen déjà en service).
if (execute && blocsOxygen > 0 && !argv.includes('--oxygen-vu')) {
  echouer(`REFUS : ${blocsOxygen} fiche(s) portent déjà un bloc oxygen. Les regarder, puis relancer avec --oxygen-vu.`)
}

if (execute) {
  const ecrites = await ecrireIdentites(db, FieldValue, repertoire)
  console.log(`Écrits : ${ecrites} documents dans identitesClients.`)
}

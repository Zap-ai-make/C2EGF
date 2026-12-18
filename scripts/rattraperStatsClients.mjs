/**
 * rattraperStatsClients.mjs — compter dans les statistiques des clients les
 * remboursements et retraits réglés avant leur mise en service
 * (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md §11).
 *
 * RAPPORT PAR DÉFAUT. Sans `--execute`, ce script ne touche à rien : il lit et
 * dit, boutique par boutique, ce qu'il rattraperait et combien d'écritures cela
 * coûterait.
 *
 * POURQUOI
 * ────────
 * Depuis le déploiement, chaque règlement complet compte sa durée dans
 * `statsClients/{fiche}` et pose `statsMesure` sur sa ligne. Les lignes réglées
 * avant n'y sont pas : sans ce rattrapage, la moyenne et le badge d'un agent ne
 * verraient que ses derniers jours.
 *
 * QUAND
 * ─────
 * APRÈS le déploiement des functions (`storeTransactionCommand`,
 * `addTransactionPayment`). À partir de là, tout nouveau règlement est marqué
 * par le serveur, et ce script saute les lignes marquées : aucun trou, aucun
 * double compte, hors connexion compris. Relancé, il ne refait rien.
 *
 * LE QUOTA GRATUIT
 * ────────────────
 * Une lecture par ligne lue, une écriture par ligne rattrapée et une par
 * fiche. `--plafond` borne les lignes lues par passage (5 000 par défaut, sous
 * les 50 000 lectures du jour) ; le script dit comment reprendre. Une boutique
 * par nuit si besoin.
 *
 * CE QU'IL ÉCRIT, ET CE QU'IL NE TOUCHE PAS
 * ─────────────────────────────────────────
 * `statsClients/{fiche}` (le document entier, relu dans la même transaction)
 * et `statsMesure` sur chaque ligne rattrapée. Ni solde, ni statut, ni montant,
 * ni `updatedAt` : la ligne ne remonte pas dans les écrans qui trient sur lui.
 *
 * LES QUATRE VERROUS POUR ÉCRIRE EN PRODUCTION (comme `supprimerRavitaillements.mjs`)
 * ─────────────────────────────────────────────
 *   1. --execute
 *   2. --allow-production
 *   3. AKAYIS_ALLOW_RATTRAPAGE_STATS='true', propre à cette opération
 *   4. le projectId tapé au clavier, sur un vrai terminal
 *
 * Usage :
 *   node scripts/rattraperStatsClients.mjs --toutes                         le rapport
 *   node scripts/rattraperStatsClients.mjs --boutique=<id> [--plafond=5000]
 *   node scripts/rattraperStatsClients.mjs --boutique=<id> --depuis-ligne=<chemin>   reprendre
 *   node scripts/rattraperStatsClients.mjs --toutes --execute --allow-production
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { readFile } from 'node:fs/promises'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { COLLECTION_STATS, ajouterMesure } from '../functions/src/clients/statsClient.js'
import { grouperParFiche, ligneARattraper, mesureRattrapee } from './lib/rattrapageStats.mjs'

const VARIABLE = 'AKAYIS_ALLOW_RATTRAPAGE_STATS'
const PLAFOND_PAR_DEFAUT = 5000
const TAILLE_PAGE = 300
/** Une transaction écrit au plus 500 documents : 400 lignes et leur fiche. */
const LIGNES_PAR_TRANSACTION = 400

const argv = process.argv.slice(2)
const option = (nom) => {
  const trouvee = argv.find((a) => a.startsWith(`--${nom}=`))
  return trouvee ? trouvee.slice(nom.length + 3) : null
}
const execute = argv.includes('--execute')
const allowProductionFlag = argv.includes('--allow-production')
const toutes = argv.includes('--toutes')
const optionBoutique = option('boutique')
const optionPlafond = option('plafond')
const depuisLigne = option('depuis-ligne')

const echouer = (message) => {
  console.error('')
  console.error(message)
  process.exit(1)
}

// ─── Les options, avant toute connexion ─────────────────────────────────────

if (Boolean(optionBoutique) === toutes) echouer('Choisir les boutiques : --boutique=<id> ou --toutes.')
if (depuisLigne && !optionBoutique) echouer('--depuis-ligne ne va qu’avec --boutique=<id>.')
if (depuisLigne && !depuisLigne.startsWith(`clients/${optionBoutique}/history/`)) {
  echouer(`--depuis-ligne doit être une ligne de cette boutique : clients/${optionBoutique}/history/<id>.`)
}
const plafond = optionPlafond === null ? PLAFOND_PAR_DEFAUT : Number(optionPlafond)
if (!Number.isSafeInteger(plafond) || plafond <= 0) echouer(`Plafond invalide : « ${optionPlafond} » (un nombre de lignes).`)

// ─── Le projet, et ses verrous ──────────────────────────────────────────────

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
    envAllowProductionReset: process.env[VARIABLE],
    operation: 'Rattrapage des statistiques des clients',
    variable: VARIABLE,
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
      'REFUS : rattraper les statistiques en PRODUCTION exige une confirmation tapée au clavier.\n'
      + "Le flux d'entrée n'est pas un terminal (pipe, CI). Opération bloquée.",
    )
  }
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const reponse = await rl.question(
    'ATTENTION : RATTRAPAGE DES STATISTIQUES DES CLIENTS en PRODUCTION.\n'
    + `Tapez exactement le projectId (${PRODUCTION_PROJECT_ID}) pour confirmer : `,
  )
  rl.close()
  if (reponse.trim() !== PRODUCTION_PROJECT_ID) echouer('Confirmation invalide. Aucune écriture effectuée.')
}

initializeApp({ credential: serviceAccount ? cert(serviceAccount) : applicationDefault() })
const db = getFirestore()

console.log(`Projet : ${projectId}${isProduction ? '  (PRODUCTION)' : ''}${execute ? '' : '  — RAPPORT, aucune écriture'}`)

// ─── Les lectures ───────────────────────────────────────────────────────────

const maintenant = new Date()
// Le premier jour du mois le plus ancien que garde une fiche (13 mois, le mois
// en cours compris). Une ligne réglée avant ne compterait dans aucune case.
const depuis = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 12, 1))

/** Chaque ancienne fiche d'une réunion → la fiche gardée. */
async function lireFichesGardees() {
  const snap = await db.collection('globalClients').where('anciennesFiches', '!=', null).get()
  const gardees = new Map()
  for (const doc of snap.docs) {
    for (const ancienne of doc.data().anciennesFiches ?? []) {
      if (typeof ancienne === 'string' && ancienne) gardees.set(ancienne, doc.id)
    }
  }
  return gardees
}

/**
 * Les lignes d'une boutique réglées depuis `depuis`, dans l'ordre du
 * règlement, au plus `budget` lignes lues.
 *
 * @returns {Promise<{lues: number, entrees: Array<{chemin: string, ref: object, mesure: object}>, dernier: string|null, coupe: boolean}>}
 */
async function lireBoutique(storeId, budget, ficheGardee, apres = null) {
  const requete = db.collection(`clients/${storeId}/history`)
    .where('validatedAt', '>=', Timestamp.fromDate(depuis))
    .orderBy('validatedAt')
  let curseur = apres ? await db.doc(apres).get() : null
  if (apres && !curseur.exists) echouer(`--depuis-ligne : la ligne ${apres} n'existe plus.`)

  const entrees = []
  let lues = 0
  let dernier = null
  while (lues < budget) {
    const demande = Math.min(TAILLE_PAGE, budget - lues)
    const page = await (curseur ? requete.startAfter(curseur) : requete).limit(demande).get()
    if (page.empty) break
    for (const doc of page.docs) {
      const donnees = doc.data()
      if (!ligneARattraper(donnees, { depuis })) continue
      const mesure = mesureRattrapee(donnees, ficheGardee)
      if (mesure) entrees.push({ chemin: doc.ref.path, ref: doc.ref, mesure })
    }
    lues += page.size
    curseur = page.docs[page.docs.length - 1]
    dernier = curseur.ref.path
    // Une page plus courte que demandée : la boutique est lue jusqu'au bout.
    if (page.size < demande) break
  }
  return { lues, entrees, dernier, coupe: lues >= budget }
}

// ─── Les écritures ──────────────────────────────────────────────────────────

/**
 * Une fiche, par lots de 400 lignes : chaque lot dans une transaction qui
 * relit ses lignes et la fiche de statistiques.
 *
 * ⚠ UNE LIGNE MARQUÉE ENTRE-TEMPS EST SAUTÉE. Le serveur a pu la régler, ou
 *   un autre passage la rattraper, depuis la lecture : la compter ici la
 *   compterait deux fois.
 */
async function rattraperFiche(fiche, entrees, ficheGardee) {
  let rattrapees = 0
  for (let i = 0; i < entrees.length; i += LIGNES_PAR_TRANSACTION) {
    const lot = entrees.slice(i, i + LIGNES_PAR_TRANSACTION)
    rattrapees += await db.runTransaction(async (t) => {
      const refStats = db.collection(COLLECTION_STATS).doc(fiche)
      const [statsSnap, ...lignes] = await t.getAll(refStats, ...lot.map((e) => e.ref))
      let stats = statsSnap.exists ? statsSnap.data() : null
      const aMarquer = []
      for (const snap of lignes) {
        if (!snap.exists || !ligneARattraper(snap.data(), { depuis })) continue
        const mesure = mesureRattrapee(snap.data(), ficheGardee)
        if (!mesure || mesure.fiche !== fiche) continue
        stats = ajouterMesure(stats, mesure, maintenant)
        aMarquer.push({ ref: snap.ref, mesure })
      }
      if (aMarquer.length === 0) return 0
      t.set(refStats, { jours: stats.jours, mois: stats.mois, majLe: maintenant })
      for (const { ref, mesure } of aMarquer) t.update(ref, { statsMesure: mesure })
      return aMarquer.length
    })
  }
  return rattrapees
}

// ─── Le passage ─────────────────────────────────────────────────────────────

const ficheGardee = await lireFichesGardees()
const boutiques = toutes
  ? (await db.collection('stores').get()).docs.map((d) => d.id).sort()
  : [optionBoutique]

let budget = plafond
let totalLues = 0
let totalEntrees = 0
const fichesTouchees = new Set()
let reprise = null
let rattrapees = 0

for (const storeId of boutiques) {
  if (budget <= 0) {
    reprise = `--boutique=${storeId}`
    break
  }
  const { lues, entrees, dernier, coupe } = await lireBoutique(storeId, budget, ficheGardee, storeId === optionBoutique ? depuisLigne : null)
  const groupes = grouperParFiche(entrees)
  console.log(`${storeId} : ${lues} lues, ${entrees.length} à rattraper, ${groupes.size} fiche(s)`)
  budget -= lues
  totalLues += lues
  totalEntrees += entrees.length
  for (const fiche of groupes.keys()) fichesTouchees.add(fiche)

  if (execute) {
    for (const [fiche, lot] of groupes) rattrapees += await rattraperFiche(fiche, lot, ficheGardee)
  }
  if (coupe && dernier) {
    reprise = `--boutique=${storeId} --depuis-ligne=${dernier}`
    break
  }
}

console.log('')
console.log(`Total : ${totalLues} lues, ${totalEntrees} à rattraper, ${fichesTouchees.size} fiche(s), ${totalEntrees + fichesTouchees.size} écriture(s) prévue(s)`)
if (execute) console.log(`Rattrapées : ${rattrapees} ligne(s).`)
else if (totalEntrees > 0) console.log('Pour écrire : ajouter --execute (et --allow-production en production).')
if (reprise) {
  console.log('')
  console.log(`Plafond atteint. Pour reprendre : node scripts/rattraperStatsClients.mjs ${reprise}${execute ? ' --execute' : ''}`)
  if (toutes) console.log('Puis les boutiques suivantes, une par une, ou --toutes une fois celles-ci finies.')
}

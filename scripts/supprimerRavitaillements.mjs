/**
 * supprimerRavitaillements.mjs — mettre à la corbeille des ravitaillements et
 * leurs retours (spec docs/superpowers/specs/2026-12-17-supprimer-ravitaillements-design.md,
 * mode d'emploi docs/supprimer-des-ravitaillements.md).
 *
 * RAPPORT PAR DÉFAUT. Sans `--rapport=<dossier> --execute`, ce script ne
 * touche à rien : il lit et écrit un tableur à relire.
 *
 * POURQUOI
 * ────────
 * Le serveur refuse de supprimer un ravitaillement (`UNCANCELLABLE_TYPES`,
 * storeTransactionCommand.js) : ni la caissière ni le gérant ne peuvent
 * défaire une livraison mal saisie. Ce script est réservé au propriétaire
 * (décision du 2026-12-17) — d'abord pour les erreurs de la phase de test,
 * avant le 15 décembre, puis pour les erreurs à venir.
 *
 * LES SOLDES : `--soldes=garder|corriger`, OBLIGATOIRE
 * ──────────────────────────────────────────────────
 *   · garder   : les réserves ne bougent pas (les anciens : elles ont été
 *                remises justes depuis) ;
 *   · corriger : une erreur récente. Le ravitaillement ressort de sa réserve,
 *                ses retours actifs y rendent ce qu'ils avaient vidé. Une
 *                réserve qui passerait sous zéro refuse la ligne.
 *
 * LES TROIS TEMPS
 * ───────────────
 *   1. Le rapport : `backups/ravitaillements-<horodatage>/rapport.csv` (à
 *      relire) et `plan.json` (ce que l'effacement relira). Aucune écriture.
 *   2. L'effacement des SEULES lignes du rapport : copie écrite et relue avant
 *      la première écriture, puis une transaction par ravitaillement. Une ligne
 *      qui a bougé depuis le rapport, ou déjà à la corbeille, est sautée.
 *   3. Au besoin, l'annulation : les documents reprennent leur copie, et les
 *      réserves leur argent en `corriger`.
 *
 * LES QUATRE VERROUS POUR ÉCRIRE EN PRODUCTION (comme `reunirFiches.mjs`)
 * ─────────────────────────────────────────────
 *   1. --execute
 *   2. --allow-production
 *   3. AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS='true', propre à cette opération
 *   4. le projectId tapé au clavier, sur un vrai terminal
 *
 * Usage :
 *   node scripts/supprimerRavitaillements.mjs --avant=2026-12-15 --soldes=garder
 *   node scripts/supprimerRavitaillements.mjs --boutique=<id ou nom> --jour=2026-12-18 [--montant=500000] --soldes=corriger
 *   node scripts/supprimerRavitaillements.mjs --rapport=<dossier>                                ce que ferait l'effacement
 *   node scripts/supprimerRavitaillements.mjs --rapport=<dossier> --execute --allow-production
 *   node scripts/supprimerRavitaillements.mjs --annuler=<dossier>                                ce que déferait l'annulation
 *   node scripts/supprimerRavitaillements.mjs --annuler=<dossier> --execute --allow-production
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app'
import { GeoPoint, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveResetProject, PRODUCTION_PROJECT_ID } from './lib/assertResetProject.mjs'
import { echouerAvecAide } from './lib/aideIdentifiants.mjs'
import { NdjsonWriter, readNdjson, reviveValue } from './lib/firestoreBackup.mjs'
import {
  TYPE_RAVITAILLEMENT, TYPE_RETOUR, borneUtc, empreinte, empreinteHorsCorbeille, marquesCorbeille, planifierLigne,
  rapportCsv, resoudreBoutique, restaurerSoldes, selectionner,
} from './lib/suppressionRavitaillements.mjs'

const VARIABLE = 'AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS'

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
const optionAvant = option('avant')
const optionBoutique = option('boutique')
const optionJour = option('jour')
const optionMontant = option('montant')
const optionSoldes = option('soldes')

const echouer = (message) => {
  console.error('')
  console.error(message)
  process.exit(1)
}

// ─── Les options, avant toute connexion ─────────────────────────────────────

if (dossierRapport && dossierAnnulation) echouer('--rapport et --annuler ne vont pas ensemble.')

let avant = null
let jour = null
let montant = null
if (!dossierRapport && !dossierAnnulation) {
  if (optionSoldes !== 'garder' && optionSoldes !== 'corriger') {
    echouer(
      'Dire ce que deviennent les soldes :\n'
      + '  --soldes=garder    les réserves ne bougent pas (les anciens ravitaillements) ;\n'
      + "  --soldes=corriger  une erreur récente : l'argent ressort de la réserve.",
    )
  }
  const parBoutique = Boolean(optionBoutique || optionJour)
  if (Boolean(optionAvant) === parBoutique) {
    echouer('Choisir les lignes : --avant=AAAA-MM-JJ, OU --boutique=<id ou nom> --jour=AAAA-MM-JJ [--montant=N].')
  }
  if (parBoutique && !(optionBoutique && optionJour)) echouer('--boutique et --jour vont ensemble.')
  if (execute) echouer("--execute ne s'emploie qu'avec --rapport=<dossier> ou --annuler=<dossier> : on n'efface que ce qu'on a relu.")
  try {
    avant = optionAvant ? borneUtc(optionAvant) : null
    jour = optionJour ? borneUtc(optionJour) : null
  } catch (error) {
    echouer(error.message)
  }
  if (optionMontant !== null) {
    montant = Number(optionMontant)
    if (!Number.isSafeInteger(montant) || montant <= 0) echouer(`Montant invalide : « ${optionMontant} » (un entier en FCFA, sans espaces).`)
  }
}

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
    operation: 'Suppression de ravitaillements',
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
      'REFUS : supprimer des ravitaillements en PRODUCTION exige une confirmation tapée au clavier.\n'
      + "Le flux d'entrée n'est pas un terminal (pipe, CI). Opération bloquée.",
    )
  }
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const reponse = await rl.question(
    `ATTENTION : ${dossierAnnulation ? 'ANNULATION D’UNE SUPPRESSION' : 'SUPPRESSION'} DE RAVITAILLEMENTS en PRODUCTION.\n`
    + `Tapez exactement le projectId (${PRODUCTION_PROJECT_ID}) pour confirmer : `,
  )
  rl.close()
  if (reponse.trim() !== PRODUCTION_PROJECT_ID) echouer('Confirmation invalide. Aucune écriture effectuée.')
}

initializeApp({ credential: serviceAccount ? cert(serviceAccount) : applicationDefault() })
const db = getFirestore()

console.log(`Projet : ${projectId}${isProduction ? '  (PRODUCTION)' : ''}`)

// ─── Les lectures ───────────────────────────────────────────────────────────

/** `AAAAMMJJ-HHMMSS`, à l'heure du poste : le nom d'un dossier ou d'une copie. */
function horodatage(date = new Date()) {
  const d2 = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${d2(date.getMonth() + 1)}${d2(date.getDate())}-${d2(date.getHours())}${d2(date.getMinutes())}${d2(date.getSeconds())}`
}

const historique = (storeId) => db.collection(`clients/${storeId}/history`)
const refSoldes = (storeId) => db.doc(`clients/${storeId}/networkBalances/current`)

/**
 * LA MARQUE D'UN EFFACEMENT, en base, à identifiant fixe (relecture finale,
 * I1 et C1). Écrite dans la transaction qui met la ligne à la corbeille, elle
 * nomme la copie de CE lancement et les retours emportés : l'annulation part
 * d'elle, pas d'un journal local qu'une réponse perdue ou un arrêt laisserait
 * incomplet, ni d'une copie plus récente qui montrerait la ligne déjà supprimée.
 */
const refMarque = (lot, ligne) => db.doc(`clients/${ligne.storeId}/auditLogs/rav-${lot}-${ligne.id}`)

async function lireBoutiques() {
  const snap = await db.collection('stores').get()
  return snap.docs.map((d) => ({ id: d.id, name: d.data().name || '' })).sort((a, b) => a.id.localeCompare(b.id))
}

/** Une requête sur le seul `type` : l'index simple suffit, aucun index à déployer. */
async function lireType(storeId, type) {
  const snap = await historique(storeId).where('type', '==', type).get()
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }))
}

// ─── 1. Le rapport ──────────────────────────────────────────────────────────

async function faireRapport() {
  const boutiques = await lireBoutiques()
  let cibles
  try {
    cibles = optionBoutique ? [resoudreBoutique(boutiques, optionBoutique)] : boutiques.map((b) => b.id)
  } catch (error) {
    echouer(error.message)
  }
  const noms = new Map(boutiques.map((b) => [b.id, b.name]))

  const lignes = []
  for (const storeId of cibles) {
    const lus = await lireType(storeId, TYPE_RAVITAILLEMENT)
    const parId = new Map(lus.map((l) => [l.id, l.data]))
    const choisis = selectionner(lus.map((l) => ({ id: l.id, ...l.data })), { avant, jour, montant })
    if (choisis.length === 0) continue
    const retours = (await lireType(storeId, TYPE_RETOUR)).map((l) => ({ id: l.id, ...l.data }))
    // En `corriger`, les lignes d'une même boutique s'enchaînent : chacune part
    // des soldes que laisse la précédente.
    let soldes = (await refSoldes(storeId).get()).data()?.balances ?? {}
    for (const ravitaillement of choisis) {
      const ligne = planifierLigne({ storeId, storeName: noms.get(storeId) || '', ravitaillement, retours, soldes, mode: optionSoldes, avant })
      if (!ligne.refus) soldes = ligne.soldesApres
      lignes.push({ ...ligne, empreinte: empreinte(parId.get(ravitaillement.id)) })
    }
  }

  const lot = `rav-${horodatage()}-${randomBytes(3).toString('hex')}`
  const dossier = sortie ?? path.join('backups', `ravitaillements-${horodatage()}`)
  await mkdir(dossier, { recursive: true })
  const criteres = { avant: optionAvant, boutique: optionBoutique, jour: optionJour, montant }
  await writeFile(path.join(dossier, 'plan.json'), JSON.stringify({ lot, mode: optionSoldes, projectId, creeLe: new Date().toISOString(), criteres, lignes }, null, 2))
  await writeFile(path.join(dossier, 'rapport.csv'), rapportCsv(lignes))

  const acceptees = lignes.filter((l) => !l.refus)
  const total = acceptees.reduce((somme, l) => somme + l.montant, 0)
  console.log('')
  if (lignes.length === 0) {
    console.log('Aucun ravitaillement ne correspond.')
  } else {
    console.log(`${acceptees.length} ravitaillement(s) à mettre à la corbeille, dans ${new Set(acceptees.map((l) => l.storeId)).size} boutique(s), ${total.toLocaleString('fr-FR')} FCFA.`)
    console.log(`Soldes : ${optionSoldes === 'garder' ? 'ne bougent pas' : 'corrigés (l’argent ressort des réserves)'}.`)
    const refusees = lignes.length - acceptees.length
    if (refusees > 0) console.log(`${refusees} refusé(s) : voir la colonne « action ».`)
  }
  console.log(`Rapport : ${path.join(dossier, 'rapport.csv')}`)
  console.log('')
  console.log('Après relecture, effacer :')
  console.log(`  node scripts/supprimerRavitaillements.mjs --rapport=${dossier} --execute --allow-production`)
}

// ─── 2. L'effacement ────────────────────────────────────────────────────────

async function lirePlan(dossier) {
  const fichier = path.join(dossier, 'plan.json')
  if (!existsSync(fichier)) echouer(`Pas de plan.json dans « ${dossier} » : faire d'abord le rapport.`)
  const plan = JSON.parse(await readFile(fichier, 'utf8'))
  if (plan.projectId !== projectId) echouer(`Ce rapport a été fait sur « ${plan.projectId} », pas sur « ${projectId} ».`)
  if (optionSoldes && optionSoldes !== plan.mode) echouer(`Ce rapport a été fait en --soldes=${plan.mode}. Refaire le rapport pour changer de mode.`)
  return plan
}

/**
 * Où en est une ligne du rapport, relue maintenant (dans la transaction quand
 * `lecteur` en est une). Toutes les lectures avant toute écriture.
 */
async function etatLigne(lecteur, ligne, plan) {
  const ravRef = historique(ligne.storeId).doc(ligne.id)
  const snap = await lecteur.get(ravRef)
  if (!snap.exists) return { sauter: 'introuvable' }
  const donnees = snap.data()
  if (donnees.deletedAt) return { sauter: donnees.suppressionLot === plan.lot ? 'déjà à la corbeille (ce lot)' : 'déjà à la corbeille' }
  if (empreinte(donnees) !== ligne.empreinte) return { sauter: 'a changé depuis le rapport' }

  const retoursSnap = await lecteur.get(historique(ligne.storeId).where('replenishmentId', '==', ligne.id))
  const actifs = retoursSnap.docs.filter((d) => d.data().type === TYPE_RETOUR && !d.data().deletedAt)
  const ids = actifs.map((d) => d.id).sort()
  if (JSON.stringify(ids) !== JSON.stringify([...ligne.retoursIds].sort())) return { sauter: 'a changé depuis le rapport (retours)' }

  const balanceRef = refSoldes(ligne.storeId)
  const soldes = (await lecteur.get(balanceRef)).data()?.balances ?? {}
  const recalcul = planifierLigne({
    storeId: ligne.storeId,
    storeName: ligne.storeName,
    ravitaillement: { id: ligne.id, ...donnees },
    retours: actifs.map((d) => ({ id: d.id, ...d.data() })),
    soldes,
    mode: plan.mode,
    avant: plan.criteres?.avant ? borneUtc(plan.criteres.avant) : null,
  })
  if (recalcul.refus) return { sauter: recalcul.refus }
  return { ravRef, actifs, balanceRef, soldesAvant: soldes, soldesApres: recalcul.soldesApres }
}

const lecteurDirect = { get: (cible) => cible.get() }

async function effacer() {
  const plan = await lirePlan(dossierRapport)
  const lignes = plan.lignes.filter((l) => !l.refus)

  if (!execute) {
    console.log('')
    console.log('APERÇU — aucune écriture.')
    for (const ligne of lignes) {
      const etat = await etatLigne(lecteurDirect, ligne, plan)
      console.log(`  ${ligne.storeName || ligne.storeId}  ${ligne.id}  ${etat.sauter ? `sautée : ${etat.sauter}` : 'à mettre à la corbeille'}`)
    }
    console.log('')
    console.log('Pour effacer : ajouter --execute --allow-production.')
    return
  }

  // La copie d'abord, relue avant la première écriture. Un nom par lancement,
  // et jamais une ligne déjà à la corbeille : sa bonne copie est celle du
  // lancement qui l'a effacée (relecture finale, C1).
  const copie = `copie-${horodatage()}-${randomBytes(3).toString('hex')}.ndjson`
  const ecrivain = new NdjsonWriter(path.join(dossierRapport, copie))
  const attendus = new Set()
  for (const ligne of lignes) {
    const rav = await historique(ligne.storeId).doc(ligne.id).get()
    if (!rav.exists || rav.data().deletedAt) continue
    await ecrivain.writeDoc(rav.ref.path, rav.data())
    attendus.add(rav.ref.path)
    const retours = await historique(ligne.storeId).where('replenishmentId', '==', ligne.id).get()
    for (const r of retours.docs) {
      await ecrivain.writeDoc(r.ref.path, r.data())
      attendus.add(r.ref.path)
    }
  }
  for (const storeId of new Set(lignes.map((l) => l.storeId))) {
    const s = await refSoldes(storeId).get()
    if (s.exists) {
      await ecrivain.writeDoc(s.ref.path, s.data())
      attendus.add(s.ref.path)
    }
  }
  await ecrivain.close()
  const relus = new Set((await readNdjson(path.join(dossierRapport, copie))).map((l) => l.path))
  if (relus.size !== attendus.size || [...attendus].some((p) => !relus.has(p))) {
    echouer(`La copie relue ne correspond pas à ce qui a été lu (${relus.size} sur ${attendus.size}). Aucune écriture effectuée.`)
  }

  let supprimes = 0
  let sautes = 0
  for (const ligne of lignes) {
    const faitLe = new Date()
    const resultat = await db.runTransaction(async (t) => {
      const etat = await etatLigne(t, ligne, plan)
      if (etat.sauter) return etat
      const marques = marquesCorbeille({ lot: plan.lot, faitLe })
      // Le ravitaillement quitte aussi l'écoute des livraisons dues
      // (`replenishmentStatus == 'open'`, historyService.js) : sans quoi chaque
      // poste le relirait à chaque ouverture, pour l'écarter ensuite en mémoire.
      t.update(etat.ravRef, { ...marques, replenishmentStatus: 'deleted' })
      for (const r of etat.actifs) t.update(r.ref, marques)
      if (plan.mode === 'corriger') t.set(etat.balanceRef, { balances: etat.soldesApres, updatedAt: faitLe }, { merge: true })
      t.set(refMarque(plan.lot, ligne), {
        action: 'scriptSupprimerRavitaillement',
        transactionId: ligne.id,
        retoursIds: etat.actifs.map((r) => r.id),
        mode: plan.mode,
        lot: plan.lot,
        copie,
        uid: 'script',
        beforeBalances: etat.soldesAvant,
        afterBalances: etat.soldesApres,
        createdAt: faitLe,
      })
      return { retoursIds: etat.actifs.map((r) => r.id) }
    })
    const entree = resultat.sauter
      ? { id: ligne.id, storeId: ligne.storeId, resultat: 'sauté', raison: resultat.sauter }
      : { id: ligne.id, storeId: ligne.storeId, resultat: 'supprimé', retoursIds: resultat.retoursIds }
    if (resultat.sauter) sautes += 1
    else supprimes += 1
    await appendFile(path.join(dossierRapport, 'execution.ndjson'), `${JSON.stringify({ ...entree, copie, mode: plan.mode, lot: plan.lot, faitLe: faitLe.toISOString() })}\n`)
    console.log(`  ${ligne.storeName || ligne.storeId}  ${ligne.id}  ${resultat.sauter ? `sautée : ${resultat.sauter}` : 'à la corbeille'}`)
  }
  console.log('')
  console.log(`${supprimes} mis à la corbeille, ${sautes} sauté(s). Journal : ${path.join(dossierRapport, 'execution.ndjson')}`)
  if (supprimes > 0) console.log(`Pour défaire : node scripts/supprimerRavitaillements.mjs --annuler=${dossierRapport} --execute --allow-production`)
}

// ─── 3. L'annulation ────────────────────────────────────────────────────────

/**
 * L'annulation part des MARQUES en base (`refMarque`), une lecture par ligne
 * du plan : `execution.ndjson` n'est plus qu'un journal à lire par l'humain.
 * Chaque ligne reprend la copie du lancement qui l'a effacée, et seulement si
 * rien n'a bougé depuis — le document, hors ce que la corbeille y a posé, et
 * aucun retour ajouté (relecture finale, C1, I1, I2).
 */
async function annuler() {
  const plan = await lirePlan(dossierAnnulation)
  const sdk = { Timestamp, GeoPoint, db }
  const copies = new Map()
  const lireCopie = async (fichier) => {
    if (!copies.has(fichier)) {
      const chemin = path.join(dossierAnnulation, fichier)
      const lues = existsSync(chemin) ? await readNdjson(chemin) : []
      copies.set(fichier, new Map(lues.map((l) => [l.path, l.data])))
    }
    return copies.get(fichier)
  }

  const aDefaire = []
  for (const ligne of plan.lignes.filter((l) => !l.refus)) {
    const marque = await refMarque(plan.lot, ligne).get()
    if (marque.exists && !marque.data().restaureLe) aDefaire.push({ ligne, marque: marque.data() })
  }

  if (!execute) {
    console.log('')
    console.log(`APERÇU — aucune écriture. ${aDefaire.length} ravitaillement(s) à remettre${plan.mode === 'corriger' ? ', avec leur argent dans les réserves' : ''}.`)
    console.log('Pour annuler : ajouter --execute --allow-production.')
    return
  }

  let remis = 0
  let sautes = 0
  for (const { ligne, marque } of aDefaire) {
    const copie = await lireCopie(marque.copie)
    const chemins = [ligne.id, ...marque.retoursIds].map((id) => `clients/${ligne.storeId}/history/${id}`)
    const faitLe = new Date()
    const resultat = await db.runTransaction(async (t) => {
      const marqueRef = refMarque(plan.lot, ligne)
      const marqueSnap = await t.get(marqueRef)
      const snaps = await Promise.all(chemins.map((c) => t.get(db.doc(c))))
      const retoursSnap = await t.get(historique(ligne.storeId).where('replenishmentId', '==', ligne.id))
      const balanceRef = refSoldes(ligne.storeId)
      const soldes = (await t.get(balanceRef)).data()?.balances ?? {}

      if (!marqueSnap.exists || marqueSnap.data().restaureLe) return { sauter: 'déjà remis' }
      if (chemins.some((c) => !copie.has(c))) return { sauter: 'absent de la copie' }
      const avantEffacement = chemins.map((c) => reviveValue(copie.get(c), sdk))
      if (avantEffacement[0].deletedAt) return { sauter: 'la copie le montre déjà supprimé' }
      if (snaps.some((s) => !s.exists || s.data().suppressionLot !== plan.lot)) return { sauter: 'a changé depuis l’effacement' }
      if (snaps.some((s, i) => empreinteHorsCorbeille(s.data()) !== empreinteHorsCorbeille(avantEffacement[i]))) {
        return { sauter: 'a changé depuis l’effacement' }
      }
      if (retoursSnap.docs.some((d) => d.data().type === TYPE_RETOUR && !d.data().deletedAt)) {
        return { sauter: 'un retour a été ajouté depuis l’effacement' }
      }

      let soldesApres = soldes
      if (plan.mode === 'corriger') {
        const remise = restaurerSoldes({ soldes, ligne: avantEffacement[0], retours: avantEffacement.slice(1) })
        if (remise.refus) return { sauter: remise.refus }
        soldesApres = remise.soldesApres
      }
      chemins.forEach((c, i) => t.set(db.doc(c), avantEffacement[i]))
      if (plan.mode === 'corriger') t.set(balanceRef, { balances: soldesApres, updatedAt: faitLe }, { merge: true })
      t.update(marqueRef, { restaureLe: faitLe })
      t.set(db.collection(`clients/${ligne.storeId}/auditLogs`).doc(), {
        action: 'scriptRestaurerRavitaillement',
        transactionId: ligne.id,
        retoursIds: marque.retoursIds,
        mode: plan.mode,
        lot: plan.lot,
        uid: 'script',
        beforeBalances: soldes,
        afterBalances: soldesApres,
        createdAt: faitLe,
      })
      return {}
    })
    if (resultat.sauter) sautes += 1
    else remis += 1
    await appendFile(path.join(dossierAnnulation, 'annulation.ndjson'), `${JSON.stringify({ id: ligne.id, storeId: ligne.storeId, resultat: resultat.sauter ? 'sauté' : 'remis', raison: resultat.sauter, faitLe: faitLe.toISOString() })}\n`)
    console.log(`  ${ligne.storeName || ligne.storeId}  ${ligne.id}  ${resultat.sauter ? `sauté : ${resultat.sauter}` : 'remis'}`)
  }
  console.log('')
  console.log(`${remis} remis, ${sautes} sauté(s).`)
}

if (dossierAnnulation) await annuler()
else if (dossierRapport) await effacer()
else await faireRapport()

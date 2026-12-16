/**
 * positionParTelephone.js — la position de la boutique mesurée par un
 * téléphone, puis renvoyée au PC.
 *
 * Spec : docs/superpowers/specs/2026-12-13-position-par-telephone-design.md.
 *
 * POURQUOI UN TÉLÉPHONE
 * ─────────────────────
 * Un PC n'a pas de GPS : le navigateur devine sa position par le Wi-Fi, à une
 * centaine de mètres près. Le PC affiche un QR code ; un téléphone le scanne,
 * mesure au GPS et dépose le point ; le PC le montre sur sa carte, et le
 * gérant l'enregistre (`updateStorePosition`).
 *
 * ⚠ LE TÉLÉPHONE N'A PAS DE COMPTE. Le jeton du QR code est sa seule clé :
 *   16 octets aléatoires, valable 10 minutes, servi une fois. Il ne permet que
 *   de PROPOSER un point ; la fiche de la boutique n'est jamais écrite ici.
 *
 * ⚠ UN SEUL REFUS POUR UN JETON INCONNU, EXPIRÉ, SERVI OU FERMÉ : dire
 *   lequel renseignerait celui qui en essaie au hasard.
 *
 * ⚠ LE PC REÇOIT UNE DURÉE, PAS UNE HEURE (relecture finale, I-2) : une heure
 *   du serveur comparée à l'horloge d'un PC mal réglé fermait le QR code
 *   aussitôt affiché.
 */

import { randomBytes } from 'node:crypto'
import { DealerRequestError } from '../errors.js'
import { exigerBoutiqueActive, readValidatedProfile, validateAuthUid, validateInputPayload } from '../dealerRequests/shared.js'
import { positionSaisie } from './position.js'

export const COLLECTION_JETONS_POSITION = 'jetonsPosition'
export const DUREE_JETON_MS = 10 * 60 * 1000

/** 16 octets en base64url : 22 caractères, sans remplissage. */
const FORMAT_JETON = /^[A-Za-z0-9_-]{22}$/

const jetonInvalide = () => new DealerRequestError('JETON_INVALIDE', 'Ce QR code n’est plus valable. Recommencez depuis le PC.')

/**
 * ⚠ LE VOLUME DE `deposer`, BORNÉ AVANT TOUTE LECTURE (audit du 14 décembre,
 *   SEC-20). La page du téléphone est publique : chaque jeton bien formé
 *   coûtait une lecture, et `maxInstances: 1` ne bornait que les appels
 *   simultanés. Une seule instance, donc un compteur en mémoire suffit. Un
 *   téléphone dépose une fois par mesure : 30 par minute, pour toutes les
 *   boutiques, laisse une large marge.
 */
export const DEPOTS_PAR_MINUTE = 30

export function creerLimiteurDepots(limite = DEPOTS_PAR_MINUTE, fenetreMs = 60_000) {
  const recents = []
  return (ms) => {
    while (recents.length > 0 && recents[0] <= ms - fenetreMs) recents.shift()
    if (recents.length >= limite) throw new DealerRequestError('TROP_DE_DEPOTS', 'Trop d’essais. Réessayez dans une minute.')
    recents.push(ms)
  }
}

const LIMITEUR_DEPOTS = creerLimiteurDepots()

const validerCompteBoutique = (profile) => {
  if (!profile?.active) throw new DealerRequestError('PROFILE_INACTIVE', 'Votre compte est désactivé.')
  if (profile.role !== 'store_admin') throw new DealerRequestError('ROLE_FORBIDDEN', 'Seul le compte boutique mesure sa position.')
  if (typeof profile.storeId !== 'string' || !profile.storeId) {
    throw new DealerRequestError('STORE_ID_REQUIRED', 'Votre compte n’est rattaché à aucune boutique.')
  }
}

/** Le PC ouvre un jeton pour sa boutique : le compte boutique seul. */
async function ouvrir(request, { db, Timestamp, maintenant, aleatoire }) {
  const uid = validateAuthUid(request.auth?.uid)
  const { profile } = await readValidatedProfile(db, uid, validerCompteBoutique)
  await exigerBoutiqueActive(db, profile.storeId)
  const jeton = aleatoire().toString('base64url')
  const ms = maintenant()
  await db.doc(`${COLLECTION_JETONS_POSITION}/${jeton}`).create({
    storeId: profile.storeId,
    uid,
    etat: 'attente',
    creeLe: Timestamp.fromMillis(ms),
    expireLe: Timestamp.fromMillis(ms + DUREE_JETON_MS),
  })
  return { jeton, dureeMs: DUREE_JETON_MS }
}

/**
 * Le PC ferme son QR code (relecture finale, m-7) : un téléphone qui l'a
 * scanné est alors refusé, au lieu de s'entendre dire « Retournez au PC »
 * quand le PC n'écoute plus. Un jeton déjà servi reste tel quel.
 */
async function fermer(request, data, { db }) {
  const uid = validateAuthUid(request.auth?.uid)
  if (typeof data.jeton !== 'string' || !FORMAT_JETON.test(data.jeton)) throw jetonInvalide()
  const ref = db.doc(`${COLLECTION_JETONS_POSITION}/${data.jeton}`)
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref)
    if (!snap.exists || snap.get('uid') !== uid) throw jetonInvalide()
    if (snap.get('etat') === 'attente') t.update(ref, { etat: 'fermee' })
    return { ok: true }
  })
}

/** Le téléphone dépose le point mesuré : sans compte, une seule fois. */
async function deposer(data, { db, Timestamp, maintenant, limiteur }) {
  if (typeof data.jeton !== 'string' || !FORMAT_JETON.test(data.jeton)) throw jetonInvalide()
  const brute = data.position
  const lue = brute && typeof brute === 'object' && !Array.isArray(brute) ? brute : null
  // La source est la nôtre : le téléphone ne choisit que ses mesures.
  const saisie = positionSaisie(lue && { ...lue, source: 'appareil' })
  if (!saisie.ok) throw new DealerRequestError('POSITION_INVALIDE', 'Position invalide.')
  // Juste avant la lecture : seul ce qui coûte une lecture compte (SEC-20).
  limiteur(maintenant())

  const ref = db.doc(`${COLLECTION_JETONS_POSITION}/${data.jeton}`)
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref)
    const ms = maintenant()
    // Sans date d'expiration lisible, le jeton est refusé (relecture finale, m-4).
    if (!snap.exists || snap.get('etat') !== 'attente' || !(ms <= snap.get('expireLe')?.toMillis?.())) throw jetonInvalide()
    t.update(ref, { etat: 'deposee', position: saisie.position, deposeeLe: Timestamp.fromMillis(ms) })
    return { ok: true }
  })
}

/**
 * `aleatoire` : la source des jetons (`randomBytes(16)`), injectée par les tests.
 */
export async function positionParTelephoneHandler(request, { db, Timestamp, maintenant = Date.now, aleatoire = () => randomBytes(16), limiteur = LIMITEUR_DEPOTS }) {
  const data = validateInputPayload(request.data ?? {}, ['action', 'jeton', 'position'])
  const deps = { db, Timestamp, maintenant, aleatoire, limiteur }
  if (data.action === 'ouvrir') return ouvrir(request, deps)
  if (data.action === 'deposer') return deposer(data, deps)
  if (data.action === 'fermer') return fermer(request, data, deps)
  throw new DealerRequestError('INVALID_COMMANDE', 'Action inconnue.')
}

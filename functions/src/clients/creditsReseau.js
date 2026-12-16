/**
 * creditsReseau.js — « ce client a-t-il un crédit ailleurs ? », en une requête.
 *
 * POURQUOI CE MODE EXISTE
 * ───────────────────────
 * Un agent prend un crédit à une boutique, puis va à une autre, parfois avec
 * une autre SIM. La boutique qui le sert ne le voit pas : `firestore.rules`
 * ferme `clients/{storeId}/drafts` à ses seuls membres. Le serveur, lui, voit
 * tout ; c'est ici qu'on décide ce qui sort (spec 2026-12-15-credits-reseau).
 *
 * Un crédit, c'est un DÉPÔT NON TERMINÉ dont il reste quelque chose à payer.
 * C2EGF n'a pas de nature « Crédit » : la boutique a envoyé l'e-float, le
 * client lui doit l'argent.
 *
 * CE QUE ÇA COÛTE, ET POURQUOI C'EST LE PLUS BAS POSSIBLE
 * ───────────────────────────────────────────────────────
 * La caisse appelle ce mode à chaque client désigné : ~1 500 fois par jour pour
 * le réseau. Une seule requête par appel, qui coûte UNE lecture quand elle ne
 * trouve rien, et sinon une par non terminée trouvée — retraits compris : le
 * tri entre dépôts et retraits se fait après la lecture.
 *
 * ⚠ `stores` N'EST PAS LU. L'historique lit toutes les boutiques pour les nommer
 *   (84 lectures) ; ici, ce serait 84 lectures par client servi, le budget
 *   journalier de la boutique en une matinée. Le nom vient du `storeName`
 *   recopié sur la non terminée par `storeTransactionCommand`, à défaut
 *   l'identifiant tiré du chemin.
 *
 * ⚠ LA FICHE ET SES CODES, EN UNE SEULE REQUÊTE `OR`. `clientId` attrape les
 *   crédits de la fiche ; `code in` attrape ceux pris « sans client enregistré »
 *   avec une de ses SIM, et ceux d'une SIM déplacée depuis une autre fiche. Une
 *   requête `OR` rend chaque document une fois, même s'il répond aux deux.
 *
 * ⚠ 29 CODES AU PLUS. Firestore borne une requête à 30 disjonctions : 29 codes
 *   plus `clientId`. Une fiche en porte au plus 21 (10 SIM × code et numéro,
 *   plus `orange`).
 *
 * ⚠ RIEN QUE CE QUE L'ALERTE MONTRE : la boutique, le reste, le nombre. Ni
 *   opérateur, ni date, ni identifiant de document ne quitte le serveur.
 */

import { DealerRequestError } from '../errors.js'
import { ligneDeDocument } from './historiqueClient.js'
import { validerClientId } from './validerClientId.js'

export const MAX_CODES = 29

const CODE_VALIDE = /^[0-9 ]{1,20}$/

const refus = (message) => new DealerRequestError('INVALID_CREDITS_REQUEST', message)

/**
 * La demande, vérifiée : une fiche, des codes, ou les deux.
 *
 * @returns {{ clientId: string|null, codes: string[] }}
 */
export function validerDemandeCredits(data = {}) {
  if (data.mode !== 'credits') throw refus('Mode de lecture inconnu.')

  const clientId = data.clientId === undefined || data.clientId === null ? null : validerClientId(data.clientId)

  let codes = []
  if (data.codes !== undefined) {
    if (!Array.isArray(data.codes) || data.codes.length > MAX_CODES) {
      throw refus(`Au plus ${MAX_CODES} codes, en liste.`)
    }
    codes = [...new Set(data.codes.map((code) => (typeof code === 'string' ? code.trim() : '')))]
    if (codes.some((code) => !CODE_VALIDE.test(code))) throw refus('Un code ne porte que des chiffres.')
  }

  if (!clientId && codes.length === 0) throw refus('Il faut une fiche ou un code.')
  return { clientId, codes }
}

/**
 * Les crédits regroupés par boutique, le plus gros d'abord.
 *
 * PUR. `lignes` sort de `ligneDeDocument` : `reste` y vaut déjà 0 pour un
 * remboursement au siège ou un transfert d'argent, qui ne sont la dette de
 * personne.
 *
 * @returns {{ credits: Array<{storeId: string, storeName: string, reste: number, nombre: number, ici: boolean}>, total: number }}
 */
export function regrouperCredits(lignes = [], storeIdAppelant = null) {
  const parBoutique = new Map()
  for (const ligne of lignes) {
    if (!ligne || ligne.typePlie !== 'depot') continue
    const reste = Number(ligne.reste) || 0
    if (reste <= 0) continue
    const boutique = parBoutique.get(ligne.storeId) ?? {
      storeId: ligne.storeId,
      storeName: ligne.storeName,
      reste: 0,
      nombre: 0,
      ici: ligne.storeId === storeIdAppelant,
    }
    boutique.reste += reste
    boutique.nombre += 1
    parBoutique.set(ligne.storeId, boutique)
  }

  const credits = [...parBoutique.values()].sort((a, b) => b.reste - a.reste)
  return { credits, total: credits.reduce((somme, c) => somme + c.reste, 0) }
}

/**
 * Les crédits d'une fiche et de ses codes, dans toutes les boutiques.
 *
 * `Filter` vient de l'appelant, comme `FieldValue` ailleurs : la requête ne
 * reconnaît que la classe de SA copie de `firebase-admin`.
 */
export async function listerCreditsReseau(db, Filter, { clientId = null, codes = [], storeIdAppelant = null }) {
  const criteres = [
    ...(clientId ? [Filter.where('clientId', '==', clientId)] : []),
    ...(codes.length > 0 ? [Filter.where('code', 'in', codes)] : []),
  ]
  const filtre = criteres.length > 1 ? Filter.or(...criteres) : criteres[0]

  const snap = await db.collectionGroup('drafts').where(filtre).get()
  const lignes = snap.docs.map((d) => ligneDeDocument({
    id: d.id,
    chemin: d.ref.path,
    donnees: d.data() ?? {},
    source: 'draft',
    nomsDeBoutique: new Map(),
  }))
  return regrouperCredits(lignes, storeIdAppelant)
}

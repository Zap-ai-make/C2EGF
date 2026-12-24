/**
 * identitesClients.js — le répertoire des numéros d'identité, et le statut
 * « Vérifié » calculé côté serveur.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §5,
 * §6.1. Contrat : liaison-agent v8 §11.3.
 *
 * POURQUOI UN RÉPERTOIRE
 * ──────────────────────
 * Le numéro d'identité est tapé librement (« b 1234-5678 », « B12345678 ») :
 * aucune requête Firestore ne retrouve les fiches qui portent le même. Or le
 * statut doit savoir si le numéro lu sur la CNIB est déjà sur une AUTRE fiche
 * (`numeroSurAutreFiche`), et si celui de la fiche est du remplissage. Un
 * document par numéro normalisé, `identitesClients/{cle}` → `{ fiches }`, le
 * dit en une lecture. Le déclencheur des fiches le tient à jour
 * (`majAnnuaireClientsHandler`) ; `scripts/remplirIdentitesClients.mjs` le
 * remplit une fois.
 *
 * ⚠ ÉCRIT PAR LE SERVEUR SEUL, LU PAR LUI SEUL : les règles le ferment à tous.
 */

import { SEUIL_REMPLISSAGE_IDENTITE, cleNumeroIdentite, jourUTC, statutVerification } from './verificationCompte.js'

export const COLLECTION_IDENTITES = 'identitesClients'

/**
 * La marque « répertoire complet », posée par `scripts/remplirIdentitesClients.mjs`
 * après son dernier lot. Aucun numéro normalisé (A-Z, 0-9) ne prend cet identifiant.
 */
export const DOC_ETAT_IDENTITES = '_etat'

/**
 * Les lectures et les positions reçues d'Oxygen, et les positions effacées
 * quand une SIM change de fiche. Ici et non dans le point d'entrée Oxygen :
 * `commandeSim` y écrit aussi.
 */
export const COLLECTION_JOURNAL_VERIFICATION = 'journalVerification'

const refCle = (db, cle) => db.doc(`${COLLECTION_IDENTITES}/${cle}`)

/**
 * Au-delà, ce n'est pas un numéro de pièce : une CNIB lue en fait 20 au plus.
 * Une valeur démesurée deviendrait un identifiant de document refusé, et le
 * déclencheur, réessayé, échouerait sans fin.
 */
export const LONGUEUR_CLE_MAX = 40

/** La clé d'un numéro d'identité pour le répertoire ; `''` si elle n'en est pas une. */
export function cleRepertoire(valeur) {
  const cle = cleNumeroIdentite(valeur)
  return cle.length <= LONGUEUR_CLE_MAX ? cle : ''
}

const fichesDe = (snap) => (snap.exists ? (snap.get('fiches') ?? []) : [])

/**
 * Les fiches qui portent ce numéro normalisé ; `[]` pour une clé vide.
 *
 * @param {object} lecteur  `db` ou une transaction
 */
export async function porteursDe(lecteur, db, cle) {
  if (!cle) return []
  // `getAll`, que `db` et une transaction ont tous deux (`db.get` n'existe pas).
  const [snap] = await lecteur.getAll(refCle(db, cle))
  return fichesDe(snap)
}

/**
 * Le statut d'une fiche tel qu'Oxygen le reçoit (§11.5) : celui de
 * `statutVerification`, avec l'heure du calcul.
 *
 * Coût : 0 lecture sans lecture de CNIB déposée ; sinon la clé lue, plus celle
 * de la fiche quand elle diffère — en un seul `getAll`.
 *
 * @param {object} lecteur  `db` ou une transaction (toutes ses lectures avant ses écritures)
 * @returns {Promise<{ statut: string, raison?: string, base: 'pieceEtFiche', calculeLe: number }>}
 */
export async function verificationDeFiche(lecteur, db, { clientId, fiche, maintenantMs }) {
  const avecId = { ...fiche, id: clientId }
  const cleLue = cleRepertoire(fiche?.oxygen?.lecture?.numero)
  const cleFiche = cleRepertoire(fiche?.numeroIdentite)
  const autreCle = cleFiche && cleFiche !== cleLue ? cleFiche : ''
  const cles = cleLue ? [cleLue, autreCle].filter(Boolean) : []
  // La marque « complet » dans la même lecture groupée (une de plus).
  const snaps = cles.length ? await lecteur.getAll(refCle(db, DOC_ETAT_IDENTITES), ...cles.map((cle) => refCle(db, cle))) : []
  // ⚠ FAIL CLOSED : un répertoire pas encore rempli, ou dont le remplissage
  //   s'est interrompu, ne compte aucune fiche — personne n'est alors vérifié.
  const complet = snaps.length > 0 && snaps[0].exists && snaps[0].get('complet') === true
  const porteurs = new Map(cles.map((cle, i) => [cle, complet ? fichesDe(snaps[i + 1]) : []]))

  // ⚠ LES AUTRES PORTEURS DU NUMÉRO LU SONT RELUS (au plus deux : au-delà,
  //   c'est du remplissage). Le répertoire peut garder une fiche dont le numéro
  //   a changé depuis, ou qui n'existe plus : elle ne doit pas faire dire
  //   « numéro sur une autre fiche » (relecture de la branche, I-1).
  const autres = (porteurs.get(cleLue) ?? []).filter((id) => id !== clientId)
  if (cleLue && autres.length > 0 && autres.length < SEUIL_REMPLISSAGE_IDENTITE) {
    const relues = await lecteur.getAll(...autres.map((id) => db.doc(`globalClients/${id}`)))
    const ecartees = new Set(autres.filter((_, i) => !relues[i].exists || cleRepertoire(relues[i].get('numeroIdentite')) !== cleLue))
    porteurs.set(cleLue, porteurs.get(cleLue).filter((id) => !ecartees.has(id)))
  }

  const statut = statutVerification({
    fiche: avecId,
    porteursLu: porteurs.get(cleLue) ?? [],
    porteursFiche: autreCle ? porteurs.get(autreCle) ?? [] : null,
    aujourdhui: jourUTC(maintenantMs),
  })
  return { ...statut, calculeLe: maintenantMs }
}

/**
 * La fiche passe de la clé d'avant à sa clé courante, lue DANS la transaction.
 *
 * ⚠ UNE TRANSACTION, PAS UNE LECTURE PUIS DES ÉCRITURES : deux exécutions qui se
 *   croisent pourraient sinon retirer la fiche de sa clé courante — et une
 *   autre fiche au même numéro passerait pour la seule. La fiche change
 *   pendant ? La transaction recommence sur la nouvelle.
 * ⚠ `set` FUSIONNÉ, PAS `update` : la clé n'a peut-être jamais été écrite. Un
 *   retrait sur une clé absente laisse au plus une liste vide.
 */
export async function majIdentites(db, FieldValue, { clientId, cleAvant }) {
  const ficheRef = db.doc(`globalClients/${clientId}`)
  await db.runTransaction(async (t) => {
    const fiche = await t.get(ficheRef)
    const cleCourante = fiche.exists ? cleRepertoire(fiche.get('numeroIdentite')) : ''
    if (cleCourante) t.set(refCle(db, cleCourante), { fiches: FieldValue.arrayUnion(clientId) }, { merge: true })
    if (cleAvant && cleAvant !== cleCourante) t.set(refCle(db, cleAvant), { fiches: FieldValue.arrayRemove(clientId) }, { merge: true })
  })
}

/**
 * identitesClients.mjs — remplir une fois le répertoire des numéros d'identité
 * (`identitesClients/{cle}`), depuis l'annuaire.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.6.
 * Le déclencheur des fiches (`majAnnuaireClients`) le tient à jour ensuite ;
 * mais une fiche qui ne change plus n'y entrerait jamais sans ce remplissage —
 * et le serveur, faute d'y trouver la fiche, ne la dirait jamais « vérifiée »
 * (fail closed, TC-564-17).
 *
 * ⚠ `arrayUnion` SEULEMENT : le déclencheur écrit en même temps ; écraser une
 *   liste lui ferait perdre une fiche ajoutée entre la lecture et l'écriture.
 */

// La clé bornée du répertoire : la même que le déclencheur et le calcul.
import { cleRepertoire as cleNumeroIdentite } from '../../functions/src/clients/identitesClients.js'

export const COLLECTION_IDENTITES = 'identitesClients'

/** La marque « répertoire complet » : un identifiant qu'aucun numéro normalisé (A-Z, 0-9) ne peut prendre. */
export const DOC_ETAT_IDENTITES = '_etat'

/** Une valeur portée par trois fiches ou plus est du remplissage (même seuil que le calcul). */
const SEUIL_REMPLISSAGE = 3

/** Les écritures d'un lot : sous la limite de 500 de Firestore, avec de la marge. */
const TAILLE_LOT = 400

const entreesDe = (tranches) => tranches.flatMap((tranche) => Object.entries(tranche?.entrees ?? {}))

/**
 * `Map<cle, string[]>` : les fiches de chaque numéro normalisé. Une clé vide
 * (« NEANT », trop court, un seul caractère répété) n'entre pas.
 *
 * @param {Array<{entrees: Record<string, object>}>} tranches  les documents de l'annuaire
 */
export function repertoireDepuisTranches(tranches = []) {
  const repertoire = new Map()
  for (const [clientId, entree] of entreesDe(tranches)) {
    const cle = cleNumeroIdentite(entree?.numeroIdentite)
    if (!cle) continue
    if (!repertoire.has(cle)) repertoire.set(cle, [])
    repertoire.get(cle).push(clientId)
  }
  return repertoire
}

/** Ce que le rapport dit, sans aucun nom. */
export function rapportIdentites(repertoire, tranches = []) {
  return {
    fiches: entreesDe(tranches).length,
    numeros: repertoire.size,
    ecritures: repertoire.size,
    remplissage: [...repertoire.entries()]
      .filter(([, fiches]) => fiches.length >= SEUIL_REMPLISSAGE)
      .map(([cle, fiches]) => ({ cle, fiches: fiches.length }))
      .sort((a, b) => b.fiches - a.fiches || a.cle.localeCompare(b.cle)),
  }
}

/**
 * Les fiches qui portent DÉJÀ un bloc `oxygen`, comptées sur `globalClients`.
 *
 * ⚠ SUR LES FICHES, PAS SUR L'ANNUAIRE : l'annuaire ne reprend `oxygen` que pour
 *   une fiche réécrite depuis le déploiement. Un bloc écrit par un poste AVANT
 *   les nouvelles règles, sur une fiche restée telle quelle, n'y serait pas.
 *   `orderBy` ne rend que les documents qui ont le champ : sans bloc, 0 lecture
 *   facturée de plus que la requête.
 *
 * Avant la mise en service, le compte doit valoir 0.
 */
export async function compterBlocsOxygen(db) {
  return (await db.collection('globalClients').orderBy('oxygen').limit(1000).get()).size
}

/**
 * Écrit le répertoire par lots, en `arrayUnion`. Rend le nombre de documents écrits.
 *
 * ⚠ LA MARQUE « COMPLET » EST EFFACÉE AVANT LE PREMIER LOT ET POSÉE APRÈS LE
 *   DERNIER. Sans elle, le serveur ne dit personne « vérifié »
 *   (`verificationDeFiche`) : un remplissage interrompu ne laisse pas passer un
 *   numéro que porte aussi une fiche du lot qui manque.
 */
export async function ecrireIdentites(db, FieldValue, repertoire) {
  const etat = db.doc(`${COLLECTION_IDENTITES}/${DOC_ETAT_IDENTITES}`)
  await etat.delete()
  const cles = [...repertoire.keys()]
  for (let debut = 0; debut < cles.length; debut += TAILLE_LOT) {
    const lot = db.batch()
    for (const cle of cles.slice(debut, debut + TAILLE_LOT)) {
      lot.set(db.doc(`${COLLECTION_IDENTITES}/${cle}`), { fiches: FieldValue.arrayUnion(...repertoire.get(cle)) }, { merge: true })
    }
    await lot.commit()
  }
  await etat.set({ complet: true, rempliLe: new Date().toISOString() })
  return cles.length
}

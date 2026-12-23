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

import { cleNumeroIdentite } from '../../functions/src/clients/verificationCompte.js'

export const COLLECTION_IDENTITES = 'identitesClients'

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

/**
 * Ce que le rapport dit, sans aucun nom.
 *
 * ⚠ `avecOxygen` DOIT VALOIR 0 AVANT LA MISE EN SERVICE : avant les nouvelles
 *   règles, une boutique pouvait écrire n'importe quel champ d'une fiche. Un
 *   bloc `oxygen` trouvé alors n'a pas été écrit par le serveur.
 */
export function rapportIdentites(repertoire, tranches = []) {
  const entrees = entreesDe(tranches)
  return {
    fiches: entrees.length,
    numeros: repertoire.size,
    ecritures: repertoire.size,
    remplissage: [...repertoire.entries()]
      .filter(([, fiches]) => fiches.length >= SEUIL_REMPLISSAGE)
      .map(([cle, fiches]) => ({ cle, fiches: fiches.length }))
      .sort((a, b) => b.fiches - a.fiches || a.cle.localeCompare(b.cle)),
    avecOxygen: entrees.filter(([, entree]) => entree?.oxygen !== undefined).length,
  }
}

/** Écrit le répertoire par lots, en `arrayUnion`. Rend le nombre de documents écrits. */
export async function ecrireIdentites(db, FieldValue, repertoire) {
  const cles = [...repertoire.keys()]
  for (let debut = 0; debut < cles.length; debut += TAILLE_LOT) {
    const lot = db.batch()
    for (const cle of cles.slice(debut, debut + TAILLE_LOT)) {
      lot.set(db.doc(`${COLLECTION_IDENTITES}/${cle}`), { fiches: FieldValue.arrayUnion(...repertoire.get(cle)) }, { merge: true })
    }
    await lot.commit()
  }
  return cles.length
}

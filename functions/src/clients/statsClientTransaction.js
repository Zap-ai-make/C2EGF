/**
 * statsClientTransaction.js — la fiche de statistiques, dans la transaction
 * d'un règlement ou d'un retrait (spec 2026-12-18-statistiques-client §8).
 *
 * DEUX TEMPS, PARCE QU'UNE TRANSACTION FIRESTORE LIT TOUT AVANT D'ÉCRIRE
 * ──────────────────────────────────────────────────────────────────────
 * `preparerReglement` et `preparerRetrait` lisent pendant la phase de lecture
 * de l'appelant et rendent `ecrire(t)`, qu'il appelle avec ses autres
 * écritures. Une lecture après la première écriture ferait échouer la
 * transaction entière — règlement compris.
 *
 * ⚠ RIEN N'EST LU QUAND RIEN NE CHANGE. Une ligne qui garde sa mesure (une
 *   correction) ou qui n'en a pas (une validation d'un geste) ne coûte aucune
 *   lecture : le quota gratuit est compté à la lecture près.
 */

import {
  COLLECTION_STATS,
  ajouterMesure,
  compartimentDe,
  effetReglement,
  poserCompartiment,
  retirerMesure,
} from './statsClient.js'

export const refStats = (db, fiche) => db.collection(COLLECTION_STATS).doc(fiche)

/** Le document avec sa mesure, ou sans la clé `statsMesure` du tout. */
export function avecMesure(doc, mesure) {
  if (mesure) return { ...doc, statsMesure: mesure }
  const { statsMesure: _retiree, ...reste } = doc
  return reste
}

const RIEN = () => {}

/**
 * ⚠ LE DOCUMENT ENTIER, SANS FUSION. `merge: true` garderait les jours et les
 *   mois que la purge vient de retirer : la fiche grossirait sans fin.
 */
function ecrireStats(t, ref, stats, quand) {
  const vide = Object.keys(stats.jours).length === 0 && Object.keys(stats.mois).length === 0
  if (vide) t.delete(ref)
  else t.set(ref, { jours: stats.jours, mois: stats.mois, majLe: quand })
}

/**
 * Retire une mesure et recalcule les compartiments dont elle était le plus
 * court ou le plus long, depuis les lignes qui la portent encore.
 *
 * ⚠ `exclure` EST LA LIGNE QUI PART. Elle porte encore sa mesure au moment de
 *   la lecture — ses écritures viennent après : sans l'écarter, le recalcul la
 *   compterait encore.
 */
async function retirerAvecRecalcul(t, db, stats, mesure, maintenant, exclure) {
  const { stats: apres, aRecalculer } = retirerMesure(stats, mesure, maintenant)
  let resultat = apres
  for (const cible of aRecalculer) {
    const champ = cible.portee === 'jours' ? 'jour' : 'mois'
    const snap = await t.get(db.collectionGroup('history')
      .where('statsMesure.fiche', '==', mesure.fiche)
      .where('statsMesure.type', '==', cible.type)
      .where(`statsMesure.${champ}`, '==', cible.cle))
    const mesures = snap.docs
      .filter((d) => d.ref.path !== exclure)
      .map((d) => d.data().statsMesure)
    resultat = poserCompartiment(resultat, cible, compartimentDe(mesures))
  }
  return resultat
}

/**
 * Ce qu'un règlement complet fait à la fiche de statistiques.
 *
 * @param {object} ligne  la ligne telle qu'elle part dans l'historique
 * @param {Date} fin      l'instant du règlement (jamais une sentinelle)
 * @param {{exclure?: string|null}} [options]  le chemin d'une ligne d'historique
 *   qui disparaît dans la même transaction (la correction d'une validée)
 * @returns {Promise<{mesureLigne: object|null, ecrire: (t: object) => void}>}
 */
export async function preparerReglement(t, db, ligne, fin, { exclure = null } = {}) {
  const effet = effetReglement(ligne, fin)
  const touchee = effet.ajout ?? effet.retrait
  if (!touchee) return { mesureLigne: effet.mesureLigne, ecrire: RIEN }

  const ref = refStats(db, touchee.fiche)
  const snap = await t.get(ref)
  let stats = snap.exists ? snap.data() : null
  if (effet.retrait) {
    if (!snap.exists) return { mesureLigne: effet.mesureLigne, ecrire: RIEN }
    stats = await retirerAvecRecalcul(t, db, stats, effet.retrait, fin, exclure)
  }
  if (effet.ajout) stats = ajouterMesure(stats, effet.ajout, fin)
  return { mesureLigne: effet.mesureLigne, ecrire: (tx) => ecrireStats(tx, ref, stats, fin) }
}

/**
 * Ce que le retrait d'une ligne comptée (corbeille, annulation, non terminée
 * rouverte effacée) fait à la fiche de statistiques.
 *
 * @param {object} ligne  la ligne lue, avec son éventuel `statsMesure`
 * @param {{chemin: string, maintenant: Date}} options
 * @returns {Promise<{ecrire: (t: object) => void}>}
 */
export async function preparerRetrait(t, db, ligne, { chemin, maintenant }) {
  const mesure = ligne?.statsMesure
  if (!mesure?.fiche) return { ecrire: RIEN }

  const ref = refStats(db, mesure.fiche)
  const snap = await t.get(ref)
  // Une fiche absente n'a rien à perdre : la supprimer coûterait une écriture.
  if (!snap.exists) return { ecrire: RIEN }
  const stats = await retirerAvecRecalcul(t, db, snap.data(), mesure, maintenant, chemin)
  return { ecrire: (tx) => ecrireStats(tx, ref, stats, maintenant) }
}

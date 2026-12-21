import { collection, count, getAggregateFromServer, query, sum, where } from 'firebase/firestore'
import { db } from '../config/firebase.js'
import { combinerBoutique, requetesBoutique } from '../utils/tableauReseau.js'

/**
 * Les chiffres du tableau réseau du patron, boutique par boutique
 * (spec docs/superpowers/specs/2026-12-19-tableau-reseau-design.md). Les
 * requêtes et l'arithmétique sont dans `utils/tableauReseau.js` ; TC-551 les
 * exécute sur l'émulateur, TC-553 vérifie ce service.
 *
 * ⚠ UNE AGRÉGATION, PAS UNE LECTURE PAR LIGNE : chacune est facturée une
 *   lecture par tranche de 1 000 entrées d'index, plus la lecture du profil par
 *   la règle. Trois par boutique (une sans la banque), lues à l'ouverture de sa
 *   page seulement depuis le chantier 5 (spec 2026-12-21-credit-et-tableau-patron).
 * ⚠ JAMAIS D'EXCEPTION VERS L'ÉCRAN : une agrégation en échec rend la boutique
 *   illisible (`{ ok: false }`).
 */

async function agreger({ chemin, filtres, somme }) {
  try {
    const instantane = await getAggregateFromServer(
      query(collection(db, chemin), ...filtres.map(([champ, op, valeur]) => where(champ, op, valeur))),
      { nombre: count(), somme: sum(somme) },
    )
    const { nombre, somme: total } = instantane.data() ?? {}
    return { ok: true, nombre, somme: total }
  } catch (erreur) {
    console.error('[tableauReseau] agrégat indisponible', erreur)
    return { ok: false }
  }
}

/**
 * @param {string} storeId
 * @param {{type: 'jour'|'mois', cle: string}} periode
 * @param {{banque: boolean}} options
 */
export async function chiffresBoutique(storeId, periode, { banque }) {
  const requetes = requetesBoutique(storeId, periode, { banque })
  // ⚠ `history` ENTIÈREMENT LU AVANT `drafts`, comme `totauxReseau` : un
  //   « Encaisser » qui déplace la ligne entre les deux lectures la fait
  //   manquer, jamais compter deux fois (relecture finale, I-2).
  const deHistory = requetes.filter((r) => r.chemin.endsWith('/history'))
  const deDrafts = requetes.filter((r) => !r.chemin.endsWith('/history'))
  const resultats = new Map()
  for (const groupe of [deHistory, deDrafts]) {
    const reponses = await Promise.all(groupe.map(agreger))
    groupe.forEach((r, i) => resultats.set(r.cle, reponses[i]))
  }
  return combinerBoutique(resultats, { banque })
}

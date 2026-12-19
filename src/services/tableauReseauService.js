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
 *   la règle. Trois par boutique (une sans la banque) : ≈ 250 agrégations, soit
 *   ≈ 500 lectures pour 84 boutiques (rester-dans-le-quota-gratuit.md §A9).
 * ⚠ HUIT BOUTIQUES À LA FOIS. Lancer 250 requêtes d'un coup depuis un téléphone
 *   sur un réseau mobile les ferait toutes attendre ; les lignes se remplissent
 *   au fur et à mesure.
 * ⚠ JAMAIS D'EXCEPTION VERS L'ÉCRAN : une agrégation en échec rend sa boutique
 *   illisible (`{ ok: false }`), les autres continuent.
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

/**
 * Lit les boutiques, `simultanees` à la fois, et rend chacune dès qu'elle est lue.
 *
 * ⚠ UNE LECTURE ABANDONNÉE S'ARRÊTE (relecture finale, I-1). Le patron change
 *   de période ou quitte l'onglet : `estVivant()` devient faux, et aucune
 *   boutique n'est plus entamée — sinon chaque abandon paierait toute la file,
 *   et deux lectures se chevaucheraient au-delà de huit boutiques en vol.
 *
 * @param {string[]} storeIds
 * @param {{type: 'jour'|'mois', cle: string}} periode
 * @param {{banque: boolean, simultanees?: number, estVivant?: () => boolean, surBoutique: (storeId: string, chiffres: object) => void}} options
 */
export async function chiffresReseau(storeIds, periode, { banque, simultanees = 8, estVivant = () => true, surBoutique }) {
  const file = [...storeIds]
  const ouvrier = async () => {
    while (file.length > 0 && estVivant()) {
      const storeId = file.shift()
      const chiffres = await chiffresBoutique(storeId, periode, { banque }).catch(() => ({ ok: false }))
      surBoutique(storeId, chiffres)
    }
  }
  await Promise.all(Array.from({ length: Math.min(simultanees, file.length) }, ouvrier))
}

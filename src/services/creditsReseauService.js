/**
 * creditsReseauService.js — « ce client a-t-il un crédit ailleurs ? », demandé au serveur.
 *
 * Le navigateur ne peut pas lire les non terminées d'une autre boutique : les
 * règles l'interdisent. Le mode `credits` de `listClientHistory` le fait pour
 * lui (functions/src/clients/creditsReseau.js, spec 2026-12-15-credits-reseau).
 *
 * ⚠ L'ERREUR REMONTE TELLE QUELLE. Le seul lecteur, `useCreditsReseau`, n'en
 *   affiche jamais le texte : un échec y devient « non vérifiés », quel qu'il
 *   soit — hors ligne, function pas encore déployée, serveur indisponible.
 */

import { httpsCallable } from 'firebase/functions'
import { functions } from '../config/firebase'

/**
 * ⚠ 8 SECONDES, PAS LES 70 DU SDK. Sur un réseau lent, la caissière finissait
 *   l'opération devant un écran muet, lu comme « aucun crédit ». Coupé à 8 s,
 *   l'appel tombe en échec et l'écran dit « non vérifiés ».
 */
const DELAI_MS = 8000

/**
 * @param {{ clientId?: string, codes: string[] }} demande
 * @returns {Promise<{ credits: Array<{storeId: string, storeName: string, reste: number, nombre: number, ici: boolean}>, total: number }>}
 */
export async function chargerCreditsReseau({ clientId, codes }) {
  const reponse = await httpsCallable(functions, 'listClientHistory', { timeout: DELAI_MS })({
    mode: 'credits',
    ...(clientId ? { clientId } : {}),
    codes,
  })
  const { credits = [], total = 0 } = reponse.data ?? {}
  return { credits, total }
}

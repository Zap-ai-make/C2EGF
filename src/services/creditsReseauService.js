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
 * @param {{ clientId?: string, codes: string[] }} demande
 * @returns {Promise<{ credits: Array<{storeId: string, storeName: string, reste: number, nombre: number, ici: boolean}>, total: number }>}
 */
export async function chargerCreditsReseau({ clientId, codes }) {
  const reponse = await httpsCallable(functions, 'listClientHistory')({
    mode: 'credits',
    ...(clientId ? { clientId } : {}),
    codes,
  })
  const { credits = [], total = 0 } = reponse.data ?? {}
  return { credits, total }
}

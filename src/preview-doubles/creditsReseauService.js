/**
 * Doublure du service des crédits du réseau — BANC D'ESSAI.
 *
 * Le formulaire de transaction demande au serveur, dès qu'un client est
 * désigné, s'il a un crédit dans une autre boutique. Sans doublure, le banc
 * n'afficherait jamais l'alerte : c'est pourtant elle qu'il faut regarder à
 * 390 px, avec un nom de boutique long et un montant à sept chiffres.
 *
 * Même API que `src/services/creditsReseauService.js`. Substituée par un alias
 * Vite posé uniquement par `scripts/lib/banc.mjs` ; elle ne peut pas atteindre
 * la production.
 */

/** Variante demandée par l'URL : `?credits=aucun` ou `?credits=panne`. */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('credits')
/** Le badge de remboursement rendu (spec 2026-12-18) : `?badge=tresMauvais`, `bon` par défaut. */
const badge = new URLSearchParams(globalThis.location?.search ?? '').get('badge') ?? 'bon'

export async function chargerCreditsReseau() {
  if (variante === 'panne') throw new Error('Service temporairement indisponible. Réessayez.')
  if (variante === 'aucun') return { credits: [], total: 0, badge }
  return {
    badge,
    credits: [
      { storeId: 'store-tanghin', storeName: 'C2EGF TANGHIN — MARCHÉ DE DASSASGHO', reste: 1250000, nombre: 2, ici: false },
      { storeId: 'store-ouaga', storeName: 'C2EGF OUAGA', reste: 25000, nombre: 1, ici: true },
    ],
    total: 1275000,
  }
}

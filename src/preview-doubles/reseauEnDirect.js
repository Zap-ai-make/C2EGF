/**
 * Doublure du réseau en direct — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/reseauEnDirect.js`, avec les 84 caisses et l'argent
 * dehors du poste dealer (`dealerService.js`, variantes `?caisses=` et
 * `?dehors=`). `?direct=garde` montre les derniers chiffres connus pendant la
 * mise à jour, `?direct=coupe` les mêmes sans réponse du serveur.
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
import { listArgentDehors, listNetworkCaisses } from './dealerService.js'
import { lireEnAttenteBoutique } from './enAttenteBoutiqueService.js'

const variante = new URLSearchParams(globalThis.location?.search ?? '').get('direct') ?? 'direct'
const abonnes = new Set()
let lignes = null
let etat = {
  caisses: null, caissesErreur: null, dehors: null, dehorsEnEchec: false,
  luA: null, misAJour: null, enDirect: false, sansServeur: false, echec: false,
}
const poser = (champs) => {
  etat = { ...etat, ...champs }
  abonnes.forEach((rappel) => rappel())
}

function lire() {
  const misAJour = variante === 'direct' ? Date.now() : Date.now() - 2 * 3_600_000
  listNetworkCaisses().then(
    (caisses) => poser({ caisses, caissesErreur: null, luA: Date.now(), misAJour, enDirect: variante === 'direct', sansServeur: variante === 'coupe' }),
    (err) => poser({ caissesErreur: err.message }),
  )
  listArgentDehors().then((dehors) => poser({ dehors }), () => poser({ dehorsEnEchec: true }))
  lireEnAttenteBoutique().then((r) => { lignes = r.lignes; poser({}) }, () => {})
}

export function abonnerReseau(rappel) {
  abonnes.add(rappel)
  if (abonnes.size === 1 && !etat.caisses) lire()
  return () => abonnes.delete(rappel)
}
export const lireReseau = () => etat
export const nonTermineesDe = () => lignes
export const toutesNonTerminees = () => lignes
export const nonTermineesAJour = async () => lignes
export const relancerReseau = () => lire()

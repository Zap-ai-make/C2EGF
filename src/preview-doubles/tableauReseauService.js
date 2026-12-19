/**
 * Doublure du service du tableau réseau — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/tableauReseauService.js`, avec les chiffres de la
 * maquette validée (https://claude.ai/artifact/EJYZYKpsLNsoNMz1Tk9L8B). Les
 * boutiques arrivent une à une après un court délai, pour que « … » se voie.
 * `?reseau=lecture` reste en lecture ; `?reseau=indisponible` rend NIAOGHO
 * illisible (et le réseau « Incomplet »).
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('reseau') ?? 'garni'

const attendre = (ms) => new Promise((r) => setTimeout(r, ms))
const MINUTE = 60_000

const boutique = (minutes, badge, depots, retraits) => ({
  ok: true,
  paiement: minutes === null
    ? { nombre: 0, sommeMs: 0, moyenneMs: null, badge: null }
    : { nombre: 3, sommeMs: 3 * minutes * MINUTE, moyenneMs: minutes * MINUTE, badge },
  banque: { passages: depots + retraits, depots, retraits },
})

const CHIFFRES = {
  'c2egf-ouaga': boutique(70, 'moyen', 2, 1),
  'c2egf-koupela': boutique(25, 'tresBon', 0, 0),
  'c2egf-kaya': boutique(null, null, 1, 0),
  'c2egf-pouytenga': boutique(160, 'mauvais', 2, 0),
  'c2egf-bobo-dioulasso': boutique(45, 'bon', 3, 1),
  'c2egf-niaogho': boutique(320, 'tresMauvais', 0, 0),
  'c2egf-tenkodogo': boutique(18, 'tresBon', 0, 1),
  'c2egf-zorgho': boutique(95, 'moyen', 1, 1),
}

export async function chiffresBoutique(storeId) {
  await attendre(150)
  if (variante === 'indisponible' && storeId === 'c2egf-niaogho') return { ok: false }
  return CHIFFRES[storeId] ?? { ok: false }
}

export async function chiffresReseau(storeIds, periode, { surBoutique }) {
  if (variante === 'lecture') return new Promise(() => {})
  for (const storeId of storeIds) surBoutique(storeId, await chiffresBoutique(storeId))
}

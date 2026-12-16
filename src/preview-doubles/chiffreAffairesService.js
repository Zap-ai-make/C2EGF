/**
 * Doublure du service du chiffre d'affaires — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/chiffreAffairesService.js`. Les totaux du réseau
 * arrivent après un court délai, pour que « Lecture en cours… » se voie aussi.
 * `?totaux=indisponible` ou `?totaux=incomplet` montrent les deux états d'échec.
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('totaux') ?? 'garni'

const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

export async function totauxReseau({ type }) {
  await attendre(300)
  if (variante === 'indisponible') return { ca: null, depots: null, retraits: null, incomplet: false }
  if (variante === 'incomplet') return { ca: null, depots: null, retraits: null, incomplet: true }
  const facteur = type === 'mois' ? 26 : 1
  return {
    ca: 48_260_000 * facteur,
    depots: { nombre: 612 * facteur, montant: 28_010_000 * facteur },
    retraits: { nombre: 431 * facteur, montant: 20_250_000 * facteur },
    incomplet: false,
  }
}

export async function chiffreAffaires() {
  return { total: 48_260_000, incomplet: false }
}

export function bornesPeriode() {
  return { debut: new Date(), fin: new Date() }
}

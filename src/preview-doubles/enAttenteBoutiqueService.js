/**
 * Doublure des non terminées d'une boutique — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/enAttenteBoutiqueService.js`, avec les agents de
 * la maquette validée (https://claude.ai/artifact/Yaj7UTQd6fpa6Jji9cjGXj) :
 * quatre agents en crédit, deux retraits à payer, pour toutes les boutiques.
 * `?attente=vide` rend une liste vide ; `?attente=echec` lève.
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('attente') ?? 'garni'

const MINUTE = 60_000
const HEURE = 60 * MINUTE

const operation = (id, type, montant, prenom, nom, code, age) => ({
  id,
  type,
  montant,
  clientId: `agent-${code}`,
  client: { prenom, nom },
  code,
  createdAt: new Date(Date.now() - age),
})

export async function lireEnAttenteBoutique() {
  await new Promise((r) => setTimeout(r, 200))
  if (variante === 'echec') throw new Error('unavailable')
  if (variante === 'vide') return { lignes: [], depuisServeur: true }
  return {
    lignes: [
      operation('d1', 'Dépôt', 150000, 'Hamado', 'KABORE', '45441020', 50 * HEURE),
      operation('d2', 'Dépôt', 50000, 'Hamado', 'KABORE', '45441020', 3 * HEURE),
      operation('d3', 'Dépôt', 125000, 'Salif', 'OUEDRAOGO', '45117788', 5 * HEURE),
      operation('d4', 'Dépôt', 75000, 'Fatimata', 'SANA', '45229031', 2 * HEURE),
      operation('d5', 'Dépôt', 50000, 'Salam', 'ZONGO', '45390012', 40 * MINUTE),
      operation('r1', 'Retrait', 300000, 'Awa', 'NIKIEMA', '45501133', 3 * HEURE),
      operation('r2', 'Retrait', 80000, 'Issa', 'COMPAORE', '45602244', 25 * MINUTE),
    ],
    depuisServeur: true,
  }
}

/**
 * Doublure de l'historique d'un client — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/clientHistoryService.js` : deux pages de lignes
 * inventées et les statistiques du banc. `?histo=echec` montre l'échec.
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
import { STATS_BANC } from './statistiquesClient.js'

export const CODE_CURSEUR_PERIME = 'INVALID_HISTORY_CURSOR'

const variante = new URLSearchParams(globalThis.location?.search ?? '').get('histo') ?? 'garni'
const MINUTE = 60_000
const BOUTIQUES = ['C2EGF OUAGA', 'C2EGF BOBO-DIOULASSO', 'C2EGF KAYA']
const deux = (n) => String(n).padStart(2, '0')

function ligne(rang) {
  const debut = new Date(Date.now() - (rang * 19 + 2) * 60 * MINUTE)
  const depot = rang % 3 !== 1
  const enAttente = rang === 0
  return {
    id: `h-${rang}`,
    source: enAttente ? 'draft' : 'history',
    type: depot ? 'Dépôt' : 'Retrait',
    typePlie: depot ? 'depot' : 'retrait',
    montant: 25_000 + ((rang * 37_919) % 900_000),
    reste: enAttente ? 25_000 : 0,
    statut: enAttente ? 'Non Terminées' : 'Validée',
    code: '45441020',
    settlementAgentCode: rang === 2 ? '45117788' : '',
    storeName: BOUTIQUES[rang % 3],
    operatorName: rang % 4 === 0 ? 'Awa' : BOUTIQUES[rang % 3],
    date: `${deux(debut.getDate())}/${deux(debut.getMonth() + 1)}/${debut.getFullYear()} ${deux(debut.getHours())}:${deux(debut.getMinutes())}`,
    createdAt: debut.getTime(),
    validatedAt: enAttente || rang % 4 === 3 ? null : debut.getTime() + (4 + rang * 7) * MINUTE,
  }
}

export async function chargerHistoriqueClient(clientId, curseur = null) {
  await new Promise((r) => setTimeout(r, 200))
  if (variante === 'echec') throw new Error('Service temporairement indisponible. Réessayez.')
  const depart = curseur ? 12 : 0
  return {
    lignes: Array.from({ length: 12 }, (_, i) => ligne(depart + i)),
    enCours: [],
    totaux: { parBoutique: BOUTIQUES.map((storeName, i) => ({ storeId: `b${i}`, storeName, operations: 312 - i * 90 })) },
    statistiques: STATS_BANC,
    curseurSuivant: curseur ? null : { chemin: 'banc' },
    encore: !curseur,
  }
}

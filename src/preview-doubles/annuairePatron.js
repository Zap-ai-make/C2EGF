/**
 * Doublure de l'annuaire du patron — BANC D'ESSAI (`?espace=gerant&chemin=/admin`).
 *
 * Même API que `src/services/annuairePatron.js` : 120 fiches inventées, dont une
 * à deux SIM et une vérifiée. `?annuaire=erreur` montre l'échec, `?annuaire=vol`
 * l'attente. Le jeu est déterministe : deux captures se comparent.
 *
 * Substituée par un alias Vite posé uniquement par `scripts/lib/banc.mjs` ;
 * `preview.html` n'est pas une entrée de build.
 */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('annuaire') ?? 'garni'

const NOMS = ['BANABA', 'TAPSOBA', 'SOUDRE', 'KABORE', 'DIALLO', 'SANA', 'OUEDRAOGO', 'ZONGO']
const PRENOMS = ['Guafarou', 'Sarifatou', 'Assiata', 'Hamado', 'Ali', 'Fatimata', 'Issa', 'Salam', 'Abdoul Rasmané']
const LOCALITES = ['Ouagadougou', 'Pouytenga', 'Koupela', 'Bobo-Dioulasso', 'Kaya', 'Marché de Dassasgho']
const COMMERCIAUX = ['OUEDRAOGO S.', 'KABORE J.', 'SAWADOGO A.', 'TAPSOBA M.']
const BOUTIQUES = ['C2EGF OUAGA', 'C2EGF BOBO-DIOULASSO', 'C2EGF KAYA', 'C2EGF NIAOGHO']
const LUE_LE = Date.UTC(2026, 11, 20, 10)

const sim = (i, rang = 0) => ({
  id: rang ? `s${rang}` : 'principale',
  codeAgent: String(45441020 + i * 137 + rang),
  numeroAgent: String(76965827 + i * 91 + rang),
  localite: LOCALITES[(i + rang) % LOCALITES.length],
  agentCommercial: COMMERCIAUX[i % COMMERCIAUX.length],
  registeredStoreId: `b${i % 4}`,
  registeredStoreName: BOUTIQUES[i % 4],
  dateAjout: `${String((i % 28) + 1).padStart(2, '0')}/08/2026 09:30`,
})

const clients = Array.from({ length: 120 }, (_, i) => {
  const sims = i === 2 ? [sim(i), sim(i, 1)] : [sim(i)]
  const { id: _id, ...premiere } = sims[0]
  const fiche = {
    id: `agent-${i}`,
    nom: NOMS[i % NOMS.length],
    prenom: PRENOMS[i % PRENOMS.length],
    numeroIdentite: `B${12340000 + i}`,
    numeroPersonnel: String(70112233 + i),
    ...premiere,
    sims,
  }
  if (i !== 1) return fiche
  return {
    ...fiche,
    personneAPrevenir: { nom: 'Zongo Adama', numero: '70556677' },
    oxygen: {
      lecture: { nom: fiche.nom, prenoms: fiche.prenom.toUpperCase(), numero: fiche.numeroIdentite, naissance: '1990-05-14', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: LUE_LE, recuLe: LUE_LE },
      declare: { quartier: 'Tanghin', prevenir: { nom: 'ZONGO ADAMA', numero: '70556677' } },
      positions: { principale: { position: { lat: 12.371234, lng: -1.524321, accordLe: LUE_LE }, envoyeLe: LUE_LE, recuLe: LUE_LE, sim: { codeAgent: sims[0].codeAgent, numeroAgent: sims[0].numeroAgent } } },
    },
  }
})

const etat = variante === 'erreur' ? { clients: [], pret: true, erreur: 'Missing or insufficient permissions.' }
  : variante === 'vol' ? { clients: [], pret: false, erreur: null }
    : { clients, pret: true, erreur: null }

export const abonnerAnnuaire = () => () => {}
export const lireAnnuaire = () => etat
export const preparerAnnuaire = async () => {}
export const ficheEnMemoire = (id) => etat.clients.find((c) => c.id === id) ?? null

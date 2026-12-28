/**
 * Doublure de la journée d'une boutique — BANC D'ESSAI (`?espace=gerant`).
 *
 * Même API que `src/services/journeeBoutiqueService.js`. Une soixantaine
 * d'opérations du jour, jusqu'à l'heure présente : des validées et quelques
 * non terminées, comme une vraie boutique. `?journee=vide` montre l'état vide.
 */
const variante = new URLSearchParams(globalThis.location?.search ?? '').get('journee') ?? 'garni'

const NOMS = ['BANABA', 'TAPSOBA', 'SOUDRE', 'KABORE', 'DIALLO', 'SANA', 'OUEDRAOGO', 'ZONGO', 'NIKIEMA', 'COMPAORE']
const PRENOMS = ['Guafarou', 'Sarifatou', 'Assiata', 'Hamado', 'Ali', 'Fatimata', 'Issa', 'Salam', 'Awa', 'Rasmané']

const deux = (n) => String(n).padStart(2, '0')

export function suivreJourneeBoutique(storeId, jour, { onNext, onError }) {
  let vivant = true
  lireJournee().then((j) => vivant && onNext({ ...j, depuisServeur: true }), (err) => vivant && onError(err))
  return () => { vivant = false }
}

async function lireJournee() {
  await new Promise((r) => setTimeout(r, 250))
  if (variante === 'vide') return { nonTerminees: [], historique: [] }

  const maintenant = new Date()
  const nonTerminees = []
  const historique = []
  for (let rang = 0; rang < 62; rang += 1) {
    const instant = new Date(maintenant)
    instant.setHours(7 + Math.floor((rang * 11) / 62), (rang * 17) % 60, 0, 0)
    if (instant > maintenant) continue
    const i = (rang * 7) % NOMS.length
    const ligne = {
      id: `j-${rang}`,
      clientId: `agent-${i}`,
      client: { prenom: PRENOMS[i], nom: NOMS[i] },
      type: rang % 3 === 0 ? 'Retrait' : 'Dépôt',
      montant: 20_000 + ((rang * 37_919) % 480_000),
      statut: rang % 9 === 4 ? 'Non Terminées' : 'Validée',
      date: `${deux(instant.getDate())}/${deux(instant.getMonth() + 1)}/${instant.getFullYear()} ${deux(instant.getHours())}:${deux(instant.getMinutes())}`,
      createdAt: instant,
    }
    ;(ligne.statut === 'Non Terminées' ? nonTerminees : historique).push(ligne)
  }
  return { nonTerminees, historique }
}

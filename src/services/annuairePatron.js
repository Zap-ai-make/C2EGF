import { firestoreService } from './firestore.js'
import { surOubli } from './reservePatron.js'

/**
 * L'annuaire du patron, gardé d'un écran à l'autre (spec
 * 2026-12-28-patron-instantane §3). Chaque passage sur l'onglet Clients rouvrait
 * l'écoute et recomposait 15 000 fiches : « Chargement… » à chaque fois.
 *
 * L'écoute reste ouverte `GARDE_MS` après le dernier lecteur ; la liste, elle,
 * reste en mémoire, et s'affiche au retour pendant que l'écoute se rouvre.
 *
 * ⚠ RIEN N'EST GARDÉ SUR LE TÉLÉPHONE ICI : `copieAnnuaire.js` le fait déjà.
 */

export const GARDE_MS = 5 * 60_000

const VIDE = Object.freeze({ clients: [], pret: false, erreur: null })
const abonnes = new Set()
let etat = VIDE
let fermerEcoute = null
let minuteur = null

function publier(suivant) {
  etat = suivant
  abonnes.forEach((rappel) => rappel())
}

function fermer() {
  clearTimeout(minuteur)
  fermerEcoute?.()
  fermerEcoute = null
}

function ouvrir() {
  const onClients = (clients) => publier({ clients, pret: true, erreur: null })
  // Sans ce crochet, un `permission-denied` finirait dans la console et l'écran
  // resterait sur « Chargement… » (`normalizeSubscriptionObserver`).
  onClients.onError = (err) => publier({ ...etat, pret: true, erreur: err?.message || 'Erreur de chargement.' })
  fermerEcoute = firestoreService.subscribeToAllClients(onClients)
}

export function abonnerAnnuaire(rappel) {
  abonnes.add(rappel)
  clearTimeout(minuteur)
  // Une écoute en échec ne se relève pas seule : le lecteur suivant la rouvre.
  if (abonnes.size === 1 && etat.erreur) {
    fermer()
    etat = { ...etat, pret: etat.clients.length > 0, erreur: null }
  }
  if (!fermerEcoute) ouvrir()
  return () => {
    if (!abonnes.delete(rappel) || abonnes.size > 0) return
    minuteur = setTimeout(fermer, GARDE_MS)
  }
}

/**
 * Lit l'annuaire en avance, une fois : l'onglet Clients s'ouvrira sur sa liste.
 * L'écoute se referme ensuite comme après n'importe quel lecteur.
 */
export async function preparerAnnuaire() {
  let quitter
  await new Promise((pret) => {
    quitter = abonnerAnnuaire(() => { if (etat.pret) pret() })
    if (etat.pret) pret()
  })
  quitter()
}

/** Le même objet tant que rien ne change. */
export const lireAnnuaire = () => etat

/** Une fiche déjà lue, ou `null` : l'écran d'un client s'ouvre dessus. */
export const ficheEnMemoire = (id) => etat.clients.find((c) => c.id === id) ?? null

surOubli(() => {
  fermer()
  publier(VIDE)
})

import { collection, query, where } from 'firebase/firestore'
import { db } from '../config/firebase.js'
import { getBusinessDayBounds } from '../utils/businessDate.js'
import { resilientOnSnapshot } from './resilientOnSnapshot.js'

/**
 * La journée d'une boutique, pour le gérant qui l'ouvre depuis son espace :
 * ses non terminées et ses validées créées ce jour-là, suivies tant que la page
 * est ouverte (spec 2026-12-28-patron-instantane §3). ≈ 60 à 80 lectures à
 * l'ouverture, puis une par opération ; le calcul est celui de la caissière
 * (`utils/journeeBoutique.js`). Les règles l'autorisent au seul gérant
 * (`firestore.rules`, `clients/{storeId}/drafts` et `history`).
 *
 * Une erreur remonte telle quelle : l'écran dit « Chiffre indisponible »,
 * jamais une journée à zéro.
 *
 * ⚠ LE CACHE RÉPOND AVANT LE SERVEUR, ET NE CONTIENT PEUT-ÊTRE QU'UNE PARTIE DE
 *   LA JOURNÉE. Il n'est rendu que sans réseau, ou après `ATTENTE_SERVEUR_MS`
 *   sans réponse. `depuisServeur` le dit à l'écran, qui ne doit présenter ni un
 *   cache vide comme une journée sans opération, ni un cache ancien comme frais.
 *
 * @param {string} storeId
 * @param {string} jour 'YYYY-MM-DD', journée d'exploitation
 * @param {{ onNext: ({ nonTerminees: object[], historique: object[], depuisServeur: boolean }) => void,
 *   onError: (err: Error) => void }} rappels
 * @returns {() => void} quitter
 */
export const ATTENTE_SERVEUR_MS = 10_000

export function suivreJourneeBoutique(storeId, jour, { onNext, onError }) {
  const { start, end } = getBusinessDayBounds(jour)
  const recues = { drafts: null, history: null }
  let confirmee = false
  let delaiEcoule = false

  const servir = () => {
    const { drafts, history } = recues
    if (!drafts || !history) return
    const depuisServeur = drafts.duServeur && history.duServeur
    if (depuisServeur) confirmee = true
    else if (!confirmee && !delaiEcoule && navigator.onLine !== false) return
    onNext({ nonTerminees: drafts.lignes, historique: history.lignes, depuisServeur })
  }

  const minuteur = setTimeout(() => {
    delaiEcoule = true
    if (!confirmee) servir()
  }, ATTENTE_SERVEUR_MS)

  const quitter = Object.keys(recues).map((nom) => resilientOnSnapshot(
    query(collection(db, `clients/${storeId}/${nom}`), where('createdAt', '>=', start), where('createdAt', '<', end)),
    {
      snapshotOptions: { includeMetadataChanges: true },
      onNext: (snap) => {
        recues[nom] = {
          lignes: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
          duServeur: snap.metadata?.fromCache !== true,
        }
        servir()
      },
      onError,
    },
  ))

  return () => {
    clearTimeout(minuteur)
    quitter.forEach((fermer) => fermer())
  }
}

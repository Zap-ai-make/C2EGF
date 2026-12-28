import { useCallback, useSyncExternalStore } from 'react'
import { abonnerReseau, lireReseau, nonTermineesDe } from '../services/reseauEnDirect.js'

/** L'état du réseau, en direct tant que l'écran est monté. */
export function useReseauEnDirect() {
  return useSyncExternalStore(abonnerReseau, lireReseau)
}

/** Les non terminées d'une boutique, `null` tant que le serveur n'a pas répondu. */
export function useNonTermineesDe(storeId) {
  return useSyncExternalStore(abonnerReseau, useCallback(() => (storeId ? nonTermineesDe(storeId) : null), [storeId]))
}

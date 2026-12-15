import { useEffect, useState } from 'react'
import { millisecondsUntilNextBusinessDay } from '../utils/businessDate.js'

/**
 * L'heure qu'il est, pour un écran qui reste ouvert toute la journée : rafraîchie
 * chaque minute (« mis à jour à 14 h 20 », l'heure en cours du graphique), et
 * pile au changement de journée d'exploitation (+25 ms, comme
 * `useTodayTransactions`), pour que la journée reparte à zéro sans recharger.
 */
export function useMaintenant() {
  const [maintenant, setMaintenant] = useState(() => new Date())

  useEffect(() => {
    const chaqueMinute = setInterval(() => setMaintenant(new Date()), 60_000)
    let minuit
    const planifierMinuit = () => {
      minuit = setTimeout(() => {
        setMaintenant(new Date())
        planifierMinuit()
      }, millisecondsUntilNextBusinessDay(new Date()) + 25)
    }
    planifierMinuit()
    return () => {
      clearInterval(chaqueMinute)
      clearTimeout(minuit)
    }
  }, [])

  return maintenant
}

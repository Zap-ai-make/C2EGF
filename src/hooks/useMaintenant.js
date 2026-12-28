import { useEffect, useLayoutEffect, useState } from 'react'
import { millisecondsUntilNextBusinessDay } from '../utils/businessDate.js'

/**
 * L'heure qu'il est, pour un écran qui reste ouvert toute la journée : rafraîchie
 * chaque minute (« mis à jour à 14 h 20 », l'heure en cours du graphique), et
 * pile au changement de journée d'exploitation (+25 ms, comme
 * `useTodayTransactions`), pour que la journée reparte à zéro sans recharger.
 *
 * ⚠ UN ONGLET CACHÉ N'A PAS VU L'HEURE PASSER : elle est remise juste avant qu'il
 *   se redessine, sinon il montrerait une journée finie.
 */
export function useMaintenant() {
  const [maintenant, setMaintenant] = useState(() => new Date())

  useLayoutEffect(() => {
    setMaintenant((avant) => (Date.now() - avant >= 1_000 ? new Date() : avant))
  }, [])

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

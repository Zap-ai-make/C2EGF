import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { abonnerTotaux, delaiAvantRelecture, lireTotaux, rafraichirTotaux } from '../services/totauxDuJour.js'

/**
 * Les totaux du jour, relus quand le réseau a bougé tant que l'écran est monté.
 *
 * @param {string} cle  'YYYY-MM-DD', journée d'exploitation
 * @param {{ misAJour: number|null, enDirect: boolean }} reseau
 * @param {boolean} horsLigne
 */
export function useTotauxDuJour(cle, { misAJour, enDirect }, horsLigne) {
  const etat = useSyncExternalStore(abonnerTotaux, useCallback(() => lireTotaux(cle), [cle]))
  const { tenteA, enCours } = etat

  useEffect(() => {
    if (horsLigne) return undefined
    const delai = delaiAvantRelecture({ tenteA, enCours }, { misAJour, enDirect }, Date.now())
    if (delai === null) return undefined
    if (delai === 0) {
      void rafraichirTotaux(cle)
      return undefined
    }
    const minuteur = setTimeout(() => void rafraichirTotaux(cle), delai)
    return () => clearTimeout(minuteur)
  }, [cle, horsLigne, enCours, tenteA, misAJour, enDirect])

  const relire = useCallback(() => rafraichirTotaux(cle), [cle])
  return { ...etat, relire }
}

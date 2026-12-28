import { useEffect, useRef } from 'react'

/**
 * Un geste à faire quand l'écran s'en va : démonté, ou caché parce que le patron
 * change d'onglet (`OngletsGardes`). Sans lui, une fenêtre laissée ouverte
 * reparaîtrait au retour.
 *
 * ⚠ LE GESTE DOIT POUVOIR SE RÉPÉTER SANS EFFET : `StrictMode` le joue une fois
 *   de plus au montage.
 */
export function useAuDepart(geste) {
  const dernier = useRef(geste)
  useEffect(() => { dernier.current = geste })
  useEffect(() => () => dernier.current(), [])
}

import { useEffect, useLayoutEffect, useState } from 'react'
import { businessDateKey, millisecondsUntilNextBusinessDay } from '../utils/businessDate.js'

const aujourdhui = (p) => {
  const cle = businessDateKey()
  return p.type === 'jour' && p.cle !== cle ? { type: 'jour', cle } : p
}

/**
 * La période des totaux du réseau (`TotauxReseau`) : aujourd'hui. Le choix d'un
 * mois a quitté l'écran au chantier 5 (spec 2026-12-21-credit-et-tableau-patron) ;
 * le crochet sait encore le tenir, l'écran ne le propose plus.
 *
 * ⚠ « AUJOURD'HUI » SUIT LA JOURNÉE D'EXPLOITATION (`PatronBoutiques`, ronde de
 *   correction I3) : l'écran resté ouvert à minuit passe au jour suivant ; un
 *   mois choisi n'est pas touché.
 * ⚠ MINUIT PASSÉ PENDANT QUE L'ONGLET ÉTAIT CACHÉ : le minuteur était fermé, le
 *   jour se relit juste avant que l'écran se redessine. Jamais les totaux d'hier
 *   sous « Aujourd'hui ».
 *
 * @returns {[{type: 'jour'|'mois', cle: string}, (periode) => void]}
 */
export function usePeriodeReseau() {
  const [periode, setPeriode] = useState(() => ({ type: 'jour', cle: businessDateKey() }))

  useLayoutEffect(() => setPeriode(aujourdhui), [])

  useEffect(() => {
    const planifier = () => setTimeout(() => {
      setPeriode(aujourdhui)
      idTimeout = planifier()
    }, millisecondsUntilNextBusinessDay(new Date()) + 25)
    let idTimeout = planifier()
    return () => clearTimeout(idTimeout)
  }, [])

  return [periode, setPeriode]
}


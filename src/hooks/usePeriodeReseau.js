import { useEffect, useState } from 'react'
import { businessDateKey, millisecondsUntilNextBusinessDay } from '../utils/businessDate.js'

/**
 * La période des totaux du réseau (`TotauxReseau`) : aujourd'hui. Le choix d'un
 * mois a quitté l'écran au chantier 5 (spec 2026-12-21-credit-et-tableau-patron) ;
 * le crochet sait encore le tenir, l'écran ne le propose plus.
 *
 * ⚠ « AUJOURD'HUI » SUIT LA JOURNÉE D'EXPLOITATION (`PatronBoutiques`, ronde de
 *   correction I3) : l'écran resté ouvert à minuit passe au jour suivant ; un
 *   mois choisi n'est pas touché.
 *
 * @returns {[{type: 'jour'|'mois', cle: string}, (periode) => void]}
 */
export function usePeriodeReseau() {
  const [periode, setPeriode] = useState(() => ({ type: 'jour', cle: businessDateKey() }))

  useEffect(() => {
    const planifier = () => setTimeout(() => {
      setPeriode((p) => (p.type === 'jour' ? { type: 'jour', cle: businessDateKey() } : p))
      idTimeout = planifier()
    }, millisecondsUntilNextBusinessDay(new Date()) + 25)
    let idTimeout = planifier()
    return () => clearTimeout(idTimeout)
  }, [])

  return [periode, setPeriode]
}


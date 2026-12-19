import { useEffect, useState } from 'react'
import { businessDateKey, millisecondsUntilNextBusinessDay } from '../utils/businessDate.js'
import { derniersMois } from '../utils/derniersMois.js'

/**
 * La période du tableau de bord du patron — « Aujourd'hui » ou un mois —, une
 * seule pour tout l'écran : les totaux du réseau et la carte des boutiques la
 * partagent (spec 2026-12-19-tableau-reseau). Sortie telle quelle de
 * `TotauxReseau`.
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

/** « Aujourd'hui », ou le nom du mois (« Novembre 2026 »). */
export function libelleDePeriode(periode, mois = derniersMois()) {
  if (periode.type === 'jour') return "Aujourd'hui"
  return mois.find((m) => m.cle === periode.cle)?.label ?? periode.cle
}

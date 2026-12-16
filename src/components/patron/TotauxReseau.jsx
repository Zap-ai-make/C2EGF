import { useEffect, useMemo, useState } from 'react'
import { totauxReseau } from '../../services/chiffreAffairesService.js'
import { businessDateKey, millisecondsUntilNextBusinessDay } from '../../utils/businessDate.js'
import { derniersMois } from '../../utils/derniersMois.js'
import BarrePartagee from '../tableauDeBord/BarrePartagee.jsx'
import { Moitie } from '../tableauDeBord/Journee.jsx'
import { formatFrancs } from '../tableauDeBord/format.js'

/**
 * Les totaux du réseau, en tête de l'onglet Tableau de bord du gérant : même
 * dessin que la journée de la caissière (chiffre, barre partagée, dépôts et
 * retraits), validées ET non terminées (spec 2026-12-15 §6.4).
 *
 * ⚠ QUATRE ÉTATS, ET AUCUN NE RESSEMBLE À UN ZÉRO. « Lecture en cours… »,
 *   « Chiffre indisponible » (une agrégation a échoué), « Total incomplet »
 *   (une réponse illisible), « Hors connexion » : afficher 0 F à leur place
 *   ferait lire au gérant que son réseau n'a pas travaillé.
 * ⚠ « AUJOURD'HUI » SUIT LA JOURNÉE D'EXPLOITATION, comme la carte qu'elle
 *   remplace (`PatronBoutiques`, ronde de correction I3) : l'écran resté
 *   ouvert à minuit passe au jour suivant ; un mois choisi n'est pas touché.
 */
const enLigne = () => typeof navigator === 'undefined' || navigator.onLine !== false

function TotauxReseau() {
  const mois = useMemo(() => derniersMois(), [])
  const [periode, setPeriode] = useState(() => ({ type: 'jour', cle: businessDateKey() }))
  const [totaux, setTotaux] = useState(null)
  const [horsLigne, setHorsLigne] = useState(() => !enLigne())
  const [essai, setEssai] = useState(0)

  useEffect(() => {
    const suivre = () => setHorsLigne(!enLigne())
    window.addEventListener('online', suivre)
    window.addEventListener('offline', suivre)
    return () => {
      window.removeEventListener('online', suivre)
      window.removeEventListener('offline', suivre)
    }
  }, [])

  useEffect(() => {
    const planifier = () => setTimeout(() => {
      setPeriode((p) => (p.type === 'jour' ? { type: 'jour', cle: businessDateKey() } : p))
      idTimeout = planifier()
    }, millisecondsUntilNextBusinessDay(new Date()) + 25)
    let idTimeout = planifier()
    return () => clearTimeout(idTimeout)
  }, [])

  useEffect(() => {
    if (horsLigne) return undefined
    let vivant = true
    setTotaux(null)
    totauxReseau(periode)
      .then((r) => { if (vivant) setTotaux(r) })
      .catch(() => { if (vivant) setTotaux({ ca: null, depots: null, retraits: null, incomplet: false }) })
    return () => { vivant = false }
  }, [periode, horsLigne, essai])

  const libellePeriode = periode.type === 'jour'
    ? "Aujourd'hui"
    : (mois.find((m) => m.cle === periode.cle)?.label ?? periode.cle)

  let corps
  if (horsLigne) {
    corps = <p className="mt-1 text-sm text-ink-muted">Hors connexion : les totaux reviendront avec le réseau.</p>
  } else if (!totaux) {
    corps = <p role="status" className="mt-1 text-2xl font-bold text-ink-muted">Lecture en cours…</p>
  } else if (totaux.ca === null) {
    corps = (
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <p className="text-2xl font-bold text-ink">{totaux.incomplet ? 'Total incomplet' : 'Chiffre indisponible'}</p>
        <button
          type="button"
          onClick={() => setEssai((n) => n + 1)}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          Réessayer
        </button>
      </div>
    )
  } else {
    corps = (
      <>
        <p className="mt-0.5 text-3xl font-extrabold tracking-tight tabular-nums text-ink">{formatFrancs(totaux.ca)}</p>
        <div className="mt-3 mb-2">
          <BarrePartagee depots={totaux.depots.montant} retraits={totaux.retraits.montant} />
        </div>
        <div className="flex justify-between gap-4">
          <Moitie libelle="Dépôts" teinte="bg-inflow" sens={totaux.depots} />
          <Moitie libelle="Retraits" teinte="bg-outflow" sens={totaux.retraits} alignement="droite" />
        </div>
      </>
    )
  }

  return (
    <section aria-label="Totaux du réseau" className="rounded-xl border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-ink-muted">Chiffre d'affaires du réseau</p>
        <p className="text-xs text-ink-muted">{libellePeriode}</p>
      </div>
      {corps}
      <p role="status" className="sr-only">{`Totaux affichés : ${libellePeriode}.`}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={periode.type === 'jour'}
          onClick={() => setPeriode({ type: 'jour', cle: businessDateKey() })}
          className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${
            periode.type === 'jour' ? 'border-brand-500 bg-brand-500 text-white' : 'border-line text-ink'
          }`}
        >
          Aujourd'hui
        </button>
        <select
          aria-label="Choisir un mois"
          value={periode.type === 'mois' ? periode.cle : ''}
          onChange={(e) => e.target.value && setPeriode({ type: 'mois', cle: e.target.value })}
          className="min-h-11 rounded-lg border border-line bg-surface px-2 text-sm font-semibold text-ink"
        >
          <option value="">Choisir un mois…</option>
          {mois.map((m) => <option key={m.cle} value={m.cle}>{m.label}</option>)}
        </select>
      </div>
    </section>
  )
}

export default TotauxReseau

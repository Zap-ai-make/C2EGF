import { useEffect, useState } from 'react'
import { totauxReseau } from '../../services/chiffreAffairesService.js'
import { listNetworkCaisses } from '../../services/dealerService.js'
import { aTravaille } from '../../utils/activiteBoutiques.js'
import { usePeriodeReseau } from '../../hooks/usePeriodeReseau.js'
import { formatFrancs, pluriel } from '../tableauDeBord/format.js'

/**
 * Les totaux du réseau, en tête de l'onglet Tableau de bord du patron :
 * aujourd'hui, tout le réseau — le chiffre d'affaires, les dépôts et les
 * retraits, validées ET non terminées (spec 2026-12-15 §6.4), et le nombre de
 * dépôts et de retraits sous leur montant. Carte épurée au chantier 5 (spec
 * 2026-12-21-credit-et-tableau-patron §2, maquette validée) : plus de barre,
 * plus de choix de période.
 *
 * Le chiffre d'affaires du réseau EST la somme de celui des boutiques :
 * `totauxReseau` applique la règle de la journée d'une boutique
 * (`constants/chiffreAffaires.js`, partagé).
 *
 * ⚠ QUATRE ÉTATS, ET AUCUN NE RESSEMBLE À UN ZÉRO. « Lecture en cours… »,
 *   « Chiffre indisponible » (une agrégation a échoué), « Total incomplet »
 *   (une réponse illisible), « Hors connexion » : afficher 0 F à leur place
 *   ferait lire au patron que son réseau n'a pas travaillé.
 * ⚠ TOUJOURS AUJOURD'HUI, MÊME APRÈS MINUIT : `usePeriodeReseau` passe au jour
 *   suivant quand l'écran reste ouvert.
 * ⚠ « 80/87 BOUTIQUES » (spec 2026-12-22-boutiques-actives §3) : celles qui ont
 *   bougé ces dernières 24 h, lues sur leurs soldes (≈ 90 lectures). Le chiffre
 *   d'affaires n'en dépend pas : une boutique qui a travaillé aujourd'hui a
 *   forcément bougé, et une inactive y compte déjà 0. Sans ce compte, la carte
 *   dit « tout le réseau », comme avant.
 */
const enLigne = () => typeof navigator === 'undefined' || navigator.onLine !== false

function Ligne({ libelle, pastille, montant, grand = false, detail }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:mt-2.5 last:pb-0">
      <span className={`flex items-center gap-2 ${grand ? 'text-base font-bold' : 'text-[15px]'} text-ink`}>
        {pastille && <span aria-hidden="true" className={`h-2.5 w-2.5 flex-none rounded-full ${pastille}`} />}
        {libelle}
      </span>
      <span className="text-right">
        <span className={`block whitespace-nowrap font-extrabold tabular-nums text-ink ${grand ? 'text-[22px]' : 'text-lg'}`}>
          {formatFrancs(montant)}
        </span>
        {detail && <span className="block text-sm text-ink-muted">{detail}</span>}
      </span>
    </div>
  )
}

function TotauxReseau() {
  const [periode] = usePeriodeReseau()
  const [totaux, setTotaux] = useState(null)
  const [horsLigne, setHorsLigne] = useState(() => !enLigne())
  const [essai, setEssai] = useState(0)
  // undefined = en lecture, null = illisible, sinon { comptees, total }.
  const [boutiques, setBoutiques] = useState(undefined)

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
    if (horsLigne) return undefined
    let vivant = true
    setTotaux(null)
    totauxReseau(periode)
      .then((r) => { if (vivant) setTotaux(r) })
      .catch(() => { if (vivant) setTotaux({ ca: null, depots: null, retraits: null, incomplet: false }) })
    return () => { vivant = false }
  }, [periode, horsLigne, essai])

  useEffect(() => {
    if (horsLigne) return undefined
    let vivant = true
    setBoutiques(undefined)
    listNetworkCaisses()
      .then(({ caisses, depuisCache }) => {
        if (!vivant) return
        // Des soldes du cache ne disent pas qui a travaillé ces dernières 24 h
        // (relecture finale du chantier 6, I-1) : « tout le réseau », comme avant.
        if (depuisCache) { setBoutiques(null); return }
        const maintenant = Date.now()
        setBoutiques({ comptees: caisses.filter((c) => aTravaille(c, maintenant)).length, total: caisses.length })
      })
      .catch(() => { if (vivant) setBoutiques(null) })
    return () => { vivant = false }
  }, [horsLigne])

  let corps
  if (horsLigne) {
    corps = <p className="mt-2 text-sm text-ink-muted">Hors connexion : les totaux reviendront avec le réseau.</p>
  } else if (!totaux) {
    corps = <p role="status" className="mt-2 text-2xl font-bold text-ink-muted">Lecture en cours…</p>
  } else if (totaux.ca === null) {
    corps = (
      <div className="mt-2 flex flex-wrap items-center gap-3">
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
      <div>
        <Ligne libelle="Chiffre d'affaires" montant={totaux.ca} grand />
        <Ligne
          libelle="Dépôts"
          pastille="bg-inflow"
          montant={totaux.depots.montant}
          detail={pluriel(totaux.depots.nombre, 'dépôt', 'dépôts')}
        />
        <Ligne
          libelle="Retraits"
          pastille="bg-outflow"
          montant={totaux.retraits.montant}
          detail={pluriel(totaux.retraits.nombre, 'retrait', 'retraits')}
        />
      </div>
    )
  }

  return (
    <section aria-label="Totaux du réseau" className="rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xl font-extrabold text-brand-500">Aujourd'hui</h3>
        {horsLigne || boutiques === null ? (
          <p className="text-sm text-ink-muted">tout le réseau</p>
        ) : (
          <span data-testid="totaux-comptees" className="inline-flex flex-none items-baseline gap-1 rounded-full bg-success-soft px-3 py-1 text-base font-extrabold tabular-nums text-success">
            {boutiques ? `${boutiques.comptees}/${boutiques.total}` : '…'}
            {boutiques && (
              <>
                {' '}
                <span className="text-[13px] font-bold">{boutiques.total > 1 ? 'boutiques' : 'boutique'}</span>
              </>
            )}
          </span>
        )}
      </div>
      {corps}
    </section>
  )
}

export default TotauxReseau

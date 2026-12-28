import { useMemo } from 'react'
import { aTravaille } from '../../utils/activiteBoutiques.js'
import { useEnLigne } from '../../hooks/useEnLigne.js'
import { usePeriodeReseau } from '../../hooks/usePeriodeReseau.js'
import { useReseauEnDirect } from '../../hooks/useReseauEnDirect.js'
import { useTotauxDuJour } from '../../hooks/useTotauxDuJour.js'
import Fraicheur from './Fraicheur.jsx'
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
 * ⚠ LES DERNIERS TOTAUX DU JOUR S'AFFICHENT TOUT DE SUITE, AVEC LEUR HEURE (spec
 *   2026-12-28-patron-instantane) : une relecture en cours, en échec ou hors
 *   connexion les laisse à l'écran et le dit. Les états ci-dessus ne valent que
 *   lorsqu'il n'y en a aucun.
 * ⚠ TOUJOURS AUJOURD'HUI, MÊME APRÈS MINUIT : `usePeriodeReseau` passe au jour
 *   suivant quand l'écran reste ouvert.
 * ⚠ « 80/87 BOUTIQUES » (spec 2026-12-22-boutiques-actives §3) : celles qui ont
 *   bougé ces dernières 24 h, lues sur les soldes que l'espace tient déjà. Le chiffre
 *   d'affaires n'en dépend pas : une boutique qui a travaillé aujourd'hui a
 *   forcément bougé, et une inactive y compte déjà 0. Sans ce compte, la carte
 *   dit « tout le réseau », comme avant.
 */
function Ligne({ libelle, pastille, montant, grand = false, detail }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:mt-2.5 last:pb-0 ordi:block ordi:rounded-xl ordi:border-t-0 ordi:bg-surface-2 ordi:px-[13px] ordi:py-2 ordi:first:mt-0 ordi:last:pb-2">
      <span className={`flex items-center gap-2 ${grand ? 'text-base font-bold' : 'text-[15px]'} text-ink ordi:text-sm ordi:font-normal ordi:text-ink-muted`}>
        {pastille && <span aria-hidden="true" className={`h-2.5 w-2.5 flex-none rounded-full ${pastille}`} />}
        {libelle}
      </span>
      <span className="text-right ordi:block ordi:text-left">
        <span className={`block whitespace-nowrap font-extrabold tabular-nums text-ink ${grand ? 'text-[22px] ordi:text-2xl' : 'text-lg'}`}>
          {formatFrancs(montant)}
        </span>
        {detail && <span className="block text-sm text-ink-muted">{detail}</span>}
      </span>
    </div>
  )
}

function TotauxReseau() {
  const [periode] = usePeriodeReseau()
  const horsLigne = !useEnLigne()
  const reseau = useReseauEnDirect()
  const { totaux, luA, enCours, echec, relire } = useTotauxDuJour(periode.cle, reseau, horsLigne)

  // undefined = en lecture, null = illisible, sinon { comptees, total }. Des
  // soldes du cache ne disent pas qui a travaillé ces dernières 24 h (relecture
  // finale du chantier 6, I-1) : « tout le réseau », comme avant.
  const boutiques = useMemo(() => {
    const { caisses, caissesErreur, luA: luesA } = reseau
    if (!caisses) return caissesErreur ? null : undefined
    if (caisses.depuisCache) return null
    return { comptees: caisses.caisses.filter((c) => aTravaille(c, luesA)).length, total: caisses.caisses.length }
  }, [reseau])

  let corps
  if (totaux) {
    corps = (
      <div>
        <Fraicheur enDirect={false} misAJour={luA} enCours={enCours} echec={echec !== null} onReessayer={relire} />
        <div className="ordi:mt-[13px] ordi:grid ordi:grid-cols-[1.2fr_1fr_1fr] ordi:gap-2">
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
      </div>
    )
  } else if (horsLigne) {
    corps = <p className="mt-2 text-sm text-ink-muted">Hors connexion : les totaux reviendront avec le réseau.</p>
  } else if (echec && !enCours) {
    corps = (
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <p className="text-2xl font-bold text-ink">{echec === 'incomplet' ? 'Total incomplet' : 'Chiffre indisponible'}</p>
        <button
          type="button"
          onClick={relire}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          Réessayer
        </button>
      </div>
    )
  } else {
    corps = <p role="status" className="mt-2 text-2xl font-bold text-ink-muted">Lecture en cours…</p>
  }

  return (
    <section aria-label="Totaux du réseau" className="rounded-xl border border-line bg-surface p-4 ordi:rounded-2xl ordi:border-transparent ordi:p-[21px]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xl font-extrabold text-brand-500 ordi:text-ink">Aujourd'hui</h3>
        {horsLigne || boutiques === null ? (
          <p className="text-sm text-ink-muted">tout le réseau</p>
        ) : (
          <span data-testid="totaux-comptees" className="inline-flex flex-none items-baseline gap-1 rounded-full bg-success-soft px-3 py-1 text-base font-extrabold tabular-nums text-success">
            {boutiques ? `${boutiques.comptees}/${boutiques.total}` : '…'}
            {boutiques && (
              <>
                {' '}
                <span className="text-[13px] font-bold ordi:text-sm">{boutiques.total > 1 ? 'boutiques' : 'boutique'}</span>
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

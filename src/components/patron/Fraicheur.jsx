import { useEnLigne } from '../../hooks/useEnLigne.js'
import { useMaintenant } from '../../hooks/useMaintenant.js'
import { momentDesChiffres } from '../../utils/momentDesChiffres.js'

/**
 * De quand datent les chiffres affichés : « En direct », ou l'heure des derniers
 * connus pendant que les nouveaux arrivent (spec 2026-12-28-patron-instantane).
 *
 * ⚠ DES CHIFFRES GARDÉS NE PASSENT JAMAIS POUR CEUX DE MAINTENANT. Tout écran du
 *   patron qui en montre porte cette ligne ; un échec s'y dit, avec « Réessayer ».
 * ⚠ PAS DE RÉGION VIVE : au fil des ouvertures, un lecteur d'écran répéterait
 *   « mise à jour » à chaque retour sur l'onglet. Seul l'échec s'annonce.
 *
 * @param {object} p
 * @param {boolean} p.enDirect
 * @param {number|null} p.misAJour  l'instant des chiffres, `null` tant qu'il n'y en a pas
 * @param {boolean} [p.sansServeur]
 * @param {boolean} [p.echec]
 * @param {boolean} [p.enCours]  `false` : ces chiffres ne se mettent pas à jour en ce moment
 * @param {() => void} [p.onReessayer]
 */
function Fraicheur({ enDirect, misAJour, sansServeur = false, echec = false, enCours = true, onReessayer }) {
  const enLigne = useEnLigne()
  const maintenant = useMaintenant()

  if (enDirect && enLigne) {
    return (
      <p data-testid="fraicheur" className="flex items-center gap-2 text-sm font-semibold text-success">
        <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full bg-success" />
        En direct
      </p>
    )
  }
  if (misAJour === null || misAJour === undefined) return null
  const moment = momentDesChiffres(misAJour, maintenant)

  if (enLigne && echec) {
    return (
      <div role="alert" data-testid="fraicheur" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-warn">
        <p>{`Mise à jour impossible : chiffres ${moment}`}</p>
        {onReessayer && (
          <button
            type="button"
            onClick={onReessayer}
            className="min-h-11 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-brand-500 focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            Réessayer
          </button>
        )}
      </div>
    )
  }
  const coupe = !enLigne || sansServeur
  return (
    <p data-testid="fraicheur" className={`text-sm font-semibold ${coupe ? 'text-warn' : 'text-ink-muted'}`}>
      {coupe ? `Hors connexion : chiffres ${moment}` : `Chiffres ${moment}${enCours ? ' · mise à jour…' : ''}`}
    </p>
  )
}

export default Fraicheur

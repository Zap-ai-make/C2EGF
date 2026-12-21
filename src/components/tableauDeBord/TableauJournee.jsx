import PageHeader from '../ui/PageHeader.jsx'
import { BUSINESS_TIME_ZONE, businessTimeParts } from '../../utils/businessDate.js'
import ActiviteHeures from './ActiviteHeures.jsx'
import Classements from './Classements.jsx'
import FiltresPeriode from './FiltresPeriode.jsx'
import Journee from './Journee.jsx'
import { formatHeure } from './format.js'

/**
 * Le tableau de bord d'une boutique pour une journée : le même écran chez la
 * caissière et chez le gérant qui ouvre la boutique. Il ne lit rien : on lui
 * donne la journée déjà calculée (`utils/journeeBoutique.js`).
 */
const jourEnClair = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: BUSINESS_TIME_ZONE,
})

const dateDuJour = (maintenant) => {
  const jour = jourEnClair.format(maintenant)
  const { hour, minute } = businessTimeParts(maintenant)
  return `${jour.charAt(0).toUpperCase()}${jour.slice(1)}, mis à jour à ${formatHeure(hour, minute)}`
}

/**
 * @param {Date} maintenant l'heure qu'il est (heure en cours du graphique)
 * @param {Date} [misAJour] l'instant de la lecture, quand elle est unique (gérant) ;
 *   sans lui, les données sont en direct et « mis à jour à » suit `maintenant`.
 * @param {string} [avertissement] une alerte à lire avant les chiffres
 * @param {boolean} [classements=true] les quatre « 5 meilleurs » (la caissière seulement)
 */
// `classements` : le patron ne les voit plus (spec 2026-12-21-disposition-patron) ;
// la caissière, si — valeur par défaut inchangée.
function TableauJournee({ journee, maintenant, misAJour, titre, avertissement, classements = true }) {
  const vide = journee.depots.nombre + journee.retraits.nombre + journee.autres.nombre === 0

  return (
    <div className="space-y-4">
      <PageHeader title={titre} subtitle={dateDuJour(misAJour ?? maintenant)} actions={<FiltresPeriode />} />
      {avertissement && (
        <p role="alert" className="-mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">{avertissement}</p>
      )}
      {vide && (
        <p className="-mt-2 text-sm text-ink-muted">Aucune opération aujourd'hui pour l'instant.</p>
      )}
      <Journee journee={journee} />
      <ActiviteHeures parHeure={journee.parHeure} maintenant={maintenant} />
      {classements && <Classements classements={journee.classements} />}
    </div>
  )
}

export default TableauJournee

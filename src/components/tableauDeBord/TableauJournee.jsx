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

function TableauJournee({ journee, maintenant, titre }) {
  const vide = journee.depots.nombre + journee.retraits.nombre + journee.autres.nombre === 0

  return (
    <div className="space-y-4">
      <PageHeader title={titre} subtitle={dateDuJour(maintenant)} actions={<FiltresPeriode />} />
      {vide && (
        <p className="-mt-2 text-sm text-ink-muted">Aucune opération aujourd'hui pour l'instant.</p>
      )}
      <Journee journee={journee} />
      <ActiviteHeures parHeure={journee.parHeure} maintenant={maintenant} />
      <Classements classements={journee.classements} />
    </div>
  )
}

export default TableauJournee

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
 * @param {boolean} [filtresPeriode=true] la rangée de période (la caissière seulement)
 * @param {import('react').ReactNode} [apresJournee] une carte entre la journée et l'activité
 */
// `classements` : le patron ne les voit plus (spec 2026-12-21-disposition-patron) ;
// la caissière, si — valeur par défaut inchangée. Même chose pour la rangée de
// période grisée, et la carte paiement et banque n'existe que chez le patron
// (spec 2026-12-21-credit-et-tableau-patron §3).
function TableauJournee({ journee, maintenant, misAJour, titre, avertissement, classements = true, filtresPeriode = true, apresJournee }) {
  const vide = journee.depots.nombre + journee.retraits.nombre + journee.autres.nombre === 0

  return (
    // Sur l'ordinateur du patron, deux colonnes : la journée et son activité à
    // gauche, les faits et la carte paiement et banque à droite.
    <div className="space-y-4 ordi:grid ordi:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] ordi:gap-[21px] ordi:space-y-0">
      <div className="space-y-4 ordi:col-span-2 ordi:space-y-1">
        <PageHeader title={titre} subtitle={dateDuJour(misAJour ?? maintenant)} actions={filtresPeriode ? <FiltresPeriode /> : undefined} />
        {avertissement && (
          <p role="alert" className="-mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn ordi:mt-2">{avertissement}</p>
        )}
        {vide && (
          <p className="-mt-2 text-sm text-ink-muted ordi:mt-0">Aucune opération aujourd'hui pour l'instant.</p>
        )}
      </div>
      <Journee journee={journee} />
      {apresJournee}
      <ActiviteHeures parHeure={journee.parHeure} maintenant={maintenant} />
      {classements && <Classements classements={journee.classements} />}
    </div>
  )
}

export default TableauJournee

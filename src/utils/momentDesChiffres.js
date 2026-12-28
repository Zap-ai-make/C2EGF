import { BUSINESS_TIME_ZONE, addCalendarDays, businessDateKey, businessTimeParts } from './businessDate.js'
import { formatHeure } from '../components/tableauDeBord/format.js'

/**
 * L'instant des derniers chiffres connus, après « Chiffres » : « de 14 h 05 »,
 * « d'hier, 14 h 05 », « du 24 décembre, 14 h 05 ». Une heure seule ferait passer
 * les chiffres d'hier pour ceux d'aujourd'hui.
 *
 * @param {number} instant  en millisecondes
 * @param {Date} maintenant
 */
export function momentDesChiffres(instant, maintenant) {
  const { hour, minute } = businessTimeParts(instant)
  const heure = formatHeure(hour, minute)
  const jour = businessDateKey(instant)
  const aujourdhui = businessDateKey(maintenant)
  if (jour === aujourdhui) return `de ${heure}`
  if (jour === addCalendarDays(aujourdhui, -1)) return `d’hier, ${heure}`
  const date = new Date(instant).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: BUSINESS_TIME_ZONE })
  return `du ${date}, ${heure}`
}

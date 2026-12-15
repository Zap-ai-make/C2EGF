/**
 * Les nombres de la journée, tels que la caissière les lit : groupés à la
 * française, « F » après le montant, heures « 10 h 12 ». L'espace avant « F »
 * est insécable : un montant ne se coupe jamais en fin de ligne.
 */
const entier = new Intl.NumberFormat('fr-FR')

export const formatNombre = (n) => entier.format(Math.round(Number(n) || 0))

const INSECABLE = String.fromCharCode(0xa0)

export const formatFrancs = (n) => `${formatNombre(n)}${INSECABLE}F`

/** Insécable aussi : « 7 h » et « 50 » ne se séparent jamais en fin de ligne. */
export const formatHeure = (heure, minute) => `${heure}${INSECABLE}h${INSECABLE}${String(minute).padStart(2, '0')}`

/** « 1 opération », « 27 opérations » ; 0 reste au singulier, comme en français. */
export const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`

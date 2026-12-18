import { LIBELLES_BADGE } from '../../utils/badgeRemboursement.js'

/**
 * Le badge de remboursement d'un client (spec 2026-12-18-statistiques-client §3).
 *
 * ⚠ LE TEXTE PORTE LE SENS, LA COULEUR NE FAIT QUE L'APPUYER. Un badge vert
 *   sans mot ne dit rien à qui ne distingue pas les couleurs (DESIGN.md §11).
 *   Les deux extrêmes sont pleins, les trois du milieu en teinte douce.
 */
const TONS = Object.freeze({
  tresBon: 'bg-success text-white',
  bon: 'bg-success-soft text-success',
  moyen: 'bg-warn-soft text-warn',
  mauvais: 'bg-danger-soft text-danger',
  tresMauvais: 'bg-danger text-white',
})

function BadgeRemboursement({ badge, prefixe = false }) {
  const libelle = LIBELLES_BADGE[badge]
  if (!libelle) return null
  return (
    <span
      data-testid="badge-remboursement"
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONS[badge]}`}
    >
      {prefixe ? `Remboursement : ${libelle}` : libelle}
    </span>
  )
}

export default BadgeRemboursement

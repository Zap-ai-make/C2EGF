import { badgeCaisse } from '../../utils/caisse.js'

// Les teintes en classes ENTIÈRES : Tailwind ne produit que celles qu'il lit
// telles quelles dans les sources.
const TEINTES = {
  Crédit: 'border-inflow/30 bg-inflow-soft text-inflow',
  Créance: 'border-outflow/30 bg-outflow-soft text-outflow',
}
const SUR_FONCE = 'border-white/55 bg-white/10 text-white'

/**
 * « Crédit » sur un dépôt non terminé, « Créance » sur un retrait (spec du
 * 2026-12-17). Le MOT porte le sens ; la couleur, celle du type, ne fait que
 * le suivre. Seulement dans le tableau des non terminées : l'historique n'en
 * porte pas, décision de l'utilisateur.
 *
 * `surFonce` : sur le bandeau bleu marine d'un groupe ouvert.
 */
export default function BadgeCaisse({ transaction, surFonce = false }) {
  const texte = badgeCaisse(transaction)
  if (!texte) return null
  return (
    <span
      data-testid="badge-caisse"
      className={`ml-2 inline-flex items-center rounded-full border px-2 py-0.5 align-middle text-xs font-bold leading-none ${
        surFonce ? SUR_FONCE : TEINTES[texte]
      }`}
    >
      {texte}
    </span>
  )
}

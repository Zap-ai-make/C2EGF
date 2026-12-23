import { BadgeCheck, ShieldQuestion } from 'lucide-react'

/**
 * Le badge « Vérifié / Non vérifié » d'une fiche (vérifier mon compte, spec
 * 2026-12-23 §6.7) : calculé, jamais posé à la main.
 *
 * ⚠ LE TEXTE PORTE LE SENS, l'icône est muette (DESIGN.md §11).
 * ⚠ « NON VÉRIFIÉ » RESTE NEUTRE, en gris : le statut ne limite rien, et
 *   presque toutes les fiches le portent tant que les agents n'ont pas scanné
 *   leur CNIB (décision 13). Une alarme sur 15 000 lignes ne dirait plus rien.
 */
function BadgeVerification({ verification }) {
  if (verification?.statut !== 'verifie' && verification?.statut !== 'nonVerifie') return null
  const verifie = verification.statut === 'verifie'
  const Icone = verifie ? BadgeCheck : ShieldQuestion
  return (
    <span
      data-testid="badge-verification"
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${
        verifie ? 'bg-success-soft text-success' : 'bg-gray-100 text-gray-600'
      }`}
    >
      <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {verifie ? 'Vérifié' : 'Non vérifié'}
    </span>
  )
}

export default BadgeVerification

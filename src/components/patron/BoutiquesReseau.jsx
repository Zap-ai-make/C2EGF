import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'

/**
 * La liste des boutiques du tableau de bord du patron : un nom par ligne, qui
 * ouvre la journée de la boutique (spec 2026-12-21-credit-et-tableau-patron §2 ;
 * maquette validée au format téléphone).
 *
 * ⚠ ELLE NE LIT RIEN. La moyenne des paiements de retrait et les passages à la
 *   banque, qui coûtaient ≈ 500 lectures à chaque ouverture, ont quitté le
 *   tableau de bord pour la page de chaque boutique (`PaiementBanqueBoutique`),
 *   à la demande de l'utilisateur.
 */
const sansAccent = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function BoutiquesReseau({ boutiques, filtre = '' }) {
  const lignes = useMemo(() => {
    const motif = sansAccent(filtre.trim())
    return boutiques
      .filter((b) => sansAccent(b.nom).includes(motif))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
  }, [boutiques, filtre])

  return (
    <section aria-label="Boutiques du réseau" className="overflow-hidden rounded-xl border border-line bg-surface">
      {lignes.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-muted">{`« ${filtre} » ne correspond à aucune boutique.`}</p>
      ) : (
        <ul>
          {lignes.map((b) => (
            <li key={b.id} className="border-t border-line first:border-t-0">
              <Link
                to={`/admin/tableau-de-bord/${b.id}`}
                className="flex min-h-14 items-center justify-between gap-3 px-4 text-base font-bold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400"
              >
                <span className="min-w-0 break-words">{b.nom}</span>
                <ChevronRight aria-hidden="true" className="h-5 w-5 flex-none text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default BoutiquesReseau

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
    <section aria-label="Boutiques du réseau" className="overflow-hidden rounded-xl border border-line bg-surface ordi:overflow-visible ordi:rounded-none ordi:border-0 ordi:bg-transparent">
      {lignes.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-muted">{`« ${filtre} » ne correspond à aucune boutique.`}</p>
      ) : (
        <ul className="ordi:grid ordi:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] ordi:gap-[13px]">
          {lignes.map((b) => (
            <li key={b.id} className="border-t border-line first:border-t-0 ordi:rounded-xl ordi:border-t-0 ordi:bg-surface">
              <Link
                to={`/admin/tableau-de-bord/${b.id}`}
                className="flex min-h-14 items-center justify-between gap-3 px-4 text-base font-bold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400 ordi:min-h-16 ordi:rounded-xl ordi:px-[21px] ordi:hover:bg-brand-100"
              >
                <span className="min-w-0 break-words">{b.nom}</span>
                <ChevronRight aria-hidden="true" className="h-5 w-5 flex-none text-ink-muted ordi:text-brand-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default BoutiquesReseau

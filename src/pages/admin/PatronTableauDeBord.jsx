import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import TotauxReseau from '../../components/patron/TotauxReseau.jsx'

/**
 * L'onglet Tableau de bord du gérant : les totaux du réseau, puis ses
 * boutiques, chacune ouvrant sa journée (`PatronJourneeBoutique`).
 *
 * La liste vient de l'écoute partagée des boutiques actives
 * (`lireBoutiquesActives`), déjà ouverte par l'onglet Boutiques : aucun
 * chiffre par ligne à l'étape 1 — il faudrait calculer les 84 boutiques à
 * chaque ouverture (spec 2026-12-15 §2, étape 2).
 *
 * La coquille ne défile pas (`AdminLayout.jsx`) : la page porte son propre
 * conteneur défilant.
 */
const sansAccent = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function PatronTableauDeBord() {
  const [boutiques, setBoutiques] = useState(null)
  const [erreur, setErreur] = useState(false)
  const [essai, setEssai] = useState(0)
  const [filtre, setFiltre] = useState('')

  useEffect(() => {
    let vivant = true
    setErreur(false)
    lireBoutiquesActives()
      .then((docs) => {
        if (vivant) setBoutiques(docs.map((d) => ({ id: d.id, nom: d.data()?.name ?? d.id })))
      })
      .catch(() => { if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [essai])

  const visibles = useMemo(
    () => (boutiques ?? []).filter((b) => sansAccent(b.nom).includes(sansAccent(filtre.trim()))),
    [boutiques, filtre],
  )

  let liste
  if (erreur) {
    liste = (
      <div className="flex flex-wrap items-center gap-3 px-1 py-6">
        <p className="text-sm text-ink">La liste des boutiques n'a pas pu être lue.</p>
        <button
          type="button"
          onClick={() => setEssai((n) => n + 1)}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500"
        >
          Réessayer
        </button>
      </div>
    )
  } else if (!boutiques) {
    liste = <p role="status" className="px-1 py-6 text-sm text-ink-muted">Chargement des boutiques…</p>
  } else if (boutiques.length === 0) {
    liste = <p className="px-1 py-6 text-sm text-ink-muted">Aucune boutique active.</p>
  } else if (visibles.length === 0) {
    liste = <p className="px-1 py-6 text-sm text-ink-muted">{`« ${filtre} » ne correspond à aucune boutique.`}</p>
  } else {
    liste = (
      <ul className="overflow-hidden rounded-xl border border-line bg-surface">
        {visibles.map((b) => (
          <li key={b.id} className="border-t border-line first:border-t-0">
            <Link
              to={`/admin/tableau-de-bord/${b.id}`}
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400"
            >
              <span className="truncate">{b.nom}</span>
              <ChevronRight aria-hidden="true" className="h-4 w-4 flex-none text-ink-muted" />
            </Link>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-3 py-3">
        <h2 className="sr-only">Tableau de bord du réseau</h2>
        <TotauxReseau />
        <input
          type="search"
          aria-label="Chercher une boutique"
          placeholder="Chercher une boutique"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-muted"
        />
        {liste}
      </div>
    </div>
  )
}

export default PatronTableauDeBord

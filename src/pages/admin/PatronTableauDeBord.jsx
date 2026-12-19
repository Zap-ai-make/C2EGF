import { useEffect, useMemo, useState } from 'react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import TotauxReseau from '../../components/patron/TotauxReseau.jsx'
import BoutiquesReseau from '../../components/patron/BoutiquesReseau.jsx'
import { libelleDePeriode, usePeriodeReseau } from '../../hooks/usePeriodeReseau.js'
import { derniersMois } from '../../utils/derniersMois.js'

/**
 * L'onglet Tableau de bord du gérant : les totaux du réseau, puis ses
 * boutiques, chacune avec sa moyenne des paiements de retrait et ses passages à
 * la banque (`BoutiquesReseau`, spec 2026-12-19-tableau-reseau), chacune ouvrant
 * sa journée (`PatronJourneeBoutique`).
 *
 * La liste vient de l'écoute partagée des boutiques actives
 * (`lireBoutiquesActives`), déjà ouverte par l'onglet Boutiques. La période est
 * une pour tout l'écran : la page la tient, les deux cartes la suivent.
 *
 * La coquille ne défile pas (`AdminLayout.jsx`) : la page porte son propre
 * conteneur défilant.
 */
function PatronTableauDeBord() {
  const [boutiques, setBoutiques] = useState(null)
  const [erreur, setErreur] = useState(false)
  const [essai, setEssai] = useState(0)
  const [filtre, setFiltre] = useState('')
  const [periode, setPeriode] = usePeriodeReseau()
  const mois = useMemo(() => derniersMois(), [])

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
  } else {
    liste = <BoutiquesReseau boutiques={boutiques} filtre={filtre} periode={periode} libellePeriode={libelleDePeriode(periode, mois)} />
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-3 py-3">
        <h2 className="sr-only">Tableau de bord du réseau</h2>
        <TotauxReseau periode={periode} onPeriode={setPeriode} />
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

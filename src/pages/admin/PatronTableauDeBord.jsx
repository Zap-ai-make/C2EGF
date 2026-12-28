import { useEffect, useMemo, useState } from 'react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import { useReseauEnDirect } from '../../hooks/useReseauEnDirect.js'
import TotauxReseau from '../../components/patron/TotauxReseau.jsx'
import BoutiquesReseau from '../../components/patron/BoutiquesReseau.jsx'

/**
 * L'onglet Tableau de bord du gérant : les totaux du jour pour tout le réseau,
 * puis la liste de ses boutiques, chacune ouvrant sa journée
 * (`PatronJourneeBoutique`), où vivent désormais sa moyenne des paiements de
 * retrait et ses passages à la banque (spec 2026-12-21-credit-et-tableau-patron).
 *
 * La liste vient du réseau en direct (`reseauEnDirect.js`), que toute la session
 * partage ; à défaut, de l'écoute des boutiques actives.
 *
 * La coquille ne défile pas (`AdminLayout.jsx`) : la page porte son propre
 * conteneur défilant.
 */
function PatronTableauDeBord() {
  const { caisses } = useReseauEnDirect()
  const [lues, setLues] = useState(null)
  const [erreur, setErreur] = useState(false)
  const [essai, setEssai] = useState(0)
  const [filtre, setFiltre] = useState('')

  // Les noms viennent du réseau déjà lu ; la liste seule n'est demandée que tant
  // qu'il manque (première ouverture, ou soldes refusés).
  const connues = useMemo(
    () => caisses?.caisses.map((c) => ({ id: c.storeId, nom: c.name ?? c.storeId })) ?? null,
    [caisses],
  )
  const aLire = connues === null
  const boutiques = connues ?? lues

  useEffect(() => {
    if (!aLire) return undefined
    let vivant = true
    setErreur(false)
    lireBoutiquesActives()
      .then((docs) => {
        if (vivant) setLues(docs.map((d) => ({ id: d.id, nom: d.data()?.name ?? d.id })))
      })
      .catch(() => { if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [aLire, essai])

  let liste
  if (erreur && !boutiques) {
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
    liste = <BoutiquesReseau boutiques={boutiques} filtre={filtre} />
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-3 py-3 ordi:max-w-none ordi:gap-[13px] ordi:px-(--marge-page) ordi:pt-[21px] ordi:pb-[34px]">
        <h2 className="sr-only">Tableau de bord du réseau</h2>
        <TotauxReseau />
        <input
          type="search"
          aria-label="Chercher une boutique"
          placeholder="Chercher une boutique"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-base text-ink placeholder:text-ink-muted ordi:min-h-13 ordi:rounded-xl ordi:px-[21px]"
        />
        {liste}
      </div>
    </div>
  )
}

export default PatronTableauDeBord

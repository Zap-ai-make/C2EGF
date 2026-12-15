import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import { lireJourneeBoutique } from '../../services/journeeBoutiqueService.js'
import { useMaintenant } from '../../hooks/useMaintenant.js'
import { businessDateKey } from '../../utils/businessDate.js'
import { calculerJournee } from '../../utils/journeeBoutique.js'
import TableauJournee from '../../components/tableauDeBord/TableauJournee.jsx'

/**
 * Une boutique ouverte depuis l'onglet Tableau de bord du gérant : exactement
 * l'écran de sa caissière, pour aujourd'hui, sur une lecture unique de sa
 * journée (≈ 60 à 80 documents, `lireJourneeBoutique`).
 *
 * Une boutique absente des boutiques actives n'est pas lue : « Boutique
 * introuvable ». Une lecture en échec se dit et se relance, jamais une
 * journée à zéro.
 */
function PatronJourneeBoutique() {
  const { storeId } = useParams()
  const maintenant = useMaintenant()
  const jour = businessDateKey(maintenant)
  // undefined = en vol, null = introuvable
  const [boutique, setBoutique] = useState(undefined)
  const [lignes, setLignes] = useState(null)
  const [erreur, setErreur] = useState(false)
  // Deux relances distinctes : Réessayer ne relit que ce qui a échoué.
  const [essaiBoutique, setEssaiBoutique] = useState(0)
  const [essai, setEssai] = useState(0)

  useEffect(() => {
    let vivant = true
    setErreur(false)
    lireBoutiquesActives()
      .then((docs) => {
        if (!vivant) return
        const doc = docs.find((d) => d.id === storeId)
        setBoutique(doc ? { id: doc.id, nom: doc.data()?.name ?? doc.id } : null)
      })
      .catch(() => { if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [storeId, essaiBoutique])

  const boutiqueId = boutique?.id
  useEffect(() => {
    if (!boutiqueId) return undefined
    let vivant = true
    setErreur(false)
    setLignes(null)
    lireJourneeBoutique(boutiqueId, jour)
      .then((r) => { if (vivant) setLignes(r) })
      .catch(() => { if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [boutiqueId, jour, essai])

  const reessayer = () => (boutique ? setEssai((n) => n + 1) : setEssaiBoutique((n) => n + 1))

  const journee = useMemo(
    () => (lignes ? calculerJournee({ nonTerminees: lignes.nonTerminees, historique: lignes.historique, jour }) : null),
    [lignes, jour],
  )

  let contenu
  if (boutique === null) {
    contenu = <p className="py-8 text-base font-semibold text-ink">Boutique introuvable</p>
  } else if (erreur) {
    contenu = (
      <div className="flex flex-wrap items-center gap-3 py-8">
        <p className="text-base font-semibold text-ink">Chiffre indisponible</p>
        <button
          type="button"
          onClick={reessayer}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500"
        >
          Réessayer
        </button>
      </div>
    )
  } else if (!journee) {
    contenu = <p role="status" className="py-8 text-sm text-ink-muted">Lecture en cours…</p>
  } else {
    contenu = <TableauJournee journee={journee} maintenant={maintenant} titre={boutique.nom} />
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-3 py-3 sm:px-6">
        <Link
          to="/admin/tableau-de-bord"
          className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-400 focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          Toutes les boutiques
        </Link>
        {contenu}
      </div>
    </div>
  )
}

export default PatronJourneeBoutique

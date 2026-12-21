import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, RefreshCw } from 'lucide-react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import { lireJourneeBoutique } from '../../services/journeeBoutiqueService.js'
import { useMaintenant } from '../../hooks/useMaintenant.js'
import { businessDateKey } from '../../utils/businessDate.js'
import { calculerJournee } from '../../utils/journeeBoutique.js'
import TableauJournee from '../../components/tableauDeBord/TableauJournee.jsx'
import PaiementBanqueBoutique from '../../components/patron/PaiementBanqueBoutique.jsx'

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
      // L'instant de la lecture : « mis à jour à » le dit, pas l'heure qu'il est.
      .then((r) => { if (vivant) setLignes({ ...r, luA: new Date() }) })
      .catch(() => { if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [boutiqueId, jour, essai])

  const reessayer = () => (boutique ? setEssai((n) => n + 1) : setEssaiBoutique((n) => n + 1))

  const journee = useMemo(
    () => (lignes ? calculerJournee({ nonTerminees: lignes.nonTerminees, historique: lignes.historique, jour }) : null),
    [lignes, jour],
  )
  const depuisCache = lignes && lignes.depuisServeur === false
  const cacheVide = depuisCache && lignes.nonTerminees.length + lignes.historique.length === 0

  const boutonReessayer = (
    <button
      type="button"
      onClick={reessayer}
      className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500"
    >
      Réessayer
    </button>
  )

  let contenu
  if (boutique === null) {
    contenu = <p className="py-8 text-base font-semibold text-ink">Boutique introuvable</p>
  } else if (erreur) {
    contenu = (
      <div className="flex flex-wrap items-center gap-3 py-8">
        <p className="text-base font-semibold text-ink">Chiffre indisponible</p>
        {boutonReessayer}
      </div>
    )
  } else if (!journee) {
    contenu = <p role="status" className="py-8 text-sm text-ink-muted">Lecture en cours…</p>
  } else if (cacheVide) {
    // Rien gardé sur l'appareil, et pas de réseau : ce n'est pas une journée
    // sans opération, c'est une journée qu'on n'a pas pu lire.
    contenu = (
      <div className="flex flex-wrap items-center gap-3 py-8">
        <p className="text-base font-semibold text-ink">Hors connexion : la journée de cette boutique n’a pas pu être lue.</p>
        {boutonReessayer}
      </div>
    )
  } else {
    contenu = (
      <TableauJournee
        journee={journee}
        maintenant={maintenant}
        misAJour={lignes.luA}
        titre={boutique.nom}
        avertissement={depuisCache ? 'Hors connexion : chiffres gardés sur cet appareil.' : undefined}
        // Pas de « 5 meilleurs » pour le patron (décision du 2026-12-21), ni de
        // rangée de période grisée ; sa carte paiement et banque, relue par
        // « Actualiser » (spec 2026-12-21-credit-et-tableau-patron §3).
        classements={false}
        filtresPeriode={false}
        apresJournee={<PaiementBanqueBoutique storeId={boutique.id} jour={jour} essai={essai} />}
      />
    )
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-3 py-3 sm:px-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/admin/tableau-de-bord"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-400 focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            Toutes les boutiques
          </Link>
          {/* Une lecture unique ne se met pas à jour seule (spec §9). */}
          {journee && (
            <button
              type="button"
              onClick={() => setEssai((n) => n + 1)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-brand-500 focus-visible:outline-2 focus-visible:outline-brand-400"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
              Actualiser
            </button>
          )}
        </div>
        {contenu}
      </div>
    </div>
  )
}

export default PatronJourneeBoutique

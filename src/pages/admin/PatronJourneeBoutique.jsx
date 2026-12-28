import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, RefreshCw } from 'lucide-react'
import { lireBoutiquesActives } from '../../services/boutiquesActives.js'
import { useJourneeBoutique } from '../../hooks/useJourneeBoutique.js'
import { useMaintenant } from '../../hooks/useMaintenant.js'
import { useReseauEnDirect } from '../../hooks/useReseauEnDirect.js'
import { businessDateKey } from '../../utils/businessDate.js'
import Fraicheur from '../../components/patron/Fraicheur.jsx'
import TableauJournee from '../../components/tableauDeBord/TableauJournee.jsx'
import PaiementBanqueBoutique from '../../components/patron/PaiementBanqueBoutique.jsx'

/**
 * Une boutique ouverte depuis l'onglet Tableau de bord du gérant : exactement
 * l'écran de sa caissière, pour aujourd'hui, en direct tant que la page est
 * ouverte (≈ 60 à 80 lectures, `useJourneeBoutique`) ; rouverte, elle montre
 * d'abord la dernière journée connue, avec son heure.
 *
 * Une boutique absente des boutiques actives n'est pas lue : « Boutique
 * introuvable ». Une lecture en échec se dit et se relance, jamais une
 * journée à zéro.
 */
function PatronJourneeBoutique() {
  const { storeId } = useParams()
  const maintenant = useMaintenant()
  const jour = businessDateKey(maintenant)
  // Le nom vient du réseau déjà lu ; sinon, de la liste des boutiques actives.
  const { caisses } = useReseauEnDirect()
  const connue = useMemo(() => {
    const c = caisses?.caisses.find((caisse) => caisse.storeId === storeId)
    return c ? { id: c.storeId, nom: c.name ?? c.storeId } : null
  }, [caisses, storeId])
  // undefined = en vol, null = introuvable
  const [cherchee, setCherchee] = useState(undefined)
  const [erreurBoutique, setErreurBoutique] = useState(false)
  // Deux relances distinctes : Réessayer ne relit que ce qui a échoué.
  const [essaiBoutique, setEssaiBoutique] = useState(0)
  const [essai, setEssai] = useState(0)
  const aChercher = connue === null
  const boutique = connue ?? cherchee

  useEffect(() => {
    if (!aChercher) return undefined
    let vivant = true
    setErreurBoutique(false)
    setCherchee(undefined)
    lireBoutiquesActives()
      .then((docs) => {
        if (!vivant) return
        const doc = docs.find((d) => d.id === storeId)
        setCherchee(doc ? { id: doc.id, nom: doc.data()?.name ?? doc.id } : null)
      })
      .catch(() => { if (vivant) setErreurBoutique(true) })
    return () => { vivant = false }
  }, [aChercher, storeId, essaiBoutique])

  const vue = useJourneeBoutique(boutique?.id ?? null, jour, essai)
  const journee = vue?.journee ?? null
  const erreur = (!boutique && erreurBoutique) || (vue?.erreur && !journee)

  const reessayer = () => (boutique ? setEssai((n) => n + 1) : setEssaiBoutique((n) => n + 1))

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
  } else if (vue.cacheVide) {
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
        // En direct, les chiffres sont ceux de maintenant ; sinon, de leur lecture.
        misAJour={vue.enDirect ? maintenant : new Date(vue.luA)}
        titre={boutique.nom}
        avertissement={vue.depuisCache ? 'Hors connexion : chiffres gardés sur cet appareil.' : undefined}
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
      <div className="mx-auto max-w-6xl px-3 py-3 sm:px-6 ordi:max-w-none ordi:px-(--marge-page) ordi:pb-[34px]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 ordi:mb-1">
          <Link
            to="/admin/tableau-de-bord"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-400 ordi:text-base ordi:hover:underline ordi:hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            Toutes les boutiques
          </Link>
          {/* La journée se met à jour seule ; ce bouton relit aussi la carte
              paiement et banque, qui ne suit pas chaque opération. */}
          {journee && (
            <button
              type="button"
              onClick={() => setEssai((n) => n + 1)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-brand-500 focus-visible:outline-2 focus-visible:outline-brand-400 ordi:min-h-12 ordi:px-[21px] ordi:text-base ordi:text-ink ordi:hover:bg-surface-2"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
              Actualiser
            </button>
          )}
        </div>
        {journee && !vue.depuisCache && (
          <div className="mb-2">
            <Fraicheur
              enDirect={vue.enDirect}
              misAJour={vue.luA}
              sansServeur={vue.sansServeur}
              echec={vue.erreur}
              onReessayer={reessayer}
            />
          </div>
        )}
        {contenu}
      </div>
    </div>
  )
}

export default PatronJourneeBoutique

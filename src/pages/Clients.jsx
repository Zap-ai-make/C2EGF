import { useEffect, useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useClients } from '../hooks/useClients'
import ClientsTable from '../components/ClientsTable'
import ClientForm from '../components/ClientForm'
import ModifierFiche from '../components/clients/ModifierFiche'
import Dialog from '../components/ui/Dialog'
import { cleNumeroIdentite, clesNumerosPersonnels } from '../utils/agentFields.js'
import { numerosPersonnelsDe } from '../utils/simsFiche.js'
import { aLaFicheDe, nomDeFiche } from '../components/clients/DeplacerSim.jsx'

// Le temps de lire ce qui vient d'être enregistré.
const ANNONCE_MS = 6000

function Clients() {
  const { clients, lignes, addClient, commandeSim } = useClients()
  // La fiche en modification, par son identifiant, et la SIM à montrer
  // d'abord (`simId` ou `null` ; `'nouvelle'` reste compris par ModifierFiche,
  // mais Détails ouvre désormais la fenêtre « Ajouter une SIM »). Relue dans `clients` à chaque
  // rendu : une fiche supprimée entre-temps ramène à la liste.
  const [edition, setEdition] = useState(null)
  const [isAddingClient, setIsAddingClient] = useState(false)

  // Supprimer, c'est retirer UNE SIM (décision du 2026-12-04) : la fiche part
  // avec sa dernière SIM. Seule la boutique qui a enregistré la SIM le peut ;
  // le geste passe par `commandeSim`, qui le vérifie et le journalise.
  const handleRetirer = (ligne) => commandeSim({ action: 'retirer', clientId: ligne.id, simId: ligne.simId })

  /**
   * Modifier ouvre la fiche entière (décision du 2026-12-04). Depuis une ligne,
   * sur SA SIM ; depuis Détails, sur ce que Détails demande.
   */
  const handleEdit = (ligneOuFiche, focus) => {
    setEdition({ id: ligneOuFiche.id, focus: focus !== undefined ? focus : (ligneOuFiche.simId ?? null) })
  }

  // « sim » : la fenêtre ajoute une SIM à la fiche d'une personne déjà connue (plan 9).
  const [modeAjout, setModeAjout] = useState('client')

  /**
   * Ce qui vient d'être enregistré, dit sur la page (relecture du plan 9, M-2) :
   * la fenêtre se ferme avec son propre message, et la ligne de la SIM ajoutée
   * n'arrive pas forcément en tête de liste.
   */
  const [annonce, setAnnonce] = useState(null)
  useEffect(() => {
    if (!annonce) return undefined
    const minuteur = setTimeout(() => setAnnonce(null), ANNONCE_MS)
    return () => clearTimeout(minuteur)
  }, [annonce])

  // `envoi` : la fiche, et la SIM prise à une autre fiche (`simDe`,
  // « Déplacer la SIM dans cette fiche », spec 2026-12-06), ou la fiche de la
  // personne déjà connue (`dansLaFiche`, plan 9).
  const handleAddSubmit = async (...envoi) => {
    const cree = await addClient(...envoi)
    setIsAddingClient(false)
    if (cree?.id) {
      setAnnonce(envoi[1]?.dansLaFiche ? `SIM ajoutée ${aLaFicheDe(cree)}` : `Client enregistré : ${nomDeFiche(cree)}`)
    }
  }

  // ⚠ LA LISTE RESTE MONTÉE PENDANT L'ÉDITION, CACHÉE (audit du 14 décembre,
  //   UI-09, M-2) : la remonter au retour perdait la recherche et la page. Le
  //   focus entre dans le formulaire, puis revient au « Détails » de la fiche.
  const editionRef = useRef(null)
  const listeRef = useRef(null)
  const [retourVers, setRetourVers] = useState(null)
  const handleCancelEdit = () => {
    setRetourVers(edition?.id ?? null)
    setEdition(null)
  }
  useEffect(() => {
    if (!retourVers) return
    listeRef.current?.querySelector(`[data-details-fiche="${CSS.escape(retourVers)}"]`)?.focus()
    setRetourVers(null)
  }, [retourVers])

  /**
   * Passer directement de « ce code est deja pris » a la fiche qui le porte.
   *
   * La boite d'ajout se ferme et l'ecran de modification s'ouvre sur la fiche
   * existante — y compris quand elle appartient a une autre boutique, puisque la
   * fiche client est commune. Sans ce chemin, l'avertissement nommait une fiche
   * que l'operatrice devait ensuite retrouver a la main dans quinze mille.
   */
  const handleOuvrirFiche = (client) => {
    setIsAddingClient(false)
    setEdition({ id: client.id, focus: null })
  }

  const handleImportClients = async (importedClients) => {
    // ⚠ UN NUMÉRO PERSONNEL NE SE RÉPÈTE PAS, DANS LE FICHIER NON PLUS (relecture
    //   du plan 8, M-4). Les lignes partent ensemble et lisent la même liste :
    //   `addClient` ne verrait pas le second. Le contrôle se fait ici, dans
    //   l'ordre du fichier, avant le premier envoi.
    //   Le numéro d'identité non plus (plan 9).
    const vus = new Set()
    const identitesVues = new Set()
    // Ajouter chaque client importé sans l'ID généré automatiquement
    const results = await Promise.allSettled(importedClients.map(async (clientData) => {
      const { id: _id, ...clientWithoutId } = clientData
      const numeros = numerosPersonnelsDe(clientWithoutId)
      const double = numeros.find((numero) => clesNumerosPersonnels(numero).some((cle) => vus.has(cle)))
      if (double) throw new Error(`Numéro personnel en double dans le fichier : ${double}.`)
      const identite = cleNumeroIdentite(clientWithoutId.numeroIdentite)
      if (identite && identitesVues.has(identite)) {
        throw new Error(`Numéro d’identité en double dans le fichier : ${String(clientWithoutId.numeroIdentite).trim()}.`)
      }
      numeros.flatMap(clesNumerosPersonnels).forEach((cle) => vus.add(cle))
      if (identite) identitesVues.add(identite)
      return addClient(clientWithoutId)
    }))

    // La raison du premier refus : « 3 client(s) non importé(s) » seul ne dit
    // pas quoi corriger dans le fichier.
    const refus = results.filter(result => result.status === 'rejected')
    if (refus.length > 0) {
      throw new Error(`${refus.length} client(s) non importé(s) : ${refus[0].reason?.message || 'erreur inconnue'}`)
    }
  }

  const ficheEditee = edition ? clients.find((c) => c.id === edition.id) ?? null : null
  // Venue d'une SIM, `ModifierFiche` a déjà centré la page sur elle : le focus
  // ne la ramène pas en haut (relecture du lot E4).
  useEffect(() => {
    if (ficheEditee) editionRef.current?.focus({ preventScroll: edition.focus != null })
  }, [ficheEditee?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {ficheEditee && (
        <section ref={editionRef} tabIndex={-1} aria-label="Modifier la fiche" className="focus:outline-none">
          <div className="mb-4">
            <button
              onClick={handleCancelEdit}
              className="inline-flex items-center gap-1.5 rounded border border-line bg-surface px-3 py-1 text-sm font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Retour à la liste
            </button>
          </div>
          <ModifierFiche key={ficheEditee.id} fiche={ficheEditee} focus={edition.focus} onFermer={handleCancelEdit} />
        </section>
      )}

      <div ref={listeRef} hidden={Boolean(ficheEditee)}>
        {/* Toujours montée : une zone d'annonce qui naît avec son texte n'est pas
            toujours lue (audit du 14 décembre, UI-09, I-2). */}
        <p role="status" className={annonce ? 'mb-3 rounded border border-success bg-success-soft px-3 py-2 text-sm font-medium text-success' : 'sr-only'}>
          {annonce}
        </p>
        <ClientsTable
          clients={lignes}
          fiches={clients}
          onEdit={handleEdit}
          onRetirer={handleRetirer}
          onImportClients={handleImportClients}
          onAddClient={() => setIsAddingClient(true)}
          emptyAction={
            <button
              type="button"
              onClick={() => setIsAddingClient(true)}
              className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              Enregistrer un client
            </button>
          }
        />

        <Dialog
          open={isAddingClient}
          onClose={() => setIsAddingClient(false)}
          title={modeAjout === 'sim' ? 'Ajouter une SIM à sa fiche' : 'Ajouter un client'}
          description={modeAjout === 'sim' ? 'La SIM ira sur la fiche de cette personne.' : "Les champs marqués d'une étoile sont obligatoires"}
          largeur="max-w-6xl"
          spacious
          testId="ajout-client-dialog"
        >
          <ClientForm onSubmit={handleAddSubmit} embedded onOuvrirFiche={handleOuvrirFiche} onModeChange={setModeAjout} />
        </Dialog>
      </div>
    </>
  )
}

export default Clients

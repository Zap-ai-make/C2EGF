import { useContext, useMemo, useState } from 'react'
import { useClientsFilter } from '../hooks/useClientsFilter'
import { useExcelOperations } from '../hooks/useExcelOperations'
import { usePagination } from '../hooks/usePagination'
import { useToast } from '../hooks/useToast'
import { useTheme } from '../context/ThemeContext.jsx'
import { AuthContext } from '../context/AuthContext'
import { MONTH_OPTIONS, TABLE_HEADERS } from '../constants'
import TableRow from './TableRow'
import { creerVerificationDe } from '../utils/verificationsFiches.js'
import { jourUTC } from '../utils/verificationCompte.js'
import Pagination from './Pagination'
import Toast from './Toast'
import PageHeader from './ui/PageHeader'
import EmptyState from './ui/EmptyState'
import HistoriqueClientPanel from './clients/HistoriqueClientPanel'
import RetirerSimDialog from './clients/RetirerSimDialog'
import { boutiqueQuiRetire, simsDe } from '../utils/simsFiche.js'
import DetailsFichePanel from './clients/DetailsFichePanel'
import AjouterSimDialog from './clients/AjouterSimDialog'
import { Download, Plus, Users, SearchX } from 'lucide-react'

/**
 * La liste des clients de la caisse : UNE LIGNE PAR SIM (spec 2026-12-04).
 *
 * `clients` est la liste des lignes (`lignesSim`) : filtrer, paginer et exporter
 * travaillent sur elles, et chercher un code ne montre que la ligne de sa SIM.
 * `fiches` sert à ouvrir Détails sur la personne entière.
 */
function ClientsTable({ clients, fiches = [], onEdit, onRetirer, onImportClients, onAddClient, emptyAction }) {
  const { toasts, showToast, removeToast } = useToast()
  const { activeStore } = useContext(AuthContext)
  const { searchTerm, setSearchTerm, selectedMonth, setSelectedMonth, filteredClients } = useClientsFilter(clients)
  // Le badge « Vérifié » de chaque fiche (spec 2026-12-23), sur les fiches en mémoire.
  const verificationDe = useMemo(() => creerVerificationDe(fiches, jourUTC(Date.now())), [fiches])
  const { paginatedData, ...paginationProps } = usePagination(filteredClients)

  // Le client dont on regarde l'historique. `null` ferme le panneau — et le hook
  // remet alors tout à zéro, donc rien du client précédent ne survit.
  const [clientHistorique, setClientHistorique] = useState(null)
  // La fiche dont on regarde les Détails, par son identifiant : relue dans
  // `fiches` à chaque rendu, elle suit les gestes faits pendant qu'elle est ouverte.
  const [ficheDetailsId, setFicheDetailsId] = useState(null)
  const [annonceDetails, setAnnonceDetails] = useState('')
  const ficheDetails = useMemo(
    () => (ficheDetailsId ? fiches.find((f) => f.id === ficheDetailsId) ?? null : null),
    [fiches, ficheDetailsId],
  )
  // La fiche qui reçoit une SIM (fenêtre « Ajouter une SIM ») : Détails se ferme
  // le temps de la saisie, et se rouvre ensuite sur la nouvelle carte.
  const [ficheAjoutId, setFicheAjoutId] = useState(null)
  const ficheAjout = useMemo(
    () => (ficheAjoutId ? fiches.find((f) => f.id === ficheAjoutId) ?? null : null),
    [fiches, ficheAjoutId],
  )
  // Les Détails rouverts ne redisent pas un retrait d'avant (relecture du lot E4).
  const fermerAjout = () => {
    setAnnonceDetails('')
    setFicheDetailsId(ficheAjoutId)
    setFicheAjoutId(null)
  }
  // La SIM à supprimer, le temps de la confirmation.
  const [ligneARetirer, setLigneARetirer] = useState(null)

  // Construire la map des boutiques pour la résolution du nom dans l'export.
  // L'utilisateur ne voit que les clients de sa propre boutique (activeStore).
  const storesById = useMemo(() => {
    if (!activeStore?.id) return {}
    return { [activeStore.id]: activeStore }
  }, [activeStore])

  const { isImporting, fileInputRef, handleExport, handleImportClick, handleFileImport } = useExcelOperations(
    onImportClients,
    showToast,
    storesById
  )
  const { themeClasses } = useTheme()

  return (
    <div className="bg-white rounded-lg shadow-md p-6">
      <PageHeader title="Liste des clients" />

      {/* Input caché pour l'import */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileImport}
        accept=".xlsx,.xlsm,.xls"
        style={{ display: 'none' }}
      />

      {/* Boutons d'action en haut */}
      <div className="mb-6 flex flex-wrap justify-between gap-3">
        <button 
          type="button"
          onClick={handleImportClick}
          disabled={isImporting}
          className="rounded border border-line bg-surface px-6 py-2 font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          {isImporting ? 'Import en cours...' : 'Importer (XLSM)'}
        </button>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => handleExport(filteredClients)}
            className="inline-flex items-center justify-center gap-2 rounded border border-line bg-surface px-6 py-2 font-medium text-ink transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Download className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
            Exporter (XLSM) {filteredClients.length > 0 && `· ${filteredClients.length}`}
          </button>
          <button
            type="button"
            onClick={onAddClient}
            className="inline-flex items-center justify-center gap-2 rounded bg-brand-500 px-6 py-2 font-medium text-white transition-colors hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Plus className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
            Ajouter un client
          </button>
        </div>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap gap-4 mb-6">
        <input
          type="text"
          aria-label="Rechercher un client"
          placeholder="Rechercher nom, prénom, numéro/code agent, numéro personnel..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="min-w-64 flex-1 rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        />
        <select
          aria-label="Mois d’ajout"
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          {MONTH_OPTIONS.map(month => (
            <option key={month} value={month}>{month}</option>
          ))}
        </select>
      </div>

      {/* Le tableau, ou l'état vide — jamais un tableau vide surmonté d'une
          pagination qui compte zéro page. Deux vides distincts : « rien » et
          « rien qui corresponde » n'appellent pas la même issue. */}
      {filteredClients.length === 0 ? (
        clients.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucun client enregistré"
            message="Enregistrez un premier client pour commencer à saisir ses opérations."
            action={emptyAction}
          />
        ) : (
          <EmptyState
            icon={SearchX}
            title="Aucun client trouvé."
            message="Aucun client ne correspond à cette recherche ou à ce mois."
            action={
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setSelectedMonth(MONTH_OPTIONS[0]) }}
                className="rounded border border-line bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Effacer les filtres
              </button>
            }
          />
        )
      ) : (
        <>
      <div className={`overflow-x-auto rounded-lg border ${themeClasses.tableBorder}`}>
        <table className="w-full border-collapse min-w-max">
          <thead>
            <tr className={`${themeClasses.tableHeader} border-b`}>
              {TABLE_HEADERS.map(header => (
                <th key={header.key} className={`whitespace-nowrap px-4 py-3 text-left text-base font-medium ${themeClasses.text} ${header.width}`}>
                  {header.label}
                </th>
              ))}
              <th className={`min-w-48 whitespace-nowrap px-4 py-3 text-center text-base font-medium ${themeClasses.text}`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.map((client, index) => (
              <TableRow
                key={client.cle ?? client.id}
                client={client}
                index={index}
                // Pas de Modifier dans le tableau : il est dans Détails (spec 2026-12-06).
                onHistorique={setClientHistorique}
                onDetails={(ligne) => { setAnnonceDetails(''); setFicheDetailsId(ligne.id) }}
                onRetirer={onRetirer ? setLigneARetirer : undefined}
                peutRetirer={Boolean(activeStore?.id) && boutiqueQuiRetire(client) === activeStore.id}
                verification={verificationDe(client.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <Pagination {...paginationProps} />
        </>
      )}

      {/* Toasts */}
      <div className="fixed top-0 right-0 z-50 space-y-2 p-4">
        {toasts.map(toast => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>

      <HistoriqueClientPanel client={clientHistorique} onClose={() => setClientHistorique(null)} />

      <DetailsFichePanel
        fiche={ficheDetails}
        verification={ficheDetails ? verificationDe(ficheDetails.id) : null}
        onClose={() => setFicheDetailsId(null)}
        annonce={annonceDetails}
        onModifier={onEdit ? (focus) => { setFicheDetailsId(null); onEdit(ficheDetails, focus) } : undefined}
        onAjouterSim={onEdit ? () => { setFicheAjoutId(ficheDetails.id); setFicheDetailsId(null) } : undefined}
        onRetirer={onRetirer
          ? (sim) => setLigneARetirer(clients.find((l) => l.id === ficheDetails.id && l.simId === sim.id) ?? null)
          : undefined}
        peutRetirer={(sim) => Boolean(activeStore?.id) && boutiqueQuiRetire({
          nbSims: simsDe(ficheDetails).length,
          registeredStoreId: sim.registeredStoreId,
          ficheStoreId: ficheDetails.registeredStoreId,
        }) === activeStore.id}
      />

      {ficheAjout && <AjouterSimDialog fiche={ficheAjout} onFermer={fermerAjout} />}

      <RetirerSimDialog
        ligne={ligneARetirer}
        onConfirmer={async (ligne) => {
          await onRetirer(ligne)
          showToast(`SIM ${ligne.codeAgent || ligne.numeroAgent} supprimée`, 'success')
          setAnnonceDetails(`SIM ${ligne.codeAgent || ligne.numeroAgent} supprimée.`)
        }}
        onClose={() => setLigneARetirer(null)}
      />
    </div>
  )
}

export default ClientsTable

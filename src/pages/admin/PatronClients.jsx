import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { abonnerAnnuaire, lireAnnuaire } from '../../services/annuairePatron.js'
import { useAuDepart } from '../../hooks/useAuDepart.js'
import { TABLE_HEADERS } from '../../constants'
import { chercherClients } from '../../utils/rechercheClients.js'
import TableRow from '../../components/TableRow.jsx'
import ErrorState from '../../components/ui/ErrorState.jsx'
import RetirerSimDialog from '../../components/clients/RetirerSimDialog.jsx'
import DetailsFichePanel from '../../components/clients/DetailsFichePanel.jsx'
import { lignesSim, nouvelIdSim } from '../../utils/simsFiche.js'
import { creerVerificationDe } from '../../utils/verificationsFiches.js'
import { jourUTC } from '../../utils/verificationCompte.js'
import { executerCommandeSim } from '../../services/simService.js'

// Ni l'un ni l'autre n'est arbitraire : au-delà, `chercherClients` replie des
// accents et découpe chaque fiche (NFD + regex + split) sur une base qui peut
// dépasser 15 000 lignes — l'afficher en entier bloquerait le rendu, pas
// seulement la recherche. 150 ms : assez court pour rester invisible à la
// frappe, assez long pour ne pas relancer le calcul à chaque caractère.
const AFFICHAGE_MAX = 50
const DEBOUNCE_MS = 150

// Ce que l'ordinateur ne montre pas dans le tableau, pour qu'il tienne sans
// glisser sur le côté : c'est dans Détails. La même règle dans `TableRow`.
const HORS_ORDINATEUR = {
  agentCommercial: 'ordi:hidden',
  dateAjout: 'ordi:hidden',
  localite: 'ordi:max-[1330px]:hidden',
}
const TITRE_ORDINATEUR = 'ordi:border-line ordi:bg-surface ordi:px-[13px] ordi:py-3 ordi:text-sm ordi:font-normal ordi:normal-case ordi:tracking-normal ordi:text-ink-muted ordi:max-[1330px]:px-1.5 ordi:max-[1330px]:whitespace-normal'

/**
 * Le tableau des clients du réseau — l'écran d'accueil du patron.
 *
 * ⚠ CE N'EST PAS `ClientsTable`, ET C'EST VOULU. Celui-ci prend `onEdit`,
 *   `onImportClients` et `onAddClient`, lit `activeStore` dans `AuthContext`
 *   pour construire sa carte de boutiques, et monte `useExcelOperations`. Le
 *   patron n'a pas d'`activeStore`, et son espace est en lecture : importer un
 *   fichier Excel est une écriture. Ce qui est partagé, c'est la LIGNE
 *   (`TableRow`) et les COLONNES (`TABLE_HEADERS`) — pas l'enveloppe.
 *
 * ⚠ `onEdit` N'EST PAS PASSÉ : le patron ne modifie pas les fiches. Il a
 *   Détails et Supprimer — retirer une SIM est le seul geste que la spec du
 *   2026-12-04 lui donne sur toutes les SIM —, d'où l'en-tête « Actions ».
 *
 * ⚠ UNE LIGNE PAR SIM, COMME À LA CAISSE (`lignesSim`). Le geste part en
 *   direct à `commandeSim` : le patron n'a pas de file d'envoi.
 *
 * ⚠ LA RECHERCHE PORTE SUR LA BASE ENTIÈRE, L'AFFICHAGE NON. `chercherClients`
 *   voit les 15 000+ fiches en mémoire — c'était l'argument de la tâche 3 et il
 *   survit. Mais rendre des milliers de lignes de DOM n'apporte rien : le
 *   patron cherche un nom ou un code, il ne parcourt pas. Affichage plafonné à
 *   `AFFICHAGE_MAX`, le reste annoncé plutôt que tu silencieusement coupé.
 */
function PatronClients() {
  const navigate = useNavigate()
  // L'annuaire vit hors de l'écran : revenir ici le retrouve, sans attente.
  const { clients, pret, erreur } = useSyncExternalStore(abonnerAnnuaire, lireAnnuaire)
  const [terme, setTerme] = useState('')
  const [termeDebounce, setTermeDebounce] = useState('')
  const [ligneARetirer, setLigneARetirer] = useState(null)
  const [ficheDetailsId, setFicheDetailsId] = useState(null)
  const [annonceDetails, setAnnonceDetails] = useState('')
  useAuDepart(() => {
    setFicheDetailsId(null)
    setLigneARetirer(null)
  })
  const lignes = useMemo(() => lignesSim(clients), [clients])
  // Le badge « Vérifié » de chaque fiche (spec 2026-12-23), sur les fiches en mémoire.
  const verificationDe = useMemo(() => creerVerificationDe(clients, jourUTC(Date.now())), [clients])
  const ficheDetails = ficheDetailsId ? clients.find((c) => c.id === ficheDetailsId) ?? null : null

  useEffect(() => {
    const minuteur = setTimeout(() => setTermeDebounce(terme), DEBOUNCE_MS)
    return () => clearTimeout(minuteur)
  }, [terme])

  // ⚠ DEUX PLAFONDS, PAS UN SEUL RÉEMPLOI DE `filtrerClients`. Ce dernier ne
  //   rend qu'un tableau brut (contrat partagé avec `useClientsFilter.js` et
  //   verrouillé par TC-252) : il n'a ni plafond ni compte du reste. Le
  //   plafond avec recherche appelle directement `chercherClients(...,
  //   { maximum })`, qui rend déjà `reste` — le même appel que
  //   `ClientSearch.jsx`. Le plafond SANS recherche (afficher la base entière,
  //   mais pas plus de `AFFICHAGE_MAX` lignes) n'a pas d'équivalent partagé :
  //   aucun autre écran ne plafonne une liste non filtrée.
  const { affichees, total, reste } = useMemo(() => {
    if (termeDebounce.trim()) {
      const { resultats, total: totalTrouve, reste: resteTrouve } =
        chercherClients(lignes, termeDebounce, { maximum: AFFICHAGE_MAX })
      return { affichees: resultats, total: totalTrouve, reste: resteTrouve }
    }
    const tranche = lignes.slice(0, AFFICHAGE_MAX)
    return { affichees: tranche, total: lignes.length, reste: Math.max(0, lignes.length - tranche.length) }
  }, [lignes, termeDebounce])

  const compteur = termeDebounce.trim()
    ? (reste > 0
        ? `${affichees.length} affichées sur ${total} correspondances`
        : `${total} ${total === 1 ? 'résultat' : 'résultats'}`)
    : (reste > 0
        ? `${affichees.length} affichées sur ${total.toLocaleString('fr-FR')} fiches`
        : `${total.toLocaleString('fr-FR')} fiches · tout le réseau`)

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="patron-clients">
      <div className="flex-none bg-brand-500 px-3 pb-3 ordi:bg-canvas ordi:px-(--marge-page) ordi:pt-[21px] ordi:pb-[13px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted ordi:left-[21px]" aria-hidden="true" />
          <input
            type="search"
            value={terme}
            onChange={(e) => setTerme(e.target.value)}
            aria-label="Chercher un client"
            placeholder="Code agent, numéro, nom…"
            className="min-h-13 w-full rounded-xl bg-surface py-3 pl-11 pr-3 text-base text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:border ordi:border-line ordi:pl-[54px]"
          />
        </div>
      </div>

      {!erreur && (
        <p className="flex-none bg-canvas px-4 py-2 text-xs font-bold uppercase tracking-wider text-ink-muted tabular-nums ordi:px-(--marge-page) ordi:py-0 ordi:pb-2 ordi:font-normal ordi:normal-case ordi:tracking-normal">
          {compteur}
        </p>
      )}

      {erreur ? (
        <div className="px-4 py-3">
          <ErrorState message={erreur} />
        </div>
      ) : !pret ? (
        <p className="px-6 py-12 text-center text-ink-muted">Chargement…</p>
      ) : affichees.length === 0 ? (
        <p className="px-6 py-12 text-center text-ink-muted">
          {termeDebounce.trim()
            ? 'Rien trouvé. Vérifie le code agent, ou cherche par nom.'
            : 'Aucune fiche enregistrée pour le moment.'}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto bg-surface ordi:bg-canvas ordi:px-(--marge-page) ordi:pb-[34px]">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm ordi:w-full ordi:rounded-2xl ordi:bg-surface">
            <thead>
              <tr>
                {TABLE_HEADERS.map((header) => (
                  <th
                    key={header.key}
                    scope="col"
                    className={`sticky top-0 whitespace-nowrap border-b border-brand-200 bg-brand-100 px-4 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-brand-500 ${
                      // La colonne Nom reste visible quand on fait défiler vers
                      // la droite : sans elle, dix colonnes de chiffres
                      // n'appartiennent plus à personne. `header.key`, pas un
                      // index : `TABLE_HEADERS` est partagé, une réorganisation
                      // ne doit pas figer une colonne au hasard en silence.
                      // z-30 : ce `th` est à la fois sticky en haut ET à
                      // gauche (le coin), il doit rester au-dessus des autres
                      // `th` (z-20, sticky en haut seulement) qui, eux,
                      // doivent rester au-dessus du `td` Nom des lignes
                      // (z-10, sticky à gauche seulement — TableRow.jsx).
                      header.key === 'nom' ? 'left-0 z-30' : 'z-20'
                    } ${header.width} ${TITRE_ORDINATEUR} ordi:min-w-0 ordi:first:rounded-tl-2xl ordi:first:pl-[21px] ${HORS_ORDINATEUR[header.key] ?? ''}`}
                  >
                    {header.label}
                  </th>
                ))}
                <th
                  scope="col"
                  className={`sticky top-0 z-20 whitespace-nowrap border-b border-brand-200 bg-brand-100 px-4 py-2 text-center text-[10px] font-bold uppercase tracking-wider text-brand-500 ${TITRE_ORDINATEUR} ordi:rounded-tr-2xl`}
                >
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {affichees.map((client, index) => (
                <TableRow
                  key={client.cle ?? client.id}
                  client={client}
                  index={index}
                  nomFige
                  onHistorique={(c) => navigate(`/admin/clients/${c.id}/historique`)}
                  onDetails={(c) => { setAnnonceDetails(''); setFicheDetailsId(c.id) }}
                  onRetirer={setLigneARetirer}
                  peutRetirer
                  verification={verificationDe(client.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DetailsFichePanel
        fiche={ficheDetails}
        verification={ficheDetails ? verificationDe(ficheDetails.id) : null}
        onClose={() => setFicheDetailsId(null)}
        onRetirer={(sim) => setLigneARetirer(lignes.find((l) => l.id === ficheDetails.id && l.simId === sim.id) ?? null)}
        peutRetirer={() => true}
        codeLiaison={false}
        annonce={annonceDetails}
      />

      <RetirerSimDialog
        ligne={ligneARetirer}
        onConfirmer={async (ligne) => {
          await executerCommandeSim({ commandeId: nouvelIdSim(), action: 'retirer', clientId: ligne.id, simId: ligne.simId })
          setAnnonceDetails(`SIM ${ligne.codeAgent || ligne.numeroAgent} supprimée.`)
        }}
        onClose={() => setLigneARetirer(null)}
      />
    </div>
  )
}

export default PatronClients

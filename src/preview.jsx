/**
 * Banc d'essai visuel — DÉVELOPPEMENT UNIQUEMENT.
 *
 * Sert à regarder le rendu réel des blocs du tableau de bord avec des données
 * plausibles, ce que ni jsdom ni un Firestore vide ne permettent. Ouvert à
 * l'adresse /preview.html en `npm run dev`, capturé par Playwright.
 *
 * Ce fichier n'est PAS dans le bundle de production : `preview.html` n'est pas
 * déclaré comme entrée de build dans vite.config.js, et rien dans l'application
 * ne l'importe.
 */

import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { Signal, Wallet, HelpCircle } from 'lucide-react'

import { ClientsContext } from './context/ClientsContext.jsx'
import { TransactionsContext } from './context/transactions.jsx'
import { DemandesAgentContext } from './context/demandesAgentContexte.js'
import { AuthContext } from './context/AuthContext.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import BandeauMarque from './components/BandeauMarque.jsx'
import DetailsFichePanel from './components/clients/DetailsFichePanel.jsx'
import { THEMES } from './constants/themes.js'
import { STORE_NAV_ITEMS } from './constants/navigation.js'
import { getAvailableActions, getTransactionStyles } from './utils/helpers.js'
import { ligneDeDemande } from './utils/demandesAgent.js'
import PageHeader from './components/ui/PageHeader.jsx'
import ClientsTable from './components/ClientsTable.jsx'
import HistoriqueTable from './components/historique/HistoriqueTable.jsx'
import { ArchiveDealer } from './components/historique/HistoriqueArchives.jsx'
import Historique from './pages/Historique.jsx'
import TransactionTable from './components/transactions/TransactionTable.jsx'
import TransactionForm from './components/transactions/TransactionForm.jsx'
import Dialog from './components/ui/Dialog.jsx'
import { NetworkConfigProvider } from './context/NetworkConfigContext.jsx'
import StoreAdminDealerRequests from './pages/store/StoreAdminDealerRequests.jsx'
import AuthPage from './components/auth/AuthPage.jsx'
import DealerLayout from './layouts/DealerLayout.jsx'
import DealerDashboard from './pages/dealer/DealerDashboard.jsx'
import DealerRequests from './pages/dealer/DealerRequests.jsx'
import DealerTransfers from './pages/dealer/DealerTransfers.jsx'
import DealerHistory from './pages/dealer/DealerHistory.jsx'
import NewDealerRequest from './pages/dealer/NewDealerRequest.jsx'
import DealerStores from './pages/dealer/DealerStores.jsx'
import DealerProfile from './pages/dealer/DealerProfile.jsx'
import Dashboard from './pages/Dashboard.jsx'
import AdminLayout from './layouts/AdminLayout.jsx'
import PatronTableauDeBord from './pages/admin/PatronTableauDeBord.jsx'
import PatronJourneeBoutique from './pages/admin/PatronJourneeBoutique.jsx'
import PatronBoutiques from './pages/admin/PatronBoutiques.jsx'
import StatistiquesClient from './components/clients/StatistiquesClient.jsx'
import BadgeRemboursement from './components/clients/BadgeRemboursement.jsx'
import BanqueForm from './components/transactions/BanqueForm.jsx'
import OngletsOperation from './components/transactions/OngletsOperation.jsx'
import { CarteAConfirmer } from './components/assistant/CarteAConfirmer.jsx'
import { preparerOperation } from './lib/ia/preparations.js'
import PanneauAssistant from './components/assistant/PanneauAssistant.jsx'
import { cleDesConversations, chargerConversations, rangerConversation } from './lib/ia/conversations.js'

// ── Données plausibles ──────────────────────────────────────────────────────

const COMMERCIAUX = ['OUEDRAOGO S.', 'KABORE J.', 'SAWADOGO A.', 'TAPSOBA M.', 'ZONGO P.']
const LOCALITES = ['Ouagadougou', 'Pouytenga', 'Koupela', 'Bobo-Dioulasso', 'Kaya']
const NOMS = ['BANABA', 'TAPSOBA', 'SOUDRE', 'KABORE', 'DIALLO', 'SANA', 'OUEDRAOGO', 'ZONGO']
const PRENOMS = ['Guafarou', 'Sarifatou', 'Assiata', 'Hamado', 'Ali', 'Fatimata', 'Issa', 'Salam']

const agents = Array.from({ length: 187 }, (_, i) => ({
  id: `a-${i}`,
  nom: NOMS[i % NOMS.length],
  prenom: PRENOMS[i % PRENOMS.length],
  orange: String(45441020 + i * 137),
  numeroPersonnel: String(76965827 + i * 91),
  localite: LOCALITES[i % LOCALITES.length],
  agentCommercial: COMMERCIAUX[i % COMMERCIAUX.length],
  registeredStoreName: 'C2EGF OUAGA',
  dateAjout: `${String((i % 28) + 1).padStart(2, '0')}/08/2026 09:30`,
}))

const balance = {
  reseau: 'Orange',
  stock: 140_631_529,
  liquidite: 341_515_014,
  fondsRoulement: 482_146_543,
  partStock: 140_631_529 / 482_146_543,
  versLiquidite: 3_120_000,
  versStock: 780_000,
  deriveNette: 2_340_000,
}

// Les gros agents passent 4 a 5 fois par jour : on reproduit cette cadence.
const operations = []
let compteur = 0
for (let jourEcoule = 0; jourEcoule < 30; jourEcoule++) {
  for (let rang = 0; rang < 120; rang++) {
    const agent = agents[(rang * 7 + jourEcoule) % agents.length]
    // ⚠ UN SEUL INSTANT POUR LES DEUX CHAMPS.
    //   La colonne « Date & heure » lit `date`, la durée lit `createdAt` : deux
    //   sources indépendantes donnaient un banc qui se contredit lui-même — une
    //   ligne de 06:13 dont le chronomètre affichait « 12:16 → 12:17 ». On part
    //   donc de l'instant, et les deux champs en découlent.
    const debut = new Date()
    debut.setDate(debut.getDate() - jourEcoule)
    debut.setHours(7 + (rang % 11), (rang * 13) % 60, 0, 0)

    // Une ligne sur quatre est validée D'UN GESTE au formulaire : elle n'est
    // jamais passée par les non terminées, donc pas de `validatedAt` et pas de
    // durée. C'est le cas qu'il faut voir à l'œil — une colonne « Durée »
    // entièrement remplie serait un banc qui ment sur la répartition réelle.
    const directe = rang % 4 === 0
    // De quarante secondes à près de deux heures : c'est l'étendue réelle, et
    // c'est elle qui dit si la colonne reste lisible aux deux extrêmes.
    const attente = 40_000 + ((rang * 137_911) % 6_800_000)

    operations.push({
      id: 'op-' + compteur++,
      clientId: agent.id,
      client: agent,
      type: rang % 3 === 0 ? 'Retrait' : 'Dépôt',
      reseau: 'Orange',
      montant: 25000 + ((rang * 8117) % 900000),
      statut: 'Validée',
      date: debut.toLocaleString('fr-FR'),
      createdAt: debut,
      ...(directe ? { directValidation: true } : { validatedAt: new Date(debut.getTime() + attente) }),
    })
  }
}

/**
 * Les mouvements de la boutique, pour l'onglet Ravitaillement.
 *
 * Les rendus possibles de la dernière colonne, côte à côte : un retour porte
 * son bouton « Annuler », un ravitaillement et une ancienne clôture un badge
 * « Validée », une clôture défaite un badge « Annulée ». Une colonne qui
 * alterne bouton et pastille est exactement le genre d'alignement que jsdom ne
 * peut pas juger. (« Vider les soldes » est retiré : ses clôtures restent
 * lisibles, sans action.)
 */
const mouvementsBoutique = (() => {
  const ceMatin = new Date()
  ceMatin.setHours(8, 30, 0, 0)
  const hier = new Date(ceMatin.getTime() - 26 * 3_600_000)
  const instant = (d) => ({ toDate: () => d, toMillis: () => d.getTime() })

  return [
    {
      id: 'ret-1', type: 'Retour', montant: 1_500_000, statut: 'Validée',
      expediteur: 'Mme Sawadogo', balanceType: 'liquidite', replenishmentId: 'rav-1',
      createdAt: instant(ceMatin), date: ceMatin.toLocaleDateString('fr-FR'),
    },
    {
      id: 'rav-1', type: 'Ravitaillement', montant: 5_000_000, statut: 'Validée',
      expediteur: 'Mme Sawadogo', balanceType: 'stock',
      createdAt: instant(new Date(ceMatin.getTime() - 3_600_000)),
      date: ceMatin.toLocaleDateString('fr-FR'),
    },
    {
      id: 'clo-hier', type: 'Clôture', montant: 870_500, statut: 'Validée',
      soldes: [{ network: 'Orange', stock: 500_000, liquidite: 370_500 }],
      createdAt: instant(hier), date: hier.toLocaleDateString('fr-FR'),
    },
    {
      id: 'clo-annulee', type: 'Clôture', montant: 240_000, statut: 'Annulée',
      soldes: [{ network: 'Orange', stock: 240_000, liquidite: 0 }],
      createdAt: instant(new Date(hier.getTime() - 3_600_000)),
      date: hier.toLocaleDateString('fr-FR'),
    },
  ]
})()

/**
 * Trois brouillons aux trois âges qui comptent : sous la minute, au milieu, et
 * au-delà du seuil de trente minutes qui allume la rangée. Les instants sont
 * calculés au chargement du banc, pour que les compteurs tournent vraiment.
 */
const nonTerminees = [
  { minutes: 0, type: 'Dépôt', montant: 150_000 },
  { minutes: 18, type: 'Retrait', montant: 75_000 },
  { minutes: 47, type: 'Dépôt', montant: 500_000 },
  // Trois depots du MEME client : la rangee se replie, avec le total.
  { minutes: 6, type: 'Dépôt', montant: 200_000, client: 0 },
  { minutes: 22, type: 'Dépôt', montant: 350_000, client: 0 },
  { minutes: 51, type: 'Dépôt', montant: 125_000, client: 0 },
].map((modele, rang) => {
  const depart = new Date(Date.now() - modele.minutes * 60_000)
  const client = agents[(modele.client ?? rang) * 5]
  return {
    id: `nt-${rang}`,
    clientId: client.id,
    client,
    code: client.orange,
    type: modele.type,
    reseau: 'Orange',
    montant: modele.montant,
    statut: 'Non terminée',
    createdAt: depart,
    date: depart.toLocaleString('fr-FR'),
  }
})

// Un crédit que l'agent rembourse depuis Oxygen, et son remboursement au
// siège : la caissière doit lire, d'un coup d'œil, ce qui va ensemble.
const creeHier = new Date(Date.now() - 29 * 3600_000)
const creditRembourse = {
  ...nonTerminees[2],
  id: 'nt-credit',
  createdAt: creeHier,
  date: creeHier.toLocaleString('fr-FR'),
  paidAmount: 0,
  remainingAmount: 500_000,
}
const demandeDe = (id, enPlus) => {
  const agent = creditRembourse.client
  return ligneDeDemande(id, {
    clientId: creditRembourse.clientId,
    agent: { nom: agent.nom, prenom: agent.prenom, code: agent.orange },
    sens: 'depot',
    reseau: 'Orange',
    etat: 'en_attente',
    ...enPlus,
  })
}
const arriveesApercu = new Map([['rb-1', { le: Date.now(), vueLe: null }]])
const demandesApercu = [
  demandeDe('rb-1', { nature: 'remboursement', cibleId: 'nt-credit', mode: 'Cash', montant: 500_000, creeLe: new Date(Date.now() - 37 * 60_000) }),
  demandeDe('rs-1', { nature: 'remb_siege', mode: 'Orange Money', montant: 10_000, creeLe: new Date(Date.now() - 36 * 60_000) }),
]

// ── Doublures du shell ──────────────────────────────────────────────────────
//
// NavBar et NetworkCardsDrawer dépendent d'Auth, du routeur et de Firestore :
// impossible de les monter hors application. Ce qu'on regarde ici est
// l'EMPILEMENT — proportions du bandeau, tonalités des trois bandes marine.
// Les classes sont recopiées des vrais composants ; toute divergence entre
// cette doublure et eux se verrait à la capture suivante, pas ici.

const NAVBAR = THEMES.c2egf.classes.navbar

function NavDoublure() {
  return (
    <nav className={`${NAVBAR} w-full`}>
      <div className="flex w-full items-center gap-4 px-4">
        <div className="hidden flex-1 justify-center md:flex">
          {STORE_NAV_ITEMS.map((item, i) => (
            <span
              key={item.path}
              className={`inline-flex items-center px-4 py-3 font-medium text-white ${
                i === 0 ? 'border-b-2 border-white/50 bg-black/30' : ''
              }`}
            >
              {item.name}
            </span>
          ))}
        </div>

        {/* Le compte et l'aide, hors de la rangee : classes recopiees du vrai
            NavBar, comme le reste de cette doublure. */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-2.5 py-1.5 text-sm font-medium text-white">
            <HelpCircle className="h-5 w-5" strokeWidth={1.75} />
            Aide
          </span>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/25 py-1 pl-1 pr-3 text-sm font-medium text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-400 text-[10px] font-bold">CS</span>
            Profil
          </span>
        </div>
      </div>
    </nav>
  )
}

function CarteSolde({ nom, libelle, montant, teinte, icone }) {
  // Le lint de ce dépôt ne suit pas les usages en JSX (pas d'eslint-plugin-react) :
  // il se repose sur `varsIgnorePattern: '^[A-Z_]'`, qui ne couvre que les
  // VARIABLES. Un composant reçu en prop et rendu uniquement en JSX doit donc
  // passer par une variable capitalisée, sinon il est signalé comme inutilisé.
  const Icone = icone

  return (
    <div
      className="relative flex min-h-[76px] items-center gap-3.5 overflow-hidden rounded-xl bg-surface py-3 pl-5 pr-4 shadow-lg shadow-brand-600/25 ring-1 ring-white/10"
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: teinte }} />
      <span
        aria-hidden="true"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
        style={{ backgroundColor: `${teinte}1f` }}
      >
        <Icone className="h-5 w-5" strokeWidth={2} style={{ color: teinte }} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-bold leading-tight text-ink">{nom}</h3>
        <p className="mt-0.5 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
          {libelle}
        </p>
      </div>
      <div className="flex shrink-0 items-baseline gap-2">
        <p className="text-[1.75rem] font-black leading-none tabular-nums text-ink">
          {new Intl.NumberFormat('fr-FR').format(montant)}
        </p>
        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">FCFA</span>
      </div>
    </div>
  )
}

function SoldesDoublure() {
  return (
    <section aria-label="Soldes opérationnels" className="border-b border-brand-400/30 bg-brand-600">
      <div className="flex w-full flex-col items-center gap-3 px-4 py-3.5 md:flex-row md:justify-center md:gap-5">
        <div className="flex w-full items-center justify-between gap-3 md:contents">
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.24em] text-brand-200 md:order-1 md:text-center">
            Soldes
          </span>
          <div className="flex shrink-0 items-baseline gap-2 md:order-3 md:flex-col md:items-start md:gap-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.24em] text-brand-200">
              Total caisse
            </span>
            <span className="font-mono text-base font-bold tabular-nums text-white md:text-lg">
              {(balance.stock + balance.liquidite + 20000 - 30000).toLocaleString('fr-FR')}
              <span className="ml-1 text-[11px] font-semibold text-brand-200">FCFA</span>
            </span>
          </div>
        </div>
        <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 md:order-2 md:w-auto md:min-w-[42rem] md:max-w-4xl">
          <CarteSolde nom="Orange" libelle="Stock" montant={balance.stock} teinte="#ff6b35" icone={Signal} />
          <CarteSolde nom="Liquidité" libelle="Espèces" montant={balance.liquidite} teinte="#38a169" icone={Wallet} />
        </div>
      </div>
    </section>
  )
}

/**
 * La saisie de transaction dans sa fenêtre, comme à l'onglet Transactions.
 * `?espace=saisie`. Sert à REGARDER le formulaire client ouvert par-dessus
 * (bouton « + » d'un code inconnu), à 1 440 et 390 px : un empilement de deux
 * fenêtres est le genre de chose que jsdom ne voit pas.
 *
 * Sans `currentUser`, NetworkConfigProvider lit les soldes en local et
 * n'appelle pas Firestore : le banc reste hors réseau.
 */
function PosteSaisie() {
  return (
    <MemoryRouter>
      <ThemeProvider>
        <AuthContext.Provider value={{ activeStore: { id: 'store-ouaga', name: 'C2EGF OUAGA' }, userProfile: { role: 'store_admin', storeId: 'store-ouaga', name: 'Gérant OUAGA' } }}>
          <NetworkConfigProvider>
            <ClientsContext.Provider value={{ clients: agents, loading: false }}>
              <TransactionsContext.Provider
                value={{
                  addTransaction: async () => {},
                  updateTransaction: async () => {},
                  saveReopenedCorrection: async () => {},
                  clearEditTransaction: () => {},
                  editingTransaction: null,
                }}
              >
                <div className="min-h-screen bg-canvas">
                  <Dialog open onClose={() => {}} title="Enregistrer une transaction" largeur="max-w-xl" spacious testId="transaction-dialog">
                    <TransactionForm
                      clients={agents}
                      embedded
                      onAddClient={async (donnees) => ({ id: 'banc-neuf', ...donnees, orange: donnees.codeAgent || donnees.numeroAgent })}
                      onComplete={() => {}}
                      onCancel={() => {}}
                    />
                  </Dialog>
                </div>
              </TransactionsContext.Provider>
            </ClientsContext.Provider>
          </NetworkConfigProvider>
        </AuthContext.Provider>
      </ThemeProvider>
    </MemoryRouter>
  )
}

/**
 * L'onglet « Banque » dans sa fenêtre (spec 2026-12-19-banque-formulaire).
 * `?espace=banque`. Le VRAI formulaire, à comparer à la maquette validée à
 * 1 440 et 390 px, sous la VRAIE rangée d'onglets de la page Transactions :
 * Agent | Banque, ou les trois avec `&transferts=1` (une boutique qui fait les
 * transferts d'argent).
 */
function PosteBanque() {
  const recherche = new URLSearchParams(globalThis.location?.search ?? '')
  const onglets = [
    ['agent', 'Agent'],
    ...(recherche.get('transferts') === '1' ? [['transfert', 'Western Union · Ria · MoneyGram']] : []),
    ['banque', 'Banque'],
  ]
  // `vue=liste` : la liste des non terminées avec deux opérations en banque en
  // attente sous une ligne d'agent, comme la planche « Non terminées » de la maquette.
  if (recherche.get('vue') === 'liste') {
    const il = (minutes) => new Date(Date.now() - minutes * 60_000)
    const banque = (id, operation, montant, minutes, montantTraite = 0) => ({
      id, type: 'Banque', operation, reseau: 'Orange', montant, montantTraite, resteATraiter: montant - montantTraite,
      tranches: [], statut: 'Non Terminées', createdAt: il(minutes), date: il(minutes).toLocaleString('fr-FR'),
    })
    const lignes = [nonTerminees[0], banque('bq-1', 'depot', 500_000, 44, 200_000), banque('bq-2', 'retrait', 1_000_000, 11)]
    return (
      <MemoryRouter>
        <ThemeProvider>
          <main className="min-h-screen bg-canvas p-6" data-testid="apercu-banque-liste">
            <TransactionsContext.Provider
              value={{
                pendingTransactions: lignes,
                loading: false,
                getTransactionStyles,
                getActionButtons: (t) => ({ ...getAvailableActions(t.type), ...(t.montantTraite > 0 ? { modifier: false } : {}) }),
                addPaymentTranche: () => {},
                addRefundTranche: () => {},
                startEditTransaction: () => {},
                trashTransaction: () => {},
                encaisserBanque: async () => {},
              }}
            >
              <TransactionTable />
            </TransactionsContext.Provider>
          </main>
        </ThemeProvider>
      </MemoryRouter>
    )
  }
  return (
    <MemoryRouter>
      <ThemeProvider>
        <AuthContext.Provider value={{ activeStore: { id: 'store-ouaga', name: 'C2EGF OUAGA' }, userProfile: { role: 'store_admin', storeId: 'store-ouaga', name: 'Gérant OUAGA' } }}>
          <NetworkConfigProvider>
            <TransactionsContext.Provider
              value={{ ajouterBanque: async () => {}, modifierBanque: async () => {}, clearEditTransaction: () => {}, editingTransaction: null }}
            >
              <div className="min-h-screen bg-canvas">
                <Dialog open onClose={() => {}} title="Enregistrer une transaction" largeur="max-w-xl" spacious testId="transaction-dialog">
                  <OngletsOperation onglets={onglets} affiche="banque" onChoisir={() => {}} />
                  <BanqueForm onComplete={() => {}} onCancel={() => {}} />
                </Dialog>
              </div>
            </TransactionsContext.Provider>
          </NetworkConfigProvider>
        </AuthContext.Provider>
      </ThemeProvider>
    </MemoryRouter>
  )
}

/**
 * L'assistant au banc. `?espace=assistant`.
 *
 * Sans `carte` : le VRAI volet (PanneauAssistant), ouvert, avec une
 * conversation d'exemple rangée dans l'historique. Le modèle n'est appelé que
 * si on envoie une question — les captures ne le font pas.
 *
 * Avec `carte=transaction|reglement|annulation|ravitaillement|retour` : une
 * carte à confirmer seule, sortie de `preparerOperation` avec les règles
 * réelles, à la largeur du volet.
 */
const DEMANDES_DU_BANC = {
  transaction: ['preparer_transaction', { client: agents[0].orange, type: 'Dépôt', montant: 50000, statut: 'Non Terminées' }],
  reglement: ['preparer_reglement', { client: agents[0].orange, moyen: 'Orange Money', montant: 20000 }],
  annulation: ['preparer_annulation', { client: agents[0].orange }],
  ravitaillement: ['preparer_ravitaillement', { expediteur: 'Issa', montant: 500000, reserve: 'Stock' }],
  retour: ['preparer_retour', { expediteur: 'Patron', montant: 100000, reserve: 'Espèce' }],
}

function CarteDuBanc({ quelle }) {
  const [nom, args] = DEMANDES_DU_BANC[quelle] ?? DEMANDES_DU_BANC.transaction
  const { carte, reponse } = preparerOperation(nom, args, {
    clients: agents,
    enAttente: [{
      id: 'banc-d-1', type: 'Dépôt', client: agents[0], clientId: agents[0].id, code: agents[0].orange,
      montant: 75000, remainingAmount: 75000, statut: 'Non Terminées', date: '30/10/2026 09:12',
    }],
    ravitaillements: [{
      id: 'banc-r-1', type: 'Ravitaillement', expediteur: 'Patron', montant: 300000,
      remainingAmount: 250000, balanceType: 'stock', date: '30/10/2026 07:45',
    }],
    expediteurs: ['Patron', 'Mme Sawadogo', 'Mohamed', 'DG', 'Maï', 'Yasmine'],
    validateAmount: () => ({ isValid: true, message: '' }),
    liquidite: 400000,
    disponible: () => 400000,
  })
  return (
    <div className="min-h-screen bg-canvas p-6">
      <section aria-label="Assistant" className="mx-auto max-w-[36rem] bg-white p-5 text-[15px]">
        {carte
          ? <CarteAConfirmer carte={carte} onConfirmer={() => {}} onEcarter={() => {}} />
          : <p className="text-danger">{reponse.message}</p>}
      </section>
    </div>
  )
}

const CONVERSATION_DU_BANC = [
  { role: 'moi', texte: 'Fais le point de la journée' },
  {
    role: 'ia',
    texte:
      'Voici le point du **30/10/2026**, de 7 h à maintenant.\n\n' +
      '### Opérations terminées\n' +
      '- **Dépôts :** 200 000 FCFA\n' +
      '- **Retraits :** 200 000 FCFA\n\n' +
      '### Ce qui reste dû\n' +
      `1. ${agents[0].prenom} ${agents[0].nom} — 75 000 FCFA\n` +
      `2. ${agents[1].prenom} ${agents[1].nom} — 20 000 FCFA\n\n` +
      'Voulez-vous que je prépare un encaissement ?',
  },
  { role: 'moi', texte: `Oui, encaisse ${agents[0].prenom} en Orange Money` },
  { role: 'ia', texte: 'Je l’ai préparé : vérifiez la carte, puis appuyez sur « Confirmer ».' },
  { role: 'ia', texte: `Règlement enregistré : 75 000 FCFA en Orange Money pour ${agents[0].prenom} ${agents[0].nom}.`, succes: true },
]

/** Rangée une seule fois, une heure plus tôt : l'historique a de quoi montrer. */
function rangerLaConversationDuBanc() {
  const cle = cleDesConversations(undefined, 'store-ouaga')
  if (chargerConversations(cle).length === 0) {
    rangerConversation(cle, { id: 'banc-conversation', tours: CONVERSATION_DU_BANC }, Date.now() - 3_600_000)
  }
}

function VoletDuBanc() {
  rangerLaConversationDuBanc()
  // Un vrai état ouvert/fermé : la sortie du volet se regarde ici.
  const [ouvert, setOuvert] = useState(true)

  return (
    <MemoryRouter>
      <ThemeProvider>
        <AuthContext.Provider value={{ activeStore: { id: 'store-ouaga', name: 'C2EGF OUAGA' }, userProfile: { role: 'store_admin', storeId: 'store-ouaga', name: 'Awa' } }}>
          <NetworkConfigProvider>
            <ClientsContext.Provider value={{ clients: agents, loading: false }}>
              <TransactionsContext.Provider value={{ pendingTransactions: [], completedTransactions: [] }}>
                <div className="min-h-screen bg-canvas p-8">
                  <PageHeader title="Transactions" />
                  <p className="text-ink-muted">L&apos;écran de la boutique, derrière le volet.</p>
                  {!ouvert && (
                    <button type="button" onClick={() => setOuvert(true)} className="mt-4 rounded-md bg-brand-600 px-4 py-2 text-white">
                      Rouvrir le volet
                    </button>
                  )}
                </div>
                <PanneauAssistant ouvert={ouvert} onFermer={() => setOuvert(false)} />
              </TransactionsContext.Provider>
            </ClientsContext.Provider>
          </NetworkConfigProvider>
        </AuthContext.Provider>
      </ThemeProvider>
    </MemoryRouter>
  )
}

function PosteAssistant() {
  const quelle = new URLSearchParams(globalThis.location?.search ?? '').get('carte')
  return quelle ? <CarteDuBanc quelle={quelle} /> : <VoletDuBanc />
}

// ── Rendu ───────────────────────────────────────────────────────────────────

function Preview() {
  return (
    <MemoryRouter>
    <ThemeProvider>
    <AuthContext.Provider
      value={{
        activeStore: { id: 'store-ouaga', name: 'C2EGF OUAGA' },
        currentUser: { uid: 'banc-essai' },
        userProfile: { role: 'store_admin', storeId: 'store-ouaga', name: 'Gérant OUAGA' },
      }}
    >
    <ClientsContext.Provider value={{ clients: agents, loading: false }}>
      <TransactionsContext.Provider
        value={{
          pendingTransactions: [],
          completedTransactions: operations,
          getTransactionStyles,
        }}
      >
      <div className="min-h-screen bg-canvas">
        <BandeauMarque />

        <div className="sticky top-0 z-50 shadow-lg shadow-brand-600/20">
          <NavDoublure />
          <SoldesDoublure />
        </div>

        <div className="w-full space-y-6 px-4 py-6">
          {/* Le vrai écran, sur les opérations factices du contexte. */}
          <Dashboard />

          {/* ── Les écrans de travail ──────────────────────────────────────
              Vrais composants, pas des doublures : ClientsTable et
              HistoriqueTable se montent hors application dès qu'on leur donne
              un thème, une boutique active et un routeur. C'est là que se
              regarde le travail du lot — le damier vert remplacé par des
              filets, les montants alignés, et le comportement à 390 px. */}

          <PageHeader title="Liste des clients" />
          <ClientsTable clients={agents} onEdit={() => {}} onImportClients={() => {}} />

          <PageHeader title="Liste des clients — aucun enregistré" />
          <ClientsTable
            clients={[]}
            onEdit={() => {}}
            onImportClients={() => {}}
            emptyAction={
              <span className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white">
                Enregistrer un client
              </span>
            }
          />

          {/* Les non terminées, pour le compteur d'attente : la pastille est
              posée en ABSOLU sur le bord de la rangée, et c'est le genre de
              chose que jsdom ne peut pas voir — chevauchement avec la rangée du
              dessus, pastille sortie du cadre, ligne orange illisible. Trois
              âges : fraîche, vingt minutes, et au-delà du seuil. */}
          <PageHeader title="Non terminées — compteur d’attente" />
          <TransactionsContext.Provider
            value={{
              pendingTransactions: nonTerminees,
              loading: false,
              getTransactionStyles,
              getActionButtons: () => ({ modifier: true, encaisser: true }),
              addPaymentTranche: () => {},
              addRefundTranche: () => {},
              startEditTransaction: () => {},
              trashTransaction: () => {},
            }}
          >
            <TransactionTable />
          </TransactionsContext.Provider>

          {/* Le remboursement demandé par l'agent (maquette B, 2026-11-28) :
              la ligne et sa demande dans un cadre, sous le nom de l'agent. Un
              cadre posé sur un <tbody> ne se voit pas dans jsdom. */}
          <PageHeader title="Non terminées — remboursement demandé" />
          <div data-testid="apercu-remboursement">
            {/* rb-1 vient d'arriver : sa ligne bat, à l'intérieur du cadre. */}
            <DemandesAgentContext.Provider value={{ demandes: demandesApercu, arrivees: arriveesApercu, marquerVues: () => {} }}>
              <TransactionsContext.Provider
                value={{
                  pendingTransactions: [creditRembourse, nonTerminees[0], nonTerminees[1]],
                  loading: false,
                  getTransactionStyles,
                  getActionButtons: () => ({ modifier: true, encaisser: true }),
                  addPaymentTranche: () => {},
                  addRefundTranche: () => {},
                  startEditTransaction: () => {},
                  trashTransaction: () => {},
                }}
              >
                <TransactionTable />
              </TransactionsContext.Provider>
            </DemandesAgentContext.Provider>
          </div>

          <PageHeader title="Historique" />
          <div className="rounded-lg bg-surface p-6 shadow-md" data-testid="apercu-historique">
            <HistoriqueTable transactions={operations.slice(0, 40)} />
          </div>

          <PageHeader title="Historique — aucune opération" />
          <div className="rounded-lg bg-surface p-6 shadow-md">
            <HistoriqueTable transactions={[]} />
          </div>

          {/* L'onglet Ravitaillement : ce que la boutique s'est appliqué à
              elle-même. Il était une LISTE ; c'est désormais un tableau, parce
              que ces lignes se lisent en colonnes — combien est entré, combien
              est sorti. La dernière colonne alterne bouton et pastille : seul
              un retour se défait d'ici. */}
          <PageHeader title="Ravitaillement — mouvements de la boutique" />
          <div className="overflow-hidden rounded-xl border border-line bg-surface" data-testid="apercu-mouvements">
            <TransactionsContext.Provider
              value={{ completedTransactions: mouvementsBoutique, trashTransaction: () => Promise.resolve(true) }}
            >
              <ArchiveDealer currentUser={{ uid: 'banc' }} userProfile={{ storeId: 'store-ouaga' }} />
            </TransactionsContext.Provider>
          </div>

          {/* Septième destination de la boutique. L'écran RÉEL — pas une
              maquette : le banc substitue seulement son accès aux données
              (scripts/lib/banc.mjs). */}
          <StoreAdminDealerRequests />

          {/* L'écran d'authentification — le premier que voit un utilisateur,
              et le dernier qu'on regardait. Son `min-h-screen` est neutralisé
              ici pour qu'il tienne dans la colonne du banc ; c'est la seule
              chose que le banc lui impose. */}
          <PageHeader title="Authentification" />
          <div data-testid="apercu-auth" className="overflow-hidden rounded-lg border border-line [&_.min-h-screen]:min-h-0">
            <AuthPage />
          </div>
        </div>
      </div>
      </TransactionsContext.Provider>
    </ClientsContext.Provider>
    </AuthContext.Provider>
    </ThemeProvider>
    </MemoryRouter>
  )
}


/**
 * LE POSTE DEALER — page à part du banc, atteinte par `preview.html?espace=dealer`.
 *
 * Pourquoi une page séparée plutôt qu'une section de plus dans la colonne de la
 * boutique : la barre latérale du poste est en `position: fixed`. Posée dans la
 * colonne, elle en sortirait et se superposerait à tout ce qui la suit — et la
 * sonde de débordement mesurerait alors un empilement qui n'existe nulle part
 * dans l'application.
 *
 * Le shell est le VRAI composant. Seul l'accès aux données est doublé
 * (`src/preview-doubles/`, alias posé par `scripts/lib/banc.mjs`) : ce qu'on
 * regarde ici est ce qui est livré.
 *
 * Variantes d'adresse — elles se combinent :
 *   ?espace=dealer                       le poste et l'accueil, 84 boutiques
 *   &cuves=basses|vides                  l'état des CUVES du dealer
 *   &caisses=vide|erreur|erreur-partielle|clairseme   l'état du RÉSEAU
 *   &position=neufs|anomalie             l'état du RAPPROCHEMENT
 *   &dehors=vide|erreur|negatif|partiel  l'argent DEHORS des boutiques
 *   &ecran=ravitaillements|retours|historique|ravitailler|boutiques  l'écran monté
 *   &file=vide                           les files, sans rien à traiter
 *   &storeId=…&type=stock_add            le formulaire tel qu'il ARRIVE depuis
 *                                        une ligne : boutique et ressource déjà
 *                                        choisies, montant seul à saisir
 *
 * Trois axes séparés parce que ce sont trois sources distinctes — l'inventaire
 * du dealer, la liste des boutiques, les compteurs de flux — et qu'un défaut
 * de dessin se loge presque toujours dans une COMBINAISON : cuves vides et
 * réseau à sec, par exemple, est l'écran le moins souvent regardé.
 */
/**
 * L'écran monté dans le poste, choisi par `?ecran=`. Un seul à la fois : la
 * barre latérale est en `position: fixed`, et empiler deux écrans sous elle
 * mesurerait un débordement qui n'existe nulle part.
 */
const ECRANS = {
  accueil: DealerDashboard,
  ravitaillements: DealerRequests,
  retours: DealerTransfers,
  historique: DealerHistory,
  ravitailler: NewDealerRequest,
  boutiques: DealerStores,
  profil: DealerProfile,
}

/**
 * Les mêmes écrans, cette fois indexés par leur VRAIE route.
 *
 * Sans cela le banc reste figé sur `?ecran=` : le formulaire navigue vers
 * `/dealer/requests` après un envoi, et l'écran d'arrivée — celui qui porte le
 * message de retour — ne s'affichait jamais. Or c'est justement le seul endroit
 * où ce message existe.
 */
const PAR_CHEMIN = {
  '/dealer/requests': DealerRequests,
  '/dealer/requests/new': NewDealerRequest,
  '/dealer/stores': DealerStores,
  '/dealer/transfers': DealerTransfers,
  '/dealer/history': DealerHistory,
  '/dealer/profile': DealerProfile,
}

function EcranDealer() {
  const { pathname } = useLocation()
  const nom = new URLSearchParams(globalThis.location?.search ?? '').get('ecran') ?? 'accueil'
  const Ecran = PAR_CHEMIN[pathname] ?? ECRANS[nom] ?? DealerDashboard
  return <Ecran />
}

function PosteDealer() {
  // Le routeur hérite de la query du banc. `?storeId=` et `?type=` sont lus par
  // le formulaire via `useSearchParams` : sans cette transmission, l'arrivée
  // pré-remplie — le geste même que S5 livre — serait la seule chose du poste
  // qu'on ne pourrait pas regarder.
  const adresse = `/${globalThis.location?.search ?? ''}`
  return (
    <MemoryRouter initialEntries={[adresse]}>
      <AuthContext.Provider
        value={{
          currentUser: { uid: 'banc-dealer' },
          userProfile: { role: 'dealer', active: true, name: 'Ousmane Sawadogo', email: 'ousmane@c2egf.bf' },
          logout: () => {},
        }}
      >
        <Routes>
          <Route element={<DealerLayout />}>
            <Route path="*" element={<EcranDealer />} />
          </Route>
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

/**
 * La page Historique, ouverte sur un onglet tiré de la fenêtre, quand il reste
 * des lignes plus anciennes à charger. `?espace=historique&onglet=corbeille`
 * pour la Corbeille. Sert à REGARDER la phrase « depuis le … » et son bouton
 * (TC-321) à 1 440 et 390 px : ils vivent dans la page, pas dans l'onglet.
 */
function PosteHistorique() {
  const onglet = new URLSearchParams(globalThis.location?.search ?? '').get('onglet') ?? 'dealer'
  return (
    <MemoryRouter initialEntries={[`/historique?onglet=${onglet}`]}>
      <ThemeProvider>
        <AuthContext.Provider value={{ activeStore: { id: 'store-ouaga', name: 'C2EGF OUAGA' }, currentUser: { uid: 'banc-essai' }, userProfile: { role: 'store_admin', storeId: 'store-ouaga', name: 'Awa' } }}>
          <TransactionsContext.Provider
            value={{
              completedTransactions: mouvementsBoutique,
              pendingTransactions: [],
              trashTransaction: () => Promise.resolve(true),
              periode: { from: '2026-10-25', to: '2026-10-31' },
              periodeEnChargement: false,
              erreurPeriode: null,
              chargerPeriode: () => Promise.resolve(true),
              revenirAuJour: () => {},
            }}
          >
            <main className="mx-auto max-w-6xl p-4 md:p-8">
              <Historique />
            </main>
          </TransactionsContext.Provider>
        </AuthContext.Provider>
      </ThemeProvider>
    </MemoryRouter>
  )
}

/**
 * L'onglet Tableau de bord du gérant (spec 2026-12-15) dans sa coquille réelle.
 * `?espace=gerant` ouvre la liste et les totaux du réseau ;
 * `&chemin=/admin/tableau-de-bord/c2egf-ouaga` ouvre une boutique. Variantes :
 * `&totaux=indisponible|incomplet`, `&journee=vide` (voir les doublures).
 */
// Gardés en place par la coquille, comme dans `App.jsx`.
const ONGLETS_GERANT = [
  { path: '/admin/boutiques', element: <PatronBoutiques /> },
  { path: '/admin/tableau-de-bord', element: <PatronTableauDeBord /> },
]

function PosteGerant() {
  const chemin = new URLSearchParams(globalThis.location?.search ?? '').get('chemin') ?? '/admin/tableau-de-bord'
  return (
    <MemoryRouter initialEntries={[chemin]}>
      <AuthContext.Provider value={{ logout: () => {}, userProfile: { role: 'system_manager', name: 'Patron C2EGF' } }}>
        <Routes>
          <Route element={<AdminLayout onglets={ONGLETS_GERANT} />}>
            {ONGLETS_GERANT.map(({ path }) => <Route key={path} path={path} element={null} />)}
            <Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} />
            <Route path="*" element={<p className="p-4 text-sm text-ink-muted">Hors du banc.</p>} />
          </Route>
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

/**
 * Les statistiques d'un client (spec 2026-12-18-statistiques-client), avec des
 * chiffres plausibles, et les cinq badges côte à côte. `?espace=statistiques`.
 * La largeur est celle de la page du patron sur téléphone et du panneau.
 */
const MIN_BANC = 60_000
const STATS_BANC = (() => {
  const t = (o = {}) => ({ tresBon: 0, bon: 0, moyen: 0, mauvais: 0, tresMauvais: 0, ...o })
  const vide = (modes) => ({ n: 0, moyenneMs: null, minMs: null, maxMs: null, tranches: t(), ...(modes ? { modes: {} } : {}) })
  return {
    badge: 'bon',
    periodes: {
      '7j': { depot: { n: 4, moyenneMs: 25 * MIN_BANC, minMs: 4 * MIN_BANC, maxMs: 70 * MIN_BANC, tranches: t({ tresBon: 3, moyen: 1 }), modes: { Cash: 40_000 } }, retrait: vide(false) },
      '30j': {
        depot: { n: 18, moyenneMs: 42 * MIN_BANC, minMs: 3 * MIN_BANC, maxMs: 310 * MIN_BANC, tranches: t({ tresBon: 9, bon: 5, moyen: 2, mauvais: 1, tresMauvais: 1 }), modes: { Cash: 1_260_000, 'Orange Money': 540_000, nonPrecise: 25_000 } },
        retrait: { n: 7, moyenneMs: 65 * MIN_BANC, minMs: 10 * MIN_BANC, maxMs: 240 * MIN_BANC, tranches: t({ tresBon: 2, bon: 1, moyen: 3, mauvais: 1 }) },
      },
      '12m': {
        depot: { n: 211, moyenneMs: 95 * MIN_BANC, minMs: 2 * MIN_BANC, maxMs: 3 * 24 * 60 * MIN_BANC, tranches: t({ tresBon: 90, bon: 60, moyen: 31, mauvais: 20, tresMauvais: 10 }), modes: { Cash: 9_000_000, 'Orange Money': 6_000_000 } },
        retrait: { n: 64, moyenneMs: 80 * MIN_BANC, minMs: 5 * MIN_BANC, maxMs: 9 * 60 * MIN_BANC, tranches: t({ tresBon: 20, bon: 20, moyen: 14, mauvais: 6, tresMauvais: 4 }) },
      },
    },
    rythme: {
      '7j': { operations: 11, parSemaine: 11 },
      '30j': { operations: 52, parSemaine: 12.1 },
      '12m': { operations: 402, parSemaine: 7.7 },
    },
  }
})()

function PosteStatistiques() {
  return (
    <main className="mx-auto max-w-md p-3" data-testid="apercu-statistiques">
      <StatistiquesClient
        statistiques={STATS_BANC}
        parBoutique={[
          { storeId: 'a', storeName: 'C2EGF OUAGA', operations: 312 },
          { storeId: 'b', storeName: 'C2EGF BOBO', operations: 85 },
          { storeId: 'c', storeName: 'C2EGF KAYA 2', operations: 5 },
        ]}
      />
      <div className="flex flex-wrap gap-2 rounded-xl border border-line bg-surface p-3" data-testid="apercu-badges">
        {['tresBon', 'bon', 'moyen', 'mauvais', 'tresMauvais'].map((b) => <BadgeRemboursement key={b} badge={b} prefixe />)}
      </div>
    </main>
  )
}

/**
 * La fiche d'un agent qui a scanné sa CNIB (vérifier mon compte, spec
 * 2026-12-23) : le badge en tête, le bloc Oxygen, la position de chaque SIM.
 * `?espace=fiche` : non vérifié (le numéro de la fiche diffère) ; `&etat=verifie`.
 */
function PosteFiche() {
  const verifie = new URLSearchParams(globalThis.location?.search ?? '').get('etat') === 'verifie'
  const T = Date.UTC(2026, 11, 23, 10)
  const pos = (codeAgent) => ({ position: { lat: 12.371234, lng: -1.524321, accordLe: T }, envoyeLe: T, recuLe: T, sim: { codeAgent, numeroAgent: '' } })
  const fiche = {
    id: 'f-banc', nom: 'TRAORE', prenom: 'Awa', numeroIdentite: verifie ? 'B12345678' : 'B 1234-5679',
    numeroPersonnel: '70112233', codeAgent: '1234567', numeroAgent: '',
    personneAPrevenir: verifie ? { nom: 'Zongo Adama', numero: '70556677' } : null,
    sims: [
      { id: 'principale', codeAgent: '1234567', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUEDRAOGO Paul', registeredStoreId: 'a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '01/12/2026' },
      { id: 's2', codeAgent: '7654321', numeroAgent: '', localite: 'Gounghin', agentCommercial: 'OUEDRAOGO Paul', registeredStoreId: 'a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '02/12/2026' },
    ],
    oxygen: {
      lecture: { nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: T, recuLe: T },
      declare: { quartier: 'Tanghin', numeroPersonnel: '70112233', whatsapp: '+22670112233', prevenir: { nom: 'ZONGO ADAMA', numero: '70556677' }, commercial: 'Ouedraogo' },
      positions: verifie ? { principale: pos('1234567'), s2: pos('7654321') } : { principale: pos('1234567') },
    },
  }
  const verification = verifie
    ? { statut: 'verifie', base: 'pieceEtFiche' }
    : { statut: 'nonVerifie', raison: 'numeroDifferent', base: 'pieceEtFiche' }
  return <DetailsFichePanel fiche={fiche} verification={verification} onClose={() => {}} codeLiaison={false} />
}

const espace = new URLSearchParams(globalThis.location?.search ?? '').get('espace')

createRoot(document.getElementById('preview')).render(
  <StrictMode>
    {espace === 'dealer' ? <PosteDealer />
      : espace === 'saisie' ? <PosteSaisie />
        : espace === 'assistant' ? <PosteAssistant />
          : espace === 'historique' ? <PosteHistorique />
            : espace === 'gerant' ? <PosteGerant />
              : espace === 'statistiques' ? <PosteStatistiques />
                : espace === 'banque' ? <PosteBanque />
                  : espace === 'fiche' ? <PosteFiche />
                  : <Preview />}
  </StrictMode>,
)

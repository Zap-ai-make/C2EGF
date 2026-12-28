import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { ClientsProvider } from './context/ClientsContext.jsx'
import { TransactionsProvider } from './context/transactions.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { NetworkConfigProvider } from './context/NetworkConfigContext.jsx'
import { EnvoisProvider } from './context/EnvoisContext.jsx'
import { DemandesAgentProvider } from './context/DemandesAgentContext.jsx'
import { AUTH_ROLES } from './constants/authMessages'
import { getDefaultRouteForRole } from './utils/roleRouting'
import RoleGuard from './components/auth/RoleGuard.jsx'
import ErrorBoundary from './components/ui/ErrorBoundary.jsx'
import FullPageSpinner from './components/ui/FullPageSpinner.jsx'
import OfflineBanner from './components/OfflineBanner.jsx'
import { APP_FULL_NAME } from './constants/branding'

// Layouts
import Layout from './components/Layout'
import AdminLayout from './layouts/AdminLayout.jsx'
import DealerLayout from './layouts/DealerLayout.jsx'

import { DASHBOARD_PATH, INTERNAL_DEBTS_PATH } from './constants/navigation'
import { COLLABORATIONS_ENABLED } from './constants/collaborationConstants'
import { STORE_NAVIGATION_VISIBILITY } from './constants/storeWorkspace.js'

import { useAuth } from './context/AuthContext.jsx'
import { lireSession } from './services/reservePatron.js'
import { preparerAnnuaire } from './services/annuairePatron.js'
import AuthPage from './components/auth/AuthPage.jsx'
import AuthAccessBlocked from './components/auth/AuthAccessBlocked.jsx'

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'))
const Clients = lazy(() => import('./pages/Clients.jsx'))
const Transactions = lazy(() => import('./pages/Transactions.jsx'))
const Historique = lazy(() => import('./pages/Historique.jsx'))
const Formulaire = lazy(() => import('./pages/Formulaire.jsx'))
const Profil = lazy(() => import('./pages/Profil.jsx'))
const MesurePosition = lazy(() => import('./pages/MesurePosition.jsx'))
const StoreAdminDealerRequests = lazy(() => import('./pages/store/StoreAdminDealerRequests.jsx'))
const StoreInternalDebts = lazy(() => import('./pages/store/StoreInternalDebts.jsx'))
const StoreAdminDealerRequestDetails = lazy(() => import('./pages/store/StoreAdminDealerRequestDetails.jsx'))
const StoreAdminClosures = lazy(() => import('./pages/store/StoreAdminClosures.jsx'))

const PatronClients = lazy(() => import('./pages/admin/PatronClients.jsx'))
// Le patron est connu avant le premier rendu (`lireSession`) : son écran
// d'ouverture se charge en même temps que la coquille, pas après elle.
const importerBoutiques = () => import('./pages/admin/PatronBoutiques.jsx')
if (lireSession()) importerBoutiques().catch(() => {})
const PatronBoutiques = lazy(importerBoutiques)
const PatronHistoriqueClient = lazy(() => import('./pages/admin/PatronHistoriqueClient.jsx'))
const PatronTableauDeBord = lazy(() => import('./pages/admin/PatronTableauDeBord.jsx'))
const PatronJourneeBoutique = lazy(() => import('./pages/admin/PatronJourneeBoutique.jsx'))

const DealerDashboard = lazy(() => import('./pages/dealer/DealerDashboard.jsx'))
const DealerStores = lazy(() => import('./pages/dealer/DealerStores.jsx'))
const DealerRequests = lazy(() => import('./pages/dealer/DealerRequests.jsx'))
const NewDealerRequest = lazy(() => import('./pages/dealer/NewDealerRequest.jsx'))
const DealerTransfers = lazy(() => import('./pages/dealer/DealerTransfers.jsx'))
const DealerHistory = lazy(() => import('./pages/dealer/DealerHistory.jsx'))
const DealerProfile = lazy(() => import('./pages/dealer/DealerProfile.jsx'))

/** Les trois onglets du patron, gardés en place par la coquille (`OngletsGardes`). */
const ONGLETS_PATRON = [
  { path: '/admin/boutiques', element: <PatronBoutiques /> },
  { path: '/admin/tableau-de-bord', element: <PatronTableauDeBord /> },
  { path: '/admin', element: <PatronClients />, preparer: preparerAnnuaire },
]

/**
 * Gère les routes inconnues (wildcard *) en appliquant les mêmes
 * exigences d'authentification que RoleGuard.
 */
function RoleBasedRedirect() {
  const { currentUser, userProfile, loading, authError, logout, role } = useAuth()

  if (loading) {
    return (
      <FullPageSpinner />
    )
  }

  if (!currentUser) return <AuthPage />

  if (!userProfile) {
    return (
      <AuthAccessBlocked
        authError={authError}
        message="Ce compte n'est pas autorisé à accéder à l'application."
        logout={logout}
      />
    )
  }

  const destination = getDefaultRouteForRole(role)
  if (destination) return <Navigate to={destination} replace />

  // Rôle connu mais sans destination (ne devrait pas survenir)
  return (
    <AuthAccessBlocked
      message="Ce compte possède un rôle non reconnu."
      logout={logout}
    />
  )
}

export function AppContent() {
  // La page du téléphone est publique et sans cache : le bandeau du CRM
  // (« les données affichées proviennent du cache local ») y serait faux
  // (audit du 14 décembre, UI-09, M-13).
  const { pathname } = useLocation()
  return (
    <>
      {!pathname.startsWith('/position/') && <OfflineBanner />}
      <Suspense fallback={<FullPageSpinner />}>
      <Routes>
      {/* ── Espace Boutique (store_admin) ────────────────────────────────── */}
      <Route
        element={
          <RoleGuard allowedRoles={[AUTH_ROLES.STORE_ADMIN]}>
            <Layout />
          </RoleGuard>
        }
      >
        {/* MASQUER L'ENTRÉE DE MENU NE SUFFISAIT PAS.
            La redirection d'après-connexion visait bien /transactions, mais
            `/` servait toujours le tableau de bord : un signet, le raccourci
            PWA, ou un simple rechargement sur la racine y ramenait le gérant
            sans jamais consulter son rôle. La racine redirige donc TOUJOURS
            vers l'arrivée du profil, que `getDefaultRouteForRole` connaît, et
            le tableau de bord a sa propre adresse : on peut le montrer sans
            y faire arriver. */}
        <Route
          path="/"
          element={<Navigate to={getDefaultRouteForRole(AUTH_ROLES.STORE_ADMIN)} replace />}
        />
        {STORE_NAVIGATION_VISIBILITY.dashboard && (
          <Route path={DASHBOARD_PATH} element={<Dashboard />} />
        )}
        <Route path="/clients" element={<Clients />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/historique" element={<Historique />} />
        <Route path="/formulaire" element={<Formulaire />} />
        <Route path="/profil" element={<Profil />} />
        <Route path="/dealer-requests" element={<StoreAdminDealerRequests />} />
        {/* La route n'existe PAS quand le module est desactive, exactement comme
            son entree de menu : un gerant ne doit jamais atteindre une page que
            son profil n'autorise pas, meme en tapant l'adresse. */}
        {COLLABORATIONS_ENABLED && (
          <Route path={INTERNAL_DEBTS_PATH} element={<StoreInternalDebts />} />
        )}
        <Route path="/dealer-requests/:requestId" element={<StoreAdminDealerRequestDetails />} />
        <Route path="/store/closures" element={<StoreAdminClosures />} />
      </Route>

      {/* ── Espace Admin (system_manager) ────────────────────────────────── */}
      <Route
        element={
          <RoleGuard allowedRoles={[AUTH_ROLES.SYSTEM_MANAGER]}>
            <AdminLayout onglets={ONGLETS_PATRON} />
          </RoleGuard>
        }
      >
        {/* Dessinés par la coquille, qui les garde d'un onglet à l'autre. */}
        {ONGLETS_PATRON.map(({ path }) => <Route key={path} path={path} element={null} />)}
        <Route path="/admin/tableau-de-bord/:storeId" element={<PatronJourneeBoutique />} />
        {/* ⚠ DÉCLARÉE AVANT LA REDIRECTION `/admin/clients` CI-DESSOUS. Les deux
            chemins sont en fait sans ambiguïté pour react-router v6 (celui-ci
            porte deux segments de plus, dont un dynamique, donc seule une URL
            qui les a tous les deux peut l'atteindre) — mais la placer après
            la redirection la rendrait fragile au premier refactor qui
            transformerait `/admin/clients` en route imbriquée (`*`). */}
        <Route path="/admin/clients/:clientId/historique" element={<PatronHistoriqueClient />} />
        {/* Les huit écrans de supervision sont supprimés. Leurs adresses
            redirigent plutôt que de tomber en 404 : un signet ou un raccourci
            PWA doit toujours mener quelque part. Même raisonnement qu'à la
            racine de l'espace boutique, plus haut dans ce fichier. */}
        <Route path="/admin/stores" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/users" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/dealer" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/dealer-inventory" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/clients" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/history" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/reports" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/profile" element={<Navigate to="/admin" replace />} />
      </Route>

      {/* ── Espace Dealer ─────────────────────────────────────────────────── */}
      <Route
        element={
          <RoleGuard allowedRoles={[AUTH_ROLES.DEALER]}>
            <DealerLayout />
          </RoleGuard>
        }
      >
        <Route path="/dealer" element={<DealerDashboard />} />
        <Route path="/dealer/stores" element={<DealerStores />} />
        <Route path="/dealer/requests" element={<DealerRequests />} />
        <Route path="/dealer/requests/new" element={<NewDealerRequest />} />
        <Route path="/dealer/transfers" element={<DealerTransfers />} />
        <Route path="/dealer/history" element={<DealerHistory />} />
        <Route path="/dealer/profile" element={<DealerProfile />} />
      </Route>

      {/* ── Le téléphone qui mesure la position de la boutique ───────────────
          PUBLIQUE, SANS COMPTE : ouverte en scannant le QR code du PC. Le
          jeton de l'adresse est la seule clé (spec 2026-12-13). */}
      <Route path="/position/:jeton" element={<MesurePosition />} />

      {/* ── Fallback ──────────────────────────────────────────────────────── */}
      <Route path="*" element={<RoleBasedRedirect />} />
      </Routes>
      </Suspense>
    </>
  )
}

function App() {
  useEffect(() => {
    document.title = APP_FULL_NAME
  }, [])

  return (
    <Router>
      <AuthProvider>
        <ThemeProvider>
          <EnvoisProvider>
            <NetworkConfigProvider>
              <ClientsProvider>
                <TransactionsProvider>
                  <ErrorBoundary>
                    {/* Les demandes des agents : une écoute pour toute la
                        session, que le compteur de la barre lit sur chaque écran. */}
                    <DemandesAgentProvider>
                      <AppContent />
                    </DemandesAgentProvider>
                  </ErrorBoundary>
                </TransactionsProvider>
              </ClientsProvider>
            </NetworkConfigProvider>
          </EnvoisProvider>
        </ThemeProvider>
      </AuthProvider>
    </Router>
  )
}

export default App

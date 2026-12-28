import { useEffect, useRef } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Users, Store, LayoutDashboard } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ADMIN_NAV_ITEMS } from '../constants/navigation'
import { APP_NAME } from '../constants/branding'
import { abonnerReseau } from '../services/reseauEnDirect.js'
import { useEcranDuTelephone } from '../hooks/useEcranDuTelephone.js'
import OngletsGardes, { ongletDe } from '../components/patron/OngletsGardes.jsx'

/**
 * Le poste du patron — un en-tête, le contenu, trois onglets en pied
 * (Clients, Boutiques, Tableau de bord depuis la spec 2026-12-15).
 *
 * ⚠ LA BARRE LATÉRALE A ÉTÉ RETIRÉE, PAS REPLIÉE. Elle existait pour naviguer
 *   entre neuf destinations ; avec deux, elle coûte un bouton hamburger, un
 *   overlay et un geste avant d'atteindre quoi que ce soit. Les onglets en pied
 *   sont à portée du pouce, qui est la seule main disponible quand on consulte
 *   une fiche en parlant au téléphone.
 *
 * ⚠ LA COQUILLE SE CALE SUR LA HAUTEUR VISIBLE, PAS SUR `100vh`. Elle portait
 *   `min-h-screen` ; sur un téléphone, `100vh` est la hauteur de l'écran SANS la
 *   barre d'adresse, donc la coquille dépassait d'une soixantaine de pixels et
 *   les onglets tombaient sous le pli — il fallait faire défiler la page entière
 *   pour atteindre le pouce qu'on prétendait servir. `100dvh` suit la barre
 *   d'adresse. Et c'est une HAUTEUR : un `min-height` laisserait la coquille
 *   grandir avec son contenu et repousserait le pied dehors malgré le `dvh`.
 *   Le repli `h-screen` reste pour les navigateurs sans `dvh` (Chrome < 108),
 *   où une déclaration isolée serait ignorée et `height` retomberait sur `auto`.
 *   Verrouillé par TC-266-10.
 *
 * ⚠ CONTRAT DE DÉFILEMENT : `<main>` ne défile PAS (`overflow-hidden`), parce
 *   que l'en-tête et les onglets doivent rester fixes au pouce — c'est l'argument
 *   même de ce lot. Chaque page montée dans l'`<Outlet>` ci-dessous est donc
 *   responsable de son propre conteneur défilant (`min-h-0 flex-1 overflow-auto`
 *   ou équivalent) et de ses propres marges internes. Ajouter `overflow-y-auto`
 *   ici créerait un double défilement dès qu'une page pose le sien — ne le fais
 *   pas. Le brief de la tâche 4 (`PatronClients`) prévoit déjà ce conteneur
 *   (`min-h-0 flex-1 overflow-auto`) ; la coquille actuelle n'en a pas besoin,
 *   un `<div>` vide n'a rien à faire défiler.
 *
 * ⚠ PAS DE MOTIF ARIA ONGLETS (`role="tablist"`/`role="tab"`). Les deux vrais
 *   tablists du dépôt (`CollaborationsPanel.jsx`, `Historique.jsx`) associent
 *   toujours `role="tab"` à `aria-selected`, un panneau et une navigation au
 *   clavier par flèches. En poser la moitié ici promettrait aux lecteurs
 *   d'écran une navigation qui n'existe pas. Ce sont des liens de routage : un
 *   simple `<nav>` nommé, avec des `NavLink` qui annoncent déjà la destination
 *   active via `aria-current="page"`.
 */

const AUCUN = []

/** La marque, en blanc sur le bandeau : sur ordinateur seulement, la place ne manque pas. */
const Marque = () => (
  <svg aria-hidden="true" width="41" height="28" viewBox="0 0 35 24" fill="currentColor" className="hidden flex-none text-white ordi:block">
    <path d="M0 14h9v10H0zM26 0h9v24h-9zM13 24V12l4.500-3L22 12v12zM13 9V4l4.500-3L22 4v5l-4.500-3z" />
  </svg>
)

const ICONES = { '/admin': Users, '/admin/boutiques': Store, '/admin/tableau-de-bord': LayoutDashboard }

/**
 * @param {{ onglets?: Array<{ path: string, element: React.ReactNode }> }} props
 *   les écrans des onglets, gardés en place (`OngletsGardes`). Leurs routes
 *   n'ont alors pas d'élément ; les autres pages passent par l'`Outlet`.
 */
function AdminLayout({ onglets = AUCUN }) {
  const { logout, userProfile } = useAuth()
  const { pathname } = useLocation()
  const contenu = useRef(null)
  useEcranDuTelephone()
  // Tenu ici, pas par un onglet : passer aux Clients et revenir ne ferme pas les
  // écoutes, et les Boutiques se retrouvent à jour. La coquille n'affiche rien du
  // réseau : elle n'a pas à se redessiner quand il bouge.
  useEffect(() => abonnerReseau(() => {}), [])

  // Sa position étant gardée, un onglet ne revient plus seul en haut : le
  // toucher quand il est déjà ouvert y ramène, comme dans une app.
  const remonter = (path) => {
    if (ongletDe(onglets, pathname)?.path !== path) return
    for (const el of contenu.current.querySelectorAll(`[data-onglet="${path}"] *`)) {
      if (el.scrollTop > 0) el.scrollTop = 0
    }
  }

  return (
    <div
      className="flex h-screen supports-[height:100dvh]:h-[100dvh] flex-col bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      data-testid="admin-layout"
    >
      <header className="flex flex-none items-center justify-between gap-3 bg-brand-500 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] ordi:justify-start ordi:bg-tete ordi:px-(--marge-page) ordi:py-3">
        <Marque />
        <div className="min-w-0">
          <p className="truncate text-lg font-extrabold leading-tight text-white">{APP_NAME}</p>
          {userProfile?.name && (
            <p className="truncate text-sm text-brand-200 ordi:text-white/80">{userProfile.name}</p>
          )}
        </div>
        {/* Un patron âgé sur téléphone (spec 2026-12-21-disposition-patron) :
            des mots en 14 px au moins, un bouton de 48 px. */}
        <button
          type="button"
          onClick={logout}
          className="flex min-h-12 flex-none items-center rounded-lg border border-white/30 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ordi:ml-auto ordi:rounded-xl ordi:px-[21px] ordi:text-base"
        >
          Se déconnecter
        </button>
      </header>

      <main ref={contenu} className="min-h-0 flex-1 overflow-hidden">
        <OngletsGardes onglets={onglets} />
      </main>

      <nav
        aria-label="Navigation patron"
        // Un appui long ouvrait le menu du navigateur (« Copier le lien »…).
        onContextMenu={(e) => e.preventDefault()}
        className="grid flex-none select-none grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] ordi:flex ordi:justify-center ordi:gap-2 ordi:p-2"
      >
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icone = ICONES[item.path] ?? Users
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/admin'}
              onClick={() => remonter(item.path)}
              draggable={false}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-1 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:w-[233px] ordi:gap-0.5 ordi:rounded-xl ${
                  isActive ? 'font-extrabold text-brand-500 ordi:bg-canvas' : 'font-semibold text-ink-muted ordi:font-normal ordi:hover:bg-surface-2'
                }`
              }
            >
              <Icone className="h-6 w-6" aria-hidden="true" />
              {item.name}
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}

export default AdminLayout

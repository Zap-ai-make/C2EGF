import { Activity, Suspense, useEffect, useState } from 'react'
import { Outlet, matchPath, useLocation } from 'react-router-dom'

/**
 * Les onglets du patron, gardés en place (spec 2026-12-28-patron-instantane §4) :
 * passer de l'un à l'autre retrouve la saisie, la position et le contenu, sans
 * écran vide.
 *
 * ⚠ UN ONGLET CACHÉ N'ÉCOUTE RIEN. `Activity` ferme ses effets, donc ses
 *   lectures, et les rouvre au retour : garder trois onglets ne coûte pas trois
 *   fois les lectures. Conséquence : ce qu'un onglet tient d'une horloge ou d'un
 *   signal du téléphone a pu changer sans lui. Ces crochets se remettent à
 *   l'heure en rouvrant (`usePeriodeReseau`, `useMaintenant`, `useEnLigne`), et
 *   ses fenêtres se ferment en partant (`useAuDepart`).
 * ⚠ LES ONGLETS PAS ENCORE VISITÉS SE DESSINENT AU REPOS, une fois l'écran
 *   d'ouverture servi : le premier toucher les trouve prêts.
 *
 * Les autres pages (un client, la journée d'une boutique) passent par l'`Outlet`.
 */

/** Le temps laissé à l'écran d'ouverture avant de préparer les autres. */
export const REPOS_MS = 2_500

const Attente = () => <p role="status" className="px-6 py-12 text-center text-base text-ink-muted">Chargement…</p>

/** L'onglet de cette adresse exacte, ou `undefined` pour une page qui n'en est pas un. */
export const ongletDe = (onglets, pathname) => onglets.find(({ path }) => matchPath({ path, end: true }, pathname))

function auRepos(geste) {
  let repos
  const minuteur = setTimeout(() => {
    // Safari n'a pas `requestIdleCallback` : l'attente seule suffit alors.
    if (window.requestIdleCallback) repos = window.requestIdleCallback(geste, { timeout: 2_000 })
    else geste()
  }, REPOS_MS)
  return () => {
    clearTimeout(minuteur)
    if (repos) window.cancelIdleCallback(repos)
  }
}

/**
 * @param {{ onglets: Array<{ path: string, element: React.ReactNode, preparer?: () => Promise<unknown> }> }} props
 *   `preparer` : ce que l'onglet doit avoir lu avant d'être dessiné en avance.
 */
function OngletsGardes({ onglets }) {
  const { pathname } = useLocation()
  const actif = ongletDe(onglets, pathname)?.path
  const [dessines, setDessines] = useState([])
  if (actif && !dessines.includes(actif)) setDessines([...dessines, actif])

  useEffect(() => {
    let vivant = true
    const dessiner = (path) => {
      if (vivant) setDessines((deja) => (deja.includes(path) ? deja : [...deja, path]))
    }
    const annuler = auRepos(() => {
      for (const { path, preparer } of onglets) {
        // Une préparation en échec se dira sur l'onglet, à son ouverture.
        Promise.resolve(preparer?.()).catch(() => {}).then(() => dessiner(path))
      }
    })
    return () => {
      vivant = false
      annuler()
    }
  }, [onglets])

  return (
    <>
      {onglets.filter(({ path }) => dessines.includes(path)).map(({ path, element }) => (
        <Activity key={path} mode={path === actif ? 'visible' : 'hidden'}>
          <div data-onglet={path} className="h-full">
            <Suspense fallback={<Attente />}>{element}</Suspense>
          </div>
        </Activity>
      ))}
      <Suspense fallback={<Attente />}><Outlet /></Suspense>
    </>
  )
}

export default OngletsGardes

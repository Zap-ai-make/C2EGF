import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useClients } from '../../hooks/useClients'

/**
 * « Déplacer vers cette fiche » (spec 2026-12-06), sous l'alerte de doublon :
 * la SIM tapée est sur la fiche d'une autre personne, et passe sur celle-ci
 * d'un clic.
 *
 * ⚠ LE CLIC SUFFIT. Pas de confirmation de plus : ce qui part est dit avant,
 *   y compris la fiche qui disparaîtra avec sa dernière SIM. Le geste part par
 *   la file (`commandeSim`), sans connexion s'il le faut.
 *
 * ⚠ LE PARENT GARDE L'ÉTAT « DÉPLACÉE ». Une fois la SIM passée, elle est une
 *   SIM de la fiche ouverte : le porteur disparaît, et ce composant avec lui.
 *   `onDeplacee` reçoit de quoi afficher `SimDeplacee` à sa place.
 *
 * @param {{porteur: {fiche: object, sim: object, derniere: boolean}, ficheId: string,
 *   sim?: {localite?: string, agentCommercial?: string}, onDeplacee: (deplacee: {code: string, nom: string}) => void}} props
 *   `sim` : ce que la caissière a tapé ; la localité et le commercial remplacent ceux de la SIM.
 */

export const nomDeFiche = (fiche) => `${fiche?.nom ?? ''} ${fiche?.prenom ?? ''}`.trim() || 'une fiche sans nom'

/** « à la fiche de OUEDRAOGO Awa », ou « à une fiche sans nom » — l'élision se décide ici. */
export const aLaFicheDe = (fiche) => {
  const nom = `${fiche?.nom ?? ''} ${fiche?.prenom ?? ''}`.trim()
  return nom ? `à la fiche de ${nom}` : 'à une fiche sans nom'
}

function DeplacerSim({ porteur, ficheId, sim, onDeplacee }) {
  const { commandeSim } = useClients()
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)
  const nom = nomDeFiche(porteur.fiche)

  const deplacer = async () => {
    setEnCours(true)
    setErreur(null)
    try {
      await commandeSim({
        action: 'deplacer',
        clientId: ficheId,
        sourceId: porteur.fiche.id,
        sourceSimId: porteur.sim.id,
        sim: { localite: sim?.localite ?? '', agentCommercial: sim?.agentCommercial ?? '' },
      })
      onDeplacee({ code: porteur.sim.codeAgent || porteur.sim.numeroAgent, nom })
    } catch (e) {
      setErreur(e?.message || 'La SIM n’a pas pu être déplacée.')
      setEnCours(false)
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {porteur.derniere && <p className="text-sm text-ink-muted">La fiche de {nom} sera supprimée.</p>}
      <button
        type="button"
        onClick={deplacer}
        disabled={enCours}
        className="rounded border border-brand-500 px-3 py-1.5 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        {enCours ? 'Déplacement…' : 'Déplacer vers cette fiche'}
      </button>
      {erreur && <p role="alert" className="text-sm font-medium text-outflow">{erreur}</p>}
    </div>
  )
}

/**
 * La SIM qui vient d'arriver : elle glisse depuis la fiche qu'elle quitte.
 * Sans mouvement (réglage du système), elle apparaît simplement.
 *
 * ⚠ ELLE PREND LE FOCUS. Le bouton cliqué a disparu avec le porteur : sans
 *   cela, le focus tomberait sur la page. `role="status"` l'annonce aux
 *   lecteurs d'écran.
 */
export function SimDeplacee({ code, nom }) {
  const ref = useRef(null)
  // Au rendu même (layout), pas après : le focus ne passe jamais par la page.
  useLayoutEffect(() => { ref.current?.focus() }, [])
  return (
    <p
      ref={ref}
      role="status"
      tabIndex={-1}
      data-testid="sim-deplacee"
      className="inline-flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-lg border border-success bg-success-soft px-3 py-2 text-sm font-medium text-success motion-safe:animate-migration-sim"
    >
      <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
      SIM {code} déplacée depuis la fiche de {nom}.
    </p>
  )
}

export default DeplacerSim

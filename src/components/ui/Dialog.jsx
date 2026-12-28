import { useEffect, useRef, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { annoncerFenetre } from '../../services/retourTelephone.js'
import { surOrdinateurDuPatron, useOrdinateurDuPatron } from '../../hooks/useOrdinateurDuPatron.js'

/**
 * Dialog — la modale accessible qui manquait.
 *
 * POURQUOI UN COMPOSANT DE PLUS
 * ─────────────────────────────
 * Sept écrans posent déjà un `role="dialog"`, chacun avec son propre calque,
 * son propre `Escape`, son propre bouton de fermeture. Aucun ne PIÈGE LE FOCUS.
 * Sans piège, la tabulation sort de la modale et va parcourir la page derrière
 * le voile : le lecteur d'écran annonce des boutons invisibles, et l'on peut
 * déclencher une action qu'on ne voit pas. DESIGN.md §11 l'exige explicitement.
 *
 * Ce composant existe donc pour être le seul endroit où cette mécanique est
 * écrite — les dialogues des dettes l'utilisent, et les sept autres écrans
 * pourront y venir sans que ce lot les réécrive.
 *
 * CE QU'IL FAIT, ET QUE LES SEPT AUTRES NE FONT PAS
 * ────────────────────────────────────────────────
 *   • il déplace le focus DANS la modale à l'ouverture ;
 *   • il l'y retient, en bouclant de la dernière cible à la première ;
 *   • il le REND à l'élément qui l'avait, à la fermeture — sinon on repart en
 *     haut de la page, et au clavier on a tout perdu ;
 *   • il rend le fond inerte pour les technologies d'assistance.
 *
 * CE QU'IL NE FAIT PAS
 * ────────────────────
 * Fermer sur clic du voile. Ces dialogues-ci portent des montants d'argent : un
 * clic à côté effacerait une saisie sans confirmation. Fermer reste un geste
 * explicite — le bouton, ou Échap.
 */

const CIBLES_FOCUSABLES = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',')

/**
 * ⚠ `largeur` est OPTIONNELLE et vaut `max-w-md`, la valeur d'origine : les
 *   deux écrans qui posaient déjà un `Dialog` ne bougent pas d'un pixel. Elle
 *   existe parce qu'un dialogue de saisie (deux champs) et un dialogue de
 *   lecture (un tableau de quatre colonnes) n'ont pas la même largeur utile —
 *   à `max-w-md`, la dernière colonne du second sortait du cadre, et c'était
 *   celle qu'on venait chercher.
 */
/**
 * `cote` ancre le panneau à droite, sur toute la hauteur, au lieu de le centrer.
 *
 * ⚠ C'EST UNE VARIANTE, PAS UN SECOND COMPOSANT. Le piège à focus, la fermeture
 *   par Échap, `aria-modal` et la restauration du focus sont ici et doivent le
 *   rester : un panneau latéral écrit à côté les réimplémenterait, et en
 *   oublierait une partie.
 */
/**
 * `bas` pose le panneau au bas de l'écran, sur toute la largeur — la fenêtre
 * qu'un téléphone ouvre sous le pouce (le crédit d'une boutique, côté patron).
 * `fermerEnClair` écrit « Fermer » au lieu de la croix : un patron âgé cherche
 * un mot, pas un pictogramme. Même variante que `cote`, mêmes garanties.
 * `icone` pose une tuile devant le titre (la flèche du crédit, chantier 6) ;
 * sans elle, l'en-tête est celui d'avant.
 */
/**
 * Sur l'ordinateur du patron (`ordi:`, index.css), toutes s'ouvrent au milieu de
 * l'écran, à la même largeur, et « Fermer » s'y écrit. Celle qu'on ne fait que lire
 * (`bas`) se ferme aussi d'un clic à côté ; une saisie, jamais (voir l'en-tête).
 */
/**
 * Les fenêtres ouvertes, la plus récente en dernier.
 *
 * ⚠ SEULE CELLE DU DESSUS ÉCOUTE LE CLAVIER. Chaque fenêtre écoute le document
 *   entier : empilées (le formulaire client au-dessus de la transaction), un
 *   Échap les fermait toutes, et la transaction en cours de saisie partait avec.
 */
const pile = []
// Le panneau de chaque fenêtre ouverte : celle du dessous reçoit le focus quand
// l'élément d'origine de celle du dessus a disparu.
const panneauxOuverts = new Map()

function Dialog({ open, onClose, title, description, children, footer, testId, largeur = 'max-w-md', spacious = false, cote = false, bas = false, fermerEnClair = false, icone = null }) {
  const ordinateur = useOrdinateurDuPatron()
  const panneau = useRef(null)
  const corps = useRef(null)
  const focusPrecedent = useRef(null)
  const restoreBackground = useRef(null)
  const jeton = useRef(Symbol('dialog'))
  // ⚠ `onClose` DANS UNE RÉFÉRENCE, PAS DANS LES DÉPENDANCES (relecture du lot
  //   E3). Recréé à chaque rendu chez une fenêtre du dessous, il relançait
  //   l'effet du clavier, qui la remettait au-dessus de la pile : Échap
  //   refermait alors toute la saisie (UI-07).
  const surFermeture = useRef(onClose)
  surFermeture.current = onClose
  const titleId = useId()
  const descriptionId = useId()

  const cibles = useCallback(
    () => [...(panneau.current?.querySelectorAll(CIBLES_FOCUSABLES) ?? [])],
    [],
  )

  // Ouverture : on retient d'où l'on vient, et on entre.
  useEffect(() => {
    if (!open) return undefined
    const moi = jeton.current
    focusPrecedent.current = document.activeElement
    // ⚠ On entre par le CONTENU, pas par la première cible du panneau.
    //   Dans l'ordre du DOM, la première cible est la croix de fermeture : elle
    //   est dans l'en-tête, au-dessus. Ouvrir « Déclarer un remboursement » pour
    //   poser le curseur sur « Fermer » oblige à tabuler avant de saisir, et
    //   place la sortie sous la touche Entrée. Le champ d'abord ; la croix reste
    //   dans le cycle, elle n'en est plus l'entrée.
    const premiere = corps.current?.querySelector(CIBLES_FOCUSABLES)
      ?? cibles()[0]
      ?? panneau.current
    // Sur l'ordinateur du patron, sans défiler : Détails s'ouvrait déjà descendue
    // sur le « Supprimer » de sa première SIM.
    premiere?.focus?.({ preventScroll: surOrdinateurDuPatron() })
    return () => {
      restoreBackground.current?.()
      // Rendre le focus est la moitié du contrat : sans ça, refermer renvoie en
      // haut du document et le parcours au clavier est perdu.
      // ⚠ L'ORIGINE A PU DISPARAÎTRE (audit du 14 décembre, UI-09) : le
      //   « Retirer » d'une SIM part avec elle. Le focus va alors à la fenêtre
      //   restée dessous, pas à la page.
      const precedent = focusPrecedent.current
      if (precedent?.isConnected) precedent.focus?.()
      else panneauxOuverts.get([...pile].reverse().find((autre) => autre !== moi))?.focus?.()
    }
  }, [open, cibles])

  useEffect(() => {
    if (!open) return undefined
    const moi = jeton.current
    pile.push(moi)
    panneauxOuverts.set(moi, panneau.current)
    const surTouche = (e) => {
      if (pile[pile.length - 1] !== moi) return
      if (e.key === 'Escape') {
        surFermeture.current?.()
        return
      }
      if (e.key !== 'Tab') return
      const liste = cibles()
      if (liste.length === 0) {
        e.preventDefault()
        return
      }
      const premier = liste[0]
      const dernier = liste[liste.length - 1]
      // Le piège : on ne laisse jamais la tabulation franchir les bords.
      if (e.shiftKey && document.activeElement === premier) {
        e.preventDefault()
        dernier.focus()
      } else if (!e.shiftKey && document.activeElement === dernier) {
        e.preventDefault()
        premier.focus()
      }
    }
    document.addEventListener('keydown', surTouche)
    return () => {
      document.removeEventListener('keydown', surTouche)
      const place = pile.lastIndexOf(moi)
      if (place !== -1) pile.splice(place, 1)
      panneauxOuverts.delete(moi)
    }
  }, [open, cibles])

  // Le « retour » du téléphone la ferme, dans l'espace du patron (retourTelephone.js).
  useEffect(() => (open ? annoncerFenetre(() => surFermeture.current?.()) : undefined), [open])

  useEffect(() => {
    if (!open || !panneau.current) return undefined
    const restored = []
    let activeBranch = panneau.current.parentElement

    while (activeBranch?.parentElement && activeBranch.parentElement !== document.documentElement) {
      for (const sibling of activeBranch.parentElement.children) {
        if (sibling === activeBranch) continue
        restored.push({
          element: sibling,
          inert: sibling.inert,
          inertAttribute: sibling.hasAttribute('inert'),
          ariaHidden: sibling.getAttribute('aria-hidden'),
        })
        sibling.inert = true
        sibling.setAttribute('inert', '')
        sibling.setAttribute('aria-hidden', 'true')
      }
      activeBranch = activeBranch.parentElement
      if (activeBranch === document.body) break
    }

    const restore = () => {
      restored.forEach(({ element, inert, inertAttribute, ariaHidden }) => {
        element.inert = inert
        if (!inertAttribute) element.removeAttribute('inert')
        if (ariaHidden === null) element.removeAttribute('aria-hidden')
        else element.setAttribute('aria-hidden', ariaHidden)
      })
    }
    restoreBackground.current = restore
    return () => {
      restore()
      if (restoreBackground.current === restore) restoreBackground.current = null
    }
  }, [open])

  if (!open) return null

  const titre = (
    <div className="min-w-0">
      <h2 id={titleId} className={`${bas ? 'text-xl font-extrabold text-brand-500 ordi:text-ink' : `${spacious ? 'text-2xl' : 'text-base'} font-semibold text-ink`}`}>{title}</h2>
      {description && <p id={descriptionId} className={`mt-0.5 ${spacious ? 'text-base' : 'text-sm'} text-ink-muted`}>{description}</p>}
    </div>
  )

  /**
   * LE DIALOGUE SORT DE L'ARBRE OU IL EST ÉCRIT.
   *
   * Un `position: fixed` ne se règle sur la FENÊTRE que si aucun ancêtre ne
   * s'interpose. Or `transform`, `filter`, `perspective`, `contain` — et
   * `backdrop-filter` — font de l'élément qui les porte un BLOC CONTENEUR pour
   * ses descendants fixés : `inset-0` se résout alors sur lui.
   *
   * C'est exactement ce qui est arrivé au panneau d'aide. La barre de navigation
   * porte `backdrop-blur-sm` (themes.js) ; le dialogue monté dedans s'est replié
   * en une bande de la hauteur de la barre, voile compris.
   *
   * Le portail supprime la question au lieu d'y répondre : un dialogue ne doit
   * pas dépendre de l'endroit d'où on l'appelle. Aujourd'hui c'est un flou
   * d'arrière-plan ; demain ce sera un `transform` posé ailleurs, et personne
   * ne fera le lien. Le piège à focus et la restitution continuent de marcher :
   * ils travaillent sur des références, pas sur la place dans l'arbre.
   */
  return createPortal(
    <div
      onClick={bas && ordinateur ? (e) => { if (e.target === e.currentTarget) onClose?.() } : undefined}
      className={`fixed inset-0 z-50 flex bg-black/40 ${bas ? 'items-end justify-center' : 'items-center justify-center p-4'} ordi:items-center ordi:p-[34px]`}
    >
      <div
        ref={panneau}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        data-testid={testId}
        className={cote
          ? `fixed inset-y-0 right-0 z-50 flex w-full ${largeur} flex-col overflow-hidden bg-surface shadow-xl focus:outline-none ordi:static ordi:max-h-full ordi:max-w-[610px] ordi:rounded-2xl`
          : bas
            ? `flex max-h-[85vh] w-full ${largeur} flex-col overflow-hidden rounded-t-2xl bg-surface shadow-xl focus:outline-none ordi:max-h-full ordi:max-w-[610px] ordi:rounded-2xl`
            : `max-h-full w-full ${largeur} overflow-y-auto rounded-xl border border-line bg-surface shadow-xl focus:outline-none ordi:max-w-[610px] ordi:rounded-2xl ordi:border-0`}
      >
        <div className={`flex items-start justify-between gap-4 ${bas ? 'px-4 pt-4 pb-2' : `border-b border-line ${spacious ? 'px-7 py-5' : 'px-5 py-4'}`} ordi:border-b-0 ordi:px-[21px] ordi:pt-[21px] ordi:pb-[13px]`}>
          {icone ? <div className="flex min-w-0 items-center gap-3">{icone}{titre}</div> : titre}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            /* La croix est encadrée : posée nue, elle se lisait comme une
               décoration de l'en-tête plutôt que comme la sortie. Le cadre lui
               donne une cible franche, au doigt comme à l'œil. */
            className={`${fermerEnClair
              ? 'min-h-12 flex-none rounded-lg border border-line px-4 text-[15px] font-bold text-ink hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
              : '-mr-1 rounded-md border border-line p-1.5 text-ink-muted transition-colors hover:bg-brand-50 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:mr-0 ordi:min-h-12 ordi:flex-none ordi:font-semibold ordi:text-ink'} ordi:rounded-xl ordi:px-[21px] ordi:text-base`}
          >
            {fermerEnClair || ordinateur ? 'Fermer' : <X className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />}
          </button>
        </div>

        <div
          ref={corps}
          /* ⚠ `min-h-0` N'EST PAS DÉCORATIF. Un flex-item garde `min-height:auto`
             et refuse de se réduire sous la taille de son contenu : sans lui, le
             corps déborde du panneau et se fait couper net par son
             `overflow-hidden`, sans barre de défilement. Ce qui dépasse devient
             inatteignable — y compris le pied de page et ses boutons. */
          className={`${bas ? 'min-h-0 overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]' : `${spacious ? 'px-7 py-5' : 'px-5 py-4'} ${cote ? 'min-h-0 overflow-y-auto' : ''}`} ordi:px-[21px] ordi:pt-1 ordi:pb-[21px]`}
        >
          {children}
        </div>

        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-brand-50 px-5 py-3 ordi:gap-[13px] ordi:border-t-0 ordi:bg-surface ordi:px-[21px] ordi:pt-0 ordi:pb-[21px]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default Dialog

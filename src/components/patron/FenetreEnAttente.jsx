import { useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import Dialog from '../ui/Dialog.jsx'
import { lireEnAttenteBoutique } from '../../services/enAttenteBoutiqueService.js'
import { SEUILS_RETARD_MS, ageCourt, regrouperEnAttente } from '../../utils/enAttenteBoutique.js'
import { formatCurrency } from '../../utils/formatCurrency.js'
import { useMaintenant } from '../../hooks/useMaintenant.js'
import { useNonTermineesDe, useReseauEnDirect } from '../../hooks/useReseauEnDirect.js'
import { pluriel } from '../tableauDeBord/format.js'
import Montant from './Montant.jsx'

/**
 * La fenêtre que le patron ouvre en touchant « Crédit » ou « Retraits non
 * payés » sur la carte d'une boutique : chez qui est l'argent, et depuis quand.
 *
 * Lisible d'un coup d'œil (spec 2026-12-22-boutiques-actives §1, maquette) : une
 * phrase qui dit qui doit à qui, le total en gros sur un bandeau de couleur —
 * bleu pour le crédit, brun pour les retraits, les couleurs des cases —, puis
 * les agents « En retard » en rouge, avant les « Récents ».
 *
 * ⚠ ELLE MONTRE CE QUE L'ONGLET A DÉJÀ LU (`reseauEnDirect.js`) : aucune attente,
 *   aucune lecture, et une opération réglée en boutique la met à jour ouverte.
 * ⚠ TANT QUE LE DIRECT N'A PAS RÉPONDU, elle lit les non terminées de cette
 *   boutique seule, une lecture par opération.
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À « RIEN EN ATTENTE » : en vol, en échec et hors
 *   connexion se disent. « Rien en attente » n'est dit que d'une liste lue.
 * ⚠ UNE RÉPONSE EN RETARD NE S'ÉCRIT PAS DANS LA FENÊTRE SUIVANTE : chaque
 *   lecture porte la clé de la fenêtre qui l'a demandée (boutique, sens, essai).
 *
 * @param {{storeId: string, nom: string} | null} boutique  ouverte quand non nulle
 * @param {'depot'|'retrait'} sens
 */

const THEMES = {
  depot: {
    titre: 'Crédit',
    phrase: (n) => (n > 1 ? `${n} agents doivent à la boutique` : '1 agent doit à la boutique'),
    retard: 'En retard · plus d’un jour',
    recents: 'Récents · moins d’un jour',
    Icone: ArrowDownLeft,
    tuile: 'bg-brand-100 text-brand-400',
    bandeau: 'from-brand-400 to-brand-500 ordi:bg-brand-500',
    filet: 'border-l-brand-400',
    point: 'bg-brand-400',
  },
  retrait: {
    titre: 'Retraits non payés',
    phrase: (n) => `La boutique doit payer ${pluriel(n, 'agent', 'agents')}`,
    retard: 'En retard · plus de 2 h',
    recents: 'Récents · moins de 2 h',
    Icone: ArrowUpRight,
    tuile: 'bg-outflow-soft text-outflow',
    bandeau: 'from-outflow to-outflow-deep ordi:bg-outflow-deep',
    filet: 'border-l-outflow',
    point: 'bg-outflow',
  },
}

function Reessayer({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500 focus-visible:outline-2 focus-visible:outline-brand-400"
    >
      Réessayer
    </button>
  )
}

/** Un groupe d'agents, sous son titre ; rien quand il est vide. */
function Groupe({ id, titre, agents, enRetard, theme }) {
  if (agents.length === 0) return null
  return (
    <section aria-labelledby={id} className="mt-4">
      <h3 id={id} className={`mb-2 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide ordi:normal-case ordi:tracking-normal ${enRetard ? 'text-danger' : 'text-ink-muted ordi:text-ink'}`}>
        <span aria-hidden="true" className={`h-2.5 w-2.5 flex-none rounded-full ${enRetard ? 'bg-danger' : theme.point}`} />
        {titre}
      </h3>
      <ul className="flex flex-col gap-2">
        {agents.map((a) => (
          <li
            key={a.cle}
            className={`flex items-center gap-3 rounded-2xl border border-l-[6px] py-3 pr-3 pl-3.5 ${
              enRetard ? 'border-danger-soft border-l-danger bg-danger-soft/40 ordi:bg-danger-soft' : `border-brand-100 ${theme.filet} bg-surface ordi:bg-surface-2`
            } ordi:rounded-xl ordi:border-0 ordi:px-[13px]`}
          >
            <div className="min-w-0 flex-1">
              <p className="break-words text-[17px] font-bold text-ink ordi:text-base">{a.nom}</p>
              {(a.code || a.operations > 1) && (
                <p className="mt-0.5 text-sm text-ink-muted">
                  {[a.code && `Code ${a.code}`, a.operations > 1 && `${a.operations} opérations`].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            <div className="flex flex-none flex-col items-end gap-1">
              <p className="whitespace-nowrap text-lg font-extrabold tabular-nums text-ink"><Montant>{formatCurrency(a.reste)}</Montant></p>
              {a.depuisMs !== null && (
                <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-bold ordi:bg-transparent ordi:px-0 ordi:py-0 ordi:text-sm ${enRetard ? 'bg-danger-soft text-danger' : 'bg-canvas text-ink-muted ordi:font-normal'}`}>
                  {ageCourt(a.depuisMs)}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function FenetreEnAttente({ boutique, sens, onClose }) {
  const [lecture, setLecture] = useState(null)
  const [essai, setEssai] = useState(0)
  const storeId = boutique?.storeId
  const cle = storeId ? `${storeId}|${sens}|${essai}` : null
  const direct = useNonTermineesDe(storeId)
  const { sansServeur } = useReseauEnDirect()
  const heure = useMaintenant()
  const aLire = cle !== null && direct === null

  useEffect(() => {
    if (!aLire) return undefined
    let vivant = true
    lireEnAttenteBoutique(storeId)
      .then((r) => { if (vivant) setLecture({ cle, ...r, maintenant: Date.now() }) })
      .catch(() => { if (vivant) setLecture({ cle, erreur: true }) })
    return () => { vivant = false }
  }, [aLire, cle, storeId])

  const theme = THEMES[sens] ?? THEMES.depot
  const lue = lecture?.cle === cle ? lecture : null
  // Une liste reçue en direct est complète, même la connexion perdue depuis :
  // vide, elle dit « Rien en attente », sous l'avis de coupure.
  const vue = direct ? { lignes: direct, depuisServeur: true, maintenant: heure.getTime() } : lue
  const gardee = direct ? sansServeur : vue?.depuisServeur === false
  const relire = () => setEssai((n) => n + 1)
  const groupe = vue && !vue.erreur ? regrouperEnAttente(vue.lignes, sens, vue.maintenant) : null

  let corps
  if (!vue) {
    corps = <p role="status" className="py-6 text-base text-ink-muted">Lecture en cours…</p>
  } else if (vue.erreur) {
    corps = (
      <div className="flex flex-wrap items-center gap-3 py-6">
        <p className="text-base font-semibold text-ink">La liste n’a pas pu être lue</p>
        <Reessayer onClick={relire} />
      </div>
    )
  } else if (!vue.depuisServeur && groupe.agents.length === 0) {
    // Rien de CE SENS gardé sur l'appareil, et pas de réseau : ce n'est pas une
    // boutique sans crédit, c'est une liste qu'on n'a pas pu lire. Le cache
    // n'a souvent que la journée (la page de la boutique) — relecture finale, M-2.
    corps = (
      <div className="flex flex-wrap items-center gap-3 py-6">
        <p className="text-base font-semibold text-ink">Hors connexion : la liste n’a pas pu être lue.</p>
        <Reessayer onClick={relire} />
      </div>
    )
  } else {
    const { agents, total, illisibles } = groupe
    const seuil = SEUILS_RETARD_MS[sens] ?? SEUILS_RETARD_MS.depot
    const enRetard = agents.filter((a) => a.depuisMs !== null && a.depuisMs >= seuil)
    const recents = agents.filter((a) => !(a.depuisMs !== null && a.depuisMs >= seuil))
    corps = (
      <>
        {gardee && (
          <p role="alert" className="mb-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">
            Hors connexion : liste gardée sur cet appareil.
          </p>
        )}
        {agents.length === 0 ? (
          <p className="py-6 text-base text-ink-muted">Rien en attente</p>
        ) : (
          <>
            <div className={`rounded-2xl bg-linear-to-br px-4 py-4 text-white ordi:rounded-xl ordi:bg-none ordi:p-[21px] ${theme.bandeau}`}>
              <p className="text-base font-semibold text-white/90">{theme.phrase(agents.length)}</p>
              <p data-testid="fenetre-total" className="mt-1 whitespace-nowrap text-[32px] leading-tight ordi:text-2xl ordi:leading-tight font-extrabold tabular-nums">
                {formatCurrency(total)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {enRetard.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-sm font-bold text-danger">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-danger" />
                    {`${enRetard.length} en retard`}
                  </span>
                )}
                {recents.length > 0 && (
                  <span className="rounded-full bg-white/20 px-3 py-1 text-sm font-bold text-white ordi:bg-white/15">
                    {pluriel(recents.length, 'récent', 'récents')}
                  </span>
                )}
              </div>
            </div>
            <Groupe id={`retard-${sens}`} titre={theme.retard} agents={enRetard} enRetard theme={theme} />
            <Groupe id={`recents-${sens}`} titre={theme.recents} agents={recents} enRetard={false} theme={theme} />
          </>
        )}
        {illisibles > 0 && (
          <p className="mt-3 text-sm text-ink-muted">
            {illisibles > 1
              ? `${illisibles} opérations sans montant lisible ne sont pas comptées`
              : '1 opération sans montant lisible n’est pas comptée'}
          </p>
        )}
      </>
    )
  }

  const { Icone } = theme
  return (
    <Dialog
      open={Boolean(boutique)}
      onClose={onClose}
      title={theme.titre}
      description={boutique?.nom}
      testId="fenetre-en-attente"
      largeur="max-w-lg"
      bas
      fermerEnClair
      icone={(
        <span aria-hidden="true" className={`inline-flex h-12 w-12 flex-none items-center justify-center rounded-2xl ordi:rounded-xl ${theme.tuile}`}>
          <Icone className="h-6 w-6" strokeWidth={2.4} />
        </span>
      )}
    >
      {corps}
    </Dialog>
  )
}

export default FenetreEnAttente

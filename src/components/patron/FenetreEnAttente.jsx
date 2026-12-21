import { useEffect, useState } from 'react'
import Dialog from '../ui/Dialog.jsx'
import { lireEnAttenteBoutique } from '../../services/enAttenteBoutiqueService.js'
import { ANCIEN_MS, depuisEnClair, regrouperEnAttente } from '../../utils/enAttenteBoutique.js'
import { formatCurrency } from '../../utils/formatCurrency.js'
import { pluriel } from '../tableauDeBord/format.js'

/**
 * La fenêtre que le patron ouvre en touchant « Crédit » ou « Retraits non
 * payés » sur la carte d'une boutique : chez qui est l'argent, et depuis quand
 * (spec 2026-12-21-credit-et-tableau-patron §1 ; maquette validée).
 *
 * ⚠ ELLE LIT À L'OUVERTURE, PAS AVANT : les opérations non terminées de cette
 *   boutique seule, une lecture par opération. Rien n'est lu pour les 83 autres.
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À « RIEN EN ATTENTE » : en vol, en échec et hors
 *   connexion se disent. « Rien en attente » n'est dit que d'une liste lue.
 * ⚠ UNE RÉPONSE EN RETARD NE S'ÉCRIT PAS DANS LA FENÊTRE SUIVANTE : chaque
 *   lecture porte la clé de la fenêtre qui l'a demandée (boutique, sens, essai).
 *
 * @param {{storeId: string, nom: string} | null} boutique  ouverte quand non nulle
 * @param {'depot'|'retrait'} sens
 */

const TEXTES = {
  depot: { titre: 'Crédit', quoi: 'dépôts non terminés' },
  retrait: { titre: 'Retraits non payés', quoi: 'retraits à payer' },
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

function FenetreEnAttente({ boutique, sens, onClose }) {
  const [lecture, setLecture] = useState(null)
  const [essai, setEssai] = useState(0)
  const storeId = boutique?.storeId
  const cle = storeId ? `${storeId}|${sens}|${essai}` : null

  useEffect(() => {
    if (!cle) return undefined
    let vivant = true
    lireEnAttenteBoutique(storeId)
      .then((r) => { if (vivant) setLecture({ cle, ...r, maintenant: Date.now() }) })
      .catch(() => { if (vivant) setLecture({ cle, erreur: true }) })
    return () => { vivant = false }
  }, [cle, storeId])

  const textes = TEXTES[sens] ?? TEXTES.depot
  const vue = lecture?.cle === cle ? lecture : null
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
    corps = (
      <>
        {!vue.depuisServeur && (
          <p role="alert" className="mb-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">
            Hors connexion : liste gardée sur cet appareil.
          </p>
        )}
        {agents.length === 0 ? (
          <p className="py-6 text-base text-ink-muted">Rien en attente</p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3 rounded-xl bg-canvas px-3.5 py-3">
              <span className="text-[15px] text-ink">{pluriel(agents.length, 'agent', 'agents')}</span>
              <span data-testid="fenetre-total" className="whitespace-nowrap text-xl font-extrabold tabular-nums text-ink">{formatCurrency(total)}</span>
            </div>
            <ul className="mt-1">
              {agents.map((a) => (
                <li key={a.cle} className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-b-0">
                  <div className="min-w-0">
                    <p className="break-words text-base font-bold text-ink">{a.nom}</p>
                    {(a.code || a.operations > 1) && (
                      <p className="mt-0.5 text-sm text-ink-muted">
                        {[a.code && `Code ${a.code}`, a.operations > 1 && `${a.operations} opérations`].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex-none text-right">
                    <p className="whitespace-nowrap text-[17px] font-extrabold tabular-nums text-ink">{formatCurrency(a.reste)}</p>
                    {a.depuisMs !== null && (
                      <p className={`mt-0.5 text-[13px] font-semibold ${a.depuisMs >= ANCIEN_MS ? 'text-warn' : 'text-ink-muted'}`}>
                        {depuisEnClair(a.depuisMs)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {illisibles > 0 && (
          <p className="mt-2 text-sm text-ink-muted">
            {illisibles > 1
              ? `${illisibles} opérations sans montant lisible ne sont pas comptées`
              : '1 opération sans montant lisible n’est pas comptée'}
          </p>
        )}
      </>
    )
  }

  return (
    <Dialog
      open={Boolean(boutique)}
      onClose={onClose}
      title={textes.titre}
      description={boutique ? `${boutique.nom} · ${textes.quoi}` : undefined}
      testId="fenetre-en-attente"
      largeur="max-w-lg"
      bas
      fermerEnClair
    >
      {corps}
    </Dialog>
  )
}

export default FenetreEnAttente

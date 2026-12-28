import { useState } from 'react'
import { businessTimeParts } from '../../utils/businessDate.js'
import { useOrdinateurDuPatron } from '../../hooks/useOrdinateurDuPatron.js'
import { formatFrancs, pluriel } from './format.js'

/**
 * Activité heure par heure, en NOMBRE d'opérations : quand vient le rush,
 * donc quand il faut du stock et des espèces.
 *
 * Barres en miroir : dépôts au-dessus de l'axe, retraits en dessous. Le vert
 * et le brun ne suffisent pas à les séparer pour un œil daltonien (ΔE 7,5,
 * mesuré au script dataviz) : la POSITION et la légende écrite font le second
 * codage. Chaque heure est atteignable au clavier ; son détail en francs est
 * dans son nom accessible, et s'écrit sous le graphique quand on la survole,
 * qu'on y arrive au clavier ou qu'on la touche — les caissières sont sur
 * téléphone, où le survol n'existe pas.
 *
 * Plage : au moins de 7 h à 19 h, élargie si une opération tombe en dehors.
 */
const HAUTEUR_DEMI = 72 // px, de l'axe au sommet d'une barre pleine

const detailDe = (h) =>
  `${h.heure} h : ${pluriel(h.depots, 'dépôt', 'dépôts')} (${formatFrancs(h.montantDepots)}), ${pluriel(h.retraits, 'retrait', 'retraits')} (${formatFrancs(h.montantRetraits)})`

function ActiviteHeures({ parHeure, maintenant }) {
  const [choisie, setChoisie] = useState(null)
  const ordinateur = useOrdinateurDuPatron()
  const actives = parHeure.filter((h) => h.depots + h.retraits > 0)
  const debut = Math.min(7, actives[0]?.heure ?? 7)
  const fin = Math.max(19, actives.at(-1)?.heure ?? 19)
  const heures = parHeure.slice(debut, fin + 1)
  const heureCourante = businessTimeParts(maintenant).hour
  const echelle = Math.max(1, ...heures.map((h) => Math.max(h.depots, h.retraits)))

  const pic = actives.reduce((meilleur, h) => (
    !meilleur || h.depots + h.retraits > meilleur.depots + meilleur.retraits ? h : meilleur
  ), null)
  const totalPic = pic ? pic.depots + pic.retraits : 0

  const hauteur = (n) => `${Math.round((n / echelle) * HAUTEUR_DEMI)}px`

  return (
    <section aria-labelledby="titre-activite-heures" className="rounded-xl border border-line bg-surface px-5 pt-5 pb-4 sm:px-6 ordi:rounded-2xl ordi:border-transparent ordi:p-[21px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titre-activite-heures" className="text-base font-bold text-ink">Activité heure par heure</h2>
        <div className="flex gap-4 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm bg-inflow" />
            Dépôts, au-dessus
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm bg-outflow" />
            Retraits, en dessous
          </span>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <ol className="flex min-w-[36rem] gap-1.5 sm:gap-2.5 ordi:min-w-0">
          {heures.map((h) => {
            const enCours = h.heure === heureCourante
            const future = h.heure > heureCourante
            const detail = detailDe(h)
            const choisir = () => setChoisie(h.heure)
            return (
              <li
                key={h.heure}
                tabIndex={0}
                aria-label={detail}
                title={detail}
                onFocus={choisir}
                onMouseEnter={choisir}
                onClick={choisir}
                className={`flex flex-1 cursor-pointer flex-col items-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 ${
                  choisie === h.heure ? 'bg-surface-2' : ''
                }`}
              >
                <div className="flex h-24 w-full flex-col items-center justify-end ordi:h-[100px]">
                  {/* Sur l'ordinateur du patron, chaque barre porte son nombre ;
                      le plus fort est dit en dessous. */}
                  {h.depots > 0 && <span data-nombre aria-hidden="true" className="hidden text-sm text-ink ordi:block">{h.depots}</span>}
                  {pic === h && (
                    <span className="mb-1 whitespace-nowrap text-[11px] font-bold text-ink ordi:hidden">
                      {pluriel(totalPic, 'opération', 'opérations')}
                    </span>
                  )}
                  {h.depots > 0 && (
                    <span className="block w-3/5 max-w-7 rounded-t bg-inflow" style={{ height: hauteur(h.depots) }} />
                  )}
                </div>
                <div
                  aria-hidden="true"
                  className={`my-0.5 h-0.5 w-full ${enCours ? 'bg-ink' : future ? 'border-t-2 border-dashed border-line' : 'bg-line'}`}
                />
                <div className="flex h-[72px] w-full justify-center ordi:h-[100px] ordi:flex-col ordi:items-center ordi:justify-start">
                  {h.retraits > 0 && (
                    <span className="block w-3/5 max-w-7 rounded-b bg-outflow" style={{ height: hauteur(h.retraits) }} />
                  )}
                  {h.retraits > 0 && <span data-nombre aria-hidden="true" className="hidden text-sm text-ink ordi:block">{h.retraits}</span>}
                </div>
                <span className={`mt-1.5 whitespace-nowrap text-[11px] ordi:text-sm ${enCours ? 'font-bold text-ink' : 'text-ink-muted'}`}>
                  {!enCours ? `${h.heure} h`
                    : ordinateur ? <>{`${h.heure} h`}<span className="sr-only">, en cours</span></>
                      : `${h.heure} h, en cours`}
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      {/* L'heure choisie, en clair : le nom accessible ne se voit pas, et le
          survol n'existe pas au doigt. Annoncée poliment au lecteur d'écran. */}
      <p aria-live="polite" className="mt-3 min-h-5 text-sm font-semibold tabular-nums text-ink">
        {choisie != null ? detailDe(parHeure[choisie]) : ''}
      </p>
      {pic && (
        <p className="mt-1 text-sm text-ink-muted">
          {`Le plus fort de la journée : entre ${pic.heure} h et ${pic.heure + 1} h, ${pluriel(totalPic, 'opération', 'opérations')}.`}
        </p>
      )}
    </section>
  )
}

export default ActiviteHeures

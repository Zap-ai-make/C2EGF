import { useState } from 'react'
import BadgeRemboursement from './BadgeRemboursement.jsx'
import { LIBELLES_BADGE, LIBELLES_MODE, ORDRE_BADGES } from '../../utils/badgeRemboursement.js'
import { dureeLisible } from '../../utils/dureeLisible.js'

/**
 * Les statistiques d'un client, sur la page du patron et dans le panneau de la
 * boutique (spec docs/superpowers/specs/2026-12-18-statistiques-client-design.md §10.1).
 *
 * ⚠ RIEN N'EST CALCULÉ ICI. `listClientHistory` rend les trois périodes déjà
 *   résumées, sur TOUT l'historique tenu au règlement — pas sur la page de 50
 *   lignes chargée à l'écran. Ce composant choisit une période et l'écrit.
 *
 * ⚠ LE BADGE EST CELUI DES 30 JOURS, quelle que soit la période affichée : il
 *   ne bouge pas quand on change de bouton.
 */

const PERIODES = Object.freeze([
  { cle: '7j', bouton: '7 j', texte: '7 jours' },
  { cle: '30j', bouton: '30 j', texte: '30 jours' },
  { cle: '12m', bouton: '12 mois', texte: '12 mois' },
])

const s = (n) => (n > 1 ? 's' : '')
const nombre = (n) => n.toLocaleString('fr-FR')

function Repartition({ tranches }) {
  return (
    <p className="text-xs text-ink-muted tabular-nums">
      {ORDRE_BADGES.map((cle) => `${LIBELLES_BADGE[cle]} ${tranches?.[cle] ?? 0}`).join(' · ')}
    </p>
  )
}

/**
 * « Espèces 70 % · Orange Money 30 % », en part des montants, puis le montant
 * sans mode à part ; seul s'il est le seul connu, rien sans aucun montant.
 */
function Modes({ modes }) {
  const especes = modes?.Cash ?? 0
  const orange = modes?.['Orange Money'] ?? 0
  const total = especes + orange
  const sansMode = modes?.nonPrecise > 0 ? `${nombre(modes.nonPrecise)} F sans mode précisé` : null
  if (total <= 0) return sansMode && <p className="text-xs text-ink-muted tabular-nums">{sansMode}</p>
  const partEspeces = Math.round((especes / total) * 100)
  return (
    <p className="text-xs text-ink tabular-nums">
      {`${LIBELLES_MODE.Cash} ${partEspeces} % · ${LIBELLES_MODE['Orange Money']} ${100 - partEspeces} %`}
      {sansMode && <span className="text-ink-muted">{` · ${sansMode}`}</span>}
    </p>
  )
}

function Mesures({ resume, nom, vide }) {
  if (!resume?.n) return <p className="text-sm text-ink-muted">{vide}</p>
  return (
    <div className="space-y-0.5">
      <p className="text-sm font-semibold text-ink tabular-nums">
        {`Moyenne ${dureeLisible(resume.moyenneMs)} · sur ${resume.n} ${nom}${s(resume.n)}`}
      </p>
      <p className="text-xs text-ink tabular-nums">
        {`Plus court ${dureeLisible(resume.minMs)} · Plus long ${dureeLisible(resume.maxMs)}`}
      </p>
      <Repartition tranches={resume.tranches} />
    </div>
  )
}

const TITRE = 'text-[10px] font-bold uppercase tracking-wider text-ink-muted ordi:text-base ordi:font-semibold ordi:normal-case ordi:tracking-normal ordi:text-ink'

function StatistiquesClient({ statistiques, parBoutique = [], detailBoutiques = true }) {
  const [periode, setPeriode] = useState('30j')
  if (!statistiques) return null

  const choisie = PERIODES.find((p) => p.cle === periode)
  const { depot, retrait } = statistiques.periodes?.[periode] ?? {}
  const rythme = statistiques.rythme?.[periode]
  const boutiques = Array.isArray(parBoutique) ? parBoutique : []

  return (
    <section
      data-testid="statistiques-client"
      aria-label="Statistiques du client"
      className="mb-3 space-y-3 rounded-xl border border-brand-200 bg-surface px-4 py-3 ordi:rounded-2xl ordi:border-transparent ordi:p-[21px] ordi:order-1 ordi:mb-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={TITRE}>Remboursements</h3>
        <BadgeRemboursement badge={statistiques.badge} />
      </div>

      <div role="group" aria-label="Période" className="flex gap-1.5">
        {PERIODES.map((p) => (
          <button
            key={p.cle}
            type="button"
            aria-pressed={p.cle === periode}
            onClick={() => setPeriode(p.cle)}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold ordi:whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
              p.cle === periode ? 'bg-brand-500 text-white' : 'bg-brand-50 text-ink hover:bg-brand-100'
            }`}
          >
            {p.bouton}
          </button>
        ))}
      </div>

      <div className="space-y-1">
        <Mesures resume={depot} nom="remboursement" vide={`Aucun remboursement mesuré sur ${choisie.texte}.`} />
        {depot?.n > 0 && <Modes modes={depot.modes} />}
      </div>

      <div className="space-y-1 border-t border-line pt-3">
        <h3 className={TITRE}>Retraits payés par les boutiques</h3>
        <Mesures resume={retrait} nom="retrait" vide={`Aucun retrait payé mesuré sur ${choisie.texte}.`} />
      </div>

      <div className="space-y-0.5 border-t border-line pt-3">
        <h3 className={TITRE}>Activité</h3>
        {rythme && (
          <p className="text-sm text-ink tabular-nums">
            {`${nombre(rythme.parSemaine)} opération${rythme.parSemaine >= 2 ? 's' : ''} par semaine`}
          </p>
        )}
        {boutiques.length > 0 && (
          <>
            <p className="text-sm text-ink">{`Travaille avec ${boutiques.length} boutique${s(boutiques.length)}`}</p>
            {/* ⚠ LE COMPTE ENTRE PARENTHÈSES. Les noms d'ici finissent par des
                chiffres : « C2EGF KAYA 2 5 » se lirait comme une boutique
                appelée « KAYA 2 5 » (même piège qu'HistoriqueClientPanel). */}
            {detailBoutiques && (
              <p className="text-xs text-ink-muted tabular-nums">
                {boutiques.map((b) => `${b.storeName} (${nombre(b.operations)})`).join(' · ')}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  )
}

export default StatistiquesClient

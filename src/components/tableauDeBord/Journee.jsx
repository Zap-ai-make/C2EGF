import BarrePartagee from './BarrePartagee.jsx'
import { formatFrancs, formatHeure, pluriel } from './format.js'

/**
 * La journée en un panneau : le chiffre d'affaires, seul gros chiffre de
 * l'écran, et sa décomposition en dépôts et retraits juste dessous. À droite,
 * deux faits plus calmes : les agents servis et la plus grosse opération.
 */
function Pastille({ teinte }) {
  return <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 rounded-sm ${teinte}`} />
}

export function Moitie({ libelle, teinte, sens, alignement = 'gauche' }) {
  const droite = alignement === 'droite'
  return (
    <div className={droite ? 'text-right' : ''}>
      <p className={`flex items-center gap-1.5 text-sm text-ink-muted ${droite ? 'justify-end' : ''}`}>
        {!droite && <Pastille teinte={teinte} />}
        {libelle}
        {droite && <Pastille teinte={teinte} />}
      </p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-ink">{formatFrancs(sens.montant)}</p>
      <p className="text-sm text-ink-muted">{pluriel(sens.nombre, 'opération', 'opérations')}</p>
    </div>
  )
}

function Journee({ journee }) {
  const { ca, depots, retraits, autres, agentsServis, plusGrosse } = journee

  return (
    <section
      aria-label="La journée"
      className="grid overflow-hidden rounded-xl border border-line bg-surface lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] ordi:col-span-2 ordi:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] ordi:gap-[21px] ordi:rounded-none ordi:border-0 ordi:bg-transparent"
    >
      <div className="p-5 sm:p-6 ordi:rounded-2xl ordi:bg-surface ordi:p-[21px]">
        <p className="text-sm text-ink-muted">Chiffre d'affaires</p>
        <p className="mt-0.5 text-3xl font-extrabold tracking-tight tabular-nums text-ink sm:text-4xl">{formatFrancs(ca)}</p>
        <div className="mt-4 mb-2.5">
          <BarrePartagee depots={depots.montant} retraits={retraits.montant} autres={autres.montant} />
        </div>
        <div className="flex justify-between gap-4">
          <Moitie libelle="Dépôts" teinte="bg-inflow" sens={depots} />
          <Moitie libelle="Retraits" teinte="bg-outflow" sens={retraits} alignement="droite" />
        </div>
        {autres.montant > 0 && (
          <div className="mt-3 flex items-baseline gap-2 border-t border-line pt-3 text-sm text-ink-muted">
            <Pastille teinte="bg-ink-muted" />
            <span>Autres</span>
            <span className="font-semibold tabular-nums text-ink">{formatFrancs(autres.montant)}</span>
            <span>{pluriel(autres.nombre, 'opération', 'opérations')}</span>
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 border-t border-line bg-surface-2 p-5 sm:p-6 lg:grid-cols-1 lg:content-start lg:gap-5 lg:border-t-0 lg:border-l ordi:rounded-2xl ordi:border-l-0 ordi:bg-surface ordi:p-[21px]">
        <div>
          <dt className="text-sm text-ink-muted">Agents servis</dt>
          <dd className="mt-0.5 text-xl font-bold tabular-nums text-ink">{agentsServis}</dd>
          <dd className="hidden text-sm text-ink-muted sm:block">agents différents aujourd'hui</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">Plus grosse opération</dt>
          {plusGrosse ? (
            <>
              <dd className="mt-0.5 text-xl font-bold tabular-nums text-ink">{`${plusGrosse.type} de ${formatFrancs(plusGrosse.montant)}`}</dd>
              <dd className="text-sm text-ink-muted">
                {plusGrosse.heure == null
                  ? plusGrosse.nom
                  : `${plusGrosse.nom}, à ${formatHeure(plusGrosse.heure, plusGrosse.minute)}`}
              </dd>
            </>
          ) : (
            <dd className="mt-0.5 text-sm text-ink-muted">Aucune pour l'instant</dd>
          )}
        </div>
      </dl>
    </section>
  )
}

export default Journee

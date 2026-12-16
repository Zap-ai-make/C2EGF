import { formatNombre } from './format.js'

/**
 * Les meilleurs agents de la journée, rangés par SENS DE L'ARGENT : un
 * panneau Dépôts, un panneau Retraits, chacun avec « les plus gros montants »
 * et « le plus d'opérations ». La fine barre sous le nom se lit d'un coup
 * d'œil, proportionnelle au premier de la liste.
 */
function Liste({ titre, rangs, mesure, teinte }) {
  const premier = rangs[0]?.[mesure] || 1
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-ink-muted">{titre}</h3>
      {rangs.length === 0 ? (
        <p className="text-sm text-ink-muted">Personne pour l'instant</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {rangs.map((r, i) => (
            <li key={r.clientId ?? r.nom} className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-1 text-sm">
              <span className="text-xs text-ink-muted">{i + 1}</span>
              <span className="truncate text-ink" title={r.nom}>{r.nom}</span>
              <span className="text-right font-bold tabular-nums text-ink">{formatNombre(r[mesure])}</span>
              <span aria-hidden="true" className="col-start-2 col-end-4 h-1 rounded-full bg-line/60">
                <span className={`block h-1 rounded-full ${teinte}`} style={{ width: `${Math.round((r[mesure] / premier) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Panneau({ libelle, nom, teinte, parMontant, parNombre }) {
  return (
    <section aria-label={nom} className="rounded-xl border border-line bg-surface px-5 pt-4 pb-5 sm:px-6">
      <h2 className="flex items-center gap-2 text-base font-bold text-ink">
        <span aria-hidden="true" className={`inline-block h-3 w-3 rounded-sm ${teinte}`} />
        {libelle}
      </h2>
      <div className="mt-3 grid gap-6 sm:grid-cols-2">
        <Liste titre="Les plus gros montants" rangs={parMontant} mesure="montant" teinte={teinte} />
        <Liste titre="Le plus d'opérations" rangs={parNombre} mesure="nombre" teinte={teinte} />
      </div>
    </section>
  )
}

function Classements({ classements }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panneau
        libelle="Dépôts"
        nom="Classements des dépôts"
        teinte="bg-inflow"
        parMontant={classements.depotsMontant}
        parNombre={classements.depotsNombre}
      />
      <Panneau
        libelle="Retraits"
        nom="Classements des retraits"
        teinte="bg-outflow"
        parMontant={classements.retraitsMontant}
        parNombre={classements.retraitsNombre}
      />
    </div>
  )
}

export default Classements

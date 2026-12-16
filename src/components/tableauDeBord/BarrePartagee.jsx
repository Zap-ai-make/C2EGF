/**
 * La signature du tableau de bord : le chiffre d'affaires partagé entre ses
 * dépôts et ses retraits. Chaque segment a la longueur de son montant ; la
 * proportion est aussi DITE (nom accessible), jamais confiée à la seule
 * couleur (DESIGN.md §5). « Autres » n'apparaît que s'il existe.
 */
function BarrePartagee({ depots = 0, retraits = 0, autres = 0 }) {
  const total = depots + retraits + autres
  const pourcent = (v) => Math.round((v / total) * 100)
  const segments = [
    { cle: 'depots', valeur: depots, libelle: 'Dépôts', teinte: 'bg-inflow' },
    { cle: 'retraits', valeur: retraits, libelle: 'retraits', teinte: 'bg-outflow' },
    ...(autres > 0 ? [{ cle: 'autres', valeur: autres, libelle: 'autres', teinte: 'bg-ink-muted' }] : []),
  ]

  const nom = total > 0
    ? segments.map((s) => `${s.libelle} ${pourcent(s.valeur)} %`).join(', ')
    : 'Aucune opération'

  return (
    <div role="img" aria-label={nom} className="flex h-3.5 w-full gap-0.5">
      {total === 0 ? (
        <div className="flex-1 rounded bg-line/60" />
      ) : (
        segments.filter((s) => s.valeur > 0).map((s, i, visibles) => (
          <div
            key={s.cle}
            className={`${s.teinte} ${i === 0 ? 'rounded-l' : ''} ${i === visibles.length - 1 ? 'rounded-r' : ''}`}
            style={{ width: `${(s.valeur / total) * 100}%` }}
          />
        ))
      )}
    </div>
  )
}

export default BarrePartagee

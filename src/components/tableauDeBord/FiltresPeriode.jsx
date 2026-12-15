/**
 * La période. Étape 1 : « Aujourd'hui » seul. Les quatre autres sont visibles
 * mais grisés — l'utilisateur a voulu qu'on les voie déjà — et arriveront avec
 * le résumé par jour tenu par le serveur (spec §2, étape 2). Désactivés, ils
 * gardent un nom qui dit pourquoi.
 */
const A_VENIR = ['Semaine', '15 jours', 'Mois', 'Choisir un mois']

function FiltresPeriode() {
  return (
    <div role="group" aria-label="Période" className="flex max-w-full overflow-x-auto rounded-lg border border-line bg-surface text-sm">
      <button type="button" aria-pressed="true" className="whitespace-nowrap bg-brand-500 px-3 py-2 font-semibold text-white">
        Aujourd'hui
      </button>
      {A_VENIR.map((nom) => (
        <button
          key={nom}
          type="button"
          disabled
          aria-label={`${nom}, bientôt disponible`}
          title="Bientôt disponible"
          className="whitespace-nowrap border-l border-line px-3 py-2 text-ink-muted/70 disabled:cursor-not-allowed"
        >
          {nom}
        </button>
      ))}
    </div>
  )
}

export default FiltresPeriode

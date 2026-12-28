/**
 * ErrorState — l'erreur dit ce qui s'est passé et comment le corriger
 * (DESIGN.md §10, §12).
 *
 * Les rouges bruts passent au jeton `danger`, qui veut dire échec — distinct
 * d'`outflow`, qui veut dire « l'argent sort ». C'est la confusion que
 * l'application entretenait partout.
 *
 * ⚠ `min-h-11` SUR « RÉESSAYER » — RONDE DE CORRECTION 2 DE LA TÂCHE 5 (R20).
 *   Ce composant sert neuf écrans ; `py-1.5` seul rendait son bouton à ~32 px,
 *   sous les 44 px de cible tactile. Repéré en corrigeant l'espace patron, mais
 *   le défaut appartenait déjà à tous les écrans qui le montent — la correction
 *   leur profite tous, sans toucher le reste (texte, couleur, comportement).
 */
function ErrorState({ message = 'Une erreur est survenue.', onRetry }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-6">
      <p className="font-medium text-danger">Erreur de chargement</p>
      <p className="mt-1 text-sm text-danger">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex min-h-11 items-center rounded bg-danger px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-danger/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-danger ordi:min-h-12 ordi:rounded-xl ordi:bg-vif ordi:px-[21px] ordi:text-base ordi:text-vif-encre"
        >
          Réessayer
        </button>
      )}
    </div>
  )
}

export default ErrorState

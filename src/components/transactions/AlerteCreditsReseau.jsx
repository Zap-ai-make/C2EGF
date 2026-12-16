import { AlertTriangle } from 'lucide-react'
import { formatCurrency } from '../../utils/formatCurrency.js'

/**
 * « Crédit en cours dans le réseau » — sous la fiche du client désigné.
 *
 * Une alerte, jamais un blocage (spec 2026-12-15-credits-reseau) : la
 * caissière voit où ce client doit de l'argent, et combien, puis sert comme
 * d'habitude.
 *
 * ⚠ LA ZONE `role="status"` RESTE MONTÉE, VIDE OU NON. Un lecteur d'écran
 *   n'annonce que ce qui change DANS une zone déjà présente : montée en même
 *   temps que son texte, l'alerte passerait sous silence.
 *
 * ⚠ « NON VÉRIFIÉS » SE DIT. Sans réponse du serveur, l'absence d'encadré se
 *   lirait comme « aucun crédit ». Une ligne grise, sans bouton : la caissière
 *   n'a rien à faire, elle sait seulement que l'écran ne sait pas.
 *
 * @param {{ etat: 'rien'|'verification'|'credits'|'non-verifie', credits: Array<{storeId: string, storeName: string, reste: number, nombre: number, ici: boolean}>, total: number, horsLigne: boolean }} props
 */
function AlerteCreditsReseau({ etat, credits = [], total = 0, horsLigne = false }) {
  return (
    <div role="status" data-testid="credits-reseau">
      {etat === 'credits' && (
        <div className="mt-3 rounded border border-warn/30 bg-warn-soft p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold text-warn">
            <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
            Crédit en cours dans le réseau
          </p>
          <ul className="mt-2 space-y-1 text-ink">
            {credits.map((credit) => (
              <li key={credit.storeId} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">
                  {credit.ici ? `${credit.storeName} (ici)` : credit.storeName}
                  {credit.nombre > 1 && <span className="whitespace-nowrap text-gray-600"> · {credit.nombre} dépôts</span>}
                </span>
                <span className="shrink-0 font-mono font-semibold tabular-nums">{formatCurrency(credit.reste)}</span>
              </li>
            ))}
          </ul>
          {credits.length > 1 && (
            <p className="mt-2 flex items-baseline justify-between gap-3 border-t border-warn/30 pt-2 font-semibold text-ink">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatCurrency(total)}</span>
            </p>
          )}
        </div>
      )}
      {etat === 'verification' && (
        <p className="mt-2 text-sm text-gray-600">Vérification des crédits du réseau…</p>
      )}
      {etat === 'non-verifie' && (
        <p className="mt-2 text-sm text-gray-600">
          {horsLigne ? 'Crédits du réseau non vérifiés : pas de connexion.' : 'Crédits du réseau non vérifiés.'}
        </p>
      )}
    </div>
  )
}

export default AlerteCreditsReseau

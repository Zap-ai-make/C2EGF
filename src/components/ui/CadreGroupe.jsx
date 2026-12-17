import { ChevronDown, ChevronUp } from 'lucide-react'

/**
 * LE HAUT DU CADRE D'UN GROUPE OUVERT (spec 2026-12-17, variante A).
 *
 * Déplié, un groupe posait ses lignes dans le flux avec un simple filet à
 * gauche : on ne voyait ni où il commençait ni où il finissait. Le bandeau
 * prend la place de la ligne « Voir les N » et dit qui, quoi et combien ; les
 * lignes suivent, encadrées (`bordureCadre`, utils/cadreGroupe.js).
 *
 * Bleu marine, jamais violet : le violet est aux demandes venues d'Oxygen, et
 * leur cadre ne doit pas se confondre avec celui-ci.
 *
 * Le bouton garde `basculer-<cle>` : c'est le même geste que « Voir les N »,
 * et le focus passe de l'un à l'autre (les tableaux s'en chargent).
 */
export function BandeauGroupe({ cle, colSpan, nom, libelle, total, attente = null, badge = null, onMasquer }) {
  return (
    <tr data-testid={`groupe-${cle}`} data-ouvert="true">
      <th
        colSpan={colSpan}
        scope="rowgroup"
        className="border-2 border-b-0 border-brand-500 bg-brand-500 px-4 py-2 text-left font-normal text-white motion-safe:animate-cadre-apparait"
      >
        <div className="flex flex-wrap items-center gap-3">
          {attente}
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
          <span className="text-[15px] font-bold">{nom}</span>
          <span className="text-sm text-brand-100">{libelle}</span>
          {badge}
          <span className="ml-auto whitespace-nowrap text-base font-bold tabular-nums">
            {total.toLocaleString('fr-FR')} FCFA
          </span>
          <button
            type="button"
            onClick={onMasquer}
            aria-expanded="true"
            data-testid={`basculer-${cle}`}
            className="inline-flex items-center gap-1.5 rounded bg-surface px-3 py-1 text-xs font-semibold text-brand-500 transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-500"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            Masquer
          </button>
        </div>
      </th>
    </tr>
  )
}

/** L'espace avant et après un cadre : il ne se colle pas aux rangées voisines. */
export function EspaceGroupe({ colSpan }) {
  return (
    <tr aria-hidden="true" data-testid="espace-groupe">
      <td colSpan={colSpan} className="h-3 p-0" />
    </tr>
  )
}

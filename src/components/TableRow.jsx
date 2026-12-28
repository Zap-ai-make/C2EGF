import { memo } from 'react'
import { champsAgent } from '../utils/agentFields.js'
import BadgeVerification from './clients/BadgeVerification.jsx'

/**
 * Une ligne de la liste des clients : UNE SIM (spec 2026-12-04).
 *
 * `client` est une ligne de `lignesSim` : les champs de la personne, recouverts
 * par ceux de la SIM (boutique, code, numéro, localité, commercial, date), plus
 * `simId` et `nbSims`. Le numéro d'identité et les numéros personnels ne sont
 * plus au tableau : ils sont dans Détails.
 *
 * @param {boolean} peutRetirer  Supprimer actif : la SIM a été enregistrée par
 *   la boutique de la caissière (ou c'est le patron de C2EGF).
 */
// Sur l'ordinateur du patron (`ordi:`, index.css), des lignes unies, séparées par
// un filet ; les colonnes absentes le sont aussi de l'en-tête (`PatronClients`).
const LIGNE_ORDINATEUR = 'ordi:bg-surface ordi:hover:bg-surface-2 ordi:*:border-t ordi:*:border-line ordi:*:px-[13px] ordi:*:py-2 ordi:*:first:pl-[21px] ordi:max-[1330px]:*:px-1.5'

const TableRow = memo(({ client, index, onEdit, onHistorique, onDetails, onRetirer, peutRetirer = false, nomFige = false, verification = null }) => {
  // Une fiche d'avant la séparation n'a qu'un champ : il se range ici, à la
  // lecture, sans que la base soit réécrite (utils/agentFields.js).
  const agent = champsAgent(client)
  const fondLigne = index % 2 === 0 ? 'bg-surface' : 'bg-canvas'

  return (
    <tr className={`${fondLigne} ${LIGNE_ORDINATEUR}`}>
      <td className="px-4 py-3 text-base">
        <span className="inline-flex rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 ordi:bg-transparent ordi:p-0 ordi:text-base ordi:font-normal ordi:text-ink">
          {client.registeredStoreName || 'Ancienne base'}
        </span>
      </td>
      {/* ⚠ `nomFige` (écran patron) : une cellule `sticky` est peinte dans sa
          propre couche de composition — elle n'hérite plus du fond posé sur
          le `<tr>` une fois décollée du flux. Sans son propre fond opaque ici
          (le même que la ligne), les colonnes qui défilent en dessous
          transparaîtraient à travers elle. `z-10` : au-dessus des cellules
          ordinaires de la même ligne, mais sous l'en-tête (`z-20`/`z-30`,
          PatronClients.jsx) qui doit toujours rester visible par-dessus les
          lignes qui défilent sous lui. */}
      <td className={`px-4 py-3 text-base ${nomFige ? `sticky left-0 z-10 ${fondLigne} ordi:static ordi:bg-transparent ordi:font-semibold` : ''}`}>
        {client.nom}
        {/* Le badge de la FICHE (vérifier mon compte) : le même sur chaque SIM. */}
        {verification && (
          <span className="ml-2 align-middle ordi:ml-0 ordi:block">
            <BadgeVerification verification={verification} avecSaisie />
          </span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-base">
        {client.prenom}
        {/* Les lignes d'une même personne se reconnaissent : sans ce repère,
            trois lignes au même nom se liraient comme trois homonymes. */}
        {client.nbSims > 1 && (
          <span className="ml-2 inline-flex rounded-full border border-brand-500 px-2 py-0.5 text-xs font-semibold text-brand-500">
            {client.nbSims} SIM
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-base tabular-nums">{agent.codeAgent}</td>
      <td className="px-4 py-3 text-base tabular-nums">{agent.numeroAgent}</td>
      <td className="px-4 py-3 text-base max-w-48 break-words ordi:max-[1330px]:hidden">{client.localite}</td>
      <td className="px-4 py-3 text-base ordi:hidden">{client.agentCommercial}</td>
      <td className="px-4 py-3 text-base ordi:hidden">{client.dateAjout}</td>
      <td className="px-4 py-3 text-center">
        {onHistorique && (
          <button
            type="button"
            onClick={() => onHistorique(client)}
            aria-label={`Historique de ${client.nom ?? ''} ${client.prenom ?? ''}`.trim()}
            className="inline-flex min-h-11 items-center justify-center rounded border border-line px-3 text-sm font-medium text-ink transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-11 ordi:rounded-xl ordi:px-[13px] ordi:bg-surface"
          >
            Historique
          </button>
        )}
      </td>
      {/* ⚠ LA CELLULE ENTIÈRE, PAS SEULEMENT SON CONTENU. Un `<td>` vide
          laisserait une douzième colonne sans en-tête chez le patron, et le
          tableau se décalerait d'une case. Et `onEdit &&` plutôt que
          `onEdit && onEdit(client)` dans le handler : un bouton qui s'affiche
          sans pouvoir agir est pire qu'un bouton absent. */}
      {(onEdit || onDetails || onRetirer) && (
        <td className="px-4 py-3 text-center">
          <div className="flex gap-2 justify-center">
            {onDetails && (
              <button
                type="button"
                data-details-fiche={client.id}
                onClick={() => onDetails(client)}
                className="rounded border border-brand-500 px-3 py-1 text-sm font-medium text-brand-500 transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-11 ordi:rounded-xl ordi:px-[13px] ordi:border-line ordi:bg-surface ordi:text-ink"
              >
                Détails
              </button>
            )}
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(client)}
                className="rounded bg-brand-500 px-3 py-1 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Modifier
              </button>
            )}
            {/* Supprimer retire CETTE SIM ; la fiche part avec sa dernière. Seule
                la boutique qui a enregistré la SIM le peut (le serveur le
                vérifie aussi) : ailleurs, le bouton dit pourquoi il est grisé. */}
            {onRetirer && (peutRetirer ? (
              <button
                type="button"
                onClick={() => onRetirer(client)}
                className="rounded border border-outflow px-3 py-1 text-sm font-medium text-outflow transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-11 ordi:rounded-xl ordi:px-[13px] ordi:border-transparent ordi:font-normal ordi:hover:border-outflow ordi:hover:bg-surface"
              >
                Supprimer
              </button>
            ) : (
              <>
                {/* La raison, lisible sans la souris : un `title` n'est atteint ni au
                    clavier ni au lecteur d'écran (audit du 14 décembre, UI-09, M-12). */}
                <button
                  type="button"
                  disabled
                  title="Seule la boutique qui a enregistré cette SIM peut la supprimer"
                  aria-describedby={`raison-supprimer-${client.id}-${client.simId ?? 'sim'}`}
                  className="cursor-not-allowed rounded bg-gray-200 px-3 py-1 text-sm font-medium text-gray-500"
                >
                  Supprimer
                </button>
                <span id={`raison-supprimer-${client.id}-${client.simId ?? 'sim'}`} className="sr-only">Seule la boutique qui a enregistré cette SIM peut la supprimer</span>
              </>
            ))}
          </div>
        </td>
      )}
    </tr>
  )
})

TableRow.displayName = 'TableRow'

export default TableRow

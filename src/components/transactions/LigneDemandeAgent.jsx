import { BadgeCheck, CornerDownRight, ShieldQuestion, Smartphone } from 'lucide-react'
import { attenteDe } from '../../utils/attente.js'
import { badgeDemandeur, estRemboursement, etiquetteDemandeur } from '../../utils/demandesAgent.js'
import { getClientName, formatTransactionDateTime } from '../../utils/helpers.js'

/**
 * Une demande d'agent dans les Non Terminées (maquette B, choisie le
 * 2026-11-17) : toute la ligne en violet pâle, et « Demande de l'agent » sous
 * le sens. Elle se lit comme les opérations de la caissière — mêmes colonnes,
 * même minuteur — mais elle n'en est pas encore une.
 *
 * Trois gestes, à la place de Modifier / Encaisser / Annuler :
 *   — Non terminée : acceptée, il reste à régler ; elle redevient une ligne
 *     ordinaire, avec ses gestes habituels ;
 *   — Valider : acceptée et réglée tout de suite ;
 *   — Rejeter : d'un geste, sans motif (règle 10 du contrat).
 *
 * Un REMBOURSEMENT (contrat v10 §11.3) n'en a que deux, Accepter et Rejeter :
 * l'agent a déjà dit combien et comment. Celui d'un crédit se lit sous la
 * ligne qu'il règle, remontée en tête (`LigneRemboursementAgent`, plus bas) ;
 * il n'arrive ici que si cette ligne n'est plus dans les non terminées, et le
 * dit : seul « Rejeter » aboutira. Si une tranche du comptoir l'a soldée APRÈS
 * la demande, « Encaissé à … ? » le dit aussi (`encaisseLeMs`, audit du
 * 14 décembre, BUG-15). Encore dans la file, cette tranche n'est pas connue du
 * serveur, qui accepterait : c'est le cas qui compte. Déjà reçue, le signal
 * reste vrai, et « Accepter » échouerait de toute façon.
 *
 * UN CADRE PAR REMBOURSEMENT (maquette B, choisie le 2026-11-28) : le tableau
 * l'encadre, sous `BandeauRemboursement` (« Prénom NOM · Remboursement
 * demandé »). La ligne n'a donc plus à répéter la marque ; elle dit d'où vient
 * l'argent : « Il rembourse depuis Oxygen ».
 *
 * `enCours` : le geste qui part (`'nonTerminee' | 'valider' | 'rejeter' |
 * 'accepter'`), ou `null`. Tous se grisent ensemble : deux réponses à la même
 * demande n'ont pas de sens.
 *
 * `arrivee` : elle vient d'arriver (`vientDArriver`). Un cadre violet bat
 * autour de la ligne, et un point battant prend la place du téléphone — sans
 * décaler le texte. Le fond, lui, ne bouge pas : plus foncé, le vert d'un
 * dépôt n'y tiendrait que 3,6:1. Sans mouvement (réglage du système), le
 * cadre reste fixe.
 */
const REJETER = { geste: 'rejeter', libelle: 'Rejeter', classes: 'border-line bg-surface text-danger hover:border-danger' }
const PLEIN = 'border-brand-500 bg-brand-500 font-semibold text-white hover:bg-brand-600'
const GESTES_OPERATION = [
  { geste: 'nonTerminee', libelle: 'Non terminée', classes: 'border-line bg-surface text-ink hover:bg-brand-50' },
  { geste: 'valider', libelle: 'Valider', classes: PLEIN },
  REJETER,
]
const GESTES_REMBOURSEMENT = [{ geste: 'accepter', libelle: 'Accepter', classes: PLEIN }, REJETER]

const fcfa = (n) => (Number(n) || 0).toLocaleString('fr-FR')

// Dans un cadre, la ligne qui arrive bat À L'INTÉRIEUR, 2 px en retrait : sur
// le bord, le cadre fixe, de la même couleur, la couvrirait (relecture du
// 2026-11-28, mesuré au pixel).
const ARRIVEE = 'outline-2 outline-agent motion-safe:animate-arrivee-demande'
const classesDeLigne = (arrivee, encadree) => `border-b border-agent-line bg-agent-soft${
  arrivee ? ` ${ARRIVEE} ${encadree ? '-outline-offset-6' : '-outline-offset-2'}` : ''
}`

/**
 * « Payé par la SIM … » : une autre SIM de la fiche paie le crédit (spec
 * 2026-12-10), dite par son code. Quel que soit le mode, espèces comprises
 * (demandé par l'utilisateur le 2026-12-11).
 */
function PayePar({ demande }) {
  if (!demande.payePar) return null
  return <div className="mt-0.5 text-xs font-semibold text-ink">{`Payé par la SIM ${demande.payePar}`}</div>
}

/** L'icône de la marque, ou, le temps de la pulsation, un point qui bat à sa place. */
function MarqueAgent({ arrivee, Icone = Smartphone }) {
  if (!arrivee) return <Icone className="h-3 w-3" aria-hidden="true" />
  return (
    <span className="relative flex h-3 w-3 items-center justify-center" aria-hidden="true">
      <span className="absolute inline-flex h-full w-full rounded-full bg-agent opacity-60 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-agent" />
    </span>
  )
}

const heure = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

const DEPUIS_OXYGEN = 'Il rembourse depuis Oxygen'

/**
 * Qui a fait la demande, en pastille à côté du nom de l'agent (contrat v11
 * §12.3, décision de l'utilisateur du 2026-12-05). Rien sans demandeur.
 */
function EtiquetteDemandeur({ demandeur, surBandeau = false }) {
  const texte = etiquetteDemandeur(demandeur)
  if (!texte) return null
  const couleurs = surBandeau ? 'bg-white/20 text-white' : 'bg-agent/10 text-agent'
  return (
    <span className={`ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${couleurs}`}>
      {texte}
      <MarqueVerification verification={badgeDemandeur(demandeur?.verification)} />
    </span>
  )
}

/**
 * Le badge de qui demande (v14 §15), figé à l'arrivée de la demande : les
 * mêmes icônes que le badge de la fiche ; le texte lu dit le statut, l'icône
 * est muette. Rien sans badge (une demande d'avant la v14).
 */
function MarqueVerification({ verification }) {
  if (!verification) return null
  const verifie = verification.statut === 'verifie'
  const Icone = verifie ? BadgeCheck : ShieldQuestion
  return (
    <span data-badge-demandeur={verification.statut} className={`ml-1 inline-flex items-center ${verifie ? '' : 'opacity-70'}`}>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{verifie ? ' · vérifié' : ' · non vérifié'}</span>
    </span>
  )
}

/**
 * Le haut du cadre d'un remboursement : l'agent, et ce qu'il demande. Rien de
 * plus — l'utilisateur a retiré les phrases (2026-11-28). Qui a fait la
 * demande, en pastille (v11).
 */
export function BandeauRemboursement({ cle, nom, demandeur }) {
  return (
    <tr data-testid={`bandeau-${cle}`}>
      <th colSpan={6} scope="rowgroup" className="bg-agent px-4 py-2 text-left text-sm font-bold text-white">
        <span className="inline-flex items-center gap-2">
          <Smartphone className="h-4 w-4" aria-hidden="true" />
          {nom} · Remboursement demandé
        </span>
        <EtiquetteDemandeur demandeur={demandeur} surBandeau />
      </th>
    </tr>
  )
}

export default function LigneDemandeAgent({ demande, styles, maintenant, dejaSaisieMs, encaisseLeMs, enCours, onRepondre, arrivee = false }) {
  const attente = attenteDe(demande, maintenant)
  const remboursement = demande.nature === 'remboursement'
  // Les deux remboursements vivent dans un cadre ; une demande d'opération, non.
  const encadree = estRemboursement(demande.nature)
  const gestes = encadree ? GESTES_REMBOURSEMENT : GESTES_OPERATION
  return (
    <tr className={classesDeLigne(arrivee, encadree)} data-testid={`demande-agent-${demande.id}`}>
      <td className="relative px-4 pb-3 pt-7 text-base">
        {attente && (
          <span
            className={`absolute left-3 top-1 z-10 inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums shadow-sm ${
              attente.enRetard ? 'border-warn bg-warn text-white' : 'border-line bg-surface text-ink-muted'
            }`}
          >
            {attente.texte}
          </span>
        )}
        {formatTransactionDateTime(demande)}
      </td>
      <td className="px-4 py-3 text-base font-medium">
        {getClientName(demande.client)}
        <EtiquetteDemandeur demandeur={demande.demandeur} />
      </td>
      <td className="px-4 py-3 text-base">
        <div className={`font-medium ${styles.textColor}`}>{demande.type}</div>
        <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-agent">
          <MarqueAgent arrivee={arrivee} Icone={encadree ? CornerDownRight : Smartphone} />
          {encadree ? DEPUIS_OXYGEN : 'Demande de l’agent'}
        </div>
        {remboursement && (
          <div className="mt-0.5 text-xs font-medium text-ink-muted">Cette ligne n’est plus en attente.</div>
        )}
        {remboursement && <PayePar demande={demande} />}
        {remboursement && encaisseLeMs != null && (
          <div className="mt-0.5 text-xs font-semibold text-warn">Encaissé à {heure(encaisseLeMs)} ?</div>
        )}
      </td>
      <td className="px-4 py-3 text-base">{demande.code || '-'}</td>
      <td className={`px-4 py-3 text-right text-base font-medium tabular-nums ${styles.textColor}`}>
        <span>{fcfa(demande.montant)} FCFA</span>
        {demande.mode && <div className="mt-0.5 text-xs font-medium text-ink-muted">en {demande.mode}</div>}
        {dejaSaisieMs != null && (
          <div className="mt-0.5 text-xs font-semibold text-warn">Déjà saisi à {heure(dejaSaisieMs)} ?</div>
        )}
      </td>
      <td className="px-4 py-3 text-base">
        <div className="flex justify-center gap-2">
          {gestes.map(({ geste, libelle, classes }) => (
            <button
              key={geste}
              type="button"
              onClick={() => onRepondre(demande, geste)}
              disabled={enCours != null}
              aria-label={enCours === geste ? libelle : undefined}
              className={`rounded border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted ${classes}`}
            >
              {enCours === geste ? '…' : libelle}
            </button>
          ))}
        </div>
      </td>
    </tr>
  )
}

/**
 * Le remboursement demandé sur une ligne, juste sous elle (contrat v10
 * §11.3) : la ligne visée remonte en tête UNE fois, avec ses gestes, et
 * chaque demande en attente se lit dessous — une par mode, au plus deux.
 * Rien n'est répété de la ligne : ni l'agent, ni le type, ni le code.
 *
 * `encaisseLeMs` : une tranche est passée sur la ligne après la demande
 * (`encaisseApres`). Un signal, pas un blocage. `arrivee` : comme plus haut,
 * c'est la demande qui pulse, pas la ligne qu'elle règle.
 *
 * `demandeur` : qui l'a faite, quand le bandeau ne peut pas le dire pour
 * toutes (deux personnes sur la même ligne, `demandeurCommun`).
 *
 * `demande.payePar` : une autre SIM de la fiche paie le crédit (`PayePar`).
 */
export function LigneRemboursementAgent({ demande, demandeur, maintenant, encaisseLeMs, enCours, onRepondre, arrivee = false }) {
  const attente = attenteDe(demande, maintenant)
  return (
    <tr className={classesDeLigne(arrivee, true)} data-testid={`remboursement-agent-${demande.id}`}>
      <td className="relative px-4 pb-3 pt-7 text-base">
        {attente && (
          <span
            className={`absolute left-3 top-1 z-10 inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums shadow-sm ${
              attente.enRetard ? 'border-warn bg-warn text-white' : 'border-line bg-surface text-ink-muted'
            }`}
          >
            {attente.texte}
          </span>
        )}
        {formatTransactionDateTime(demande)}
      </td>
      <td colSpan={3} className="px-4 py-3 text-base">
        <div className="inline-flex items-center gap-1 text-xs font-bold text-agent">
          <MarqueAgent arrivee={arrivee} Icone={CornerDownRight} />
          {DEPUIS_OXYGEN}
        </div>
        <EtiquetteDemandeur demandeur={demandeur} />
        <PayePar demande={demande} />
        {encaisseLeMs != null && (
          <div className="mt-0.5 text-xs font-semibold text-warn">Encaissé à {heure(encaisseLeMs)} ?</div>
        )}
      </td>
      <td className="px-4 py-3 text-right text-base font-medium tabular-nums text-ink">
        <span>{fcfa(demande.montant)} FCFA</span>
        {demande.mode && <div className="mt-0.5 text-xs font-medium text-ink-muted">en {demande.mode}</div>}
      </td>
      <td className="px-4 py-3 text-base">
        <div className="flex justify-center gap-2">
          {GESTES_REMBOURSEMENT.map(({ geste, libelle, classes }) => (
            <button
              key={geste}
              type="button"
              onClick={() => onRepondre(demande, geste)}
              disabled={enCours != null}
              aria-label={enCours === geste ? libelle : undefined}
              className={`rounded border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted ${classes}`}
            >
              {enCours === geste ? '…' : libelle}
            </button>
          ))}
        </div>
      </td>
    </tr>
  )
}

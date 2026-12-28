import { formatCurrency } from '../../utils/formatCurrency.js'
import { DEALER_NETWORK } from '../../constants/dealerConstants.js'
import Montant from './Montant.jsx'

/**
 * « Bilan du réseau » — en tête de l'onglet Boutiques du patron : le stock, les
 * espèces, le crédit et les retraits non payés de tout le réseau, une ligne par
 * chiffre, en gros (spec 2026-12-21-disposition-patron ; maquette validée). Le
 * patron est âgé et sur téléphone : le business d'abord, d'un coup d'œil.
 *
 * ⚠ AUCUNE LECTURE DE PLUS : ce sont les deux sources que `PatronBoutiques`
 *   lit déjà (`listNetworkCaisses`, `listArgentDehors`). Elles portent sur le
 *   réseau, jamais sur la recherche.
 * ⚠ SEULEMENT LES BOUTIQUES QUI ONT TRAVAILLÉ CES DERNIÈRES 24 H (spec
 *   2026-12-22-boutiques-actives) : `bilan` vient de `bilanDesActives`, et une
 *   boutique inactive n'y apporte rien — ni stock, ni espèces, ni crédit, ni
 *   retraits. La pastille « 80/87 boutiques » dit combien comptent.
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À UN ZÉRO (en-tête de `PatronBoutiques.jsx`) :
 *   « … » tant que la lecture n'a pas répondu, « Indisponible » quand elle a
 *   échoué, et la réserve dite en toutes lettres quand une somme est incomplète.
 * ⚠ LES PASTILLES SONT DES REPÈRES, PAS DU SENS : toujours doublées du mot, et
 *   les montants restent à l'encre — un crédit ou un retrait non payé n'est ni
 *   un échec ni un seuil bas (ronde de correction I3).
 */

const CHARGEMENT = '…'

function phrasesReserves(bilan, dehors) {
  const phrases = []
  if (bilan?.illisibles > 0) {
    const n = bilan.illisibles
    phrases.push(`Stock et espèces incomplets : ${n} caisse${n > 1 ? 's' : ''} illisible${n > 1 ? 's' : ''}.`)
  }
  if (dehors?.illisibles > 0) {
    phrases.push(dehors.illisibles > 1
      ? `${dehors.illisibles} opérations n’ont pas pu être lues : elles n’entrent dans aucun total.`
      : '1 opération n’a pas pu être lue : elle n’entre dans aucun total.')
  }
  if (dehors?.horsReseau > 0) {
    phrases.push(dehors.horsReseau > 1
      ? `${dehors.horsReseau} opérations appartiennent à des boutiques qui ne sont plus en service : écartées du total, comme leurs caisses le sont.`
      : '1 opération appartient à une boutique qui n’est plus en service : écartée du total, comme sa caisse l’est.')
  }
  return phrases
}

function Ligne({ libelle, pastille, valeur, testId, incomplet = false }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-brand-100 py-2.5 ordi:block ordi:rounded-xl ordi:border-t-0 ordi:bg-surface-2 ordi:px-[13px] ordi:py-2">
      <dt className="flex min-w-0 flex-1 items-center gap-2 text-[15px] text-ink ordi:text-sm ordi:text-ink-muted">
        <span className={`h-2.5 w-2.5 flex-none rounded-full ${pastille}`} aria-hidden="true" />
        {libelle}
      </dt>
      <dd className="text-right ordi:text-left">
        <span data-testid={testId} className="block whitespace-nowrap text-lg font-extrabold tabular-nums text-ink ordi:text-[clamp(20px,2.2vw,34px)] ordi:leading-tight"><Montant>{valeur}</Montant></span>
        {/* Sur le montant lui-même, pas seulement en bas de la carte : un
            montant incomplet ne doit pas se lire comme un total (relecture I-2). */}
        {incomplet && (
          <span data-testid={`${testId}-incomplet`} className="block text-[13px] font-semibold text-warn ordi:text-sm">incomplet</span>
        )}
      </dd>
    </div>
  )
}

/**
 * @param {object} p
 * @param {object|null} p.bilan          `bilanDesActives(...)`, `null` tant que les caisses sont en lecture
 * @param {boolean} [p.horsConnexion]    les soldes viennent du cache : toutes les boutiques comptent
 * @param {object|null} p.dehors         la réponse de `listArgentDehors`, `null` en lecture ou en échec
 * @param {boolean} p.dehorsEnVol
 * @param {boolean} p.dehorsEnEchec
 * @param {import('react').ReactNode} [p.fraicheur]  de quand datent ces chiffres
 */
function BilanReseau({ bilan, horsConnexion = false, dehors, dehorsEnVol, dehorsEnEchec, fraicheur = null }) {
  // ⚠ PERSONNE N'A TRAVAILLÉ CES DERNIÈRES 24 H : « — » et une phrase, jamais
  //   « 0 FCFA » en gros, qui ferait lire un réseau vide (relecture finale du
  //   chantier 6, I-1).
  const aucune = Boolean(bilan) && !horsConnexion && bilan.total > 0 && bilan.comptees === 0
  const dehorsVaut = (cle) => {
    if (dehorsEnEchec) return 'Indisponible'
    if (dehorsEnVol || !dehors || !bilan) return CHARGEMENT
    return aucune ? '—' : formatCurrency(bilan[cle])
  }
  const reserves = phrasesReserves(bilan, dehors)
  // ⚠ AUCUNE CAISSE LUE, AUCUNE SOMME : « 0 FCFA » en gros sur l'écran
  //   d'ouverture dirait que le réseau n'a rien (relecture finale, I-2) — par
  //   exemple hors connexion, avec un cache sans soldes.
  const caissesToutesIllisibles = Boolean(bilan) && bilan.comptees > 0 && bilan.illisibles >= bilan.comptees
  const caissesIncompletes = Boolean(bilan) && bilan.illisibles > 0 && !caissesToutesIllisibles
  const caisseVaut = (cle) => {
    if (!bilan) return CHARGEMENT
    if (aucune) return '—'
    return caissesToutesIllisibles ? 'Inconnu' : formatCurrency(bilan[cle])
  }
  const dehorsIncomplet = Boolean(dehors) && !dehorsEnEchec && dehors.illisibles > 0

  return (
    <section data-testid="bilan-reseau" aria-labelledby="titre-bilan-reseau" className="rounded-2xl border border-line bg-surface p-4 ordi:border-transparent ordi:p-[21px]">
      <div className="flex items-center justify-between gap-2">
        <h2 id="titre-bilan-reseau" className="text-xl font-extrabold text-brand-500 ordi:text-ink">Bilan du réseau</h2>
        {bilan && !horsConnexion && (
          <span data-testid="bilan-comptees" className="inline-flex flex-none items-baseline gap-1 rounded-full bg-success-soft px-3 py-1 text-base font-extrabold tabular-nums text-success">
            {`${bilan.comptees}/${bilan.total}`}{' '}
            <span className="text-[13px] font-bold ordi:text-sm">{bilan.total > 1 ? 'boutiques' : 'boutique'}</span>
          </span>
        )}
      </div>
      {fraicheur}
      {horsConnexion ? (
        <p data-testid="bilan-hors-connexion" role="alert" className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">
          Hors connexion : soldes gardés sur cet appareil, toutes les boutiques comptées.
        </p>
      ) : (
        <p className="mt-1 text-[13px] text-ink-muted ordi:text-sm">Comptées : les boutiques qui ont travaillé ces dernières 24 h</p>
      )}
      {aucune && (
        <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">Aucune boutique n’a travaillé ces dernières 24 h.</p>
      )}
      <dl className="mt-2 ordi:mt-[13px] ordi:grid ordi:grid-cols-4 ordi:gap-2">
        <Ligne libelle={`Stock ${DEALER_NETWORK}`} pastille="bg-net-orange" testId="bilan-stock"
          valeur={caisseVaut('sommeStock')} incomplet={caissesIncompletes} />
        <Ligne libelle="Espèces" pastille="bg-inflow" testId="bilan-especes"
          valeur={caisseVaut('sommeLiquidite')} incomplet={caissesIncompletes} />
        <Ligne libelle="Crédit" pastille="bg-brand-400" testId="bilan-credit" valeur={dehorsVaut('depots')} incomplet={dehorsIncomplet} />
        <Ligne libelle="Retraits non payés" pastille="bg-outflow" testId="bilan-retraits" valeur={dehorsVaut('retraits')} incomplet={dehorsIncomplet} />
      </dl>
      {reserves.length > 0 && (
        <div data-testid="bilan-reserves" className="mt-2 space-y-1 text-sm text-warn">
          {reserves.map((phrase) => <p key={phrase}>{phrase}</p>)}
        </div>
      )}
    </section>
  )
}

export default BilanReseau

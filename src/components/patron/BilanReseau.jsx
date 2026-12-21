import { formatCurrency } from '../../utils/formatCurrency.js'
import { DEALER_NETWORK } from '../../constants/dealerConstants.js'

/**
 * « Bilan du réseau » — en tête de l'onglet Boutiques du patron : le stock, les
 * espèces, le crédit et les retraits non payés de tout le réseau, une ligne par
 * chiffre, en gros (spec 2026-12-21-disposition-patron ; maquette validée). Le
 * patron est âgé et sur téléphone : le business d'abord, d'un coup d'œil.
 *
 * ⚠ AUCUNE LECTURE DE PLUS : ce sont les deux sommes que `PatronBoutiques`
 *   lit déjà (`listNetworkCaisses`, `listArgentDehors`). Elles portent sur tout
 *   le réseau, jamais sur la recherche.
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À UN ZÉRO (en-tête de `PatronBoutiques.jsx`) :
 *   « … » tant que la lecture n'a pas répondu, « Indisponible » quand elle a
 *   échoué, et la réserve dite en toutes lettres quand une somme est incomplète.
 * ⚠ LES PASTILLES SONT DES REPÈRES, PAS DU SENS : toujours doublées du mot, et
 *   les montants restent à l'encre — un crédit ou un retrait non payé n'est ni
 *   un échec ni un seuil bas (ronde de correction I3).
 */

const CHARGEMENT = '…'

function phrasesReserves(caisses, dehors) {
  const phrases = []
  if (caisses?.illisibles > 0) {
    const n = caisses.illisibles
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
    <div className="flex items-center justify-between gap-3 border-t border-brand-100 py-2.5">
      <dt className="flex min-w-0 flex-1 items-center gap-2 text-[15px] text-ink">
        <span className={`h-2.5 w-2.5 flex-none rounded-full ${pastille}`} aria-hidden="true" />
        {libelle}
      </dt>
      <dd className="text-right">
        <span data-testid={testId} className="block whitespace-nowrap text-lg font-extrabold tabular-nums text-ink">{valeur}</span>
        {/* Sur le montant lui-même, pas seulement en bas de la carte : un
            montant incomplet ne doit pas se lire comme un total (relecture I-2). */}
        {incomplet && (
          <span data-testid={`${testId}-incomplet`} className="block text-[13px] font-semibold text-warn">incomplet</span>
        )}
      </dd>
    </div>
  )
}

/**
 * @param {object} p
 * @param {object|null} p.caisses        la réponse de `listNetworkCaisses`, `null` en lecture
 * @param {object|null} p.dehors         la réponse de `listArgentDehors`, `null` en lecture ou en échec
 * @param {boolean} p.dehorsEnVol
 * @param {boolean} p.dehorsEnEchec
 */
function BilanReseau({ caisses, dehors, dehorsEnVol, dehorsEnEchec }) {
  const dehorsVaut = (cle) => (dehorsEnEchec ? 'Indisponible' : dehorsEnVol || !dehors ? CHARGEMENT : formatCurrency(dehors[cle]))
  const reserves = phrasesReserves(caisses, dehors)
  // ⚠ AUCUNE CAISSE LUE, AUCUNE SOMME : « 0 FCFA » en gros sur l'écran
  //   d'ouverture dirait que le réseau n'a rien (relecture finale, I-2) — par
  //   exemple hors connexion, avec un cache sans soldes.
  const caissesToutesIllisibles = Boolean(caisses) && caisses.total > 0 && caisses.illisibles >= caisses.total
  const caissesIncompletes = Boolean(caisses) && caisses.illisibles > 0 && !caissesToutesIllisibles
  const caisseVaut = (cle) => (!caisses ? CHARGEMENT : caissesToutesIllisibles ? 'Inconnu' : formatCurrency(caisses[cle]))
  const dehorsIncomplet = Boolean(dehors) && !dehorsEnEchec && dehors.illisibles > 0

  return (
    <section data-testid="bilan-reseau" aria-labelledby="titre-bilan-reseau" className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="titre-bilan-reseau" className="text-xl font-extrabold text-brand-500">Bilan du réseau</h2>
        {caisses && (
          <p className="text-sm text-ink-muted">{`${caisses.total} boutique${caisses.total > 1 ? 's' : ''}`}</p>
        )}
      </div>
      <dl className="mt-2">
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

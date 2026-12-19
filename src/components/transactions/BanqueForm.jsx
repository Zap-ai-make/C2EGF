import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTransactions } from '../../context/transactions.jsx'
import { useSimpleNetworkData } from '../../hooks/useSimpleNetworkData'
import { useToast } from '../../hooks/useToast'
import Toast from '../Toast'
import Dialog from '../ui/Dialog'
import { MESSAGES, NETWORK_OPTIONS } from '../../utils/constants.js'
import logger from '../../utils/logger.js'
import { ESPECE_INSUFFISANTE, STOCK_INSUFFISANT, estBanque, evaluerBanque, preparerBanque } from '../../utils/banque.js'

/**
 * L'onglet « Banque » de la fenêtre « Enregistrer une transaction »
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md).
 *
 * ⚠ ÉPURÉ, DANS LE DESIGN DE L'ONGLET AGENT (décision de l'utilisateur) : le
 *   montant, la nature, les deux boutons. Mêmes classes que `TransactionForm`,
 *   aucun texte d'explication — le bandeau dit seulement ce qui manque.
 *
 * Aucune nature cochée d'office : un défaut silencieux serait une erreur que
 * personne ne verrait.
 */

const RESEAU = NETWORK_OPTIONS[0]
const NATURES = [
  { cle: 'depot', libelle: 'Dépôt' },
  { cle: 'retrait', libelle: 'Retrait' },
]
const VIDE = { operation: '', montant: '' }
const NON_TERMINEES = 'Non Terminées'
const VALIDEE = 'Validée'

const depuisLigne = (ligne) => (ligne ? { operation: ligne.operation ?? '', montant: String(ligne.montant ?? '') } : VIDE)

const LIBELLE = 'block text-lg font-semibold text-gray-700 mb-1'
const BOUTON = 'px-6 py-2 rounded font-medium transition-colors'
const GRIS = 'bg-gray-200 text-gray-500 cursor-not-allowed'

function BanqueForm({ onComplete, onCancel, annoncer = null }) {
  const { ajouterBanque, modifierBanque, editingTransaction, clearEditTransaction } = useTransactions()
  const { getStock, getNetworkLiquidite } = useSimpleNetworkData()
  const { toasts, showToast, removeToast } = useToast()
  const enModif = estBanque(editingTransaction) ? editingTransaction : null
  const [champs, setChamps] = useState(() => depuisLigne(enModif))
  const [aConfirmer, setAConfirmer] = useState(null)
  const [enCours, setEnCours] = useState(false)
  // ⚠ VERROU SYNCHRONE : deux clics sur « Confirmer » dans le même instant
  //   partiraient tous deux, chacun avec son identifiant de file.
  const verrou = useRef(false)
  const idMontant = useId()

  // En modification, la saisie a déjà sorti son montant de la réserve qui part :
  // il compte dans ce qui est disponible, comme le serveur le rend avant de reprendre.
  const reserves = useMemo(() => {
    const disponibles = { stock: Number(getStock(RESEAU)) || 0, liquidite: Number(getNetworkLiquidite(RESEAU)) || 0 }
    if (enModif) disponibles[enModif.operation === 'retrait' ? 'stock' : 'liquidite'] += Number(enModif.montant) || 0
    return disponibles
  }, [getStock, getNetworkLiquidite, enModif])

  const evaluation = evaluerBanque({ ...champs, ...reserves })
  const desactive = !evaluation.ok || enCours
  const reserveManque = [STOCK_INSUFFISANT, ESPECE_INSUFFISANTE].includes(evaluation.raison)

  const demander = (statut) => {
    const preparation = preparerBanque({ ...champs, ...reserves })
    if (!preparation.ok) {
      showToast(preparation.raison, 'error')
      return
    }
    setAConfirmer({ ...preparation, statut })
  }

  // Après une opération enregistrée, le focus revient au montant, pour la suivante.
  const montantRef = useRef(null)
  const [retourDebut, setRetourDebut] = useState(0)
  useEffect(() => {
    if (retourDebut) montantRef.current?.focus()
  }, [retourDebut])

  const confirmer = useCallback(async () => {
    if (!aConfirmer || verrou.current) return
    verrou.current = true
    setEnCours(true)
    try {
      if (enModif) {
        await modifierBanque(enModif.id, { montant: aConfirmer.transaction.montant })
        clearEditTransaction()
        ;(annoncer ?? showToast)(MESSAGES.SUCCESS.TRANSACTION_MODIFIED, 'success')
        setAConfirmer(null)
        onComplete?.()
        return
      }
      await ajouterBanque(aConfirmer.transaction, aConfirmer.statut)
      showToast(MESSAGES.SUCCESS.TRANSACTION_SAVED, 'success')
      // La caisse reste ouverte : les champs se vident, pas la fenêtre.
      setChamps(VIDE)
      setAConfirmer(null)
      setRetourDebut((n) => n + 1)
    } catch (error) {
      setAConfirmer(null)
      showToast(error?.message || 'Erreur lors de la sauvegarde de la transaction', 'error')
      logger.user.error('Opération en banque', error)
    } finally {
      verrou.current = false
      setEnCours(false)
    }
  }, [aConfirmer, enModif, modifierBanque, ajouterBanque, clearEditTransaction, annoncer, showToast, onComplete])

  const annuler = () => {
    clearEditTransaction()
    onCancel?.()
  }

  return (
    <div>
      <div className="space-y-4 rounded-lg border border-line p-5">
        <div>
          <label htmlFor={idMontant} className={LIBELLE}>Montant (FCFA) :</label>
          {/* Aligné à droite en chiffres à chasse fixe, borné : la convention de caisse de TransactionForm. */}
          <input
            ref={montantRef}
            id={idMontant}
            type="number"
            value={champs.montant}
            onChange={(e) => setChamps((avant) => ({ ...avant, montant: e.target.value }))}
            placeholder="Saisir le montant"
            className={`w-full max-w-xs px-3 py-2 border-2 rounded text-right font-mono text-lg tabular-nums focus:outline-none transition-colors ${
              reserveManque
                ? 'border-danger focus-visible:ring-2 focus-visible:ring-danger'
                : 'border-line focus-visible:ring-2 focus-visible:ring-brand-400'
            }`}
          />
        </div>

        <fieldset>
          <legend className={LIBELLE}>Nature :</legend>
          {/* Les boîtes de l'onglet Agent, avec ses teintes d'entrée et de sortie. */}
          <div className="flex flex-col gap-3 md:flex-row">
            {NATURES.map(({ cle, libelle }) => {
              const actif = champs.operation === cle
              const figee = Boolean(enModif) && cle !== enModif.operation
              const teinte = !actif
                ? `border-line bg-surface ${figee ? '' : 'hover:border-brand-200'}`
                : cle === 'depot' ? 'border-inflow bg-inflow-soft' : 'border-outflow bg-outflow-soft'
              return (
                <label
                  key={cle}
                  className={`flex flex-1 items-center gap-3 rounded border-2 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-brand-400 ${figee ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${teinte}`}
                >
                  <input
                    type="radio"
                    name="natureBanque"
                    value={cle}
                    checked={actif}
                    disabled={figee}
                    onChange={() => setChamps((avant) => ({ ...avant, operation: cle }))}
                    className="h-4 w-4 accent-brand-500 focus:outline-none"
                  />
                  <span className={`font-semibold ${actif ? 'text-ink' : 'text-gray-700'}`}>{libelle}</span>
                </label>
              )
            })}
          </div>
        </fieldset>

        {!evaluation.ok && (
          <div className="rounded border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">{evaluation.raison}</div>
        )}

        <div className="flex flex-wrap gap-4 pt-4">
          {enModif ? (
            <>
              <button
                type="button"
                onClick={() => demander(NON_TERMINEES)}
                disabled={desactive}
                className={`${BOUTON} ${desactive ? GRIS : 'bg-brand-500 hover:bg-brand-600 text-white'}`}
              >
                {enCours ? 'Sauvegarde...' : 'Sauvegarder'}
              </button>
              <button
                type="button"
                onClick={annuler}
                className="rounded border border-line bg-surface px-6 py-2 font-medium text-ink transition-colors hover:bg-brand-50"
              >
                Annuler
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => demander(NON_TERMINEES)}
                disabled={desactive}
                className={`${BOUTON} ${desactive ? GRIS : 'border border-line bg-surface text-ink hover:bg-brand-50'}`}
              >
                Non Terminées
              </button>
              <button
                type="button"
                onClick={() => demander(VALIDEE)}
                disabled={desactive}
                className={`${BOUTON} ${desactive ? GRIS : 'bg-brand-500 hover:bg-brand-600 text-white'}`}
              >
                Valider
              </button>
            </>
          )}
        </div>
      </div>

      {/* Une fenêtre dans la fenêtre, comme celle de la transaction (audit du
          14 décembre, UI-07) : Échap ne ferme que la confirmation. */}
      <Dialog
        open={Boolean(aConfirmer)}
        onClose={() => { if (!enCours) setAConfirmer(null) }}
        title="Confirmer la transaction"
        testId="confirmation-banque"
      >
        {aConfirmer && (
          <>
            <div className="space-y-2 text-sm text-gray-700">
              <p><span className="font-semibold">Client:</span> {aConfirmer.details.clientName}</p>
              <p><span className="font-semibold">Nature:</span> {aConfirmer.details.type}</p>
              <p><span className="font-semibold">Montant:</span> {aConfirmer.details.amount} FCFA</p>
              <p><span className="font-semibold">Statut:</span> {aConfirmer.statut}</p>
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setAConfirmer(null)}
                disabled={enCours}
                className="rounded border border-line px-4 py-2 font-medium text-ink transition-colors hover:bg-brand-50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmer}
                disabled={enCours}
                className="rounded bg-brand-500 px-4 py-2 font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {enCours ? 'Sauvegarde...' : 'Confirmer'}
              </button>
            </div>
          </>
        )}
      </Dialog>

      <div className="fixed top-0 right-0 z-50 space-y-2 p-4">
        {toasts.map((toast) => (
          <Toast key={toast.id} message={toast.message} type={toast.type} duration={toast.duration} onClose={() => removeToast(toast.id)} />
        ))}
      </div>
    </div>
  )
}

export default BanqueForm

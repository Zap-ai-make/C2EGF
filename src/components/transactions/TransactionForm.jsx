import { repartirValeurAgent } from '../../utils/agentFields.js'
import { lignesSim } from '../../utils/simsFiche.js'
import { useState, useEffect, useMemo, useCallback, useId, useRef, useContext } from 'react'
import { Lightbulb, AlertTriangle } from 'lucide-react'
import ClientSearch from './ClientSearch'
import ClientInfoDisplay from './ClientInfoDisplay'
import { ClientsContext } from '../../context/ClientsContext.jsx'
import AlerteCreditsReseau from './AlerteCreditsReseau'
import { demandeDeCredits } from '../../utils/creditsReseau.js'
import { useCreditsReseau, oublierCreditsReseau } from '../../hooks/useCreditsReseau.js'
import { useToast } from '../../hooks/useToast'
import { useTransactions } from '../../context/transactions.jsx'
import { stockDejaPris } from '../../utils/financialImpact.js'
import { useSimpleNetworkData } from '../../hooks/useSimpleNetworkData'
import Toast from '../Toast'
import { NETWORK_OPTIONS, TRANSACTION_TYPES, MESSAGES } from '../../utils/constants.js'
import logger from '../../utils/logger.js'
import { reconnaitreClient } from '../../utils/rechercheClients.js'
import {
  clientDeLaTransaction,
  evaluerTransaction,
  preparerTransaction,
  estValidationDirecte,
  reseauxDisponibles,
  normaliserLibelle,
} from '../../utils/preparationTransaction.js'
import {
  REMB_SIEGE_ACTIF,
  TYPE_REMB_SIEGE,
  estRembSiege,
  evaluerRembSiege,
  preparerRembSiege,
} from '../../utils/rembSiege.js'
import { VASES } from '../../utils/ravitaillement.js'
import Dialog from '../ui/Dialog'
import ClientForm from '../ClientForm'
import { aLaFicheDe } from '../clients/DeplacerSim.jsx'

function TransactionForm({ clients, embedded = false, onComplete, onCancel, onAddClient = null, annoncer = null }) {
  const { toasts, showToast, removeToast } = useToast()
  const { addTransaction, editingTransaction, clearEditTransaction, updateTransaction, saveReopenedCorrection, ajouterRembSiege, modifierRembSiege } = useTransactions()
  const { validateAmount, getStock, getLiquidite, getFormattedStock } = useSimpleNetworkData()
  const [selectedClient, setSelectedClient] = useState(null)
  const [manualAgentCode, setManualAgentCode] = useState('')
  const [clientSearchResetToken, setClientSearchResetToken] = useState(0)
  // Le badge « Vérifié » du client choisi (spec 2026-12-23) ; sans fournisseur, rien.
  const verificationDe = useContext(ClientsContext)?.verificationDe
  const [amount, setAmount] = useState('')
  const [network, setNetwork] = useState('Orange')
  // Les libellés visibles RELIÉS à leur champ : sans ce lien, un lecteur
  // d'écran annonçait « zone d'édition, nombre » sur le montant (UI-03, TC-320).
  const idMontant = useId()
  const idReseau = useId()
  const [transactionType, setTransactionType] = useState('')
  // « Reçu en » d'un remboursement au siège : où l'agent a mis l'argent. Vide
  // tant que la caissière n'a pas choisi — un défaut serait une erreur de
  // réserve que personne ne verrait.
  const [balanceType, setBalanceType] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  // ⚠ VERROU SYNCHRONE : `setIsSubmitting` ne prend effet qu'au rendu suivant.
  //   Deux clics sur « Confirmer » dans le même instant partiraient tous deux,
  //   chacun avec son identifiant de file : deux opérations d'argent.
  const verrouConfirmation = useRef(false)
  // Après une transaction enregistrée, le focus revient au code agent, pour le
  // client suivant (relecture du lot E3, M-6). Le bouton qui avait ouvert la
  // confirmation est grisé une fois la saisie vidée : le focus tombait sur la page.
  const rechercheRef = useRef(null)
  const [retourRecherche, setRetourRecherche] = useState(0)
  useEffect(() => {
    if (retourRecherche) rechercheRef.current?.querySelector('input')?.focus()
  }, [retourRecherche])
  const [pendingConfirmation, setPendingConfirmation] = useState(null)
  // Le code tapé pour lequel on enregistre une fiche, ou null : la fenêtre est fermée.
  const [clientACreer, setClientACreer] = useState(null)
  // « sim » : la fenêtre ajoute une SIM à la fiche d'une personne déjà connue (plan 9).
  const [modeNouveauClient, setModeNouveauClient] = useState('client')


  // Remplir le formulaire si une transaction est en cours d'édition
  useEffect(() => {
    if (editingTransaction) {
      setSelectedClient(editingTransaction.client)
      setAmount(editingTransaction.montant.toString())
      setNetwork(editingTransaction.reseau)
      setTransactionType(editingTransaction.type)
      setBalanceType(editingTransaction.balanceType ?? '')
    }
  }, [editingTransaction])

  const estRemb = transactionType === TYPE_REMB_SIEGE
  // Le profil décide si la troisième nature existe ; lu au rendu, pas au chargement.
  const natures = REMB_SIEGE_ACTIF
    ? [...TRANSACTION_TYPES, { value: TYPE_REMB_SIEGE, label: TYPE_REMB_SIEGE }]
    : TRANSACTION_TYPES
  // En modification, une ligne ne change pas de famille : un remboursement au
  // siège a ses propres commandes, un dépôt les siennes (TC-387-7).
  const natureFigee = (valeur) => Boolean(editingTransaction)
    && (estRembSiege(editingTransaction) ? valeur !== TYPE_REMB_SIEGE : valeur === TYPE_REMB_SIEGE)

  // Auto-sélectionner un réseau disponible quand un client est sélectionné
  useEffect(() => {
    if (selectedClient) {
      const currentNetworkKey = network.toLowerCase()
      const isCurrentNetworkAvailable = selectedClient[currentNetworkKey] && selectedClient[currentNetworkKey].trim()

      if (!isCurrentNetworkAvailable) {
        // Trouver le premier réseau disponible
        const availableNetwork = NETWORK_OPTIONS.find(option => {
          const networkKey = option.toLowerCase()
          return selectedClient[networkKey] && selectedClient[networkKey].trim()
        })

        if (availableNetwork) {
          setNetwork(availableNetwork)
          showToast(`Réseau automatiquement sélectionné: ${availableNetwork}`, 'info')
        } else {
          // Aucun réseau disponible pour ce client - fallback gracieux
          console.warn('Aucun réseau disponible pour le client:', selectedClient)
          showToast(
            `Attention : ${selectedClient.nom} ${selectedClient.prenom} n'a aucun code réseau configuré. Veuillez configurer au moins un réseau pour ce client.`,
            'warning'
          )
          // Garder le réseau par défaut pour permettre la saisie mais désactiver la validation
          setNetwork('Orange') // réseau par défaut
        }
      }
    }
  }, [selectedClient, network, showToast])

  // ⚠ UN IDENTIFIANT TAPÉ EN ENTIER DÉSIGNE SA FICHE, même sans clic dans la
  //   liste. Avant, il partait sur un « Client Non enregistré » : code gardé,
  //   lien à la fiche perdu. Le code d'abord, le téléphone à défaut ; un
  //   téléphone partagé par deux fiches ne désigne personne, et il faut choisir.
  const reconnaissance = useMemo(
    () => (selectedClient ? null : reconnaitreClient(clients, manualAgentCode)),
    [clients, selectedClient, manualAgentCode],
  )
  const clientDesigne = selectedClient || reconnaissance?.client || null

  // Le code tapé qui ne désigne aucune fiche : affiché « Non enregistré », et
  // cherché tel quel dans les crédits du réseau.
  const clientManuel = useMemo(() => {
    const code = manualAgentCode.trim()
    return code && !reconnaissance?.ambigus
      ? { nom: 'Client', prenom: 'Non enregistré', orange: code, isManual: true }
      : null
  }, [manualAgentCode, reconnaissance])

  // ⚠ UN CRÉDIT AILLEURS SE MONTRE, IL NE BLOQUE RIEN (spec 2026-12-15-credits-
  //   reseau). Pas pendant une MODIFICATION : la ligne qu'on corrige serait
  //   elle-même annoncée comme un crédit.
  const demandeCredits = useMemo(
    () => (editingTransaction ? null : demandeDeCredits({ client: clientDesigne || clientManuel, lignes: clients })),
    [editingTransaction, clientDesigne, clientManuel, clients],
  )
  const creditsReseau = useCreditsReseau(demandeCredits)

  // Le client de la transaction : la fiche désignée, sinon le code tapé.
  const transactionClient = useMemo(
    () => clientDeLaTransaction({ client: clientDesigne, codeTape: manualAgentCode, reseau: network }),
    [clientDesigne, manualAgentCode, network],
  )

  // En modification, la ligne a déjà pris son stock : le contrôle ne le lui redemande
  // pas. Sans cela, corriger un dépôt à la baisse était refusé quand le stock était
  // à sec, alors que la correction en rend. Le serveur reste le garant.
  const controlerStock = useCallback((reseau, montant, type) => {
    const marge = editingTransaction && reseau === editingTransaction.reseau
      ? (editingTransaction.stockDejaPris ?? stockDejaPris(editingTransaction))
      : 0
    return validateAmount(reseau, montant, type, marge)
  }, [editingTransaction, validateAmount])

  // Ce que les boutons permettent, et pourquoi pas. Les règles vivent dans
  // preparationTransaction.js : l'assistant prépare avec les mêmes.
  const formValidation = useMemo(() => (estRemb
    ? evaluerRembSiege({
      client: transactionClient,
      ambigus: reconnaissance?.ambigus,
      montant: amount,
      reseau: network,
      balanceType,
      stock: Number(getStock(network)) || 0,
    })
    : evaluerTransaction({
      client: transactionClient,
      ambigus: reconnaissance?.ambigus,
      montant: amount,
      type: transactionType,
      reseau: network,
      validateAmount: controlerStock,
      liquidite: getLiquidite(),
    })), [estRemb, transactionClient, reconnaissance, amount, transactionType, network, balanceType, getStock, controlerStock, getLiquidite])

  const handleSubmit = useCallback(async (statut) => {
    const isDirectValidation = estValidationDirecte(statut)
    if (!formValidation.isFormValid || isSubmitting || (isDirectValidation && !formValidation.actionStates.canValidate)) {
      if (!formValidation.isFormValid) {
        const reason = formValidation.stockValidation.message ||
          formValidation.networkValidation.message ||
          (isDirectValidation ? formValidation.actionStates.validateReason : formValidation.actionStates.nonTermineeReason) ||
          MESSAGES.ERRORS.FORM_INCOMPLETE
        showToast(reason, 'error')
      }
      else if (isDirectValidation && !formValidation.actionStates.canValidate) showToast(formValidation.actionStates.validateReason, 'error')
      return
    }

    setIsSubmitting(true)

    const preparation = estRemb
      ? preparerRembSiege({ client: transactionClient, reseau: network, montant: amount, balanceType, statut })
      : preparerTransaction({
        client: transactionClient,
        reseau: network,
        montant: amount,
        type: transactionType,
        statut,
      })
    if (!preparation.ok) {
      showToast(preparation.raison, 'error')
      setIsSubmitting(false)
      return
    }

    setPendingConfirmation({
      // Un remboursement au siège part par ses propres commandes, jamais par
      // `addTransaction` : le serveur refuserait son type.
      ...(estRemb ? { rembSiege: preparation.transaction } : { transactionData: preparation.transactionData }),
      isDirectValidation,
      details: preparation.details,
    })
    setIsSubmitting(false)
  }, [
    estRemb,
    balanceType,
    formValidation.isFormValid,
    formValidation.stockValidation.message,
    formValidation.networkValidation.message,
    formValidation.actionStates.canValidate,
    formValidation.actionStates.validateReason,
    formValidation.actionStates.nonTermineeReason,
    isSubmitting,
    transactionClient,
    network,
    amount,
    transactionType,
    showToast
  ])

  const confirmPendingSubmit = useCallback(async () => {
    if (!pendingConfirmation || verrouConfirmation.current) return
    verrouConfirmation.current = true

    setIsSubmitting(true)

    try {
      if (pendingConfirmation.rembSiege) {
        const dire = annoncer ?? showToast
        if (editingTransaction) {
          // Le statut ne se modifie pas : la ligne reste en attente d'envoi.
          const { statut: _statut, ...updates } = pendingConfirmation.rembSiege
          await modifierRembSiege(editingTransaction.id, updates)
          clearEditTransaction()
          dire(MESSAGES.SUCCESS.TRANSACTION_MODIFIED, 'success')
        } else {
          await ajouterRembSiege(pendingConfirmation.rembSiege)
          showToast(
            pendingConfirmation.isDirectValidation ? MESSAGES.SUCCESS.TRANSACTION_VALIDATED : MESSAGES.SUCCESS.TRANSACTION_SAVED,
            'success'
          )
        }
      } else if (editingTransaction) {
        // Une ligne venue de l'historique y RETOURNE : on enchaîne la
        // correction et la revalidation par le mode de règlement mémorisé, au
        // lieu de l'abandonner dans les non terminées où la caissière devrait
        // la retrouver et la revalider à la main.
        if (editingTransaction.reopenedFromHistoryId) await saveReopenedCorrection(editingTransaction, pendingConfirmation.transactionData)
        else await updateTransaction(editingTransaction.id, pendingConfirmation.transactionData)
        clearEditTransaction()
        // Le formulaire se ferme juste après : son message partirait avec lui. La
        // page qui le porte le garde à l'écran.
        const dire = annoncer ?? showToast
        dire(
          editingTransaction.reopenedFromHistoryId
            ? MESSAGES.SUCCESS.TRANSACTION_CORRECTED
            : MESSAGES.SUCCESS.TRANSACTION_MODIFIED,
          'success',
        )
      } else {
        await addTransaction(pendingConfirmation.transactionData)
        showToast(
          pendingConfirmation.isDirectValidation ? MESSAGES.SUCCESS.TRANSACTION_VALIDATED : MESSAGES.SUCCESS.TRANSACTION_SAVED,
          'success'
        )
      }

      // Ce qu'on vient d'enregistrer peut être un crédit : la réponse gardée
      // pour ce client ne vaut plus.
      oublierCreditsReseau()
      setSelectedClient(null)
      setManualAgentCode('')
      setClientSearchResetToken(prev => prev + 1)
      setAmount('')
      setNetwork(NETWORK_OPTIONS[0])
      setTransactionType('')
      setBalanceType('')
      setPendingConfirmation(null)
      if (!editingTransaction) setRetourRecherche((n) => n + 1)

      // La caisse reste ouverte entre deux clients : les champs sont vidés, pas
      // la fenêtre. Rouvrir la modale à chaque passage coûtait un geste par
      // client, toute la journée. En MODIFICATION c'est l'inverse : rien à
      // enchaîner, et un formulaire vide après une sauvegarde laisserait croire
      // qu'on peut encore agir sur la ligne qu'on vient de quitter.
      if (editingTransaction) onComplete?.()
    } catch (error) {
      // La confirmation se ferme : derrière elle, le message serait dans une
      // zone inerte, que le lecteur d'écran ne lit pas (relecture du lot E3,
      // M-7). La saisie reste, et le focus revient au bouton qui l'a ouverte.
      setPendingConfirmation(null)
      showToast(error?.message || 'Erreur lors de la sauvegarde de la transaction', 'error')
      logger.user.error('Transaction save', error)
    } finally {
      verrouConfirmation.current = false
      setIsSubmitting(false)
    }
  }, [pendingConfirmation, editingTransaction, updateTransaction, saveReopenedCorrection, clearEditTransaction, showToast, annoncer, addTransaction, ajouterRembSiege, modifierRembSiege, onComplete])

  const cancelPendingSubmit = useCallback(() => {
    setPendingConfirmation(null)
  }, [])

  /**
   * Enregistrer la fiche du client SANS quitter la transaction.
   *
   * La fiche part par le même chemin que l'onglet Clients (`onAddClient`, donc
   * le même contrôle de doublon côté serveur), puis devient le client de la
   * transaction. Un refus laisse la fenêtre ouverte : ClientForm affiche la
   * raison, et rien n'est choisi à la place de la caissière.
   */
  // `envoi` : la fiche, et la SIM prise à une autre fiche (`simDe`,
  // « Déplacer la SIM dans cette fiche », spec 2026-12-06).
  const enregistrerNouveauClient = useCallback(async (...envoi) => {
    const cree = await onAddClient(...envoi)
    setClientACreer(null)
    if (cree?.id) {
      setSelectedClient(cree)
      setManualAgentCode('')
      // Une personne déjà connue (plan 9) : sa fiche a reçu la SIM, rien n'a été créé.
      showToast(envoi[1]?.dansLaFiche
        ? `SIM ajoutée ${aLaFicheDe(cree)}`
        : `Client enregistré : ${[cree.prenom, cree.nom].filter(Boolean).join(' ')}`, 'success')
    }
  }, [onAddClient, showToast])

  /**
   * Le contrôle de doublon a trouvé la fiche : c'est elle, la cliente — sur la
   * SIM trouvée, pas sur sa principale (relecture du plan 8, I-1). La ligne de
   * cette SIM porte son code dans `orange`, le code de l'opération.
   */
  const choisirFicheExistante = useCallback((fiche, sim = null) => {
    setClientACreer(null)
    setSelectedClient((sim && lignesSim([fiche]).find((ligne) => ligne.simId === sim.id)) || lignesSim([fiche])[0] || fiche)
    setManualAgentCode('')
  }, [])

  /** Le code tapé pré-remplit le bon champ : sept chiffres → code, huit → numéro. */
  const valeursDeDepart = useMemo(() => {
    if (clientACreer === null) return null
    return /\d/.test(clientACreer) ? repartirValeurAgent(clientACreer) : { nom: clientACreer }
  }, [clientACreer])

  const handleCancel = useCallback(() => {
    clearEditTransaction()
    // Reset form
    setSelectedClient(null)
    setManualAgentCode('')
    setClientSearchResetToken(prev => prev + 1)
    setAmount('')
    setNetwork('Orange')
    setTransactionType('')
    setBalanceType('')
    showToast(MESSAGES.SUCCESS.MODIFICATION_CANCELLED, 'info')
    onCancel?.()
  }, [clearEditTransaction, showToast, onCancel])

  const nonTermineeDisabledReason = !formValidation.isFormValid || !formValidation.actionStates.canMarkAsNonTermine
    ? formValidation.actionStates.nonTermineeReason
    : ''
  const validateDisabledReason = !formValidation.isFormValid || !formValidation.actionStates.canValidate
    ? formValidation.actionStates.validateReason
    : ''

  return (
    <div className={embedded ? '' : 'rounded-lg bg-white p-6 shadow-md'}>
      {editingTransaction && (
        <div className="mb-4 rounded border border-brand-200 bg-brand-50 p-3">
          <h3 className="text-lg font-medium text-brand-600">
            Modification de la transaction
          </h3>
        </div>
      )}
      {/* Le filet qui enferme la saisie : il dit où commence et où finit ce que
          le gérant doit remplir, dans une modale où le fond de l'écran reste
          visible. Sans lui, les champs flottaient contre le bord du dialogue. */}
      <div className="space-y-4 rounded-lg border border-line p-5">
        {/* Recherche de client */}
        <div ref={rechercheRef}>
          <ClientSearch 
            clients={clients} 
            onClientSelect={setSelectedClient}
            selectedClient={selectedClient}
            onManualCodeChange={setManualAgentCode}
            onEnregistrerNouveau={onAddClient ? setClientACreer : null}
            resetToken={clientSearchResetToken}
          />
        </div>

        {/* Affichage des informations du client sélectionné */}
        <ClientInfoDisplay
          client={clientDesigne || clientManuel}
          badge={creditsReseau.badge}
          verification={clientDesigne && verificationDe ? verificationDe(clientDesigne.id) : null}
        />
        <AlerteCreditsReseau {...creditsReseau} />

        {/* Montant */}
        <div>
          <label htmlFor={idMontant} className="block text-lg font-semibold text-gray-700 mb-1">
            Montant (FCFA) :
          </label>
          <input
            id={idMontant}
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Saisir le montant"
            /* Aligné à droite et en chiffres à chasse fixe : un montant se lit
               par ses unités, et deux saisies successives doivent s'aligner
               colonne par colonne. C'est la convention de toute caisse.

               Mais un champ pleine largeur renvoyait les chiffres loin du
               libellé : on tapait à un bout de la ligne en lisant à l'autre.
               Le champ est donc borné — il reste assez large pour un montant à
               neuf chiffres, pas davantage. */
            className={`w-full max-w-xs px-3 py-2 border-2 rounded text-right font-mono text-lg tabular-nums focus:outline-none transition-colors ${
              formValidation.stockValidation.isValid
                ? 'border-line focus-visible:ring-2 focus-visible:ring-brand-400'
                : 'border-danger focus-visible:ring-2 focus-visible:ring-danger'
            }`}
          />

          {/* Indicateur de stock disponible avec alertes */}
          {/* Le remboursement reçu en Espèce, validé d'un geste, sort du stock :
              la caissière doit le voir avant de cliquer. */}
          {network && (['depot', 'credit'].includes(normaliserLibelle(transactionType)) || (estRemb && balanceType === 'liquidite')) && (
            <div className="mt-2 space-y-1">
              <div className="text-sm text-gray-600">
                Stock disponible pour {network}: <span className="font-semibold">{getFormattedStock(network)} FCFA</span>
              </div>

              {/* Alertes de stock */}
              {(() => {
                const currentStock = getStock(network)
                if (currentStock <= 0) {
                  return (
                    <div className="flex items-center gap-2 rounded border border-danger/30 bg-danger-soft p-2 text-sm">
                      <div className="h-2 w-2 rounded-full bg-danger motion-safe:animate-pulse" />
                      <span className="font-medium text-danger">Stock épuisé</span>
                    </div>
                  )
                } else if (currentStock < 10000) {
                  return (
                    <div className="flex items-center gap-2 rounded border border-warn/30 bg-warn-soft p-2 text-sm">
                      <div className="h-2 w-2 rounded-full bg-warn motion-safe:animate-pulse" />
                      <span className="font-medium text-warn">Stock très faible</span>
                    </div>
                  )
                } else if (currentStock < 25000) {
                  return (
                    <div className="flex items-center gap-2 rounded border border-warn/30 bg-warn-soft p-2 text-sm">
                      <div className="h-2 w-2 rounded-full bg-warn" />
                      <span className="font-medium text-warn">Stock faible</span>
                    </div>
                  )
                }
                return null
              })()}
            </div>
          )}

          {/* Message d'erreur de validation */}
          {!formValidation.stockValidation.isValid && (
            <div className="mt-1 text-sm text-danger">
              {formValidation.stockValidation.message}
            </div>
          )}
        </div>

        {/* Réseau — le SÉLECTEUR n'apparaît qu'à partir de deux réseaux.
            C2EGF n'en opère qu'un : demander à chaque saisie de choisir dans une
            liste d'un seul élément était un geste pour rien, et un geste de
            travers possible. Le réseau continue d'être porté par l'état et
            envoyé avec la transaction ; il vient du profil au lieu de la main.
            Les messages de validation, eux, restent affichés dans tous les cas :
            « ce client n'a pas de code Orange » doit se voir même sans liste. */}
        <div>
          {NETWORK_OPTIONS.length > 1 && (
          <>
          <label htmlFor={idReseau} className="block text-lg font-semibold text-gray-700 mb-1">
            Réseau :
          </label>
          <select
            id={idReseau}
            value={network}
            onChange={(e) => setNetwork(e.target.value)}
            className={`w-full px-3 py-2 border-2 rounded focus:outline-none bg-white transition-colors ${
              formValidation.networkValidation.isValid
                ? 'border-line focus-visible:ring-2 focus-visible:ring-brand-400'
                : 'border-danger focus-visible:ring-2 focus-visible:ring-danger'
            }`}
          >
            {NETWORK_OPTIONS.map(option => {
              const networkKey = option.toLowerCase()
              const isDisabled = selectedClient && !selectedClient[networkKey]?.trim()

              return (
                <option
                  key={option}
                  value={option}
                  disabled={isDisabled}
                  className={isDisabled ? 'text-gray-400' : ''}
                >
                  {option} {isDisabled ? '(Non disponible)' : ''}
                </option>
              )
            })}
          </select>
          </>
          )}

          {/* Message d'erreur de validation réseau */}
          {!formValidation.networkValidation.isValid && (selectedClient || manualAgentCode.trim()) && (
            <div className="mt-2 space-y-2">
              <div className="text-sm text-danger">
                {formValidation.networkValidation.message}
              </div>

              {/* Suggestion de réseaux disponibles */}
              {reseauxDisponibles(selectedClient).length > 0 && (
                <div className="flex items-start gap-2 text-sm text-brand-400">
                  <Lightbulb aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Réseaux disponibles pour ce client : {reseauxDisponibles(selectedClient).join(', ')}</span>
                </div>
              )}

              {/* Message d'aide si aucun réseau disponible */}
              {selectedClient && reseauxDisponibles(selectedClient).length === 0 && (
                <div className="flex items-start gap-2 rounded border border-warn/30 bg-warn-soft p-2 text-sm text-warn">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                  Ce client n'a aucun code réseau configuré.
                  <br />
                  Rendez-vous dans la section "Clients" pour ajouter au moins un code réseau à ce client.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Nature de la transaction */}
        <div>
          <label className="block text-lg font-semibold text-gray-700 mb-1">
            Nature :
          </label>
          {/* Une boîte par nature, au lieu d'un bloc unique coupé d'un trait :
              chaque option devient une cible franche, et la sélection se lit
              sur la boîte elle-même. La teinte retenue (entrée / sortie) ne
              porte jamais seule l'information — le radio natif reste visible et
              coché (DESIGN.md §5). */}
          <div className="flex flex-col gap-3 md:flex-row">
            {natures.map((type) => {
              const actif = transactionType === type.value
              const nature = normaliserLibelle(type.value)
              const figee = natureFigee(type.value)
              // Le remboursement au siège n'est ni une entrée ni une sortie de
              // client : son propre bleu ciel, pas inflow/outflow.
              const teinte = !actif
                ? `border-line bg-surface ${figee ? '' : 'hover:border-brand-200'}`
                : nature === 'depot' ? 'border-inflow bg-inflow-soft'
                : nature === 'retrait' ? 'border-outflow bg-outflow-soft'
                : type.value === TYPE_REMB_SIEGE ? 'border-siege bg-siege-soft'
                : 'border-pending bg-pending-soft'

              return (
                <label
                  key={type.value}
                  className={`flex flex-1 items-center gap-3 rounded border-2 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-brand-400 ${figee ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${teinte}`}
                >
                  <input
                    type="radio"
                    name="transactionType"
                    value={type.value}
                    checked={actif}
                    disabled={figee}
                    onChange={(e) => setTransactionType(e.target.value)}
                    className="h-4 w-4 accent-brand-500 focus:outline-none"
                  />
                  <span className={`font-semibold ${actif ? 'text-ink' : 'text-gray-700'}`}>{type.label}</span>
                </label>
              )
            })}
          </div>
        </div>

        {/* « Reçu en » : où l'agent a mis l'argent qu'il rembourse au siège. */}
        {estRemb && (
          <fieldset>
            <legend className="block text-lg font-semibold text-gray-700 mb-1">Reçu en :</legend>
            <div className="flex flex-col gap-3 md:flex-row">
              {VASES.map((vase) => {
                const actif = balanceType === vase.cle
                return (
                  <label
                    key={vase.cle}
                    className={`flex flex-1 cursor-pointer items-center gap-3 rounded border-2 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-brand-400 ${
                      actif ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface hover:border-brand-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="recuEn"
                      value={vase.cle}
                      checked={actif}
                      onChange={(e) => setBalanceType(e.target.value)}
                      className="h-4 w-4 accent-brand-500 focus:outline-none"
                    />
                    <span className={`font-semibold ${actif ? 'text-ink' : 'text-gray-700'}`}>{vase.libelle}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        )}

        {/* Boutons d'action */}
        {(nonTermineeDisabledReason || validateDisabledReason) && (
          <div className="rounded border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
            {validateDisabledReason || nonTermineeDisabledReason}
          </div>
        )}

        <div className="flex flex-wrap gap-4 pt-4">
          {editingTransaction ? (
            <>
              <button
                onClick={() => handleSubmit('Non Terminées')}
                disabled={!formValidation.isFormValid || isSubmitting}
                className={`px-6 py-2 rounded font-medium transition-colors ${
                  !formValidation.isFormValid || isSubmitting
                    ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                    : 'bg-brand-500 hover:bg-brand-600 text-white'
                }`}
              >
                {isSubmitting ? 'Sauvegarde...' : 'Sauvegarder'}
              </button>
              <button
                onClick={handleCancel}
                className="rounded border border-line bg-surface px-6 py-2 font-medium text-ink transition-colors hover:bg-brand-50"
              >
                Annuler
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => handleSubmit('Non Terminées')}
                disabled={!formValidation.actionStates.canMarkAsNonTermine || !formValidation.isFormValid || isSubmitting}
                className={`px-6 py-2 rounded font-medium transition-colors ${
                  !formValidation.actionStates.canMarkAsNonTermine || !formValidation.isFormValid || isSubmitting
                    ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                    : 'border border-line bg-surface text-ink hover:bg-brand-50'
                }`}
                title={
                  isSubmitting
                    ? 'Traitement en cours...'
                    : !formValidation.isFormValid
                    ? nonTermineeDisabledReason
                    : !formValidation.actionStates.canMarkAsNonTermine
                    ? nonTermineeDisabledReason
                    : 'Marquer la transaction comme non terminée'
                }
              >
                {isSubmitting ? 'Traitement...' : 'Non Terminées'}
              </button>

              <button
                onClick={() => handleSubmit('Validée')}
                disabled={!formValidation.actionStates.canValidate || !formValidation.isFormValid || isSubmitting}
                className={`px-6 py-2 rounded font-medium transition-colors ${
                  !formValidation.actionStates.canValidate || !formValidation.isFormValid || isSubmitting
                    ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                    : 'bg-brand-500 hover:bg-brand-600 text-white'
                }`}
                title={
                  isSubmitting
                    ? 'Validation en cours...'
                    : !formValidation.isFormValid
                    ? validateDisabledReason
                    : !formValidation.actionStates.canValidate
                    ? validateDisabledReason
                    : 'Valider la transaction immédiatement'
                }
              >
                {isSubmitting ? 'Validation...' : 'Valider'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ⚠ UNE FENÊTRE DANS LA FENÊTRE (audit du 14 décembre, UI-07). Le calque
          fait main était hors de la pile : Échap fermait toute la saisie, le
          focus n'y entrait pas. Ici, Échap ne ferme que la confirmation, et le
          focus revient sur le bouton qui l'a ouverte. */}
      <Dialog
        open={Boolean(pendingConfirmation)}
        onClose={() => { if (!isSubmitting) cancelPendingSubmit() }}
        title="Confirmer la transaction"
        testId="confirmation-transaction"
      >
        {pendingConfirmation && (
          <>
            <div className="space-y-2 text-sm text-gray-700">
              <p><span className="font-semibold">Client:</span> {pendingConfirmation.details.clientName}</p>
              <p><span className="font-semibold">Nature:</span> {pendingConfirmation.details.type}</p>
              <p><span className="font-semibold">Montant:</span> {pendingConfirmation.details.amount} FCFA</p>
              {pendingConfirmation.details.recuEn && (
                <p><span className="font-semibold">Reçu en:</span> {pendingConfirmation.details.recuEn}</p>
              )}
              <p><span className="font-semibold">Réseau:</span> {pendingConfirmation.details.network}</p>
              <p><span className="font-semibold">Statut:</span> {pendingConfirmation.details.statut}</p>
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={cancelPendingSubmit}
                disabled={isSubmitting}
                className="rounded border border-line px-4 py-2 font-medium text-ink transition-colors hover:bg-brand-50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmPendingSubmit}
                disabled={isSubmitting}
                className="rounded bg-brand-500 px-4 py-2 font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {isSubmitting ? 'Sauvegarde...' : 'Confirmer'}
              </button>
            </div>
          </>
        )}
      </Dialog>

      {onAddClient && (
        <Dialog
          open={clientACreer !== null}
          onClose={() => setClientACreer(null)}
          title={modeNouveauClient === 'sim' ? 'Ajouter une SIM à sa fiche' : 'Enregistrer un client'}
          description={modeNouveauClient === 'sim' ? 'La SIM ira sur la fiche de cette personne.' : "Les champs marqués d'une étoile sont obligatoires"}
          largeur="max-w-6xl"
          spacious
          testId="nouveau-client-dialog"
        >
          {clientACreer !== null && (
            <ClientForm
              embedded
              valeursDeDepart={valeursDeDepart}
              onSubmit={enregistrerNouveauClient}
              onOuvrirFiche={choisirFicheExistante}
              pourUneTransaction
              onModeChange={setModeNouveauClient}
            />
          )}
        </Dialog>
      )}

      {/* Toasts */}
      <div className="fixed top-0 right-0 z-50 space-y-2 p-4">
        {toasts.map(toast => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>
    </div>
  )
}

export default TransactionForm

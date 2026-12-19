/*
 * « ANNULER » À L'ÉCRAN, « Supprimée » DANS LES DONNÉES — ET C'EST VOULU.
 *
 * La boutique dit « annuler » : c'est son mot pour ce geste, et c'est celui
 * que porte l'interface. Le registre, lui, continue d'écrire deux statuts
 * distincts — « Supprimée » pour une saisie fausse qu'on corrige, « Annulée »
 * pour une décision métier assumée. Les confondre en base effacerait une
 * information que personne ne pourrait reconstituer ensuite ; les distinguer
 * à l'écran n'apportait rien à qui veut seulement défaire sa ligne.
 */

import { Fragment, useState, useRef, useEffect, useMemo, memo, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import { useTransactions } from '../../context/transactions.jsx'
import { useTheme } from '../../context/ThemeContext.jsx'
import { PAYMENT_METHODS } from '../../utils/constants.js'
import { REFUSEE, REGLEMENT } from '../../services/fileEnvoi.js'
import { getClientName, nomDeLigne, libelleDeLigne, typeDeTeinte, formatTransactionDateTime } from '../../utils/helpers.js'
import { SkeletonRow } from '../ui/SkeletonList.jsx'
import EmptyState from '../ui/EmptyState.jsx'
import Dialog from '../ui/Dialog.jsx'
import { ChevronLeft } from 'lucide-react'
import { ClipboardCheck } from 'lucide-react'
import OptimisticToast from '../ui/OptimisticToast.jsx'
import logger from '../../utils/logger.js'
import { generateIdempotencyKey } from '../../services/settlementService.js'
import { MONTANT_MINIMUM_REGLEMENT, montantProposeDuReglement, verifierMontantReglement } from '../../utils/reglement.js'
import { prefereMouvementReduit } from '../../hooks/useReducedMotion.js'
import { natureEnAttente, sommesEnAttente } from '../../utils/caisse.js'
import { attenteDe, instantDeDepart } from '../../utils/attente.js'
import { libelleDuGroupe, regrouperParClientEtType } from '../../utils/regroupement.js'
import { bordureCadre } from '../../utils/cadreGroupe.js'
import { BandeauGroupe, EspaceGroupe } from '../ui/CadreGroupe.jsx'
import BadgeCaisse from './BadgeCaisse.jsx'
import { placerMenu } from '../../utils/placementMenu.js'
import { ChevronRight } from 'lucide-react'
import { useEnvois } from '../../context/envoisContexte.js'
import EtatEnvoi from '../ui/EtatEnvoi.jsx'
import EnvoiSiegeMenu from './EnvoiSiegeMenu.jsx'
import TrancheTransfertMenu from './TrancheTransfertMenu.jsx'
import EncaissementBanqueMenu from './EncaissementBanqueMenu.jsx'
import { consequenceAnnulationTransfert, estTransfertArgent } from '../../utils/transfertArgent.js'
import { consequenceAnnulationBanque, estBanque } from '../../utils/banque.js'
import { consequenceAnnulation, estRembSiege, REMB_SIEGE_ACTIF } from '../../utils/rembSiege.js'
import { libelleVase } from '../../utils/ravitaillement.js'
import { useDemandesAgent } from '../../hooks/useDemandesAgent.js'
import { useRegardDeLaCaissiere } from '../../hooks/useRegardDeLaCaissiere.js'
import { dejaSaisie, demandeurCommun, encaisseApres, estRemboursement, vientDArriver } from '../../utils/demandesAgent.js'
import { accepterDemandeAgent, accepterRemboursementAgent, rejeterDemandeAgent } from '../../services/demandesAgentService.js'
import LigneDemandeAgent, { BandeauRemboursement, LigneRemboursementAgent } from './LigneDemandeAgent.jsx'

/** Les règlements d'une ligne qui attendent le réseau, et ceux qu'il a refusés. */
function ReglementsEnAttente({ reglements, onRetirer }) {
  if (!reglements?.length) return null
  return (
    <ul className="mt-1 space-y-0.5 text-xs font-normal">
      {reglements.map((r) => {
        const libelle = `${r.type === REGLEMENT ? 'Règlement' : 'Remboursement'} ${Number(r.amount).toLocaleString('fr-FR')} FCFA (${r.paymentMethod})`
        return r.etat === REFUSEE ? (
          <li key={r.id} className="text-danger" data-testid="reglement-refuse">
            {libelle} refusé : {r.erreur?.message || 'refusé par le serveur.'}{' '}
            <button type="button" onClick={() => onRetirer(r.id)} className="underline">Retirer</button>
          </li>
        ) : (
          <li key={r.id} className="text-warn" data-testid="reglement-en-attente">{libelle} en attente d’envoi</li>
        )
      })}
    </ul>
  )
}

// Les teintes des cases, en classes ENTIÈRES : Tailwind ne produit que celles
// qu'il lit telles quelles dans les sources.
const TEINTES_CASES = {
  tout: { texte: 'text-ink', cadre: 'border-line bg-surface', anneau: 'ring-ink/40' },
  depot: { texte: 'text-inflow', cadre: 'border-inflow/30 bg-inflow-soft', anneau: 'ring-inflow' },
  retrait: { texte: 'text-danger', cadre: 'border-danger/30 bg-danger-soft', anneau: 'ring-danger' },
  siege: { texte: 'text-siege', cadre: 'border-siege/30 bg-siege-soft', anneau: 'ring-siege' },
  transfert: { texte: 'text-transfert', cadre: 'border-transfert/30 bg-transfert-soft', anneau: 'ring-transfert' },
  retraitTransfert: { texte: 'text-transfert', cadre: 'border-transfert/30 bg-transfert-soft', anneau: 'ring-transfert' },
  banque: { texte: 'text-brand-600', cadre: 'border-brand-200 bg-brand-50', anneau: 'ring-brand-500' },
}

/**
 * Une case au-dessus des non terminées : son compte, son libellé, son total,
 * et le filtre qu'elle pose sur le tableau. Sans `total`, pas de montant —
 * c'est la case « Tout », où additionner l'argent qui entre et celui qui sort
 * ne dirait rien.
 *
 * ⚠ ESTOMPÉE PAR LE FOND, JAMAIS PAR L'OPACITÉ. Une case non choisie garde ses
 *   chiffres de caisse, qu'on doit pouvoir lire : à 60 % d'opacité ils
 *   tombaient vers 2,4:1. Fond blanc et filet neutre, le texte garde sa teinte
 *   (≥ 5,3:1 sur blanc).
 */
function CaseFiltre({ teinte, libelle, nombre, total, choisie, estompee, desactivee, onChoisir, testIds }) {
  const couleurs = TEINTES_CASES[teinte]
  return (
    <button
      type="button"
      onClick={onChoisir}
      disabled={desactivee}
      aria-pressed={choisie}
      data-testid={testIds.caseId}
      className="inline-flex flex-col items-center gap-0.5 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-default"
    >
      <span className={`font-mono text-xs font-bold leading-none tabular-nums ${couleurs.texte}`} data-testid={testIds.nombreId}>
        {nombre}
      </span>
      <span
        className={`inline-flex items-baseline gap-1.5 rounded-md border px-2.5 py-1 ${estompee ? TEINTES_CASES.tout.cadre : couleurs.cadre} ${choisie ? `ring-2 ring-offset-1 ${couleurs.anneau}` : ''}`}
        data-testid={testIds.totalId}
      >
        <span className={`text-xs font-medium ${couleurs.texte}`}>{libelle}</span>
        {total != null && (
          <span className={`font-mono text-sm font-semibold tabular-nums ${couleurs.texte}`}>
            {total.toLocaleString('fr-FR')}
          </span>
        )}
      </span>
    </button>
  )
}

const AUCUNE_ARRIVEE = new Map()

const TransactionTable = memo(function TransactionTable() {
  const { pendingTransactions, completedTransactions, getActionButtons, getTransactionStyles, addPaymentTranche, addRefundTranche, startEditTransaction, trashTransaction, envoyerAuSiege, traiterTransfertArgent, encaisserBanque, loading } = useTransactions()
  // Les demandes des agents (contrat Oxygen v4) : en tête du tableau, quel que
  // soit le filtre, hors des cases et du Total caisse — ce ne sont pas encore
  // des opérations. Vides hors ligne et là où le profil n'ouvre pas Oxygen.
  // Celles qui viennent d'arriver pulsent jusqu'à ce que la caissière les ait
  // vues, puis 20 s (`arrivees`, TC-423).
  const { demandes: demandesEcoutees, arrivees = AUCUNE_ARRIVEE, marquerVues } = useDemandesAgent()
  useRegardDeLaCaissiere(arrivees, marquerVues)
  // Les demandes auxquelles la caissière vient de répondre : leur ligne part
  // dès la réponse du serveur, sans attendre que l'écoute la retire.
  const [repondues, setRepondues] = useState(() => new Set())
  const demandes = useMemo(
    () => demandesEcoutees.filter((d) => !repondues.has(d.id)),
    [demandesEcoutees, repondues],
  )
  const envois = useEnvois()
  const retirerEnvoi = useCallback((id) => { envois?.retirer(id) }, [envois])
  const { themeClasses } = useTheme()
  // La ligne que le gérant s'apprête à supprimer, le temps qu'il confirme.
  const [aSupprimer, setASupprimer] = useState(null)
  const [suppressionEnCours, setSuppressionEnCours] = useState(false)
  // Le montant d'une tranche, relié à son libellé (UI-03, TC-320).
  const idMontantTranche = useId()

  // Déduplicateur pour éviter les erreurs de clés React
  const uniquePendingTransactions = useMemo(() => {
    const seen = new Set()
    return (pendingTransactions || []).filter(transaction => {
      if (seen.has(transaction.id)) {
        return false
      }
      seen.add(transaction.id)
      return true
    })
  }, [pendingTransactions])

  /**
   * LA LIGNE QU'UN REMBOURSEMENT RÈGLE REMONTE ELLE-MÊME (contrat v10 §11.3),
   * une seule fois, avec ses gestes ; ses demandes se lisent juste dessous.
   * Elle sort donc de la liste ordinaire — groupes et filtre compris — pour
   * ne jamais apparaître deux fois. Une demande dont la ligne n'est plus là
   * reste seule en tête, et le dit.
   */
  const { remboursementsParCible, demandesSeules } = useMemo(() => {
    const enAttente = new Set(uniquePendingTransactions.map((t) => t.id))
    const parCible = new Map()
    const seules = []
    for (const demande of demandes) {
      if (demande.nature === 'remboursement' && enAttente.has(demande.cibleId)) {
        parCible.set(demande.cibleId, [...(parCible.get(demande.cibleId) ?? []), demande])
      } else {
        seules.push(demande)
      }
    }
    return { remboursementsParCible: parCible, demandesSeules: seules }
  }, [demandes, uniquePendingTransactions])
  const lignesVisees = useMemo(
    () => uniquePendingTransactions.filter((t) => remboursementsParCible.has(t.id)),
    [uniquePendingTransactions, remboursementsParCible],
  )
  const lignesOrdinaires = useMemo(
    () => uniquePendingTransactions.filter((t) => !remboursementsParCible.has(t.id)),
    [uniquePendingTransactions, remboursementsParCible],
  )
  /**
   * La tête du tableau, en UN ordre : l'agent qui attend depuis le plus
   * longtemps d'abord, que sa demande soit seule ou sous la ligne qu'elle
   * règle. Une ligne visée prend la place de sa plus ancienne demande (les
   * demandes arrivent déjà triées, `trierDemandes`).
   */
  const enTete = useMemo(() => [
    ...demandesSeules.map((demande) => ({ depuis: instantDeDepart(demande), demande })),
    ...lignesVisees.map((ligne) => {
      const siennes = remboursementsParCible.get(ligne.id)
      return { depuis: instantDeDepart(siennes[0]), ligne, demandes: siennes }
    }),
  ].sort((a, b) => (a.depuis ?? 0) - (b.depuis ?? 0)), [demandesSeules, lignesVisees, remboursementsParCible])

  /**
   * UN SEUL MINUTEUR POUR TOUT LE TABLEAU.
   *
   * Chaque ligne affiche depuis combien de temps elle attend, mais toutes
   * affichent la MÊME seconde : un `setInterval` par ligne ferait tourner
   * soixante horloges pour un seul chiffre. Et il ne tourne pas du tout quand
   * il n'y a rien à compter — l'écran des non terminées est souvent vide.
   */
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const riendACompter = uniquePendingTransactions.length === 0 && demandes.length === 0

  useEffect(() => {
    if (riendACompter) return undefined
    setMaintenant(Date.now())
    const minuteur = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuteur)
  }, [riendACompter])
  /**
   * Ce qui reste a encaisser et a payer, par type.
   *
   * Le calcul vit dans `utils/caisse.js` : la barre des soldes affiche le meme
   * agregat, et deux normalisations de « Depot » finiraient par diverger.
   */
  const totauxEnAttente = useMemo(
    () => sommesEnAttente(uniquePendingTransactions),
    [uniquePendingTransactions],
  )

  /**
   * Le filtre des cases : « tout », ou une nature. Il vit dans l'écran et
   * s'efface quand on le quitte — la caissière ne revient jamais sur un
   * tableau qui cache des lignes sans qu'elle le sache.
   *
   * Une nature retombée à zéro (sa dernière ligne réglée) vaut « tout » : le
   * tableau ne reste pas vide. L'effet remet l'état lui-même à « tout », pour
   * que le filtre ne se rallume pas en silence à la ligne suivante.
   */
  const [filtre, setFiltre] = useState('tout')
  const comptesParNature = {
    depot: totauxEnAttente.nbDepots,
    retrait: totauxEnAttente.nbRetraits,
    siege: totauxEnAttente.nbSiege,
    transfert: totauxEnAttente.nbTransfertsDus,
    retraitTransfert: totauxEnAttente.nbRetraitsARecevoir,
    banque: totauxEnAttente.nbBanqueARecevoir,
  }
  const filtreActif = filtre !== 'tout' && comptesParNature[filtre] > 0 ? filtre : 'tout'
  useEffect(() => {
    if (filtre !== filtreActif) setFiltre('tout')
  }, [filtre, filtreActif])
  const choisirFiltre = useCallback(
    (nature) => setFiltre((courant) => (courant === nature ? 'tout' : nature)),
    [],
  )
  // Les lignes remontées sous une demande ne passent pas par le filtre : elles
  // sont en tête quoi qu'il arrive, et ne comptent pas parmi les cachées.
  const lignesDuFiltre = useMemo(
    () => (filtreActif === 'tout'
      ? lignesOrdinaires
      : lignesOrdinaires.filter((transaction) => natureEnAttente(transaction) === filtreActif)),
    [lignesOrdinaires, filtreActif],
  )
  const lignesCachees = lignesOrdinaires.length - lignesDuFiltre.length

  const [activeDropdown, setActiveDropdown] = useState(null)
  // Le code agent SUR LEQUEL l'argent part, quand il ne passe pas de la main a
  // la main. Facultatif de bout en bout : vide, il n'est pas transmis.
  const [codeAgentReglement, setCodeAgentReglement] = useState('')

  /**
   * Un client qui depose six fois occupait six rangees. Une seule desormais,
   * avec le total — et les six en dessous quand on la deplie.
   *
   * Le depliage plutot qu'une modale : les actions de reglement ouvrent un menu
   * positionne en PORTAIL, avec son propre z-index. Les enfermer dans un
   * dialogue les ferait se battre avec son piege a focus, alors qu'ici toute la
   * mecanique existante continue de fonctionner sans y toucher.
   */
  const [groupesDeplies, setGroupesDeplies] = useState(() => new Set())
  // Le groupe qu'on vient d'ouvrir ou de fermer : son bouton a disparu (la
  // ligne « Voir les N » cède la place au bandeau, et l'inverse), le focus
  // passe à celui qui le remplace. Voir l'effet sous `tableauRef`.
  const focusApresBascule = useRef(null)

  const basculerGroupe = useCallback((cle) => {
    focusApresBascule.current = cle
    setGroupesDeplies((precedent) => {
      const suivant = new Set(precedent)
      if (suivant.has(cle)) suivant.delete(cle)
      else suivant.add(cle)
      return suivant
    })
  }, [])

  const rangees = useMemo(
    () => regrouperParClientEtType(lignesDuFiltre),
    [lignesDuFiltre],
  )

  // Ouvert, un groupe est un CADRE (spec 2026-12-17) : un espace, son bandeau,
  // ses lignes encadrées jusqu'à la dernière (`fin`), un espace.
  const lignesAffichees = useMemo(() => {
    const sortie = []
    for (const rangee of rangees) {
      if (rangee.seule) { sortie.push({ seule: rangee.seule }); continue }
      const { groupe } = rangee
      if (!groupesDeplies.has(groupe.cle)) { sortie.push({ entete: groupe }); continue }
      sortie.push({ espace: `avant-${groupe.cle}` }, { bandeau: groupe })
      groupe.lignes.forEach((ligne, index) => {
        sortie.push({ seule: ligne, enfant: true, fin: index === groupe.lignes.length - 1 })
      })
      sortie.push({ espace: `apres-${groupe.cle}` })
    }
    return sortie
  }, [rangees, groupesDeplies])
  const [dropdownPosition, setDropdownPosition] = useState({ sens: 'haut', bottom: 0, left: 0, maxHeight: 0 })
  const [currentActionType, setCurrentActionType] = useState(null)
  const [processingActions, setProcessingActions] = useState(new Set())
  const [rollbackToast, setRollbackToast] = useState({ show: false, message: '', type: 'info' })
  const [dropdownStep, setDropdownStep] = useState(1)
  const [selectedMethod, setSelectedMethod] = useState(null)
  const [settlementAmount, setSettlementAmount] = useState('')
  const [amountError, setAmountError] = useState('')
  const _buttonRefs = useRef({})
  // Clés d'idempotence stables par action utilisateur.
  // Format de la clé ref : `${draftId}-${actionType}-${method}-${amount}`
  // La clé est générée au moment du premier Confirmer et réutilisée pour les retries.
  // Elle est supprimée après succès confirmé ou recréée si le payload change.
  const pendingKeyRef = useRef({})


  const handleActionClick = useCallback((transactionId, actionType, event) => {
    if ([...processingActions].some(key => key.startsWith(`${transactionId}-`))) {
      return
    }

    if (actionType === 'modifier') {
      const transaction = pendingTransactions.find(t => t.id === transactionId)
      if (transaction) {
        startEditTransaction(transaction)
        // Remonte au formulaire, que l'on vient de garnir.
        //
        // C'est le SEUL mouvement de l'application qui échappe à `motion-safe:`
        // — il est déclenché en JavaScript, aucune media query ne l'atteint —
        // et c'est aussi le plus ample : la page entière défile. Exactement le
        // cas que `prefers-reduced-motion` existe pour arrêter (DESIGN.md §9).
        // Sans mouvement, on arrive au même endroit, tout de suite.
        window.scrollTo({
          top: 0,
          behavior: prefereMouvementReduit() ? 'auto' : 'smooth',
        })
      }
    } else if (actionType === 'payerPar' || actionType === 'rembourser' || actionType === 'encaisser' || actionType === 'envoyerSiege' || actionType === 'trancheTransfert' || actionType === 'encaisserBanque') {
      if (activeDropdown === transactionId) {
        setActiveDropdown(null)
        setCurrentActionType(null)
        setDropdownStep(1)
        setSelectedMethod(null)
        setSettlementAmount('')
        setAmountError('')
        // Le code agent aussi : un code saisi puis abandonne sur la
        // transaction d'un client partirait sinon comme destination du
        // reglement du suivant, dans son historique et dans l'export.
        setCodeAgentReglement('')
      } else {
        setDropdownPosition(placerMenu(event.currentTarget.getBoundingClientRect(), {
          hauteurFenetre: window.innerHeight,
          largeurFenetre: window.innerWidth,
        }))
        setActiveDropdown(transactionId)
        setCurrentActionType(actionType)
        setDropdownStep(1)
        setSelectedMethod(null)
        setSettlementAmount('')
        setAmountError('')
        // Le code agent aussi : un code saisi puis abandonne sur la
        // transaction d'un client partirait sinon comme destination du
        // reglement du suivant, dans son historique et dans l'export.
        setCodeAgentReglement('')
      }
    }
  }, [pendingTransactions, startEditTransaction, activeDropdown, setActiveDropdown, setCurrentActionType, setDropdownPosition, processingActions])

  const handlePaymentMethodSelect = useCallback(async (transactionId, method, actionType, amount, idempotencyKey, agentCode) => {
    const actionKey = `${transactionId}-${actionType}-${method}`
    if (processingActions.has(actionKey)) return

    setProcessingActions(prev => new Set(prev).add(actionKey))

    try {
      const transaction = pendingTransactions.find(t => t.id === transactionId)
      if (!transaction) return

      setActiveDropdown(null)
      setCurrentActionType(null)
      setDropdownStep(1)
      setSelectedMethod(null)
      setSettlementAmount('')
      setAmountError('')
      setCodeAgentReglement('')

      // Écrit sur l'appareil, il part derrière (lot H) : le bandeau du bas dit s'il tarde.
      if (actionType === 'rembourser') await addRefundTranche(transactionId, amount, method, idempotencyKey, agentCode)
      else await addPaymentTranche(transactionId, amount, method, idempotencyKey, agentCode)

      // Succès : supprimer la clé (la prochaine action génèrera une nouvelle clé)
      const fingerprint = `${transactionId}-${actionType}-${method}-${amount}-${agentCode ?? ''}`
      delete pendingKeyRef.current[fingerprint]
    } catch (error) {
      logger.user.error('Settlement error', error)

      setRollbackToast({
        show: true,
        message: error?.message || 'Erreur de synchronisation — opération non enregistrée',
        type: 'rollback'
      })

      setTimeout(() => {
        setRollbackToast({ show: false, message: '', type: 'info' })
      }, 4000)
      // En cas d'erreur réseau incertaine, la clé est conservée dans pendingKeyRef
      // pour qu'un retry utilise exactement la même clé (idempotence client).
    } finally {
      setProcessingActions(prev => {
        const newSet = new Set(prev)
        newSet.delete(actionKey)
        return newSet
      })
    }
  }, [processingActions, pendingTransactions, addPaymentTranche, addRefundTranche, setActiveDropdown, setCurrentActionType])


  /**
   * Une tranche d'un remboursement au siège. Le menu se ferme d'abord : la
   * tranche est écrite sur l'appareil et part derrière (lot H), et le bandeau
   * du bas dit si elle tarde.
   */
  const handleEnvoiSiege = useCallback(async (transactionId, montant) => {
    const actionKey = `${transactionId}-envoyerSiege`
    setProcessingActions(prev => new Set(prev).add(actionKey))
    setActiveDropdown(null)
    setCurrentActionType(null)
    setDropdownStep(1)
    try {
      await envoyerAuSiege(transactionId, montant)
    } catch (error) {
      logger.user.error('Envoi au siège', error)
      setRollbackToast({ show: true, message: error?.message || 'Envoi au siège non enregistré', type: 'rollback' })
      setTimeout(() => setRollbackToast({ show: false, message: '', type: 'info' }), 4000)
    } finally {
      setProcessingActions(prev => {
        const suivant = new Set(prev)
        suivant.delete(actionKey)
        return suivant
      })
    }
  }, [envoyerAuSiege])

  /**
   * Une tranche d'un transfert d'argent : envoyée au siège ou encaissée, selon
   * l'opération de la ligne. Même chemin que l'envoi au siège : le menu se
   * ferme, la tranche part derrière.
   */
  const handleTrancheTransfert = useCallback(async (transactionId, montant) => {
    const actionKey = `${transactionId}-trancheTransfert`
    setProcessingActions(prev => new Set(prev).add(actionKey))
    setActiveDropdown(null)
    setCurrentActionType(null)
    setDropdownStep(1)
    try {
      await traiterTransfertArgent(transactionId, montant)
    } catch (error) {
      logger.user.error('Tranche de transfert', error)
      setRollbackToast({ show: true, message: error?.message || 'Tranche non enregistrée', type: 'rollback' })
      setTimeout(() => setRollbackToast({ show: false, message: '', type: 'info' }), 4000)
    } finally {
      setProcessingActions(prev => {
        const suivant = new Set(prev)
        suivant.delete(actionKey)
        return suivant
      })
    }
  }, [traiterTransfertArgent])

  /**
   * Ce qui arrive de la banque sur une opération en attente. Même chemin que
   * la tranche d'un transfert : le menu se ferme, l'encaissement part derrière.
   */
  const handleEncaissementBanque = useCallback(async (transactionId, montant) => {
    const actionKey = `${transactionId}-encaisserBanque`
    setProcessingActions(prev => new Set(prev).add(actionKey))
    setActiveDropdown(null)
    setCurrentActionType(null)
    setDropdownStep(1)
    try {
      await encaisserBanque(transactionId, montant)
    } catch (error) {
      logger.user.error('Encaissement en banque', error)
      setRollbackToast({ show: true, message: error?.message || 'Encaissement non enregistré', type: 'rollback' })
      setTimeout(() => setRollbackToast({ show: false, message: '', type: 'info' }), 4000)
    } finally {
      setProcessingActions(prev => {
        const suivant = new Set(prev)
        suivant.delete(actionKey)
        return suivant
      })
    }
  }, [encaisserBanque])

  /**
   * La réponse à une demande d'agent : le geste qui part, par demande.
   * Répondre à l'une ne bloque pas les autres ; un deuxième clic sur la même
   * ne repart pas (le `ref` le voit avant le rendu qui grise les boutons).
   * Jamais par la file d'envoi (demandesAgentService.js). En cas de succès, la
   * ligne part ; une « Non terminée » revient comme ligne ordinaire par
   * l'écoute des brouillons. En cas d'échec, elle reste, avec le message.
   */
  const [reponsesDemandes, setReponsesDemandes] = useState({})
  const reponsesQuiPartent = useRef(new Set())
  // La ligne répondue part : le focus, s'il y était, revient au tableau au lieu
  // de tomber sur la page (audit du 14 décembre, UI-09, M-9). Jamais pris à
  // une caissière qui tape ailleurs. Sans défilement : le tableau dépasse la
  // fenêtre, et un focus ordinaire alignerait son haut (relecture du lot E4).
  const tableauRef = useRef(null)
  // Après une bascule, le focus va au bouton qui remplace celui qu'on a cliqué
  // — seulement s'il était dans le tableau ou nulle part, jamais pris à une
  // caissière qui tape ailleurs. Sans défilement, comme plus bas.
  useEffect(() => {
    const cle = focusApresBascule.current
    focusApresBascule.current = null
    const tableau = tableauRef.current
    if (!cle || !tableau) return
    const actif = document.activeElement
    if (actif && actif !== document.body && !tableau.contains(actif)) return
    const bouton = [...tableau.querySelectorAll('[data-testid^="basculer-"]')]
      .find((element) => element.dataset.testid === `basculer-${cle}`)
    bouton?.focus({ preventScroll: true })
  }, [groupesDeplies])
  const rendreLeFocusAuTableau = () => {
    const tableau = tableauRef.current
    const actif = document.activeElement
    if (tableau && (!actif || actif === document.body || tableau.contains(actif))) tableau.focus({ preventScroll: true })
  }
  const repondreDemande = useCallback(async (demande, geste) => {
    if (reponsesQuiPartent.current.has(demande.id)) return
    reponsesQuiPartent.current.add(demande.id)
    setReponsesDemandes((enCours) => ({ ...enCours, [demande.id]: geste }))
    try {
      if (geste === 'rejeter') await rejeterDemandeAgent(demande.id)
      else if (geste === 'accepter') await accepterRemboursementAgent(demande.id)
      else await accepterDemandeAgent(demande.id, geste === 'valider' ? 'Validée' : 'Non Terminées')
      setRepondues((faites) => new Set(faites).add(demande.id))
      rendreLeFocusAuTableau()
    } catch (error) {
      logger.user.error('Réponse à une demande d’agent', error)
      setRollbackToast({ show: true, message: error?.message || 'Réponse non enregistrée', type: 'rollback' })
      setTimeout(() => setRollbackToast({ show: false, message: '', type: 'info' }), 4000)
    } finally {
      reponsesQuiPartent.current.delete(demande.id)
      setReponsesDemandes(({ [demande.id]: _fini, ...enCours }) => enCours)
    }
  }, [])

  // La ligne d'un remboursement qui n'est plus en attente À L'ÉCRAN : une tranche
  // encore dans la file a pu la solder. Son « Encaissé à … ? » se lit alors sur
  // la demande seule (audit du 14 décembre, BUG-15).
  const lignesParties = useMemo(
    () => new Map((completedTransactions || []).map((t) => [t.id, t])),
    [completedTransactions],
  )

  // Ce que la caissière a déjà saisi elle-même, pour signaler une demande en double.
  const operationsSaisies = useMemo(
    () => [...uniquePendingTransactions, ...(completedTransactions || [])],
    [uniquePendingTransactions, completedTransactions],
  )

  const handleMethodChosen = useCallback((method) => {
    const transaction = pendingTransactions.find(t => t.id === activeDropdown)
    const defaultAmount = transaction
      ? String(montantProposeDuReglement(transaction))
      : ''
    setSelectedMethod(method)
    setSettlementAmount(defaultAmount)
    setAmountError('')
    setDropdownStep(2)
  }, [pendingTransactions, activeDropdown])

  const handleConfirmPayment = useCallback(async () => {
    // Les plafonds vivent dans reglement.js : l'assistant prépare avec les mêmes.
    const transaction = pendingTransactions.find(t => t.id === activeDropdown)
    const verification = verifierMontantReglement({ transaction, action: currentActionType, montant: settlementAmount })
    if (!verification.ok) {
      setAmountError(verification.raison)
      return
    }
    const amount = verification.valeur

    // Clé d'idempotence stable : générée une fois par (draftId, actionType,
    // method, amount, codeAgent) et réutilisée pour les retries de CETTE action.
    //
    // ⚠ LE CODE AGENT EN FAIT PARTIE, et ce n'est pas optionnel. Sans lui,
    //   corriger un code mal tapé puis reconfirmer réutiliserait la même clé :
    //   le serveur reconnaîtrait un rejeu, renverrait le règlement déjà
    //   enregistré, et le code corrigé ne serait jamais écrit — en silence.
    const codeAgent = codeAgentReglement.trim()
    const fingerprint = `${activeDropdown}-${currentActionType}-${selectedMethod}-${amount}-${codeAgent}`
    if (!pendingKeyRef.current[fingerprint]) {
      pendingKeyRef.current[fingerprint] = generateIdempotencyKey()
    }
    const idempotencyKey = pendingKeyRef.current[fingerprint]

    await handlePaymentMethodSelect(activeDropdown, selectedMethod, currentActionType, amount, idempotencyKey, codeAgent || undefined)
  }, [settlementAmount, selectedMethod, activeDropdown, currentActionType, codeAgentReglement, pendingTransactions, handlePaymentMethodSelect])

  // Fermer le dropdown quand on clique ailleurs
  useEffect(() => {
    if (!activeDropdown) return
    
    const handleClickOutside = (event) => {
      // Ne pas fermer si on clique sur un bouton qui ouvre le dropdown
      if (event.target.closest('.dropdown-trigger')) return
      
      if (!event.target.closest('.dropdown-container')) {
        setActiveDropdown(null)
        setCurrentActionType(null)
        setDropdownStep(1)
        setSelectedMethod(null)
        setSettlementAmount('')
        setAmountError('')
        // Le code agent aussi : un code saisi puis abandonne sur la
        // transaction d'un client partirait sinon comme destination du
        // reglement du suivant, dans son historique et dans l'export.
        setCodeAgentReglement('')
      }
    }
    
    // Délai pour éviter la fermeture immédiate
    const timeoutId = setTimeout(() => {
      document.addEventListener('click', handleClickOutside)
    }, 100)
    
    return () => {
      clearTimeout(timeoutId)
      document.removeEventListener('click', handleClickOutside)
    }
  }, [activeDropdown])

  /**
   * L'en-tete d'un groupe : le client, le type, le TOTAL.
   *
   * Aucun bouton de reglement ici, et ce n'est pas un oubli : « Encaisser »
   * porte un montant et une methode, qui ne valent que pour UNE transaction.
   * Encaisser un groupe d'un seul geste voudrait dire choisir la meme methode
   * pour six operations que la caissiere n'a pas encore regardees.
   *
   * Le compteur d'attente, lui, montre la PLUS LONGUE du groupe : c'est elle
   * qui decide si la rangee doit s'allumer.
   */
  const plusLongueAttente = (groupe) => {
    const attentes = groupe.lignes.map((ligne) => attenteDe(ligne, maintenant)).filter(Boolean)
    return attentes.length
      ? attentes.reduce((pire, courante) => (courante.ms > pire.ms ? courante : pire))
      : null
  }

  /**
   * Le groupe ouvert : son bandeau, en haut du cadre. Il garde le compteur de
   * la plus longue attente — ouvert ou fermé, la rangée dit depuis quand le
   * client attend.
   */
  const renderBandeau = (groupe) => {
    const plusLongue = plusLongueAttente(groupe)
    return (
      <BandeauGroupe
        key={`bandeau-${groupe.cle}`}
        cle={groupe.cle}
        colSpan={6}
        nom={getClientName(groupe.client)}
        libelle={libelleDuGroupe(groupe.type, groupe.lignes.length, { nonTerminees: true })}
        total={groupe.total}
        attente={plusLongue && (
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums ${
              plusLongue.enRetard
                ? 'border-warn bg-warn text-white'
                : 'border-line bg-surface text-ink-muted'
            }`}
            data-testid={`attente-groupe-${groupe.cle}`}
          >
            {plusLongue.texte}
          </span>
        )}
        badge={<BadgeCaisse transaction={groupe.lignes[0]} surFonce />}
        onMasquer={() => basculerGroupe(groupe.cle)}
      />
    )
  }

  const renderEnteteGroupe = (groupe) => {
    const styles = getTransactionStyles(groupe.type)
    const ouvert = groupesDeplies.has(groupe.cle)
    const nombre = groupe.lignes.length
    const plusLongue = plusLongueAttente(groupe)

    return (
      <tr
        key={`groupe-${groupe.cle}`}
        className={`border-b border-line/60 transition-colors hover:bg-brand-50/60 ${
          plusLongue?.enRetard ? 'bg-warn-soft' : 'bg-surface-2/60'
        }`}
        data-testid={`groupe-${groupe.cle}`}
      >
        <td className="relative px-4 pb-3 pt-7 text-base">
          {plusLongue && (
            <span
              className={`absolute left-3 top-1 z-10 inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums shadow-sm ${
                plusLongue.enRetard
                  ? 'border-warn bg-warn text-white'
                  : 'border-line bg-surface text-ink-muted'
              }`}
              data-testid={`attente-groupe-${groupe.cle}`}
            >
              {plusLongue.texte}
            </span>
          )}
          {formatTransactionDateTime(groupe.lignes[0])}
        </td>
        <td className="px-4 py-3 text-base font-semibold">
          {getClientName(groupe.client)}
        </td>
        <td className={`px-4 py-3 text-base font-medium ${styles.textColor}`}>
          {groupe.type}
          <span className="ml-1 text-xs font-normal text-ink-muted">× {nombre}</span>
          <BadgeCaisse transaction={groupe.lignes[0]} />
        </td>
        <td className="px-4 py-3 text-base text-ink-muted">—</td>
        <td className={`px-4 py-3 text-right text-base font-bold tabular-nums ${styles.textColor}`}>
          {groupe.total.toLocaleString('fr-FR')} FCFA
        </td>
        <td className="px-4 py-3 text-base">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => basculerGroupe(groupe.cle)}
              aria-expanded={ouvert}
              data-testid={`basculer-${groupe.cle}`}
              className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform ${ouvert ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />
              {ouvert ? 'Masquer' : `Voir les ${nombre}`}
            </button>
          </div>
        </td>
      </tr>
    )
  }

  const renderLigne = (item) => {
    if (item.espace) return <EspaceGroupe key={item.espace} colSpan={6} />
    if (item.bandeau) return renderBandeau(item.bandeau)
    if (item.entete) return renderEnteteGroupe(item.entete)

    const transaction = item.seule
    const enfant = item.enfant === true
    // Dans le cadre d'un groupe ouvert, chaque cellule porte son bout de bordure.
    const cadre = (bords = {}) => (enfant ? ` ${bordureCadre({ ...bords, fin: item.fin })}` : '')
    const actions = getActionButtons(transaction)
    const styles = getTransactionStyles(typeDeTeinte(transaction))
    const isProcessingTransaction = [...processingActions].some(key => key.startsWith(`${transaction.id}-`))
    const attente = attenteDe(transaction, maintenant)

    return (
      <tr
        key={transaction.id}
        // La teinte n'est pas décorative : passé une demi-heure,
        // la ligne se signale d'elle-même au lieu d'attendre
        // qu'on relise six horodatages pour trouver le plus vieux.
        className={`border-b border-line/60 transition-colors hover:bg-brand-50/60 ${
          attente?.enRetard ? 'bg-warn-soft' : ''
        }`}
        data-testid={enfant ? 'ligne-de-groupe' : undefined}
        data-cadre={enfant ? (item.fin ? 'fin' : 'milieu') : undefined}
      >
        <td className={`relative px-4 pb-3 pt-7 text-base${cadre({ premiere: true })}`}>
          {/* LE COMPTEUR EST UNE PASTILLE, PAS UNE COLONNE.
              Il ne décrit pas la transaction — il décrit ce qui
              lui arrive pendant qu'on la regarde. Une septième
              colonne l'aurait rangé avec le montant et le code,
              des valeurs figées ; posé en relief sur le bord de
              la rangée, il se lit comme une étiquette collée
              dessus, et c'est ce qu'il est. */}
          {attente && (
            <span
              className={`absolute left-3 top-1 z-10 inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums shadow-sm ${
                attente.enRetard
                  ? 'border-warn bg-warn text-white'
                  : 'border-line bg-surface text-ink-muted'
              }`}
              data-testid={`attente-${transaction.id}`}
            >
              {attente.texte}
            </span>
          )}
          {formatTransactionDateTime(transaction)}
          <EtatEnvoi envoi={transaction.envoi} />
        </td>
        {/* Dans le cadre, le nom est déjà au bandeau : il s'efface. */}
        <td className={`px-4 py-3 text-base font-medium${enfant ? ' text-ink-muted' : ''}${cadre()}`}>
          {nomDeLigne(transaction)}
        </td>
        <td className={`px-4 py-3 text-base font-medium ${styles.textColor}${cadre()}`}>
          {libelleDeLigne(transaction)}
          <BadgeCaisse transaction={transaction} />
        </td>
        <td className={`px-4 py-3 text-base${cadre()}`}>
          {(estTransfertArgent(transaction) ? transaction.codeTransfert : transaction.code) || '-'}
        </td>
        <td className={`px-4 py-3 text-right text-base font-medium tabular-nums ${styles.textColor}${cadre()}`}>
          <span>{(Number(transaction.montant) || 0).toLocaleString('fr-FR')} FCFA</span>
          {transaction.settlementStatus === 'partial' && transaction.remainingAmount != null && (
            <div className="mt-0.5 text-xs font-normal tabular-nums text-warn">
              Reste : {Number(transaction.remainingAmount).toLocaleString('fr-FR')} FCFA
            </div>
          )}
          {estRembSiege(transaction) && (
            <div className="mt-0.5 text-xs font-normal tabular-nums text-ink-muted">
              <div>Reçu en {libelleVase(transaction.balanceType)}</div>
              {(Number(transaction.envoyeAuSiege) || 0) > 0 && (
                <div>
                  Envoyé : {Number(transaction.envoyeAuSiege).toLocaleString('fr-FR')} FCFA
                  {' · '}
                  <span className="text-warn">Reste : {(Number(transaction.resteAuSiege) || 0).toLocaleString('fr-FR')} FCFA</span>
                </div>
              )}
            </div>
          )}
          {estTransfertArgent(transaction) && (
            <div className="mt-0.5 text-xs font-normal tabular-nums text-ink-muted">
              <div>{transaction.operation === 'retrait' ? 'Payé' : 'Reçu'} en {libelleVase(transaction.balanceType)}</div>
              {(Number(transaction.montantTraite) || 0) > 0 && (
                <div>
                  {transaction.operation === 'retrait' ? 'Encaissé' : 'Envoyé'} : {Number(transaction.montantTraite).toLocaleString('fr-FR')} FCFA
                  {' · '}
                  <span className="text-warn">Reste : {(Number(transaction.resteATraiter) || 0).toLocaleString('fr-FR')} FCFA</span>
                </div>
              )}
            </div>
          )}
          {estBanque(transaction) && (Number(transaction.montantTraite) || 0) > 0 && (
            <div className="mt-0.5 text-xs font-normal tabular-nums text-ink-muted">
              Encaissé : {Number(transaction.montantTraite).toLocaleString('fr-FR')} FCFA
              {' · '}
              <span className="text-warn">Reste : {(Number(transaction.resteATraiter) || 0).toLocaleString('fr-FR')} FCFA</span>
            </div>
          )}
          <ReglementsEnAttente reglements={transaction.reglementsEnAttente} onRetirer={retirerEnvoi} />
        </td>
        <td className={`px-4 py-3 text-base${cadre({ derniere: true })}`}>
          <div className="flex gap-2 justify-center">
            {actions.modifier && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'modifier', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Modifier
              </button>
            )}

            {actions.encaisser && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'encaisser', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                Encaisser
              </button>
            )}

            {actions.payerPar && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'payerPar', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                Payer par
              </button>
            )}

            {actions.rembourser && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'rembourser', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                Rembourser
              </button>
            )}

            {/* « Envoyer au siège », pas « Rembourser » : ce mot
                rend déjà l'argent au client sur un dépôt réglé. */}
            {actions.envoyerSiege && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'envoyerSiege', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                Envoyer au siège
              </button>
            )}

            {/* Transfert d'argent : vers le siège ou du siège,
                toujours en stock ; le mot suit l'opération. */}
            {actions.trancheTransfert && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'trancheTransfert', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                {transaction.operation === 'retrait' ? 'Encaisser' : 'Envoyer au siège'}
              </button>
            )}

            {/* Opération en banque : ce qui arrive de la banque, sans mode. */}
            {actions.encaisserBanque && (
              <button
                onClick={(e) => handleActionClick(transaction.id, 'encaisserBanque', e)}
                disabled={isProcessingTransaction}
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dropdown-trigger"
              >
                Encaisser
              </button>
            )}

            {/* Refusée par le serveur, la saisie n'existe que
                sur cet appareil : on la retire de la liste,
                rien d'autre ne s'y applique (lot G3c). */}
            {transaction.envoi?.etat === REFUSEE && (
              <button
                type="button"
                onClick={() => retirerEnvoi(transaction.id)}
                data-testid="retirer-envoi"
                className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-danger hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Retirer
              </button>
            )}

            {/* « Annuler » ferme la rangée, après les gestes
                qui font avancer la transaction : la défaire
                n'est pas une étape du flux normal. */}
            {actions.annuler !== false && (
            <button
              type="button"
              onClick={() => setASupprimer(transaction)}
              disabled={isProcessingTransaction}
              data-testid="supprimer-non-terminee"
              className="rounded border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-danger hover:text-danger disabled:cursor-not-allowed disabled:hover:border-line disabled:hover:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              Annuler
            </button>
            )}
          </div>
        </td>
      </tr>
    )
  }

  /**
   * UN CADRE PAR REMBOURSEMENT (maquette B, choisie par l'utilisateur le
   * 2026-11-28) : beaucoup de lignes du même agent à la suite embrouillaient
   * la caissière. La ligne visée et ses demandes — ou un remboursement seul,
   * siège ou ligne partie — tiennent dans un `<tbody>` encadré, sous un
   * bandeau au nom de l'agent, avec un espace avant et après. Une demande
   * d'opération reste une rangée violette, sans cadre.
   */
  const estEncadre = ({ ligne, demande }) => Boolean(ligne) || estRemboursement(demande?.nature)
  const espace = (cle) => (
    <tbody key={`espace-${cle}`} aria-hidden="true"><tr><td colSpan={6} className="h-3 p-0" /></tr></tbody>
  )
  const ligneDeDemandeSeule = (demande) => (
    <LigneDemandeAgent
      key={`demande-${demande.id}`}
      demande={demande}
      styles={getTransactionStyles(demande.type)}
      maintenant={maintenant}
      // Un remboursement n'est pas une opération que la caissière aurait saisie.
      dejaSaisieMs={demande.nature === 'remboursement' ? undefined : dejaSaisie(demande, operationsSaisies)?.instantMs}
      encaisseLeMs={demande.nature === 'remboursement' ? encaisseApres(demande, lignesParties.get(demande.cibleId)) : undefined}
      enCours={reponsesDemandes[demande.id] ?? null}
      onRepondre={repondreDemande}
      arrivee={vientDArriver(arrivees.get(demande.id), maintenant)}
    />
  )
  const renderEnTete = (bloc, index) => {
    const { demande, ligne, demandes: siennes } = bloc
    const cle = ligne ? `remboursement-${ligne.id}` : `demande-${demande.id}`
    // Qui a demandé : au bandeau si c'est la même personne, sinon sur chaque demande.
    const commun = demande ? demande.demandeur : demandeurCommun(siennes)
    if (!estEncadre(bloc)) {
      // Juste après un cadre, un espace aussi : la rangée ne s'y colle pas.
      return (
        <Fragment key={cle}>
          {index > 0 && estEncadre(enTete[index - 1]) && espace(cle)}
          <tbody>{ligneDeDemandeSeule(demande)}</tbody>
        </Fragment>
      )
    }
    return (
      <Fragment key={cle}>
        {espace(cle)}
        <tbody data-testid={`cadre-${cle}`} className="outline-2 -outline-offset-2 outline-agent">
          <BandeauRemboursement
            cle={cle}
            nom={getClientName((ligne ?? demande).client)}
            demandeur={commun}
          />
          {ligne ? (
            <>
              {renderLigne({ seule: ligne })}
              {siennes.map((d) => (
                <LigneRemboursementAgent
                  key={`remboursement-${d.id}`}
                  demande={d}
                  demandeur={commun ? undefined : d.demandeur}
                  maintenant={maintenant}
                  encaisseLeMs={encaisseApres(d, ligne)}
                  enCours={reponsesDemandes[d.id] ?? null}
                  onRepondre={repondreDemande}
                  arrivee={vientDArriver(arrivees.get(d.id), maintenant)}
                />
              ))}
            </>
          ) : ligneDeDemandeSeule(demande)}
        </tbody>
      </Fragment>
    )
  }

  return (
    <div className="mt-8">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className={`text-xl font-bold ${themeClasses.text}`}>
          Non Terminées
        </h2>

        {/* Trois totaux, pas un tableau de bord.
            Ce qu'ils répondent tient en une question que la caissière se pose
            dix fois par jour : « combien reste-t-il à encaisser, combien à
            payer ? ». Volontairement petits et posés à côté du titre plutôt
            qu'en bandeau : ils informent sans prendre la place des lignes,
            qui sont ce qu'on vient lire.

            La couleur reprend celle des types dans le tableau — vert pour ce
            qui entre, rouge pour ce qui sort —, mais elle ne porte jamais le
            sens seule : chaque case est étiquetée.

            Le COMPTE coiffe son total. Il vivait dans un sous-titre qui
            récitait « 3 transactions non terminées · 2 dépôts, 1 retrait »,
            à l'autre bout de l'écran des montants qu'il dénombrait : il
            fallait lire une phrase pour apprendre ce qu'un chiffre posé au
            bon endroit dit d'un coup d'œil.

            La troisième, en bleu ciel, est l'argent qui part au siège : ce qui
            RESTE à envoyer sur les remboursements en attente, le chiffre même
            que le Total caisse retire. Elle n'existe que là où le profil
            propose le remboursement au siège.

            Les cases FILTRENT le tableau (16 novembre, décidé par
            l'utilisateur) : « Tout » en premier, choisie par défaut, puis une
            nature à la fois. Leurs chiffres, eux, ne bougent pas : elles
            comptent toujours toutes les non terminées. */}
        <div role="group" aria-label="Filtrer par nature" className="flex flex-wrap items-center gap-3">
          <CaseFiltre
            teinte="tout"
            libelle="Tout"
            nombre={totauxEnAttente.nbDepots + totauxEnAttente.nbRetraits + totauxEnAttente.nbSiege + totauxEnAttente.nbTransfertsDus + totauxEnAttente.nbRetraitsARecevoir + totauxEnAttente.nbBanqueARecevoir}
            choisie={filtreActif === 'tout'}
            estompee={filtreActif !== 'tout'}
            desactivee={false}
            onChoisir={() => setFiltre('tout')}
            testIds={{ caseId: 'filtre-tout', nombreId: 'nombre-tout-non-terminees', totalId: 'total-tout-non-terminees' }}
          />
          <CaseFiltre
            teinte="depot"
            libelle="Dépôts"
            nombre={totauxEnAttente.nbDepots}
            total={totauxEnAttente.depots}
            choisie={filtreActif === 'depot'}
            estompee={filtreActif !== 'tout' && filtreActif !== 'depot'}
            desactivee={totauxEnAttente.nbDepots === 0}
            onChoisir={() => choisirFiltre('depot')}
            testIds={{ caseId: 'case-depots-non-terminees', nombreId: 'nombre-depots-non-terminees', totalId: 'total-depots-non-terminees' }}
          />
          <CaseFiltre
            teinte="retrait"
            libelle="Retraits"
            nombre={totauxEnAttente.nbRetraits}
            total={totauxEnAttente.retraits}
            choisie={filtreActif === 'retrait'}
            estompee={filtreActif !== 'tout' && filtreActif !== 'retrait'}
            desactivee={totauxEnAttente.nbRetraits === 0}
            onChoisir={() => choisirFiltre('retrait')}
            testIds={{ caseId: 'case-retraits-non-terminees', nombreId: 'nombre-retraits-non-terminees', totalId: 'total-retraits-non-terminees' }}
          />
          {REMB_SIEGE_ACTIF && (
            <CaseFiltre
              teinte="siege"
              libelle="Remb. siège"
              nombre={totauxEnAttente.nbSiege}
              total={totauxEnAttente.siege}
              choisie={filtreActif === 'siege'}
              estompee={filtreActif !== 'tout' && filtreActif !== 'siege'}
              desactivee={totauxEnAttente.nbSiege === 0}
              onChoisir={() => choisirFiltre('siege')}
              testIds={{ caseId: 'case-siege-non-terminees', nombreId: 'nombre-siege-non-terminees', totalId: 'total-siege-non-terminees' }}
            />
          )}
          {/* Les transferts d'argent (spec 2026-11-23), seulement quand il y en
              a. DEUX cases, chacune avec son reste : ce que le Total caisse
              retranche (à envoyer au siège) et ce qu'il ajoute (à encaisser du
              siège). Leur somme ne dirait rien ; séparés, ils rendent le total
              vérifiable à la main (relecture du 23 novembre). */}
          {totauxEnAttente.nbTransfertsDus > 0 && (
            <CaseFiltre
              teinte="transfert"
              libelle="Transferts à envoyer"
              nombre={totauxEnAttente.nbTransfertsDus}
              total={totauxEnAttente.transfertsDus}
              choisie={filtreActif === 'transfert'}
              estompee={filtreActif !== 'tout' && filtreActif !== 'transfert'}
              desactivee={false}
              onChoisir={() => choisirFiltre('transfert')}
              testIds={{ caseId: 'case-transferts-non-terminees', nombreId: 'nombre-transferts-non-terminees', totalId: 'total-transferts-non-terminees' }}
            />
          )}
          {totauxEnAttente.nbRetraitsARecevoir > 0 && (
            <CaseFiltre
              teinte="retraitTransfert"
              libelle="Retraits à encaisser"
              nombre={totauxEnAttente.nbRetraitsARecevoir}
              total={totauxEnAttente.retraitsARecevoir}
              choisie={filtreActif === 'retraitTransfert'}
              estompee={filtreActif !== 'tout' && filtreActif !== 'retraitTransfert'}
              desactivee={false}
              onChoisir={() => choisirFiltre('retraitTransfert')}
              testIds={{ caseId: 'case-retraits-transfert-non-terminees', nombreId: 'nombre-retraits-transfert-non-terminees', totalId: 'total-retraits-transfert-non-terminees' }}
            />
          )}
          {/* Les opérations en banque (spec 2026-12-19), seulement quand il y en
              a, comme les transferts : ce qui reste à recevoir de la banque, que
              le Total caisse ajoute. */}
          {totauxEnAttente.nbBanqueARecevoir > 0 && (
            <CaseFiltre
              teinte="banque"
              libelle="Banque"
              nombre={totauxEnAttente.nbBanqueARecevoir}
              total={totauxEnAttente.banqueARecevoir}
              choisie={filtreActif === 'banque'}
              estompee={filtreActif !== 'tout' && filtreActif !== 'banque'}
              desactivee={false}
              onChoisir={() => choisirFiltre('banque')}
              testIds={{ caseId: 'case-banque-non-terminees', nombreId: 'nombre-banque-non-terminees', totalId: 'total-banque-non-terminees' }}
            />
          )}
        </div>
      </div>

      <div className={`bg-white rounded-lg border ${themeClasses.tableBorder}`}>
        <div className="overflow-x-auto overflow-y-visible">
          <table ref={tableauRef} tabIndex={-1} className="w-full border-collapse focus:outline-none">
            <thead>
              <tr className={`${themeClasses.tableHeader} border-b`}>
                <th className={`px-4 py-3 text-left text-base font-medium ${themeClasses.text}`}>
                  Date & heure
                </th>
                <th className={`px-4 py-3 text-left text-base font-medium ${themeClasses.text}`}>
                  Client
                </th>
                <th className={`px-4 py-3 text-left text-base font-medium ${themeClasses.text}`}>
                  Type
                </th>
                {/* Le réseau a quitté cette colonne : la boutique n'en opère
                    qu'un, et le répéter sur chaque ligne n'apprenait rien. Le
                    code agent, lui, sert à retrouver une transaction. */}
                <th className={`px-4 py-3 text-left text-base font-medium ${themeClasses.text}`}>
                  Code
                </th>
                <th className={`px-4 py-3 text-right text-base font-medium ${themeClasses.text}`}>
                  Montant
                </th>
                <th className={`px-4 py-3 text-center text-base font-medium ${themeClasses.text}`}>
                  Actions
                </th>
              </tr>
            </thead>
            {loading ? (
              <tbody>
                {/* Afficher des squelettes pendant le chargement */}
                {Array.from({ length: 3 }).map((_, index) => (
                  <SkeletonRow key={`skeleton-${index}`} cols={6} />
                ))}
              </tbody>
            ) : uniquePendingTransactions.length === 0 && demandes.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan="6" className="p-4">
                    <EmptyState
                      icon={ClipboardCheck}
                      title="Aucune transaction en attente"
                      message="Les opérations enregistrées comme non terminées apparaîtront ici."
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              <>
              {/* EN TÊTE, ET HORS DU FILTRE : un agent attend la réponse. La
                  ligne qu'un remboursement règle remonte UNE fois, ses demandes dessous. */}
              {enTete.map(renderEnTete)}
              <tbody>
              {/* Aussi quand un filtre cache tout le reste : « lignes
                  cachées » ne se colle alors pas au dernier cadre. */}
              {enTete.length > 0 && (lignesAffichees.length > 0 || lignesCachees > 0) && (
                <tr data-testid="separateur-transactions">
                  <th colSpan={6} scope="rowgroup" className="px-4 pb-1 pt-4 text-left font-normal">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">Vos transactions</span>
                      <span className="h-px flex-1 bg-line" aria-hidden="true" />
                    </div>
                  </th>
                </tr>
              )}
              {lignesAffichees.map(renderLigne)}
              {/* SOUS UN FILTRE, LA LISTE DIT CE QU'ELLE CACHE. Une opération
                  qu'on vient d'enregistrer, d'une autre nature, n'apparaîtrait
                  pas : la caissière la croirait perdue et la ressaisirait. */}
              {lignesCachees > 0 && (
                <tr data-testid="lignes-cachees">
                  <td colSpan="6" className="px-4 py-2 text-center text-sm text-ink-muted">
                    {lignesCachees === 1 ? '1 autre opération cachée' : `${lignesCachees} autres opérations cachées`}
                    {' · '}
                    <button
                      type="button"
                      onClick={() => setFiltre('tout')}
                      className="font-medium text-brand-400 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      Tout afficher
                    </button>
                  </td>
                </tr>
              )}
              </tbody>
              </>
            )}
          </table>
        </div>
      </div>


      {/* Dropdown modal — 2 étapes */}
      {activeDropdown && createPortal(
        <div
          className="fixed overflow-y-auto bg-white border border-gray-300 rounded-lg shadow-lg dropdown-container"
          onClick={(e) => e.stopPropagation()}
          data-testid="menu-reglement"
          data-sens={dropdownPosition.sens}
          style={{
            top: dropdownPosition.top,
            bottom: dropdownPosition.bottom,
            left: dropdownPosition.left,
            maxHeight: dropdownPosition.maxHeight,
            zIndex: 9999,
            minWidth: '220px'
          }}
        >
          {currentActionType === 'envoyerSiege' ? (
            <EnvoiSiegeMenu
              ligne={pendingTransactions.find(tx => tx.id === activeDropdown)}
              onEnvoyer={(montant) => handleEnvoiSiege(activeDropdown, montant)}
            />
          ) : currentActionType === 'trancheTransfert' ? (
            <TrancheTransfertMenu
              ligne={pendingTransactions.find(tx => tx.id === activeDropdown)}
              onValider={(montant) => handleTrancheTransfert(activeDropdown, montant)}
            />
          ) : currentActionType === 'encaisserBanque' ? (
            // ⚠ LA CLÉ DE LA LIGNE : passer d'un « Encaisser » à l'autre ne ferme
            //   pas le menu ; sans elle, le montant pré-rempli resterait celui
            //   de la ligne d'avant (relecture finale, I-1).
            <EncaissementBanqueMenu
              key={activeDropdown}
              ligne={pendingTransactions.find(tx => tx.id === activeDropdown)}
              onValider={(montant) => handleEncaissementBanque(activeDropdown, montant)}
            />
          ) : dropdownStep === 1 ? (
            <>
              {/* Étape 1 : sélection de la méthode */}
              <div className="bg-gray-100 px-4 py-2 rounded-t-lg border-b border-gray-200">
                <p className="text-sm font-medium text-gray-700">Sélectionner méthode</p>
              </div>
              <div className="py-1">
                {PAYMENT_METHODS.map((method) => (
                  <button
                    key={method}
                    onClick={() => handleMethodChosen(method)}
                    className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors"
                  >
                    {method}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* Étape 2 : saisie du montant */}
              {(() => {
                const t = pendingTransactions.find(tx => tx.id === activeDropdown)
                return (
                  <>
                    <div className="bg-gray-100 px-4 py-2 rounded-t-lg border-b border-gray-200 flex items-center gap-2">
                      <button
                        onClick={() => { setDropdownStep(1); setAmountError('') }}
                        className="rounded text-ink-muted transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        aria-label="Retour"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <p className="text-sm font-medium text-gray-700">{selectedMethod}</p>
                    </div>
                    {t && (
                      <div className="px-4 pt-2 pb-1 border-b border-gray-100 space-y-0.5">
                        <p className="text-xs text-gray-700 font-medium truncate">{getClientName(t.client)}</p>
                        <p className="text-[11px] text-gray-400">{t.type}{t.reseau ? ` · ${t.reseau}` : ''}</p>
                        {/* Résumé financier */}
                        <div className="pt-1 space-y-0.5">
                          <p className="text-[11px] text-gray-500">
                            Total : {(Number(t.montant) || 0).toLocaleString('fr-FR')} FCFA
                          </p>
                          {t.settlementStatus === 'partial' && t.paidAmount != null && (
                            <>
                              <p className="text-[11px] tabular-nums text-inflow">
                                Payé : {Number(t.paidAmount).toLocaleString('fr-FR')} FCFA
                              </p>
                              {(t.refundedAmount ?? 0) > 0 && (
                                <p className="text-[11px] tabular-nums text-outflow">
                                  Remboursé : {Number(t.refundedAmount).toLocaleString('fr-FR')} FCFA
                                </p>
                              )}
                              {currentActionType !== 'rembourser' ? (
                                <p className="text-[11px] font-medium tabular-nums text-warn">
                                  Reste dû : {Number(t.remainingAmount).toLocaleString('fr-FR')} FCFA
                                </p>
                              ) : (
                                <p className="text-[11px] font-medium tabular-nums text-inflow">
                                  Remboursable : {Math.max(0, (t.paidAmount ?? 0) - (t.refundedAmount ?? 0)).toLocaleString('fr-FR')} FCFA
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )
              })()}

              <div className="px-4 py-3">
                <label htmlFor={idMontantTranche} className="mb-2 block text-xs text-gray-500">Montant (FCFA)</label>

                <div className="flex items-center gap-1">
                  {/* « − » et « + » seuls s'annoncent « moins » et « plus » :
                      le nom dit de combien le montant bouge. */}
                  <button
                    aria-label="Retirer 500 FCFA"
                    onClick={() => {
                      const current = parseInt(settlementAmount, 10) || 0
                      const next = Math.max(MONTANT_MINIMUM_REGLEMENT, current - 500)
                      setSettlementAmount(String(next))
                      setAmountError('')
                    }}
                    className="w-9 h-9 flex items-center justify-center rounded border border-gray-300 text-gray-700 hover:bg-gray-100 text-lg font-bold select-none"
                  >
                    −
                  </button>

                  <input
                    id={idMontantTranche}
                    // L'erreur, reliée au champ (audit du 14 décembre, UI-09, M-9).
                    aria-invalid={amountError ? true : undefined}
                    aria-describedby={amountError ? `${idMontantTranche}-erreur` : undefined}
                    type="number"
                    min={MONTANT_MINIMUM_REGLEMENT}
                    step="1"
                    value={settlementAmount}
                    onChange={(e) => {
                      setSettlementAmount(e.target.value)
                      setAmountError('')
                    }}
                    className="min-w-0 flex-1 rounded border border-line px-2 py-1 text-center text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  />

                  <button
                    aria-label="Ajouter 500 FCFA"
                    onClick={() => {
                      const current = parseInt(settlementAmount, 10) || 0
                      setSettlementAmount(String(current + 500))
                      setAmountError('')
                    }}
                    className="w-9 h-9 flex items-center justify-center rounded border border-gray-300 text-gray-700 hover:bg-gray-100 text-lg font-bold select-none"
                  >
                    +
                  </button>
                </div>

                {amountError && (
                  <p id={`${idMontantTranche}-erreur`} className="mt-1 text-xs text-danger">{amountError}</p>
                )}

                {/* FACULTATIF, ET DIT COMME TEL. Ce champ ne sert que lorsque
                    l'argent part sur un compte agent au lieu d'être remis en
                    main propre ; l'immense majorité des règlements le laissent
                    vide, et rien ne doit donner l'impression qu'il bloque. */}
                <label htmlFor="reglement-code-agent" className="mt-3 block text-xs text-gray-500">
                  Envoyé sur le code agent <span className="text-gray-400">(facultatif)</span>
                </label>
                <input
                  id="reglement-code-agent"
                  type="text"
                  value={codeAgentReglement}
                  maxLength={32}
                  placeholder="Laisser vide si remis en espèces"
                  onChange={(e) => setCodeAgentReglement(e.target.value)}
                  data-testid="reglement-code-agent"
                  className="mt-1 w-full rounded border border-line px-2 py-1 text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                />

                <button
                  onClick={handleConfirmPayment}
                  disabled={[...processingActions].some(k => k.startsWith(`${activeDropdown}-`))}
                  className="mt-3 w-full rounded bg-brand-500 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  {[...processingActions].some(k => k.startsWith(`${activeDropdown}-`)) ? 'Traitement...' : 'Confirmer'}
                </button>
              </div>
            </>
          )}
        </div>,
        document.body
      )}

      {/* Toast pour les rollbacks */}
      <OptimisticToast
        message={rollbackToast.message}
        type={rollbackToast.type}
        isVisible={rollbackToast.show}
        onClose={() => setRollbackToast({ show: false, message: '', type: 'info' })}
        autoClose={true}
      />

      <Dialog
        open={Boolean(aSupprimer)}
        onClose={() => setASupprimer(null)}
        title="Annuler cette transaction ?"
        testId="confirmer-suppression-non-terminee"
        footer={(
          <div className="flex justify-end gap-3">
            {/* « Garder », et non « Fermer » ni « Annuler » : la croix du dialogue
                porte déjà « Fermer », et « Annuler » est maintenant le nom du
                geste qui AGIT. Un bouton se nomme par ce qu'il fait — celui-ci
                garde la ligne. */}
            <button
              type="button"
              onClick={() => setASupprimer(null)}
              className="rounded border border-line bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              Garder
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!aSupprimer) return
                setSuppressionEnCours(true)
                try {
                  await trashTransaction(aSupprimer.id)
                  setASupprimer(null)
                } catch (error) {
                  // On garde le modal ouvert : disparaître sans rien dire
                  // laisserait croire que l'annulation a eu lieu.
                  setRollbackToast({ show: true, message: error?.message || 'Annulation impossible', type: 'error' })
                } finally {
                  setSuppressionEnCours(false)
                }
              }}
              disabled={suppressionEnCours}
              data-testid="confirmer-supprimer-non-terminee"
              className="rounded bg-danger px-4 py-2 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:cursor-wait disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              {suppressionEnCours ? 'Annulation…' : 'Annuler la transaction'}
            </button>
          </div>
        )}
      >
        {aSupprimer && (
          <div className="space-y-3 text-sm text-ink">
            <p>
              <span className="font-medium">{nomDeLigne(aSupprimer)}</span>
              {' · '}{libelleDeLigne(aSupprimer)}
              {' · '}
              <span className="font-mono tabular-nums">
                {(Number(aSupprimer.montant) || 0).toLocaleString('fr-FR')} FCFA
              </span>
            </p>
            <p className="text-ink-muted">
              {estRembSiege(aSupprimer)
                ? `${consequenceAnnulation(aSupprimer)} La ligne ira dans la corbeille, où elle restera lisible. Elle ne pourra pas être restaurée.`
                : estTransfertArgent(aSupprimer)
                ? `${consequenceAnnulationTransfert(aSupprimer)} La ligne ira dans la corbeille, où elle restera lisible. Elle ne pourra pas être restaurée.`
                : estBanque(aSupprimer)
                ? `${consequenceAnnulationBanque(aSupprimer)} La ligne ira dans la corbeille, où elle restera lisible. Elle ne pourra pas être restaurée.`
                : 'Le stock engagé sera rendu et la ligne ira dans la corbeille, où elle restera lisible. Elle ne pourra pas être restaurée.'}
            </p>
          </div>
        )}
      </Dialog>
    </div>
  )
})

export default TransactionTable

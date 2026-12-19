import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { getTransactionStyles, getAvailableActions, isDraftSettling, parsefrenchDate } from '../utils/helpers.js'
import { STORAGE_KEYS } from '../constants/index.js'
import { FIRESTORE_CONFIG } from '../constants/firestoreConstants.js'
import { firestoreService } from '../services/firestore'
import { addTransactionPayment, addTransactionRefund } from '../services/settlementService'
import { AuthContext } from './AuthContext'
import { EnvoisContext } from './envoisContexte.js'
import {
  ANNULATION,
  CIBLE_NON_TERMINEE,
  CIBLE_RETOUR,
  CIBLE_VALIDEE,
  CORRECTION,
  ENVOYEE,
  MODIFICATION,
  REFUSEE,
  REGLEMENT,
  REMBOURSEMENT,
  REMB_SIEGE,
  TRANSFERT_ARGENT,
  BANQUE,
  SAISIE,
} from '../services/fileEnvoi.js'
import { runStoreTransactionCommand } from '../services/storeTransactionCommandService.js'
import { estRembSiege } from '../utils/rembSiege.js'
import { estTransfertArgent, resumeTransfert } from '../utils/transfertArgent.js'
import { estBanque, resumeBanque } from '../utils/banque.js'
import { NETWORK_OPTIONS } from '../utils/constants.js'
import { appliquerFile, resumeLigne } from '../utils/envoisEnAttente.js'
import {
  businessDateKey,
  getBusinessDayBounds,
  millisecondsUntilNextBusinessDay,
} from '../utils/businessDate.js'
import { TYPE_RETOUR } from '../utils/ravitaillement.js'
import { stockDejaPris } from '../utils/financialImpact.js'
import { bornerPeriode, bornesServeur } from '../utils/periodeHistorique.js'
import { isPermanentSnapshotError } from '../services/resilientOnSnapshot.js'

/**
 * Au-delà, l'écran cesse d'attendre la première réponse de la journée.
 *
 * `loading` tient les non terminées en squelettes : sur une connexion lente, la
 * caissière ne les verrait pas tant que le serveur n'a pas répondu. L'écoute,
 * elle, continue (TC-372) : la journée s'affiche dès qu'elle arrive. Même délai
 * qu'avant, quand l'écoute mourait au bout de 30 s et libérait l'écran du même
 * coup (TC-373 [HA-05]).
 */
const ATTENTE_MAX_PREMIERE_REPONSE_MS = 30_000

// Exporté comme ClientsContext : permet de fournir une valeur sans monter le
// provider réel (bancs d'essai, tests de rendu) — cf. src/preview.jsx.
export const TransactionsContext = createContext()

/** Un horodatage Firestore, une Date ou une chaîne, ramenés en millisecondes. */
const enMillisecondes = (brut) => {
  if (!brut) return 0
  if (typeof brut.toMillis === 'function') return brut.toMillis()
  const date = brut instanceof Date ? brut : new Date(brut)
  const t = date.getTime()
  return Number.isNaN(t) ? 0 : t
}

/**
 * Horodatage (ms) d'un élément d'historique pour le tri décroissant.
 * Priorité au Timestamp Firestore `createdAt` ; repli sur la date FR `date`
 * ("DD/MM/YYYY HH:mm"). On ne dépend d'aucun orderBy Firestore (le service
 * n'en pose pas volontairement, pour inclure TOUS les éléments).
 */
const historyTimestamp = (item) => {
  const cree = enMillisecondes(item?.createdAt)
  if (cree) return cree
  const parsed = parsefrenchDate(item?.date)
  return parsed ? parsed.getTime() : 0
}

/**
 * L'instant de la DERNIÈRE ACTION sur une ligne — c'est lui qui la classe.
 *
 * ⚠ CE N'EST PAS LA DATE DE SAISIE, ET LA DIFFÉRENCE SE VOIT TOUS LES JOURS.
 *   Une opération notée le matin, laissée en « non terminée », puis validée le
 *   soir conserve le `createdAt` du brouillon : le serveur le recopie tel quel
 *   dans l'historique (`storeTransactionCommand.js`, branche de validation).
 *   Classée là-dessus, elle réapparaissait au milieu de la matinée — le gérant
 *   venait de la traiter et devait la chercher. Elle remonte désormais au moment
 *   où on s'en est occupé.
 *
 *   `date`, lui, ne bouge pas : les filtres par journée continuent de ranger
 *   l'opération au jour où elle a eu lieu. Seul l'ORDRE D'AFFICHAGE change.
 */
export const instantDerniereAction = (item) => Math.max(
  historyTimestamp(item),
  enMillisecondes(item?.validatedAt),
)

/** Tri décroissant (la dernière traitée en haut). Exporté pour test. */
export const sortHistoryDesc = (list) =>
  [...list].sort((a, b) => instantDerniereAction(b) - instantDerniereAction(a))

/**
 * Tri décroissant des non terminées — le dernier brouillon noté en haut.
 *
 * ⚠ IL N'Y EN AVAIT AUCUN. `subscribeToDrafts` ne pose pas d'`orderBy`, donc le
 *   snapshot arrive dans l'ordre des IDENTIFIANTS DE DOCUMENTS : un ordre
 *   alphabétique sur des identifiants aléatoires, c'est-à-dire aucun ordre. La
 *   liste se réorganisait à chaque ajout, et la ligne qu'on venait de noter
 *   pouvait atterrir n'importe où.
 */
export const sortDraftsDesc = (list) =>
  [...(list ?? [])].sort((a, b) => historyTimestamp(b) - historyTimestamp(a))

export const mergeHistoryPages = (...lists) => {
  const byId = new Map()
  for (const list of lists) {
    for (const item of list ?? []) {
      if (item?.id) byId.set(item.id, item)
    }
  }
  return sortHistoryDesc([...byId.values()])
}

/**
 * `enAttente` marque une fiche pas encore envoyée (lot G3c). C'est un état de cet
 * appareil : le serveur recopie le client tel quel dans la ligne, et l'historique
 * porterait cette marque pour toujours.
 */
const sansMarqueLocale = (transactionData) => {
  if (!transactionData.client) return transactionData
  const { enAttente: _marqueLocale, ...client } = transactionData.client
  return { ...transactionData, client }
}

/** Ce qu'un remboursement au siège a laissé dans les soldes : de quoi le défaire, sans réseau. */
const resumeRembSiege = (ligne) => ({
  montant: ligne?.montant,
  balanceType: ligne?.balanceType,
  envoyeAuSiege: Number(ligne?.envoyeAuSiege) || 0,
})

export const useTransactions = () => {
  const context = useContext(TransactionsContext)
  if (!context) {
    throw new Error('useTransactions must be used within a TransactionsProvider')
  }
  return context
}

export const TransactionsProvider = ({ children }) => {
  const { currentUser: user, userProfile, activeStore, loading: authLoading } = useContext(AuthContext)
  // La file d'envoi (lot G3b). Absente hors de son fournisseur : l'appel
  // direct d'avant la file reprend alors, à l'identique.
  const envois = useContext(EnvoisContext)
  const parLaFile = envois?.disponible === true
  const soumettre = envois?.soumettre

  // États pour les deux collections Firestore
  const [pendingTransactions, setPendingTransactions] = useState([])
  const [completedTransactions, setCompletedTransactions] = useState([])
  // La période relue à la demande, `{ from, to }` en clés de jour, ou `null`
  // quand l'historique s'en tient à la journée en cours (lot G1).
  const [periode, setPeriode] = useState(null)
  const [periodeEnChargement, setPeriodeEnChargement] = useState(false)
  const [erreurPeriode, setErreurPeriode] = useState(null)
  // La période vient de l'appareil, pas du serveur : sans réseau, Firestore
  // répond avec ce qu'il a gardé, sans prévenir. Elle est peut-être incomplète.
  const [periodeHorsLigne, setPeriodeHorsLigne] = useState(false)
  // Une écoute de l'historique s'est arrêtée pour de bon (TC-373) : refus des
  // règles ou index manquant. Une coupure, elle, se relève seule (TC-372).
  const [historiqueArrete, setHistoriqueArrete] = useState(false)
  const [editingTransaction, setEditingTransaction] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  /*
   * L'HISTORIQUE S'EN TIENT À LA JOURNÉE EN COURS (lot G1)
   * ──────────────────────────────────────────────────────
   * Décision du 2026-11-06 (docs/rester-dans-le-quota-gratuit.md §G) : rien
   * d'antérieur ne se lit à l'ouverture. Quatre sources vivantes, toutes bornées :
   * la journée, les validées depuis ce matin, les supprimées depuis ce matin, les
   * ravitaillements encore dus. Une cinquième, la période, ne se lit qu'à la
   * demande, une fois, quand on choisit des dates.
   *
   * Les sources plus loin dans la liste l'emportent sur les précédentes pour une
   * même ligne : la période, lue une fois, passe en premier, pour que la version
   * vivante d'une ligne remplace toujours sa copie figée.
   */
  const periodeHistoryRef = useRef([])
  const todayHistoryRef = useRef([])
  // Les ravitaillements encore dus. Une dette ne se périme pas avec le jour :
  // une livraison d'il y a trois semaines reste due, et le badge doit le dire.
  const dettesRavitaillementRef = useRef([])
  // Ce qui vient d'etre VALIDE, meme si la saisie est ancienne. Voir
  // `subscribeToValidatedSince` : sans cette source, une non terminee vieille de
  // trois jours validee a l'instant n'apparaissait nulle part a l'ecran.
  const valideesRecemmentRef = useRef([])
  // Ce qui vient d'être SUPPRIMÉ, même saisi avant aujourd'hui : la corbeille du
  // jour. Voir `subscribeToDeletedSince`.
  const supprimeesRecemmentRef = useRef([])
  // La demande de période en cours. Une réponse arrivée après qu'on a choisi
  // une autre période, ou qu'on est revenu au jour, est ignorée.
  const periodeDemandeeRef = useRef(null)

  const publishHistory = useCallback(() => {
    setCompletedTransactions(mergeHistoryPages(
      periodeHistoryRef.current,
      dettesRavitaillementRef.current,
      todayHistoryRef.current,
      valideesRecemmentRef.current,
      supprimeesRecemmentRef.current,
    ))
  }, [])

  // Synchronisation temps réel avec Firestore pour les deux collections - seulement si authentifié
  useEffect(() => {
    periodeHistoryRef.current = []
    todayHistoryRef.current = []
    dettesRavitaillementRef.current = []
    valideesRecemmentRef.current = []
    supprimeesRecemmentRef.current = []
    periodeDemandeeRef.current = null
    setPeriode(null)
    setPeriodeEnChargement(false)
    setErreurPeriode(null)
    setPeriodeHorsLigne(false)
    setHistoriqueArrete(false)

    // Ne pas initialiser si l'auth est encore en cours de chargement
    if (authLoading) {
      return
    }

    // Si pas d'utilisateur connecté, ne pas essayer de charger depuis Firestore
    if (!user || !userProfile?.storeId || activeStore?.id !== userProfile.storeId) {
      setPendingTransactions([])
      setCompletedTransactions([])
      setLoading(false)
      return
    }

    let isMounted = true
    let unsubscribeDrafts, unsubscribeToday, unsubscribeDettes, unsubscribeValidees, unsubscribeSupprimees, rolloverTimeout, attenteMaxTimeout

    const initializeTransactions = async () => {
      try {
        setLoading(true)
        setError(null)

        // Vérifier s'il y a des données localStorage à migrer
        const pendingData = localStorage.getItem(STORAGE_KEYS.PENDING_TRANSACTIONS)
        const completedData = localStorage.getItem(STORAGE_KEYS.COMPLETED_TRANSACTIONS)

        if (pendingData || completedData) {
          const pendingTx = pendingData ? JSON.parse(pendingData) : []
          const completedTx = completedData ? JSON.parse(completedData) : []

          if (pendingTx.length > 0 || completedTx.length > 0) {
            await firestoreService.migrateLocalStorageData({
              pendingTransactions: pendingTx,
              completedTransactions: completedTx
            })
            localStorage.removeItem(STORAGE_KEYS.PENDING_TRANSACTIONS)
            localStorage.removeItem(STORAGE_KEYS.COMPLETED_TRANSACTIONS)
          }
        }
        // Seule attente de l'initialisation : démonté pendant la migration, on
        // n'ouvre aucune écoute que le nettoyage, déjà passé, ne fermerait plus.
        if (!isMounted) return

        // Écouter les drafts (transactions non terminées)
        const onSubscriptionError = (subscriptionError) => {
          if (isMounted) {
            setError(subscriptionError.message)
            setLoading(false)
          }
        }

        const onDrafts = (draftsData) => {
            if (!isMounted) return
            // Un snapshot Firestore contient déjà un document unique par id.
            // Le tri, lui, n'est pas donné : voir `sortDraftsDesc`.
            setPendingTransactions(sortDraftsDesc(draftsData))
        }
        onDrafts.onError = onSubscriptionError
        unsubscribeDrafts = firestoreService.subscribeToDrafts(onDrafts)

        // Les écoutes de l'historique se rouvrent seules après une coupure
        // (`subscribeToCollection`, TC-372) : rien à dire, le bandeau du bas dit
        // déjà quand le réseau manque. Seul un arrêt définitif se signale.
        const onHistoryError = (subscriptionError) => {
          if (!isMounted) return
          setLoading(false)
          if (isPermanentSnapshotError(subscriptionError)) setHistoriqueArrete(true)
        }

        // La journée en cours, en entier et en temps réel : c'est tout
        // l'historique qu'on lit à l'ouverture. Sa première réponse baisse
        // `loading`.
        const subscribeToday = () => {
          unsubscribeToday?.()
          const now = new Date()
          const { start, end } = getBusinessDayBounds(businessDateKey(now))
          const onToday = (historyData) => {
            if (!isMounted) return
            todayHistoryRef.current = historyData
            publishHistory()
            setLoading(false)
          }
          onToday.onError = onHistoryError
          unsubscribeToday = firestoreService.subscribeToHistory(onToday, {
            dateRange: { start, endExclusive: end },
            limitCount: null,
          })

          // Ce qui a ete VALIDE aujourd'hui, quelle que soit sa date de saisie.
          // L'ecoute journaliere ci-dessus cherche par `createdAt` : une non
          // terminee notee avant-hier garde ce `createdAt` en devenant une ligne
          // d'historique, donc elle echappait aux deux fenetres.
          unsubscribeValidees?.()
          const onValidees = (historyData) => {
            if (!isMounted) return
            valideesRecemmentRef.current = historyData
            publishHistory()
          }
          onValidees.onError = onHistoryError
          unsubscribeValidees = firestoreService.subscribeToValidatedSince(onValidees, start)

          // Ce qui a été SUPPRIMÉ aujourd'hui, quelle que soit sa date de saisie :
          // sans elle, la corbeille ne montrerait que les lignes du jour.
          unsubscribeSupprimees?.()
          const onSupprimees = (historyData) => {
            if (!isMounted) return
            supprimeesRecemmentRef.current = historyData
            publishHistory()
          }
          onSupprimees.onError = onHistoryError
          unsubscribeSupprimees = firestoreService.subscribeToDeletedSince(onSupprimees, start)

          rolloverTimeout = setTimeout(subscribeToday, millisecondsUntilNextBusinessDay(now) + 25)
        }
        subscribeToday()
        attenteMaxTimeout = setTimeout(() => {
          if (isMounted) setLoading(false)
        }, ATTENTE_MAX_PREMIERE_REPONSE_MS)

        // Ce que la boutique doit encore au dealer, quelle que soit son
        // ancienneté. Sans cette écoute, une livraison d'avant aujourd'hui
        // disparaîtrait de « ce qu'il reste à rendre » et du badge : le logiciel
        // annoncerait une dette soldée qui ne l'est pas.
        const onDettes = (historyData) => {
          if (!isMounted) return
          dettesRavitaillementRef.current = historyData
          publishHistory()
        }
        onDettes.onError = onHistoryError
        unsubscribeDettes = firestoreService.subscribeToOpenReplenishments(onDettes)
        // `loading` retombe à la première réponse de la journée (`onToday`), à
        // la première erreur, ou au bout de ATTENTE_MAX_PREMIERE_REPONSE_MS :
        // pas ici, où aucune ligne n'est encore arrivée.
      } catch (error) {
        console.error('Erreur lors de l\'initialisation des transactions:', error)
        if (isMounted) {
          setError(error.message)
          setLoading(false)
          // Fallback vers localStorage en cas d'erreur
          try {
            const savedPending = localStorage.getItem(STORAGE_KEYS.PENDING_TRANSACTIONS)
            const savedCompleted = localStorage.getItem(STORAGE_KEYS.COMPLETED_TRANSACTIONS)
            setPendingTransactions(savedPending ? sortDraftsDesc(JSON.parse(savedPending)) : [])
            // Même tri décroissant qu'en mode nominal, pour une cohérence d'affichage.
            setCompletedTransactions(savedCompleted ? sortHistoryDesc(JSON.parse(savedCompleted)) : [])
          } catch {
            setPendingTransactions([])
            setCompletedTransactions([])
          }
        }
      }
    }

    initializeTransactions()

    return () => {
      isMounted = false
      if (unsubscribeDrafts && typeof unsubscribeDrafts === 'function') {
        unsubscribeDrafts()
      }
      if (unsubscribeToday && typeof unsubscribeToday === 'function') unsubscribeToday()
      if (unsubscribeDettes && typeof unsubscribeDettes === 'function') unsubscribeDettes()
      if (unsubscribeValidees && typeof unsubscribeValidees === 'function') unsubscribeValidees()
      if (unsubscribeSupprimees && typeof unsubscribeSupprimees === 'function') unsubscribeSupprimees()
      if (rolloverTimeout) clearTimeout(rolloverTimeout)
      if (attenteMaxTimeout) clearTimeout(attenteMaxTimeout)
    }
  }, [user, userProfile?.storeId, activeStore?.id, authLoading, publishHistory])

  /**
   * Relit une période passée, une fois, quand on choisit des dates.
   *
   * Lecture unique (`lirePeriode`, sans cache) et non écoute : les jours
   * passés ne bougent presque plus, et une écoute de période se refacturerait
   * en entier à chaque réouverture tardive. Les gestes faits ici sur une ligne
   * de la période (suppression, réouverture) la corrigent localement, et les
   * écoutes des validées et des supprimées du jour l'apportent à jour.
   *
   * Coût : une lecture par ligne de la période, journée en cours exclue
   * (`bornesServeur`). Une période au-delà de PERIODE_MAX_JOURS est refusée.
   *
   * @param {{ from?: string, to?: string }} choix  clés de jour `AAAA-MM-JJ`
   * @returns {Promise<boolean>} vrai quand la période est affichée
   */
  const chargerPeriode = useCallback(async (choix) => {
    const bornee = bornerPeriode(choix)
    if (bornee.erreur) {
      setErreurPeriode(bornee.erreur)
      return false
    }
    const demande = periodeDemandeeRef.current
    if (demande && demande.from === bornee.from && demande.to === bornee.to) return true

    periodeDemandeeRef.current = bornee
    setPeriode(bornee)
    setErreurPeriode(null)
    setPeriodeHorsLigne(false)
    const bornes = bornesServeur(bornee)
    if (!bornes) {
      periodeHistoryRef.current = []
      publishHistory()
      return true
    }
    try {
      setPeriodeEnChargement(true)
      const { lignes, depuisServeur } = await firestoreService.lirePeriode(bornes)
      if (periodeDemandeeRef.current !== bornee) return false
      periodeHistoryRef.current = lignes
      setPeriodeHorsLigne(!depuisServeur)
      publishHistory()
      return true
    } catch (lectureError) {
      if (periodeDemandeeRef.current === bornee) setErreurPeriode(lectureError.message)
      return false
    } finally {
      if (periodeDemandeeRef.current === bornee) setPeriodeEnChargement(false)
    }
  }, [publishHistory])

  /** Revient à la journée en cours : la période relue est oubliée. */
  const revenirAuJour = useCallback(() => {
    periodeDemandeeRef.current = null
    periodeHistoryRef.current = []
    setPeriode(null)
    setPeriodeEnChargement(false)
    setErreurPeriode(null)
    setPeriodeHorsLigne(false)
    publishHistory()
  }, [publishHistory])

  // Ce que la file attend encore (lots G3c et G4c) : une saisie faite hors ligne
  // apparaît sous l'identifiant que le serveur lui donnera, un règlement en attente
  // fait déjà baisser le reste dû, une annulation envoie la ligne à la corbeille.
  // Les listes exposées sont celles-ci ; l'état interne reste celui du serveur.
  const operationsEnAttente = envois?.operations
  const affichees = useMemo(
    () => appliquerFile(pendingTransactions, completedTransactions, operationsEnAttente ?? [], {
      trierNonTerminees: sortDraftsDesc,
      trierHistorique: sortHistoryDesc,
    }),
    [pendingTransactions, completedTransactions, operationsEnAttente],
  )
  // Un geste part de la ligne telle qu'elle est À L'ÉCRAN : elle peut n'exister que
  // dans la file. Il emporte ce qu'elle a laissé dans les soldes, pour les soldes
  // provisoires.
  const lignesAfficheesRef = useRef(affichees)
  lignesAfficheesRef.current = affichees
  const typeDeLigne = (draftId) => lignesAfficheesRef.current.nonTerminees.find((t) => t.id === draftId)?.type

  const addTransaction = useCallback(async (transactionData) => {
    try {
      setError(null)
      const transaction = {
        ...sansMarqueLocale(transactionData),
        statut: transactionData.statut || 'Non Terminées',
        storeId: userProfile?.storeId,
        storeName: activeStore?.name || userProfile?.storeName,
        role: userProfile?.role,
        operatorId: user?.uid,
        operatorName: userProfile?.name || user?.displayName || user?.email,
        operatorEmail: user?.email || 'Utilisateur inconnu',
        userId: user?.uid,
        userEmail: user?.email || 'Utilisateur inconnu'
      }

      // Rend `{ statut }` : « en_attente » dès que la saisie est écrite sur
      // l'appareil, sans attendre le réseau (lot H) ; « envoyee » sans file. La
      // liste se met à jour par onSnapshot, comme avant.
      if (!parLaFile) {
        await firestoreService.addTransaction(transaction)
        return { statut: ENVOYEE }
      }
      return await soumettre(SAISIE, { transaction })
    } catch (error) {
      console.error('Erreur lors de l\'ajout de la transaction:', error)
      setError(error.message)
      throw error
    }
  }, [activeStore?.name, user, userProfile?.name, userProfile?.role, userProfile?.storeId, userProfile?.storeName, parLaFile, soumettre])

  const updateTransaction = useCallback(async (id, updates) => {
    try {
      setError(null)
      if (!parLaFile) {
        await firestoreService.updateDraft(id, updates)
        // La mise à jour de l'état se fera automatiquement via onSnapshot
        return { statut: ENVOYEE }
      }
      const ligne = lignesAfficheesRef.current.nonTerminees.find((t) => t.id === id)
      return await soumettre(MODIFICATION, { draftId: id, updates: sansMarqueLocale(updates), avant: resumeLigne(ligne) })
    } catch (error) {
      console.error('Erreur lors de la mise à jour de la transaction:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre])

  /**
   * Le remboursement au siège : ses quatre commandes partent par la file sous un
   * seul type, la charge portant la commande telle que le serveur l'attend. Sans
   * file, la commande part directement, comme le ravitaillement
   * (`envoyerMouvement`).
   *
   * @returns {Promise<{ statut: string }>} « en_attente » ou « envoyee »
   */
  const envoyerRembSiege = useCallback(async (commande, { avant, id } = {}) => {
    try {
      setError(null)
      if (!parLaFile) {
        await runStoreTransactionCommand(commande)
        return { statut: ENVOYEE }
      }
      const charge = { commande, reseau: NETWORK_OPTIONS[0], ...(avant ? { avant } : {}) }
      return await (id ? soumettre(REMB_SIEGE, charge, { id }) : soumettre(REMB_SIEGE, charge))
    } catch (error) {
      console.error('Erreur lors du remboursement au siège:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre])

  const ajouterRembSiege = useCallback(
    (transaction) => envoyerRembSiege({ action: 'addSiegeRepayment', transaction: sansMarqueLocale(transaction) }),
    [envoyerRembSiege],
  )

  const envoyerAuSiege = useCallback(
    (draftId, montant) => envoyerRembSiege({ action: 'sendToSiege', draftId, amount: montant }),
    [envoyerRembSiege],
  )

  /**
   * Les transferts d'argent : leurs quatre commandes partent par la file sous un
   * seul type, comme le remboursement au siège. `avant` (ce que la ligne a laissé
   * dans les soldes) accompagne tout geste sur une ligne : le sens d'une tranche
   * dépend de son opération.
   *
   * @returns {Promise<{ statut: string }>} « en_attente » ou « envoyee »
   */
  const envoyerTransfertArgent = useCallback(async (commande, { avant, id } = {}) => {
    try {
      setError(null)
      if (!parLaFile) {
        await runStoreTransactionCommand(commande)
        return { statut: ENVOYEE }
      }
      const charge = { commande, reseau: NETWORK_OPTIONS[0], ...(avant ? { avant } : {}) }
      return await (id ? soumettre(TRANSFERT_ARGENT, charge, { id }) : soumettre(TRANSFERT_ARGENT, charge))
    } catch (error) {
      console.error('Erreur lors du transfert d’argent:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre])

  const ligneEnAttente = (draftId) => lignesAfficheesRef.current.nonTerminees.find((t) => t.id === draftId)

  const ajouterTransfertArgent = useCallback(
    (transaction) => envoyerTransfertArgent({ action: 'addMoneyTransfer', transaction }),
    [envoyerTransfertArgent],
  )

  const traiterTransfertArgent = useCallback(
    (draftId, montant) => envoyerTransfertArgent(
      { action: 'settleMoneyTransfer', draftId, amount: montant },
      { avant: resumeTransfert(ligneEnAttente(draftId)) },
    ),
    [envoyerTransfertArgent],
  )

  const modifierTransfertArgent = useCallback(
    (draftId, updates) => envoyerTransfertArgent(
      { action: 'updateMoneyTransfer', draftId, updates },
      { avant: resumeTransfert(ligneEnAttente(draftId)) },
    ),
    [envoyerTransfertArgent],
  )

  /**
   * Les opérations avec la banque : leurs quatre commandes partent par la file
   * sous un seul type, comme les transferts. `avant` (ce que la ligne a laissé
   * dans les soldes) accompagne tout geste sur une ligne : la réserve qui
   * arrive dépend de sa nature.
   *
   * @returns {Promise<{ statut: string }>} « en_attente » ou « envoyee »
   */
  const envoyerBanque = useCallback(async (commande, { avant, id } = {}) => {
    try {
      setError(null)
      if (!parLaFile) {
        await runStoreTransactionCommand(commande)
        return { statut: ENVOYEE }
      }
      const charge = { commande, reseau: NETWORK_OPTIONS[0], ...(avant ? { avant } : {}) }
      return await (id ? soumettre(BANQUE, charge, { id }) : soumettre(BANQUE, charge))
    } catch (error) {
      console.error('Erreur lors de l’opération en banque:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre])

  /** `statut` : « Non Terminées » ou « Validée », les deux boutons de l'onglet. */
  const ajouterBanque = useCallback(
    (transaction, statut) => envoyerBanque({ action: 'addBankOperation', transaction, statut }),
    [envoyerBanque],
  )

  const encaisserBanque = useCallback(
    (draftId, montant) => envoyerBanque(
      { action: 'settleBankOperation', draftId, amount: montant },
      { avant: resumeBanque(ligneEnAttente(draftId)) },
    ),
    [envoyerBanque],
  )

  const modifierBanque = useCallback(
    (draftId, updates) => envoyerBanque(
      { action: 'updateBankOperation', draftId, updates },
      { avant: resumeBanque(ligneEnAttente(draftId)) },
    ),
    [envoyerBanque],
  )

  const modifierRembSiege = useCallback((draftId, updates) => {
    const ligne = lignesAfficheesRef.current.nonTerminees.find((t) => t.id === draftId)
    return envoyerRembSiege(
      { action: 'updateSiegeRepayment', draftId, updates: sansMarqueLocale(updates) },
      { avant: resumeRembSiege(ligne) },
    )
  }, [envoyerRembSiege])

  const validateTransaction = useCallback(async (id, customStatus = 'Validée', selectedPaymentMethod = null, amountOverride = null) => {
    try {
      setError(null)

      const success = await firestoreService.validateTransaction(id, customStatus, selectedPaymentMethod, amountOverride)
      if (!success) {
        console.warn(`Transaction ${id} n'a pas pu être validée (probablement déjà supprimée)`)
        return false
      }

      return true
    } catch (error) {
      console.error('Erreur lors de la validation de la transaction:', error)
      setError(error.message)
      throw error
    }
  }, [])

  const addPaymentTranche = useCallback(async (draftId, amount, paymentMethod, idempotencyKey, agentCode) => {
    try {
      setError(null)
      if (!parLaFile) {
        await addTransactionPayment({ draftId, amount, paymentMethod, idempotencyKey, agentCode })
        return { statut: ENVOYEE }
      }
      // L'opération prend la clé du geste pour identifiant : le même règlement
      // confirmé deux fois n'entre qu'une fois dans la file.
      return await soumettre(REGLEMENT, { draftId, amount, paymentMethod, idempotencyKey, agentCode, type: typeDeLigne(draftId) }, { id: `${REGLEMENT}-${idempotencyKey}` })
    } catch (error) {
      console.error('Erreur de règlement (paiement):', error)
      setError(error?.message || 'Erreur lors du paiement')
      throw error
    }
  }, [parLaFile, soumettre])

  const addRefundTranche = useCallback(async (draftId, amount, paymentMethod, idempotencyKey, agentCode) => {
    try {
      setError(null)
      if (!parLaFile) {
        await addTransactionRefund({ draftId, amount, paymentMethod, idempotencyKey, agentCode })
        return { statut: ENVOYEE }
      }
      return await soumettre(REMBOURSEMENT, { draftId, amount, paymentMethod, idempotencyKey, agentCode, type: typeDeLigne(draftId) }, { id: `${REMBOURSEMENT}-${idempotencyKey}` })
    } catch (error) {
      console.error('Erreur de règlement (remboursement):', error)
      setError(error?.message || 'Erreur lors du remboursement')
      throw error
    }
  }, [parLaFile, soumettre])

  /*
   * CE QU'UNE ANNULATION OU UNE CORRECTION ACCEPTÉE DOIT AUX LIGNES AFFICHÉES
   * La période relue n'est branchée sur aucun onSnapshot : personne d'autre ne la
   * corrigera. Les autres sources ne le diront qu'au prochain snapshot. Appelé à la
   * réponse de l'appel direct, ou quand l'opération quitte la file (lot H) : tant
   * qu'elle attend, `appliquerFile` montre déjà son effet, et un refus n'a rien à
   * défaire.
   */
  const marquerAnnulee = useCallback((id) => {
    const marquerSupprimee = (items) => items.map((item) => (
      item.id === id
        ? { ...item, statut: FIRESTORE_CONFIG.STATUS.DELETED, deletedAt: new Date() }
        : item
    ))
    periodeHistoryRef.current = marquerSupprimee(periodeHistoryRef.current)
    // La ligne doit quitter l'onglet clients tout de suite, sinon le gérant reclique.
    todayHistoryRef.current = marquerSupprimee(todayHistoryRef.current)
    valideesRecemmentRef.current = marquerSupprimee(valideesRecemmentRef.current)
    publishHistory()
  }, [publishHistory])

  const remplacerCorrigee = useCallback((historyId, operation = null) => {
    const origine = periodeHistoryRef.current.find((item) => item.id === historyId)
    const retiree = (items) => items.filter((item) => item.id !== historyId)
    periodeHistoryRef.current = retiree(periodeHistoryRef.current)
    todayHistoryRef.current = retiree(todayHistoryRef.current)
    valideesRecemmentRef.current = retiree(valideesRecemmentRef.current)
    // La ligne corrigée garde son jour : sur une période relue, aucune écoute ne la
    // rapportera. On y pose ce que l'écran montrait pendant l'attente, sans la marque.
    if (origine && operation) {
      const corrigee = appliquerFile([], [origine], [operation]).historique.find((item) => item.id === operation.id)
      if (corrigee) {
        const { envoi: _marque, ...ligne } = corrigee
        periodeHistoryRef.current = [...periodeHistoryRef.current, ligne]
      }
    }
    publishHistory()
  }, [publishHistory])

  const apresEnvoi = envois?.apresEnvoi
  useEffect(() => {
    if (!apresEnvoi) return undefined
    return apresEnvoi((operation) => {
      if (operation.type === CORRECTION) remplacerCorrigee(operation.charge.historyId, operation)
      else if (operation.type === ANNULATION && operation.charge.cible !== CIBLE_NON_TERMINEE) marquerAnnulee(operation.charge.cibleId)
      else if (operation.type === REMB_SIEGE && operation.charge.commande?.action === 'trashSiegeRepayment' && operation.charge.commande.historyId) {
        marquerAnnulee(operation.charge.commande.historyId)
      }
      else if (operation.type === TRANSFERT_ARGENT && operation.charge.commande?.action === 'trashMoneyTransfer' && operation.charge.commande.historyId) {
        marquerAnnulee(operation.charge.commande.historyId)
      }
      else if (operation.type === BANQUE && operation.charge.commande?.action === 'trashBankOperation' && operation.charge.commande.historyId) {
        marquerAnnulee(operation.charge.commande.historyId)
      }
    })
  }, [apresEnvoi, remplacerCorrigee, marquerAnnulee])

  /**
   * Met une transaction à la corbeille, qu'elle soit non terminée ou validée.
   *
   * UNE SEULE FONCTION POUR LES DEUX TABLEAUX
   * L'appelant n'a pas à savoir où vit la ligne : les deux boutons
   * « Supprimer » — celui des non terminées et celui de l'historique —
   * appellent ceci, et le routage se fait sur ce que le contexte sait déjà.
   * Dans les deux cas le serveur rend le montant aux soldes et la ligne
   * réapparaît dans la corbeille.
   *
   * L'identifiant de l'opération vient de la ligne : le même geste confirmé deux
   * fois n'entre qu'une fois dans la file.
   *
   * @returns {Promise<{ statut: string }>} « envoyee » ou « en_attente »
   */
  const trashTransaction = useCallback(async (id) => {
    try {
      setError(null)
      const { nonTerminees, historique } = lignesAfficheesRef.current
      const brouillon = nonTerminees.find((t) => t.id === id)

      // Un remboursement au siège se défait par SA commande, qui rend ses deux
      // jambes : `trashDraft` et `trashHistory` le refuseraient (TC-381).
      const visee = brouillon ?? historique.find((item) => item?.id === id)
      if (estRembSiege(visee)) {
        const commande = { action: 'trashSiegeRepayment', ...(brouillon ? { draftId: id } : { historyId: id }) }
        const issue = await envoyerRembSiege(commande, { avant: resumeRembSiege(visee), id: `${REMB_SIEGE}-annulation-${id}` })
        if (!brouillon && !parLaFile) marquerAnnulee(id)
        return issue
      }
      // Un transfert d'argent de même, par `trashMoneyTransfer` (TC-406).
      if (estTransfertArgent(visee)) {
        const commande = { action: 'trashMoneyTransfer', ...(brouillon ? { draftId: id } : { historyId: id }) }
        const issue = await envoyerTransfertArgent(commande, { avant: resumeTransfert(visee), id: `${TRANSFERT_ARGENT}-annulation-${id}` })
        if (!brouillon && !parLaFile) marquerAnnulee(id)
        return issue
      }
      // Une opération en banque de même, par `trashBankOperation` (TC-543).
      if (estBanque(visee)) {
        const commande = { action: 'trashBankOperation', ...(brouillon ? { draftId: id } : { historyId: id }) }
        const issue = await envoyerBanque(commande, { avant: resumeBanque(visee), id: `${BANQUE}-annulation-${id}` })
        if (!brouillon && !parLaFile) marquerAnnulee(id)
        return issue
      }
      const annuler = (cible, ligne) => soumettre(
        ANNULATION,
        { cible, cibleId: id, avant: resumeLigne(ligne) },
        { id: `${ANNULATION}-${id}` },
      )

      if (brouillon) {
        if (parLaFile) return await annuler(CIBLE_NON_TERMINEE, brouillon)
        await firestoreService.trashDraft(id)
        return { statut: ENVOYEE }
      }

      // Un retour de ravitaillement ne se défait pas comme une transaction
      // client : il faut AUSSI faire remonter le reste dû de sa livraison.
      // Le routage vit ici parce que le tableau n'a pas à connaître les deux
      // commandes — il sait seulement qu'on supprime une ligne.
      const ligne = historique.find((item) => item?.id === id)
      const estRetour = ligne?.type === TYPE_RETOUR

      if (parLaFile) return await annuler(estRetour ? CIBLE_RETOUR : CIBLE_VALIDEE, ligne)
      const trashed = estRetour
        ? await firestoreService.trashReplenishmentReturn(id)
        : await firestoreService.trashHistory(id)
      if (!trashed) return { statut: null }
      marquerAnnulee(id)
      return { statut: ENVOYEE }
    } catch (error) {
      console.error('Erreur lors de la suppression de la transaction:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre, marquerAnnulee, envoyerRembSiege, envoyerTransfertArgent, envoyerBanque])

  /**
   * Ouvre le formulaire sur une transaction validée, pour correction.
   *
   * Rien ne part au serveur, et les soldes ne bougent pas : sans réseau, une
   * réouverture ne pourrait pas précéder le formulaire (lot G4b). La ligne reste
   * validée tant que la caissière n'a pas confirmé, et fermer le formulaire ne
   * change rien.
   */
  const reopenTransaction = useCallback(async (transaction) => {
    setError(null)
    // Liste blanche : recopier la ligne d'historique en entier traînerait ses neuf
    // champs de règlement dans l'objet en cours d'édition, qui paraîtrait alors
    // déjà réglé à qui l'inspecte.
    setEditingTransaction({
      client: transaction.client,
      clientId: transaction.clientId,
      code: transaction.code,
      type: transaction.type,
      reseau: transaction.reseau,
      montant: transaction.montant,
      id: transaction.id,
      statut: FIRESTORE_CONFIG.STATUS.PENDING,
      reopenedFromHistoryId: transaction.id,
      stockDejaPris: stockDejaPris(transaction),
    })
    return transaction.id
  }, [])

  /**
   * Enregistre la correction d'une ligne validée, qui RESTE dans l'historique.
   *
   * Une transaction venue de l'historique doit y retourner. La laisser dans les
   * non terminées obligerait la caissière à re-cliquer « Encaisser » et à
   * re-choisir un mode de règlement qu'elle n'a jamais voulu changer : elle n'a
   * corrigé qu'un montant.
   *
   * UN SEUL ENVOI : `correctHistory` fait tout ou rien (lot G4a). Un refus laisse la
   * ligne telle qu'elle était, et le serveur décide seul du mode à rejouer.
   *
   * @returns {Promise<{ statut: string }>} « envoyee » ou « en_attente »
   */
  const saveReopenedCorrection = useCallback(async (transaction, updates) => {
    try {
      setError(null)
      const historyId = transaction.reopenedFromHistoryId
      const corrections = sansMarqueLocale(updates)
      if (parLaFile) {
        const ligne = lignesAfficheesRef.current.historique.find((t) => t.id === historyId)
        return await soumettre(CORRECTION, { historyId, updates: corrections, avant: resumeLigne(ligne) })
      }
      await firestoreService.correctHistory(historyId, corrections)
      remplacerCorrigee(historyId)
      return { statut: ENVOYEE }
    } catch (error) {
      console.error('Erreur lors de la correction de la transaction:', error)
      setError(error.message)
      throw error
    }
  }, [parLaFile, soumettre, remplacerCorrigee])

  const startEditTransaction = useCallback((transaction) => {
    setEditingTransaction(transaction)
  }, [])

  const clearEditTransaction = useCallback(() => {
    setEditingTransaction(null)
  }, [])

  const getActionButtons = useCallback((transaction) => {
    const actions = getAvailableActions(transaction.type)
    // Une saisie refusée n'existe pas au serveur : rien ne s'y applique. En attente,
    // tout s'y applique : le geste partira après elle (lot G4b).
    if (transaction.envoi?.etat === REFUSEE) {
      return { ...Object.fromEntries(Object.keys(actions).map((geste) => [geste, false])), annuler: false }
    }
    // Dès qu'un règlement est engagé, `type`/`montant`/`clientId` sont figés côté
    // règles Firestore, et le serveur refuse d'annuler : on masque les deux gestes
    // pour rester cohérent avec lui (les tranches restent accessibles via
    // Encaisser/Payer/Rembourser). Sans réseau, le refus n'arriverait qu'au retour.
    if (isDraftSettling(transaction)) {
      return { ...actions, modifier: false, annuler: false }
    }
    // Un remboursement au siège dont une tranche est partie ne se modifie plus
    // (le serveur le refuse). « Annuler » reste : il défait aussi les tranches.
    if (estRembSiege(transaction) && (Number(transaction.envoyeAuSiege) || 0) > 0) {
      return { ...actions, modifier: false }
    }
    // De même pour un transfert d'argent dont une tranche est faite.
    if (estTransfertArgent(transaction) && (Number(transaction.montantTraite) || 0) > 0) {
      return { ...actions, modifier: false }
    }
    // Et pour une opération en banque déjà encaissée en partie.
    if (estBanque(transaction) && (Number(transaction.montantTraite) || 0) > 0) {
      return { ...actions, modifier: false }
    }
    return actions
  }, [])

  const getTransactionStylesFunc = useCallback((type) => {
    return getTransactionStyles(type)
  }, [])

  const value = {
    pendingTransactions: affichees.nonTerminees,
    completedTransactions: affichees.historique,
    periode,
    periodeEnChargement,
    erreurPeriode,
    periodeHorsLigne,
    historiqueArrete,
    chargerPeriode,
    revenirAuJour,
    editingTransaction,
    loading,
    error,
    addTransaction,
    updateTransaction,
    ajouterRembSiege,
    envoyerAuSiege,
    modifierRembSiege,
    ajouterTransfertArgent,
    traiterTransfertArgent,
    modifierTransfertArgent,
    ajouterBanque,
    encaisserBanque,
    modifierBanque,
    validateTransaction,
    addPaymentTranche,
    addRefundTranche,
    trashTransaction,
    reopenTransaction,
    saveReopenedCorrection,
    startEditTransaction,
    clearEditTransaction,
    getActionButtons,
    getTransactionStyles: getTransactionStylesFunc
  }

  return (
    <TransactionsContext.Provider value={value}>
      {children}
    </TransactionsContext.Provider>
  )
}

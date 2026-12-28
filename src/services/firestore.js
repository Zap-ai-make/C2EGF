import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  where,
  getDocs,
  limit,
  startAfter,
  writeBatch,
  serverTimestamp,
  Timestamp
} from 'firebase/firestore'
import { db, persistanceHorsLigne } from '../config/firebase'
import { withErrorHandling } from '../utils/errorHandler'
import cacheManager, { cacheUtils } from '../utils/cacheManager'
import { FIRESTORE_CONFIG } from '../constants/firestoreConstants'
import { CLIENT_ID, getFirestoreCollectionPath } from '../config/clientIsolation'
import { parseFcfaAmount } from '../utils/fcfaAmount.js'
import { champsAgent, messageDoublonAgent } from '../utils/agentFields.js'
import { lirePersonneAPrevenir } from '../utils/personneAPrevenir.js'
import { runStoreTransactionCommand } from './storeTransactionCommandService.js'
import {
  validateFcfaAmount as _validateFcfaAmountFn,
  normalizeNetworkBalances as _normalizeNetworkBalancesFn,
  adjustBalanceValue as _adjustBalanceValueFn,
  applyLiquidityDelta as _applyLiquidityDeltaFn,
  normalizeTransactionLabel as _normalizeTransactionLabelFn,
  isDepositType as _isDepositTypeFn,
  isWithdrawalType as _isWithdrawalTypeFn,
  isCreditType as _isCreditTypeFn,
  isPendingStatus as _isPendingStatusFn,
  isValidatedStatus as _isValidatedStatusFn,
  mapPaymentMethodToNetwork as _mapPaymentMethodToNetworkFn,
  getSettlementActionFromStatus as _getSettlementActionFromStatusFn,
  validateSettlementAction as _validateSettlementActionFn,
  applyInitialTransactionImpact as _applyInitialTransactionImpactFn,
  reverseInitialTransactionImpact as _reverseInitialTransactionImpactFn,
  reversePendingOnlyImpact as _reversePendingOnlyImpactFn,
  reverseDirectValidatedImpact as _reverseDirectValidatedImpactFn,
  reverseHistoryTransactionImpact as _reverseHistoryTransactionImpactFn,
  applySettlementImpact as _applySettlementImpactFn
} from '../utils/financialImpact.js'
import { DraftService } from './draftService.js'
import { HistoryService } from './historyService.js'
import { BalanceService } from './balanceService.js'
import { normalizeSubscriptionObserver, notifySubscriptionError } from './subscriptionObserver.js'
import { resilientOnSnapshot, isPermanentSnapshotError } from './resilientOnSnapshot.js'
import { COLLECTION_ANNUAIRE, ecouterAnnuaireGarde, ecouterAvecRepli } from './annuaireClients.js'
import { ouvrirCopieAnnuaire } from './copieAnnuaire.js'

// Service Firestore modulaire avec cache, gestion d'erreurs et optimisations

/**
 * Les champs agent, prêts à être écrits.
 *
 * ⚠ `orange` EST RÉÉCRIT, ET CE N'EST PAS UN DOUBLON DE CONFORT.
 *
 * Ce champ porte DEUX rôles depuis toujours : l'étiquette du formulaire disait
 * « Numéro agent / Code agent », mais la clé `orange` est aussi le COMPTE
 * RÉSEAU Orange du client — c'est elle que le formulaire de transaction lit
 * pour écrire le code sur chaque opération (TransactionForm.jsx), et c'est elle
 * que `getClientAvailableNetworks` interroge pour savoir si le client peut
 * opérer sur ce réseau.
 *
 * Séparer l'identité (code agent / numéro agent) ne supprime donc pas le besoin
 * du compte réseau. On le dérive : le code agent d'abord, le numéro agent à
 * défaut — ce qui reproduit exactement ce qui était écrit avant la séparation,
 * puisque c'était l'un ou l'autre dans la même case.
 *
 * Le jour où le compte réseau méritera sa propre saisie, c'est ici qu'il faudra
 * cesser de le déduire.
 */
export function normaliserChampsAgent(donnees) {
  if (!donnees || (!('codeAgent' in donnees) && !('numeroAgent' in donnees) && !('orange' in donnees))) {
    return {}
  }

  const { codeAgent, numeroAgent } = champsAgent(donnees)
  return { codeAgent, numeroAgent, orange: codeAgent || numeroAgent }
}

export class FirestoreService {
  constructor() {
    this.activeStore = null
    this.connectionPool = new Map() // Pool de connexions pour optimiser les listeners
    this.metrics = {
      operations: 0,
      cacheHits: 0,
      cacheMisses: 0,
      errors: 0
    }

    // Configurer la fonction de fetch pour le cache
    cacheManager.setFetchFunction(this.fetchFromFirestore.bind(this))

    // Service délégué pour l'orchestration des drafts.
    // On passe this comme contexte vivant (pas de bind anticipé) afin que
    // les spies posés sur l'instance après construction soient honorés.
    this._draftService = new DraftService({ ctx: this })

    // Service délégué pour l'orchestration de l'historique.
    // Même pattern : contexte vivant pour honorer les spies.
    this._historyService = new HistoryService({ ctx: this })

    // Service délégué pour l'orchestration des soldes réseau.
    // Même pattern : contexte vivant pour honorer les spies.
    this._balanceService = new BalanceService({ ctx: this })
  }

  _validateFcfaAmount(raw, context = '') {
    return _validateFcfaAmountFn(raw, context)
  }

  setActiveStore(store = {}) {
    if (!store) {
      if (this.activeStore) {
        this.unsubscribeAll()
      }
      this.activeStore = null
      return
    }

    const nextStoreId = store.id || store.storeId || CLIENT_ID
    const nextStoreName = store.name || store.storeName || 'Boutique principale'

    if (this.activeStore?.id !== nextStoreId) {
      this.unsubscribeAll()
    }

    this.activeStore = {
      id: nextStoreId,
      name: nextStoreName
    }
  }

  getActiveStore() {
    return this.activeStore
  }

  requireActiveStore() {
    if (!this.activeStore?.id) {
      throw new Error('Boutique active introuvable. Veuillez vous reconnecter.')
    }

    return this.activeStore
  }

  resolveCollectionPath(collectionName) {
    if (
      collectionName === FIRESTORE_CONFIG.COLLECTIONS.USERS ||
      collectionName === FIRESTORE_CONFIG.COLLECTIONS.STORES ||
      collectionName === FIRESTORE_CONFIG.COLLECTIONS.CLIENTS
    ) {
      return collectionName
    }

    if (!this.activeStore?.id) {
      return getFirestoreCollectionPath(collectionName)
    }

    return `clients/${this.activeStore.id}/${collectionName}`
  }

  collectionRef(collectionName) {
    return collection(db, this.resolveCollectionPath(collectionName))
  }

  docRef(collectionName, docId) {
    return doc(db, this.resolveCollectionPath(collectionName), docId)
  }

  // ====================
  // MÉTHODES UTILITAIRES
  // ====================

  // Fetch pour le cache manager
  async fetchFromFirestore(collectionName, queryOptions = {}) {

    const q = this.buildQuery(collectionName, queryOptions)
    const snapshot = await getDocs(q)
    const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))

    return data
  }

  // Construire une query optimisée
  buildQuery(collectionName, options = {}) {
    let q = this.collectionRef(collectionName)

    if (options.where) {
      options.where.forEach(whereClause => {
        q = query(q, where(whereClause.field, whereClause.operator, whereClause.value))
      })
    }

    if (options.orderByField) {
      q = query(q, orderBy(options.orderByField, options.orderDirection || 'desc'))
    }

    if (options.limitCount) {
      q = query(q, limit(options.limitCount))
    }

    if (options.startAfterDoc) {
      q = query(q, startAfter(options.startAfterDoc))
    }

    return q
  }

  // Validation des données
  validateData(collectionName, data) {
    const rules = FIRESTORE_CONFIG.VALIDATION

    switch (collectionName) {
      case FIRESTORE_CONFIG.COLLECTIONS.CLIENTS:
        return this.validateClientData(data, rules.CLIENT)
      case FIRESTORE_CONFIG.COLLECTIONS.DRAFTS:
      case FIRESTORE_CONFIG.COLLECTIONS.HISTORY:
        return this.validateTransactionData(data, rules.TRANSACTION)
      default:
        return { isValid: true }
    }
  }

  validateClientData(data, rules) {
    const errors = []

    // --- nom ---
    if (!data.nom || typeof data.nom !== 'string') {
      errors.push(`Le nom est requis`)
    } else if (data.nom.length < rules.NAME_MIN_LENGTH) {
      errors.push(`Le nom doit comporter au moins ${rules.NAME_MIN_LENGTH} caractères`)
    } else if (data.nom.length > rules.NAME_MAX_LENGTH) {
      errors.push(`Le nom ne peut pas dépasser ${rules.NAME_MAX_LENGTH} caractères`)
    }

    // --- prenom ---
    if (!data.prenom || typeof data.prenom !== 'string') {
      errors.push(`Le prénom est requis`)
    } else if (data.prenom.length < rules.NAME_MIN_LENGTH) {
      errors.push(`Le prénom doit comporter au moins ${rules.NAME_MIN_LENGTH} caractères`)
    } else if (data.prenom.length > rules.NAME_MAX_LENGTH) {
      errors.push(`Le prénom ne peut pas dépasser ${rules.NAME_MAX_LENGTH} caractères`)
    }

    // --- numeroPersonnel (optionnel) ---
    // Aligné sur validClient() firestore.rules ligne 30-32 :
    //   (!data.keys().hasAny(['numeroPersonnel']) ||
    //    data.numeroPersonnel == '' ||
    //    data.numeroPersonnel.matches('^[0-9+\\-\\s()/]{8,120}$'))
    const personalNumber = data.numeroPersonnel
    if (personalNumber !== undefined && personalNumber !== '') {
      if (typeof personalNumber !== 'string' || !rules.PHONE_REGEX.test(personalNumber)) {
        errors.push('Le numéro personnel doit être une chaîne de 8 à 120 caractères (chiffres, +, -, espaces, /, ())')
      }
    }

    // --- autresNumerosPersonnels (optionnel, deux au plus) ---
    // Aligné sur validAutresNumeros() de firestore.rules (spec 2026-12-04). Sans
    // ce contrôle, une fiche partait en file et les règles la refusaient plus
    // tard, sous un « Missing or insufficient permissions » illisible.
    const autres = data.autresNumerosPersonnels
    if (autres !== undefined) {
      if (!Array.isArray(autres) || autres.length > 2
        || autres.some((numero) => typeof numero !== 'string' || !rules.PHONE_REGEX.test(numero))) {
        errors.push('Les autres numéros personnels : deux au plus, de 8 à 120 caractères (chiffres, +, -, espaces, /, ())')
      }
    }

    // --- personneAPrevenir (optionnelle, ou null) ---
    // Aligné sur validPersonneAPrevenir() de firestore.rules (contrat Oxygen v11).
    const { personneAPrevenir } = data
    if (personneAPrevenir !== undefined && personneAPrevenir !== null) {
      const { personne } = lirePersonneAPrevenir(personneAPrevenir)
      if (!personne || personne.nom !== personneAPrevenir.nom || personne.numero !== personneAPrevenir.numero) {
        errors.push('La personne à prévenir : un nom et un numéro de 8 chiffres')
      }
    }

    // --- registeredStoreId ---
    if (
      !data.registeredStoreId ||
      typeof data.registeredStoreId !== 'string' ||
      data.registeredStoreId.trim() === ''
    ) {
      errors.push('Identifiant de boutique manquant ou invalide')
    }

    // --- registeredStoreName ---
    if (
      !data.registeredStoreName ||
      typeof data.registeredStoreName !== 'string' ||
      data.registeredStoreName.trim() === ''
    ) {
      errors.push('Nom de boutique manquant ou invalide')
    }

    return { isValid: errors.length === 0, errors }
  }

  validateTransactionData(data, rules) {
    const errors = []

    if ('montant' in data) {
      if (parseFcfaAmount(data.montant) === null) {
        errors.push('Le montant doit être un entier strictement positif')
      }
    }

    rules.REQUIRED_FIELDS.forEach(field => {
      if (!data[field]) {
        errors.push(`Le champ ${field} est requis`)
      }
    })

    return { isValid: errors.length === 0, errors }
  }

  // ====================
  // FONCTIONS CRUD AVEC CACHE ET GESTION D'ERREURS
  // ====================

  /**
   * Ajouter un document à une collection
   */
  async addDocument(collectionName, data) {
    return await withErrorHandling(async () => {
      // Valider les données
      const validation = this.validateData(collectionName, data)
      if (!validation.isValid) {
        throw new Error(`Données invalides: ${validation.errors.join(', ')}`)
      }

      // Normaliser le montant en number pour les collections transactionnelles.
      // validateTransactionData a déjà validé : parseFcfaAmount est ici sans risque.
      const isTransactional =
        collectionName === FIRESTORE_CONFIG.COLLECTIONS.DRAFTS ||
        collectionName === FIRESTORE_CONFIG.COLLECTIONS.HISTORY

      let dataToWrite = data
      if (isTransactional && data.montant !== undefined) {
        const parsedAmount = parseFcfaAmount(data.montant)
        if (parsedAmount !== null) {
          dataToWrite = { ...data, montant: parsedAmount }
        }
      }

      const enrichedData = {
        ...dataToWrite,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }

      const docRef = await addDoc(this.collectionRef(collectionName), enrichedData)
      const result = { id: docRef.id, ...enrichedData }

      // Invalider le cache
      cacheUtils.invalidateRelated('create', collectionName)

      // Incrémenter les métriques
      this.metrics.operations++

      return result
    }, `addDocument(${collectionName})`)
  }

  /**
   * Mettre à jour un document
   */
  async updateDocument(collectionName, docId, updates) {
    return await withErrorHandling(async () => {
      // Vérifier d'abord que le document existe
      const docRef = this.docRef(collectionName, docId)
      const docSnap = await getDoc(docRef)

      if (!docSnap.exists()) {
        console.warn(`Document ${docId} n'existe pas dans ${collectionName}, création d'un nouveau document`)
        // Créer le document au lieu de le mettre à jour
        return await this.addDocument(collectionName, { ...updates, id: docId })
      }

      const enrichedUpdates = {
        ...updates,
        updatedAt: serverTimestamp()
      }

      await updateDoc(docRef, enrichedUpdates)

      // Invalider le cache
      cacheUtils.invalidateRelated('update', collectionName, docId)

      // Incrémenter les métriques
      this.metrics.operations++

      return true
    }, `updateDocument(${collectionName}, ${docId})`)
  }

  /**
   * Supprimer un document
   */
  async deleteDocument(collectionName, docId) {
    return await withErrorHandling(async () => {
      await deleteDoc(this.docRef(collectionName, docId))

      // Invalider le cache
      cacheUtils.invalidateRelated('delete', collectionName, docId)

      // Incrémenter les métriques
      this.metrics.operations++

      return true
    }, `deleteDocument(${collectionName}, ${docId})`)
  }

  /**
   * Lire un document avec cache
   */
  async getDocument(collectionName, docId, useCache = true) {
    return await withErrorHandling(async () => {
      const cacheKey = cacheManager.generateKey(collectionName, { docId })

      if (useCache) {
        const cached = cacheManager.get(cacheKey)
        if (cached) {
          this.metrics.cacheHits++
          return cached
        }
        this.metrics.cacheMisses++
      }

      const docRef = this.docRef(collectionName, docId)
      const docSnap = await getDocs(query(this.collectionRef(collectionName), where('__name__', '==', docRef)))

      if (docSnap.empty) {
        return null
      }

      const document = { id: docSnap.docs[0].id, ...docSnap.docs[0].data() }

      if (useCache) {
        cacheManager.set(cacheKey, document)
      }

      this.metrics.operations++
      return document
    }, `getDocument(${collectionName}, ${docId})`)
  }

  /**
   * Lire une collection avec cache et pagination
   */
  async getCollection(collectionName, options = {}, useCache = true) {
    return await withErrorHandling(async () => {
      const cacheKey = cacheManager.generateKey(collectionName, options)

      if (useCache) {
        const cached = cacheManager.get(cacheKey)
        if (cached) {
          this.metrics.cacheHits++
          return cached
        }
        this.metrics.cacheMisses++
      }

      const q = this.buildQuery(collectionName, options)
      const snapshot = await getDocs(q)
      const documents = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))

      if (useCache) {
        cacheManager.set(cacheKey, documents)
      }

      this.metrics.operations++
      return documents
    }, `getCollection(${collectionName})`)
  }

  /**
   * Une lecture unique, sans le cache de `getCollection`, qui dit d'où vient
   * sa réponse.
   *
   * ⚠ SANS RÉSEAU, `getDocs` NE LÈVE PAS : il répond avec ce que l'appareil a
   *   gardé, sans prévenir. `depuisServeur` le dit à l'appelant.
   *
   * @returns {Promise<{ documents: object[], depuisServeur: boolean }>}
   */
  async lireCollection(collectionName, options = {}) {
    return await withErrorHandling(async () => {
      const snapshot = await getDocs(this.buildQuery(collectionName, options))
      this.metrics.operations++
      return {
        documents: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })),
        depuisServeur: snapshot.metadata?.fromCache !== true,
      }
    }, `lireCollection(${collectionName})`)
  }

  /**
   * Opérations en batch pour de meilleures performances
   */
  async batchWrite(operations) {
    return await withErrorHandling(async () => {
      const batch = writeBatch(db)
      let operationCount = 0

      for (const operation of operations) {
        if (operationCount >= FIRESTORE_CONFIG.LIMITS.MAX_BATCH_SIZE) {
          throw new Error(`Batch size limit exceeded (${FIRESTORE_CONFIG.LIMITS.MAX_BATCH_SIZE})`)
        }

        const { type, collection: collectionName, id, data } = operation

        switch (type) {
          case 'create': {
            const newDocRef = doc(this.collectionRef(collectionName))
            batch.set(newDocRef, {
              ...data,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            })
            break
          }

          case 'update': {
            const updateDocRef = this.docRef(collectionName, id)
            batch.update(updateDocRef, {
              ...data,
              updatedAt: serverTimestamp()
            })
            break
          }

          case 'delete': {
            const deleteDocRef = this.docRef(collectionName, id)
            batch.delete(deleteDocRef)
            break
          }

          default:
            throw new Error(`Unknown operation type: ${type}`)
        }

        operationCount++
      }

      await batch.commit()

      // Invalider le cache pour toutes les collections affectées
      const affectedCollections = [...new Set(operations.map(op => op.collection))]
      affectedCollections.forEach(collectionName => {
        cacheManager.invalidateCollection(collectionName)
      })

      this.metrics.operations += operationCount

      return { success: true, operationsCount: operationCount }
    }, 'batchWrite')
  }

  // ====================
  // SYNCHRONISATION TEMPS RÉEL OPTIMISÉE
  // ====================

  /**
   * Écouter les changements d'une collection en temps réel avec optimisations
   *
   * ⚠ UNE ÉCOUTE NE MEURT PAS D'UNE ATTENTE NI D'UNE ERREUR PASSAGÈRE.
   *   Elle se fermait pour de bon au bout de 30 s sans réponse, et à la moindre
   *   erreur, sans que rien ne la rouvre. Depuis que l'historique s'en tient à la
   *   journée (lot G1), sa requête est neuve chaque matin et sa première réponse
   *   dépend du serveur : sur une connexion lente, l'historique du jour restait
   *   figé jusqu'au rechargement, et une saisie envoyée disparaissait de l'écran
   *   en quittant la file d'envoi (TC-372).
   *
   *   L'écoute passe donc par `resilientOnSnapshot`, qui se rouvre seule. Seuls
   *   un refus des règles et un index manquant l'arrêtent : ils exigent un
   *   déploiement, et l'écoute quitte alors le pool, pour qu'un abonné suivant en
   *   rouvre une neuve au lieu de rejoindre une écoute morte.
   */
  subscribeToCollection(collectionName, callback, queryOptions = {}) {
    let observer
    try {
      observer = normalizeSubscriptionObserver(callback)
      const subscriptionKey = `${this.resolveCollectionPath(collectionName)}_${JSON.stringify(queryOptions)}`

      // Vérifier si on a déjà un listener pour cette requête exacte
      if (this.connectionPool.has(subscriptionKey)) {
        const existingListener = this.connectionPool.get(subscriptionKey)
        existingListener.callbacks.add(observer)
        return () => this.unsubscribeCallback(subscriptionKey, observer)
      }

      // Construire la query optimisée
      const q = this.buildQuery(collectionName, {
        ...queryOptions
        // Pas de limite par défaut - uniquement si explicitement demandée
      })

      // Au pool AVANT l'ouverture : une erreur levée dès l'ouverture doit
      // trouver ses abonnés pour les prévenir.
      const listenerInfo = {
        unsubscribe: () => {},
        callbacks: new Set([observer]),
        createdAt: Date.now(),
        collection: collectionName
      }
      this.connectionPool.set(subscriptionKey, listenerInfo)

      listenerInfo.unsubscribe = resilientOnSnapshot(q, {
        // Les réponses du cache aussi, et celle du serveur même quand elle
        // égale le cache : l'abonné qui le demande veut savoir d'où vient
        // chaque réponse (le troisième argument de `onNext`).
        ...(queryOptions.includeMetadataChanges ? { snapshotOptions: { includeMetadataChanges: true } } : {}),
        onNext: (snapshot) => {
          try {
            // Obtenir tous les documents du snapshot
            const changes = snapshot.docChanges()
            // Traiter même s'il n'y a pas de changements (important pour chargement initial)

            const documents = snapshot.docs.map(doc => ({
              id: doc.id,
              ...doc.data()
            }))

            // Mettre à jour le cache automatiquement
            const cacheKey = cacheManager.generateKey(collectionName, queryOptions)
            cacheManager.set(cacheKey, documents, FIRESTORE_CONFIG.CACHE.TTL * 2) // TTL plus long pour real-time

            // Notifier tous les callbacks enregistrés
            const origine = { depuisServeur: snapshot.metadata?.fromCache !== true }
            listenerInfo.callbacks.forEach(item => {
              try {
                item.onNext(documents, changes, origine) // Passer aussi les changements pour optimisation
              } catch (error) {
                console.error('Firestore subscription callback error:', error)
              }
            })

          } catch (error) {
            console.error('Firestore snapshot processing error:', error)
            listenerInfo.callbacks.forEach(item => notifySubscriptionError(item, error, 'Firestore snapshot processing error'))
          }
        },
        onError: (error) => {
          this.metrics.errors++
          console.error('Firestore listener error:', error)

          // Les abonnés sont prévenus à chaque erreur ; c'est à eux de dire si
          // elle mérite un mot à l'écran (`isPermanentSnapshotError`).
          listenerInfo.callbacks.forEach(item => notifySubscriptionError(item, error, 'Firestore listener error'))
          if (isPermanentSnapshotError(error) && this.connectionPool.get(subscriptionKey) === listenerInfo) {
            listenerInfo.unsubscribe()
            this.connectionPool.delete(subscriptionKey)
          }
        }
      })

      // Retourner une fonction pour se désabonner
      return () => this.unsubscribeCallback(subscriptionKey, observer)
    } catch (error) {
      this.metrics.errors++
      console.error(`Error in subscribeToCollection(${collectionName}):`, error)

      if (observer) notifySubscriptionError(observer, error, `Error in subscribeToCollection(${collectionName})`)

      return () => {}
    }
  }

  /**
   * Désabonner un callback spécifique
   */
  unsubscribeCallback(subscriptionKey, callback) {
    const listenerInfo = this.connectionPool.get(subscriptionKey)
    if (!listenerInfo) return

    listenerInfo.callbacks.delete(callback)

    // Si plus de callbacks, fermer le listener
    if (listenerInfo.callbacks.size === 0) {
      listenerInfo.unsubscribe()
      this.connectionPool.delete(subscriptionKey)
    }
  }

  /**
   * Optimiser les listeners inactifs
   */
  optimizeListeners() {
    const now = Date.now()
    const maxAge = 30 * 60 * 1000 // 30 minutes

    for (const [key, listenerInfo] of this.connectionPool.entries()) {
      if (now - listenerInfo.createdAt > maxAge && listenerInfo.callbacks.size === 0) {
        listenerInfo.unsubscribe()
        this.connectionPool.delete(key)
      }
    }
  }

  /**
   * Désabonner tous les listeners
   */
  unsubscribeAll() {
    // Listeners optimisés
    this.connectionPool.forEach((listenerInfo, _subscriptionKey) => {
      listenerInfo.unsubscribe()
    })
    this.connectionPool.clear()

    // Nettoyer le cache
    cacheManager.clear()
  }

  /**
   * Désabonner un listener spécifique
   */
  unsubscribeFromCollection(collectionName) {
    // Optimized listeners
    const keysToRemove = []
    this.connectionPool.forEach((listenerInfo, key) => {
      if (listenerInfo.collection === collectionName) {
        listenerInfo.unsubscribe()
        keysToRemove.push(key)
      }
    })

    keysToRemove.forEach(key => {
      this.connectionPool.delete(key)
    })

    // Invalider le cache pour cette collection
    cacheManager.invalidateCollection(collectionName)
  }

  // ====================
  // MÉTRIQUES ET MONITORING
  // ====================

  /**
   * Obtenir les métriques de performance
   */
  getMetrics() {
    return {
      ...this.metrics,
      cacheStats: cacheManager.getStats(),
      activeListeners: this.connectionPool.size,
      connectionPoolSize: this.connectionPool.size,
      cacheHitRatio: this.metrics.cacheHits > 0
        ? (this.metrics.cacheHits / (this.metrics.cacheHits + this.metrics.cacheMisses))
        : 0,
      legacyListenersSize: 0
    }
  }

  getNetworkBalanceDocRef() {
    return this._balanceService.getNetworkBalanceDocRef()
  }

  normalizeNetworkBalances(data = {}) {
    return _normalizeNetworkBalancesFn(data)
  }

  adjustBalanceValue(balances, network, field, delta) {
    return _adjustBalanceValueFn(balances, network, field, delta)
  }

  applyLiquidityDelta(balances, delta) {
    return _applyLiquidityDeltaFn(balances, delta)
  }

  normalizeTransactionLabel(value) {
    return _normalizeTransactionLabelFn(value)
  }

  isDepositType(type) {
    return _isDepositTypeFn(type)
  }

  isWithdrawalType(type) {
    return _isWithdrawalTypeFn(type)
  }

  isCreditType(type) {
    return _isCreditTypeFn(type)
  }

  isPendingStatus(status) {
    return _isPendingStatusFn(status)
  }

  isValidatedStatus(status) {
    return _isValidatedStatusFn(status)
  }

  applyInitialTransactionImpact(balances, transactionData) {
    return _applyInitialTransactionImpactFn(balances, transactionData)
  }

  reverseInitialTransactionImpact(balances, transactionData) {
    return _reverseInitialTransactionImpactFn(balances, transactionData)
  }

  _reversePendingOnlyImpact(balances, type, reseau, amount) {
    return _reversePendingOnlyImpactFn(balances, type, reseau, amount)
  }

  _reverseDirectValidatedImpact(balances, type, reseau, amount) {
    return _reverseDirectValidatedImpactFn(balances, type, reseau, amount)
  }

  reverseHistoryTransactionImpact(currentBalances, historyData) {
    return _reverseHistoryTransactionImpactFn(currentBalances, historyData)
  }

  applySettlementImpact(balances, transactionData, paymentMethod) {
    return _applySettlementImpactFn(balances, transactionData, paymentMethod)
  }

  getSettlementActionFromStatus(status) {
    return _getSettlementActionFromStatusFn(status)
  }

  validateSettlementAction(transactionType, action) {
    return _validateSettlementActionFn(transactionType, action)
  }

  async setNetworkBalances(balances) {
    const result = await runStoreTransactionCommand({ action: 'setBalances', balances })
    return result.balances
  }

  async ensureNetworkBalances(initialBalances) {
    void initialBalances
    const result = await runStoreTransactionCommand({ action: 'ensureBalances' })
    return result.balances
  }

  async setNetworkBalance(network, type, amount) {
    const result = await runStoreTransactionCommand({ action: 'setBalance', network, balanceType: type, balanceAmount: Number(amount) })
    return result.balances
  }

  subscribeToNetworkBalances(callback) {
    return this._balanceService.subscribeToNetworkBalances(callback)
  }

  /**
   * Reset des métriques
   */
  resetMetrics() {
    this.metrics = {
      operations: 0,
      cacheHits: 0,
      cacheMisses: 0,
      errors: 0
    }
  }

  /**
   * Health check du service
   */
  async healthCheck() {
    try {
      // Test basique de connexion
      const testQuery = query(collection(db, 'test'), limit(1))
      await getDocs(testQuery)

      const metrics = this.getMetrics()

      return {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        metrics,
        connectionPool: {
          size: this.connectionPool.size,
          connections: Array.from(this.connectionPool.keys())
        }
      }
    } catch (error) {
      return {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: error.message,
        metrics: this.getMetrics()
      }
    }
  }

  // ====================
  // FONCTIONS SPÉCIALISÉES POUR CHAQUE COLLECTION
  // ====================

  // CLIENTS
  async getClients() {
    this.requireActiveStore()
    return this.getCollection(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, {
      orderByField: 'createdAt',
      orderDirection: 'desc'
    })
  }

  /**
   * Refuse un client dont le code agent ou le numéro agent est déjà enregistré
   * — DANS TOUTE LA BASE, et non dans la seule boutique de l'opérateur.
   *
   * Chaque valeur est cherchée dans TROIS champs : les deux nouveaux, et
   * l'ancien `orange` où vivent toutes les fiches d'avant la séparation. Sans
   * ce troisième, on pourrait réenregistrer un agent que la boutique connaît
   * depuis des mois — et se retrouver avec deux fiches pour la même personne.
   *
   * ⚠ LE FILTRE PAR BOUTIQUE A ÉTÉ RETIRÉ, ET C'EST LA CORRECTION. Il était là
   *   parce que `globalClients` est une collection globale isolée par
   *   `registeredStoreId` — un raisonnement juste pour l'ÉCRITURE, qui ne vaut
   *   pas pour ce CONTRÔLE. Mesuré sur la base le 2026-10-12 : 174 des 175
   *   grappes de doublons restantes étaient à cheval sur plusieurs boutiques.
   *   Le contrôle ne voyait donc jamais la fiche qui existait déjà, et laissait
   *   créer un deuxième enregistrement du même commerce. Huit nouvelles grappes
   *   sont apparues dans les 24 h qui ont suivi la purge, par ce chemin.
   *
   * ⚠ LA LECTURE GLOBALE EST AUTORISÉE PAR LES RÈGLES. `firestore.rules` dit
   *   `match /globalClients/{clientId} { allow read: if hasProfile() ... }` :
   *   la lecture n'est pas restreinte à la boutique, seules création, mise à
   *   jour et suppression le sont. Ce contrôle ne demande donc aucun droit
   *   nouveau. Il ne demande pas d'index non plus : une seule égalité reste.
   *
   * L'ARBITRAGE : un agent légitimement client de deux boutiques C2EGF est
   * désormais refusé à la seconde. C'est le prix assumé, et il est documenté
   * dans `messageDoublonAgent` — qui nomme la boutique détentrice pour que le
   * refus dise qui appeler.
   */
  async _refuserDoublonAgent(normalise, storeId, idExclu = null) {
    const valeurs = [normalise.codeAgent, normalise.numeroAgent].filter(Boolean)
    if (valeurs.length === 0) return

    for (const valeur of valeurs) {
      // ⚠ LA QUATRIÈME REQUÊTE VOIT LES SIM NON PRINCIPALES. Une fiche à
      //   plusieurs SIM ne porte en haut que la principale ; `identifiantsAgent`
      //   les a toutes, en chiffres seuls (spec 2026-12-04).
      const chiffres = String(valeur).replace(/\D/g, '')
      const requetes = ['codeAgent', 'numeroAgent', 'orange'].map((champ) => ({ field: champ, operator: '==', value: valeur }))
      if (chiffres) requetes.push({ field: 'identifiantsAgent', operator: 'array-contains', value: chiffres })
      for (const requete of requetes) {
        const existants = await this.getCollection(
          FIRESTORE_CONFIG.COLLECTIONS.CLIENTS,
          {
            where: [requete],
            // Deux, pas un : la fiche qu'on modifie porte DÉJÀ sa propre valeur
            // et sort toujours en tête. Avec `limitCount: 1`, l'exclure ne
            // laisserait rien — et un vrai doublon derrière elle passerait.
            limitCount: idExclu ? 2 : 1,
          },
          false, // pas de cache : on veut l'état réel avant écriture
        )
        const autre = existants.find((fiche) => fiche.id !== idExclu)
        if (autre) {
          // Le code dit à la file d'envoi que c'est un refus, pas une panne : la
          // renvoyer ne changerait rien (lot G3b).
          throw Object.assign(new Error(messageDoublonAgent(autre, storeId)), { code: 'CLIENT_DOUBLON' })
        }
      }
    }
  }

  async addClient(clientData) {
    const activeStore = this.requireActiveStore()

    if (!activeStore?.id || !activeStore?.name) {
      throw new Error('Boutique active non disponible pour la création du client')
    }

    const normalise = normaliserChampsAgent(clientData)

    // Anti-doublon : un même code agent ou numéro agent ne peut être enregistré
    // qu'une seule fois DANS TOUTE LA BASE — un identifiant agent désigne un
    // commerce, pas une relation avec une boutique. Les valeurs vides sont
    // ignorées (le champ est facultatif). Voir `_refuserDoublonAgent` pour ce
    // que le filtre par boutique coûtait, et ce que son retrait arbitre.
    await this._refuserDoublonAgent(normalise, activeStore.id)

    // Les champs d'appartenance à la boutique sont toujours imposés par le service
    // (jamais hérités des données du formulaire) pour aligner avec la règle Firestore :
    //   allow create: if ... request.resource.data.registeredStoreId == profile().storeId
    return this.addDocument(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, {
      ...clientData,
      ...normalise,
      registeredStoreId: activeStore.id,
      registeredStoreName: activeStore.name,
      dateAjout: new Date().toLocaleDateString('fr-FR')
    })
  }

  /** Un identifiant de fiche client, tiré sur l'appareil, réseau ou pas (lot G3b). */
  nouvelIdClient() {
    return doc(this.collectionRef(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS)).id
  }

  /**
   * La fiche client venue de la file d'envoi (lot G3b) : `addClient`, sous un
   * identifiant tiré sur l'appareil au moment de la saisie.
   *
   * ⚠ RENVOYÉE, ELLE EST RECONNUE. Une réponse perdue fait renvoyer une fiche
   *   déjà écrite : on la relit d'abord au serveur. Cette lecture échoue hors
   *   ligne, et c'est voulu : la file réessaiera, sans qu'aucune écriture ne
   *   s'empile dans le cache de Firestore en attendant.
   *
   * ⚠ LE MÊME ANTI-DOUBLON QUE `addClient`, sur l'état du serveur. Le contrôle
   *   fait hors ligne sur la copie de l'annuaire ne voit pas une fiche créée
   *   entre-temps par une autre boutique : c'est ici qu'elle est refusée.
   */
  async enregistrerClientEnvoye(clientId, clientData) {
    const activeStore = this.requireActiveStore()
    if (!activeStore?.id || !activeStore?.name) {
      throw new Error('Boutique active non disponible pour la création du client')
    }

    const ref = this.docRef(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, clientId)
    const deja = await getDocFromServer(ref)
    if (deja.exists()) return { id: clientId, ...deja.data() }

    const normalise = normaliserChampsAgent(clientData)
    await this._refuserDoublonAgent(normalise, activeStore.id)

    const donnees = {
      ...clientData,
      ...normalise,
      registeredStoreId: activeStore.id,
      registeredStoreName: activeStore.name,
      dateAjout: clientData.dateAjout || new Date().toLocaleDateString('fr-FR'),
    }
    const validation = this.validateData(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, donnees)
    if (!validation.isValid) {
      throw Object.assign(new Error(`Données invalides: ${validation.errors.join(', ')}`), { code: 'CLIENT_INVALIDE' })
    }
    await setDoc(ref, { ...donnees, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    return { id: clientId, ...donnees }
  }

  /**
   * ⚠ LE MÊME ANTI-DOUBLON QU'À LA CRÉATION, ET IL MANQUAIT ICI.
   *
   *   `addClient` refusait un code agent déjà pris, `updateClient` ne regardait
   *   rien : il suffisait d'enregistrer une fiche avec un code vide, puis de la
   *   modifier, pour écrire un identifiant qu'une autre fiche portait déjà. Le
   *   trou était documenté et sans conséquence tant que la modification restait
   *   cantonnée à la boutique d'origine.
   *
   *   Depuis que TOUTE boutique peut corriger une fiche commune, il ne l'est
   *   plus : deux boutiques peuvent viser la même fiche en même temps, et rien
   *   n'empêchait l'une d'y recopier le code agent d'une autre. Le contrôle est
   *   donc posé des deux côtés, avec la fiche elle-même exclue — sinon une fiche
   *   serait son propre doublon et aucune modification ne passerait.
   */
  async updateClient(clientId, updates) {
    const activeStore = this.requireActiveStore()
    const normalise = normaliserChampsAgent(updates)

    await this._refuserDoublonAgent(normalise, activeStore?.id, clientId)

    return this.updateDocument(
      FIRESTORE_CONFIG.COLLECTIONS.CLIENTS,
      clientId,
      { ...updates, ...normalise },
    )
  }

  async deleteClient(clientId) {
    return this.deleteDocument(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, clientId)
  }

  /**
   * La base clients, pour l'espace boutique.
   *
   * ⚠ PAR L'ANNUAIRE QUAND IL EST COMPLET, PAR `globalClients` SINON
   *   (docs/rester-dans-le-quota-gratuit.md §A1). L'annuaire range les mêmes
   *   fiches en 64 documents : 64 lectures au lieu de ~15 700 à chaque
   *   chargement. Le contrat ne change pas — des fiches `{ id, ...champs }`,
   *   les erreurs vers `onError` — et le repli garde une liste entière tant que
   *   l'annuaire n'est pas rempli ou pas lisible. Voir `annuaireClients.js`.
   *   Depuis le lot G2, l'annuaire est gardé sur l'appareil : 1 lecture à
   *   l'ouverture si rien n'a changé.
   */
  subscribeToClients(callback) {
    this.requireActiveStore()
    return ecouterAvecRepli({
      ecouterAnnuaire: (cb) => this._ecouterAnnuaireClients(cb),
      ecouterRepli: (cb) => this._ecouterGlobalClients(cb, 'Clients'),
    }, normalizeSubscriptionObserver(callback))
  }

  /**
   * L'annuaire des clients, `{ complet, clients }` : gardé sur l'appareil et
   * relu par différence (lot G2, voir `ecouterAnnuaireGarde`).
   */
  _ecouterAnnuaireClients(callback) {
    const annuaire = collection(db, COLLECTION_ANNUAIRE)
    return ecouterAnnuaireGarde({
      copie: this._copieAnnuaire(),
      ecouterTout: (cb) => this._ecouterTranches(annuaire, cb),
      ecouterDepuis: (depuis, cb) => this._ecouterTranches(
        query(annuaire, where('majLe', '>', new Timestamp(depuis.seconds, depuis.nanoseconds))),
        cb,
      ),
    }, normalizeSubscriptionObserver(callback))
  }

  /**
   * Une écoute de l'annuaire, réponses du cache comprises.
   *
   * ⚠ `includeMetadataChanges`, SINON LA RÉPONSE DU SERVEUR PEUT NE JAMAIS
   *   VENIR. Quand elle égale ce que le cache a déjà montré, Firestore ne
   *   rappelle pas l'écoute. Or seule une réponse du serveur fait foi pour la
   *   copie : sans cette option, elle attendrait la prochaine modification.
   */
  _ecouterTranches(cible, callback) {
    const observer = normalizeSubscriptionObserver(callback)
    return onSnapshot(cible, { includeMetadataChanges: true },
      (snapshot) => {
        try {
          observer.onNext({ depuisServeur: snapshot.metadata?.fromCache !== true, docs: snapshot.docs })
        } catch (error) {
          notifySubscriptionError(observer, error, 'Annuaire snapshot processing error')
        }
      },
      (error) => {
        notifySubscriptionError(observer, error, 'Annuaire subscription error')
      }
    )
  }

  /**
   * La copie de l'annuaire sur l'appareil, une par service.
   *
   * ⚠ SEULEMENT LÀ OÙ FIRESTORE GARDE AUSSI SON CACHE. Les émulateurs
   *   repartent vides, ou d'un export ancien : une copie gardée d'une session
   *   précédente pourrait s'y croire plus récente que les données, et la liste
   *   resterait celle de la veille. Sans copie, le chemin est le même, avec un
   *   chargement complet à chaque ouverture.
   */
  _copieAnnuaire() {
    if (!persistanceHorsLigne) return null
    this._copieAnnuaireLocale ??= ouvrirCopieAnnuaire({ projet: db.app.options.projectId, Timestamp })
    return this._copieAnnuaireLocale
  }

  /**
   * `globalClients` en entier — ~15 700 lectures. Ce n'est plus que le REPLI de
   * l'annuaire : ne pas l'appeler directement depuis un écran.
   */
  _ecouterGlobalClients(callback, libelle) {
    const collectionRef = this.collectionRef(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS)
    const observer = normalizeSubscriptionObserver(callback)

    return onSnapshot(collectionRef,
      (snapshot) => {
        try {
          observer.onNext(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })))
        } catch (error) {
          notifySubscriptionError(observer, error, `${libelle} snapshot processing error`)
        }
      },
      (error) => {
        notifySubscriptionError(observer, error, `${libelle} subscription error`)
      }
    )
  }

  /**
   * La base clients entière, sans exiger de boutique active.
   *
   * ⚠ POURQUOI UNE SECONDE FONCTION PLUTÔT QU'UN ASSOUPLISSEMENT.
   *   `requireActiveStore()` ne filtre RIEN sur cette collection :
   *   `resolveCollectionPath` renvoie le nom nu pour `CLIENTS`, `STORES` et
   *   `USERS`, donc `subscribeToClients` vise déjà la racine `globalClients`
   *   sans préfixe de boutique — et les règles l'autorisent à tout
   *   `hasProfile()`. Chaque gérant diffuse donc déjà la base entière.
   *
   *   Ce n'est donc pas une frontière de sécurité qu'on contourne ici. Mais
   *   c'est la PRÉCONDITION JUSTE pour les écrans du gérant : sans boutique
   *   active, le reste de leur application ne fonctionne pas, et échouer tôt
   *   avec un message clair vaut mieux qu'un écran à moitié chargé. L'assouplir
   *   pour servir un écran nouveau rendrait cette panne silencieuse pour tous
   *   les autres.
   *
   * ⚠ AUCUN CONTRÔLE DE RÔLE ICI. Ce service ne connaît pas le rôle — il ne
   *   porte que `this.activeStore`. L'autorisation est tenue par le `RoleGuard`
   *   de la route et par `firestore.rules`, et aucun des deux n'est
   *   contournable depuis le navigateur.
   *
   * ⚠ MÊME SOURCE QUE `subscribeToClients` : l'annuaire, `globalClients` en
   *   repli. Les règles de l'annuaire ouvrent la lecture au gérant système
   *   comme celles de `globalClients`.
   */
  subscribeToAllClients(callback) {
    return ecouterAvecRepli({
      ecouterAnnuaire: (cb) => this._ecouterAnnuaireClients(cb),
      ecouterRepli: (cb) => this._ecouterGlobalClients(cb, 'All clients'),
    }, normalizeSubscriptionObserver(callback))
  }

  /**
   * UNE fiche client, en temps réel — `null` si elle n'existe pas.
   *
   * ⚠ POURQUOI PAS `subscribeToAllClients` PUIS UNE RECHERCHE. Écouter la base
   *   pour en lire une fiche coûtait ~15 700 lectures à chaque ouverture faite
   *   après 30 minutes ; écouter le document en coûte UNE, plus une par
   *   modification. Voir docs/rester-dans-le-quota-gratuit.md §A2.
   *
   * ⚠ POURQUOI UNE ÉCOUTE ET PAS UN `getDoc`. L'abonnement à la base suivait en
   *   direct une fiche corrigée ou supprimée par une boutique. Un `getDoc`
   *   l'aurait figée à l'ouverture.
   *
   * ⚠ L'IDENTIFIANT VIENT DE L'ADRESSE. `doc()` lève sur un identifiant vide ou
   *   qui contient « / ». Aucune fiche ne peut en porter un : c'est une fiche
   *   introuvable (`null`), comme le disait la recherche en mémoire, pas une
   *   exception qui ferait tomber l'écran.
   *
   * ⚠ ABSENTE DU CACHE N'EST PAS « INTROUVABLE ». Sans réseau, le SDK répond
   *   qu'elle n'existe pas dès qu'il ne l'a jamais lue. On attend le serveur ;
   *   `includeMetadataChanges`, sinon sa confirmation ne serait jamais dite
   *   (rien n'aurait changé à ses yeux).
   */
  subscribeToClient(clientId, callback) {
    const observer = normalizeSubscriptionObserver(callback)

    let ref
    try {
      ref = this.docRef(FIRESTORE_CONFIG.COLLECTIONS.CLIENTS, clientId)
    } catch {
      observer.onNext(null)
      return () => {}
    }

    return onSnapshot(ref, { includeMetadataChanges: true },
      (snapshot) => {
        try {
          if (!snapshot.exists() && snapshot.metadata?.fromCache) return
          observer.onNext(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null)
        } catch (error) {
          notifySubscriptionError(observer, error, 'Client snapshot processing error')
        }
      },
      (error) => {
        notifySubscriptionError(observer, error, 'Client subscription error')
      }
    )
  }

  // DRAFTS (Transactions non terminées) — délèguent à DraftService

  async getDrafts() {
    return this._draftService.getDrafts()
  }

  async addDraft(transactionData) {
    return runStoreTransactionCommand({ action: 'add', transaction: { ...transactionData, statut: 'Non Terminées' } })
  }

  async updateDraft(draftId, updates) {
    return runStoreTransactionCommand({ action: 'updateDraft', draftId, updates })
  }

  async deleteDraft(draftId) {
    const result = await runStoreTransactionCommand({ action: 'deleteDraft', draftId })
    return result.deleted
  }

  /**
   * Met une non terminée à la corbeille.
   *
   * Distinct de `deleteDraft`, qui efface le document pour de bon : ici il
   * déménage dans l'historique marqué « Supprimée », et le gérant peut relire
   * ce qu'il contenait. `deleteDraft` reste pour les appelants qui veulent
   * vraiment faire disparaître une ligne.
   */
  async trashDraft(draftId) {
    const result = await runStoreTransactionCommand({ action: 'trashDraft', draftId })
    return result.historyId
  }

  subscribeToDrafts(callback) {
    return this._draftService.subscribeToDrafts(callback)
  }

  // HISTORY (Transactions terminées) — délèguent à HistoryService

  async getHistory() {
    return this._historyService.getHistory()
  }

  async getHistoryBetween(fenetre) {
    return this._historyService.getHistoryBetween(fenetre)
  }

  async lirePeriode(fenetre) {
    return this._historyService.lirePeriode(fenetre)
  }

  async addToHistory(transactionData) {
    return runStoreTransactionCommand({ action: 'add', transaction: { ...transactionData, statut: 'Validée' } })
  }

  async addTransaction(transactionData) {
    return runStoreTransactionCommand({ action: 'add', transaction: transactionData })
  }

  async deleteFromHistory(historyId) {
    const result = await runStoreTransactionCommand({ action: 'cancelHistory', historyId })
    return result.cancelled
  }

  /** Met une ligne d'historique à la corbeille et rend son montant aux soldes. */
  async trashHistory(historyId) {
    const result = await runStoreTransactionCommand({ action: 'trashHistory', historyId })
    return result.trashed
  }

  /**
   * Défait un retour de ravitaillement.
   *
   * ⚠ Ce n'est PAS `trashHistory` avec un autre identifiant, et le serveur
   *   refuse d'ailleurs explicitement le type « Retour » là-bas. Défaire un
   *   retour a deux moitiés : recréditer la réserve ET faire remonter le reste
   *   dû de la livraison. L'inversion générique ne ferait que la première, et
   *   la livraison resterait soldée à tort — la boutique croirait ne plus rien
   *   devoir alors qu'elle doit encore.
   */
  async trashReplenishmentReturn(returnId) {
    const result = await runStoreTransactionCommand({ action: 'trashReplenishmentReturn', returnId })
    return result.trashed
  }

  /**
   * Corrige une ligne validée d'un seul geste : elle reste dans l'historique, sous
   * un nouvel identifiant. Le serveur décide seul de ce que la ligne portait : la
   * règle ne se devine pas depuis la copie locale.
   */
  async correctHistory(historyId, updates) {
    const result = await runStoreTransactionCommand({ action: 'correctHistory', historyId, updates })
    return result.historyId
  }

  subscribeToHistory(callback, filters = {}) {
    return this._historyService.subscribeToHistory(callback, filters)
  }

  // Les lignes validees depuis un instant donne, meme si elles ont ete saisies
  // bien avant : voir HistoryService.subscribeToValidatedSince.
  subscribeToValidatedSince(callback, since) {
    return this._historyService.subscribeToValidatedSince(callback, since)
  }

  // Les lignes supprimees depuis un instant donne, meme saisies bien avant : la
  // corbeille du jour. Voir HistoryService.subscribeToDeletedSince.
  subscribeToDeletedSince(callback, since) {
    return this._historyService.subscribeToDeletedSince(callback, since)
  }

  // Les ravitaillements encore dus, hors fenetre de pagination : voir
  // HistoryService.subscribeToOpenReplenishments.
  subscribeToOpenReplenishments(callback) {
    return this._historyService.subscribeToOpenReplenishments(callback)
  }

  // Helper pour mapper les méthodes de paiement aux réseaux
  mapPaymentMethodToNetwork(paymentMethod) {
    return _mapPaymentMethodToNetworkFn(paymentMethod)
  }

  // VALIDATION DE TRANSACTION (Drafts → History) — délègue à DraftService
  async validateTransaction(draftId, customStatus = 'Validée', selectedPaymentMethod = null, amountOverride = null, direct = false) {
    void customStatus
    // `direct` rejoue le geste du bouton « Valider » du formulaire : validée
    // sans règlement, mais avec la jambe de liquidité que cela implique. Sans
    // lui, un mode de règlement nul laisse les soldes intacts.
    const result = await runStoreTransactionCommand({ action: 'validateDraft', draftId, paymentMethod: selectedPaymentMethod, amount: amountOverride, direct })
    return result.validated
  }

  // MIGRATION DES DONNÉES LOCALSTORAGE
  async migrateLocalStorageData(localStorageData) {
    try {
      const { clients = [], pendingTransactions = [], completedTransactions = [] } = localStorageData

      // Migrer les clients d'abord
      const migratedClients = []
      for (const client of clients) {
        const addedClient = await this.addClient(client)
        migratedClients.push(addedClient)
      }

      // Helper pour corriger les transactions sans clientId
      const fixTransactionClientId = (transaction) => {
        // Si la transaction a déjà un clientId valide, on la garde
        if (transaction.clientId) {
          return transaction
        }

        // Sinon, essayer de trouver le client par nom/prénom
        if (transaction.client) {
          const matchingClient = migratedClients.find(c =>
            c.nom === transaction.client.nom &&
            c.prenom === transaction.client.prenom
          )

          if (matchingClient) {
            return {
              ...transaction,
              clientId: matchingClient.id,
              client: matchingClient
            }
          }
        }

        // Si on ne peut pas associer un clientId, on ignore cette transaction
        console.warn('Transaction ignorée - impossible de déterminer clientId:', transaction)
        return null
      }

      // Migrer les transactions en attente vers drafts
      for (const transaction of pendingTransactions) {
        const fixedTransaction = fixTransactionClientId(transaction)
        if (fixedTransaction) {
          const validatedAmount = parseFcfaAmount(fixedTransaction.montant)
          if (validatedAmount === null) {
            console.warn('Migration : transaction ignorée — montant FCFA invalide :', fixedTransaction)
            continue
          }
          await this.addDraft({ ...fixedTransaction, montant: validatedAmount })
        }
      }

      // Migrer les transactions terminées vers history
      for (const transaction of completedTransactions) {
        const fixedTransaction = fixTransactionClientId(transaction)
        if (fixedTransaction) {
          const validatedAmount = parseFcfaAmount(fixedTransaction.montant)
          if (validatedAmount === null) {
            console.warn('Migration : transaction ignorée — montant FCFA invalide :', fixedTransaction)
            continue
          }
          await this.addToHistory({ ...fixedTransaction, montant: validatedAmount })
        }
      }

      return true
    } catch (error) {
      console.error('Data migration failed:', error.message)
      throw error
    }
  }
}

// Instance singleton du service.
// ⚠ Aucun export déstructuré de ses méthodes : détachées, elles perdent leur
//   `this` et lèvent à chaque appel. Un tel bloc a vécu ici et a cassé les
//   lectures de l'assistant (tc-301). Toujours `firestoreService.methode()`.
export const firestoreService = new FirestoreService()

import { TRANSACTION_STYLES, FILTER_CONFIG } from './constants.js'
import { parseFcfaAmount } from './fcfaAmount.js'
import { BUSINESS_TIME_ZONE } from './businessDate.js'
import { detailDuReglement, statutDuReglement } from './detailReglement.js'
import { estTransfertArgent, libelleTransfert } from './transfertArgent.js'
import { estBanque, libelleBanque } from './banque.js'

/**
 * Extrait le nom complet du client
 * Gère les différents formats de client (string, object, null)
 */
export const getClientName = (client) => {
  if (typeof client === 'string') return client
  if (client && typeof client === 'object') {
    return `${client.prenom || ''} ${client.nom || ''}`.trim()
  }
  return 'Client inconnu'
}

/**
 * Le nom et la nature d'une ligne, tels que l'écran les montre. Un transfert
 * d'argent n'a pas de fiche client : son nom est celui tapé à la saisie, et son
 * type interne (« Transfert argent ») ne s'affiche jamais (spec 2026-11-23).
 * Une opération en banque non plus : son client est « Banque », sa nature
 * « Dépôt » ou « Retrait » (spec 2026-12-19).
 */
export const nomDeLigne = (transaction) => {
  if (estTransfertArgent(transaction)) return transaction.nomClient || ''
  if (estBanque(transaction)) return 'Banque'
  return getClientName(transaction?.client)
}

export const libelleDeLigne = (transaction) => {
  if (estTransfertArgent(transaction)) return libelleTransfert(transaction)
  if (estBanque(transaction)) return libelleBanque(transaction)
  return transaction?.type || ''
}

/** Le type qui donne sa teinte à la ligne : « Dépôt » ou « Retrait » pour la banque. */
export const typeDeTeinte = (transaction) => (estBanque(transaction) ? libelleBanque(transaction) : transaction?.type)

/**
 * Crée une date formatée en français
 */
export const formatDateToFrench = (date = new Date()) => {
  return date.toLocaleString(
    FILTER_CONFIG.DATE_FORMAT.locale,
    { ...FILTER_CONFIG.DATE_FORMAT.options, timeZone: BUSINESS_TIME_ZONE }
  )
}

const toDateValue = (value) => {
  if (!value) return null
  if (typeof value?.toDate === 'function') return value.toDate()
  if (value instanceof Date) return value
  return parsefrenchDate(value)
}

const hasTimePart = (value) => typeof value === 'string' && /\d{1,2}:\d{2}/.test(value)

export const formatTransactionDateTime = (transaction = {}) => {
  const preferredValue = hasTimePart(transaction.date)
    ? transaction.date
    : transaction.createdAt || transaction.validatedAt || transaction.updatedAt || transaction.date || transaction.dateTime

  const date = toDateValue(preferredValue)

  if (!date || isNaN(date.getTime())) {
    return '-'
  }

  return date.toLocaleString('fr-FR', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/**
 * Formate un instant ISOLÉ — Timestamp Firestore, Date, ou date française.
 *
 * `formatTransactionDateTime` juste au-dessus fait ce travail pour une
 * TRANSACTION : son travail réel est de choisir, parmi cinq champs, lequel
 * porte une heure. Ici il n'y a rien à choisir — le journal des modifications
 * et la corbeille portent un instant par entrée, pas un document à interroger.
 * D'où une seconde porte plutôt qu'un objet factice à une clé.
 */
export const formatInstant = (value) => {
  const date = toDateValue(value)
  if (!date || isNaN(date.getTime())) return '-'

  return date.toLocaleString('fr-FR', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/**
 * Parse une date au format français "DD/MM/YYYY HH:mm"
 * Retourne un objet Date valide ou null en cas d'erreur
 */
export const parsefrenchDate = (dateString) => {
  if (!dateString) return null
  
  try {
    // Format français: "15/09/2025 14:30"
    const [datePart, timePart] = dateString.split(' ')
    
    if (datePart && datePart.includes('/')) {
      const [day, month, year] = datePart.split('/')
      const dayInt = parseInt(day, 10)
      const monthInt = parseInt(month, 10) - 1 // Les mois JS commencent à 0
      const yearInt = parseInt(year, 10)
      
      // Validation des valeurs
      if (isNaN(dayInt) || isNaN(monthInt) || isNaN(yearInt) ||
          dayInt < 1 || dayInt > 31 || monthInt < 0 || monthInt > 11 ||
          yearInt < 1900 || yearInt > 2100) {
        throw new Error('Date invalide')
      }
      
      let date = new Date(yearInt, monthInt, dayInt)
      
      // Ajouter l'heure si disponible
      if (timePart) {
        const [hours, minutes] = timePart.split(':')
        const hoursInt = parseInt(hours, 10)
        const minutesInt = parseInt(minutes, 10)
        
        if (!isNaN(hoursInt) && !isNaN(minutesInt)) {
          date.setHours(hoursInt, minutesInt, 0, 0)
        }
      }
      
      return date
    }
    
    // Tentative de parsing ISO ou autre format standard
    const date = new Date(dateString)
    if (isNaN(date.getTime())) {
      throw new Error('Format de date non reconnu')
    }
    
    return date
  } catch (error) {
    console.warn('Error parsing date:', dateString, error.message)
    return null
  }
}

/**
 * Normalise une date (supprime les heures/minutes/secondes)
 */
export const normalizeDate = (dateString) => {
  if (!dateString) return null

  try {
    // Si c'est déjà au format ISO (YYYY-MM-DD), utiliser directement
    if (dateString.match(/^\d{4}-\d{2}-\d{2}$/)) {
      const date = new Date(dateString + 'T00:00:00')
      return new Date(date.getFullYear(), date.getMonth(), date.getDate())
    }

    // Utiliser parsefrenchDate qui gère tous les formats
    const date = parsefrenchDate(dateString)
    if (!date) return null
    // Normaliser en supprimant l'heure
    return new Date(date.getFullYear(), date.getMonth(), date.getDate())
  } catch {
    // Ignorer les erreurs de normalisation de date
    return null
  }
}

/**
 * Vérifie si une transaction est du jour actuel
 */
export const isTransactionFromToday = (transaction) => {
  const today = new Date()
  const transactionDate = parsefrenchDate(transaction.date)
  if (!transactionDate) return false
  
  return (
    transactionDate.getDate() === today.getDate() &&
    transactionDate.getMonth() === today.getMonth() &&
    transactionDate.getFullYear() === today.getFullYear()
  )
}

/**
 * Obtient les styles CSS pour un type de transaction
 */
export const getTransactionStyles = (type) => {
  return TRANSACTION_STYLES[type] || TRANSACTION_STYLES.default
}

/**
 * Valide un formulaire de transaction
 */
export const validateTransactionForm = (selectedClient, amount, transactionType) => {
  return selectedClient && parseFcfaAmount(amount) !== null && transactionType
}

/**
 * Détermine les actions disponibles pour une transaction
 */
export const getAvailableActions = (transactionType) => {
  const actions = {
    modifier: true,
    payerPar: false,
    rembourser: false,
    encaisser: false,
    envoyerSiege: false,
    trancheTransfert: false,
    encaisserBanque: false
  }

  // Logique claire par type de transaction
  switch (transactionType) {
    case 'Retrait':
      // Un retrait peut être payé par une méthode de paiement
      actions.payerPar = true
      break
    case 'Crédit':
      // Un crédit peut être remboursé par une méthode de paiement
      actions.rembourser = true
      break
    case 'Dépôt':
      // Un dépôt peut être encaissé par une méthode de paiement
      actions.encaisser = true
      break
    case 'Remb. siège':
      // L'agent a déjà payé : la ligne attend que la boutique envoie au siège,
      // par tranches, toujours depuis le stock.
      actions.envoyerSiege = true
      break
    case 'Transfert argent':
      // Une tranche vers le siège (transfert) ou du siège (retrait), toujours
      // en stock ; le libellé du bouton suit l'opération de la ligne.
      actions.trancheTransfert = true
      break
    case 'Banque':
      // L'opération attend ce qui arrive de la banque : du stock pour un dépôt,
      // des espèces pour un retrait. Un seul geste, sans choix de mode.
      actions.encaisserBanque = true
      break
    default:
      // Pas d'actions spéciales pour les autres types
      break
  }

  return actions
}

/**
 * Un draft est « en cours de règlement » dès qu'une Cloud Function y a écrit un
 * champ de comptabilité (première tranche encaissée / remboursée).
 *
 * Miroir applicatif du helper Firestore `draftIsSettling` (firestore.rules) : les
 * règles refusent désormais toute mutation de `type`/`montant`/`clientId` sur un tel
 * draft. On aligne l'UI pour ne pas proposer une action « Modifier » que le serveur
 * rejetterait — évite une erreur pour le caissier.
 */
export const isDraftSettling = (transaction) =>
  !!transaction && (
    transaction.settlementStatus != null ||
    transaction.paidAmount != null ||
    transaction.remainingAmount != null ||
    transaction.settlementSummary != null
  )

/**
 * Valide si une action est possible selon le type de transaction et le contexte
 */
export const validateTransactionAction = (transactionType, action, context = {}) => {
  const { hasStock = true } = context
  const normalizedType = String(transactionType || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const isDeposit = normalizedType === 'depot'
  const isWithdrawal = normalizedType === 'retrait'
  const isCredit = normalizedType === 'credit'

  // Règles de validation par action
  switch (action) {
    case 'valider':
      // Les crédits ne peuvent jamais être validés directement
      if (isCredit) {
        return {
          allowed: false,
          reason: 'Les crédits doivent être remboursés via une méthode de paiement'
        }
      }
      if (isDeposit && !hasStock) {
        return {
          allowed: false,
          reason: 'Stock insuffisant pour valider cette transaction'
        }
      }
      return { allowed: true }

    case 'nonTerminee':
      // Les crédits et dépôts nécessitent du stock
      if ((isCredit || isDeposit) && !hasStock) {
        return {
          allowed: false,
          reason: 'Stock insuffisant pour cette transaction'
        }
      }
      // Les retraits peuvent toujours être marqués comme non terminés
      return { allowed: true }

    case 'payerPar':
    case 'rembourser':
    case 'encaisser': {
      const availableActions = {
        payerPar: isWithdrawal,
        rembourser: isCredit,
        encaisser: isDeposit
      }
      return {
        allowed: availableActions[action] || false,
        reason: availableActions[action] ? '' : `Action non disponible pour ${transactionType}`
      }
    }

    default:
      return { allowed: false, reason: 'Action inconnue' }
  }
}

/**
 * Vérifie si une transaction correspond aux critères de recherche
 */
export const matchesSearchTerm = (transaction, searchTerm) => {
  if (!searchTerm) return true
  
  const searchLower = searchTerm.toLowerCase()
  
  // Recherche dans le nom du client (celui tapé à la saisie, pour un transfert)
  const clientName = nomDeLigne(transaction).toLowerCase()
  if (clientName.includes(searchLower)) return true
  
  // Recherche dans le code réseau
  if (transaction.code && transaction.code.toString().includes(searchLower)) return true

  // Un transfert d'argent se retrouve par son code (MTCN…) et son téléphone.
  if (estTransfertArgent(transaction)) {
    if (String(transaction.codeTransfert ?? '').toLowerCase().includes(searchLower)) return true
    if (String(transaction.telephone ?? '').includes(searchLower)) return true
  }
  
  // Recherche dans le réseau
  if (transaction.reseau && transaction.reseau.toLowerCase().includes(searchLower)) return true
  
  return false
}

/**
 * Vérifie si une transaction est dans une plage de dates
 */
export const matchesDateFilter = (transaction, filter, todayOnly = false) => {
  // Si on veut seulement les transactions du jour et qu'aucun filtre n'est appliqué
  if (todayOnly && !filter.from && !filter.to) {
    return isTransactionFromToday(transaction)
  }

  // Si un filtre de date est appliqué
  if (filter.from || filter.to) {
    // Normaliser la date de transaction (supprimer l'heure)
    const transactionDateFull = parsefrenchDate(transaction.date)
    if (!transactionDateFull) return false
    const transactionDate = new Date(transactionDateFull.getFullYear(), transactionDateFull.getMonth(), transactionDateFull.getDate())

    const fromDate = normalizeDate(filter.from)
    const toDate = normalizeDate(filter.to)

    if (fromDate && transactionDate < fromDate) return false
    if (toDate && transactionDate > toDate) return false

    return true
  }

  return true
}

/** Les mouvements qui viennent du dealer, pas d'un client. */
export const TYPES_DEALER = Object.freeze(['Ravitaillement', 'Retour', 'Clôture'])

/**
 * Crée les données d'export pour Excel.
 *
 * ⚠ LES LIGNES DU DEALER EN SONT ÉCARTÉES, et c'est une correction.
 *   Un retour de ravitaillement partage l'onglet des transactions clients —
 *   la boutique relit sa journée d'un seul tenant — mais il n'est pas une
 *   opération client : il n'a ni client ni code réseau, et son montant ne
 *   répond pas à « combien les clients ont-ils déposé aujourd'hui ? ».
 *   L'y laisser gonflait le total du fichier remis au gérant d'un montant
 *   qu'aucune de ses lignes clients ne justifie. L'AFFICHAGE les garde ;
 *   seul l'export les retire.
 */
export const createExportData = (transactions) => {
  return transactions
    .filter((transaction) => !TYPES_DEALER.includes(transaction?.type))
    .map((transaction, index) => {
    const detail = detailDuReglement(transaction)
    return {
    'N°': index + 1,
    'Date & Heure': transaction.date || '',
    // Un transfert d'argent garde sa ligne, sous les mots de l'écran (spec 2026-11-23).
    'Client': nomDeLigne(transaction),
    'Type': libelleDeLigne(transaction),
    'Réseau': transaction.reseau || '',
    'Code': (estTransfertArgent(transaction) ? transaction.codeTransfert : transaction.code) || '',
    // La destination du règlement quand l'argent est parti sur un compte agent.
    // Sans elle dans l'export, un règlement contesté ne se rapproche de rien —
    // et c'est précisément pour ça que la boutique note ce code.
    'Code agent destinataire': transaction.settlementAgentCode || '',
    'Montant (FCFA)': transaction.montant || 0,
    // Tous les moyens, comme à l'écran : le statut stocké ne porte que celui
    // de la dernière tranche. L'import ne relit ni cette colonne ni la suivante.
    'Statut': statutDuReglement(transaction.statut, detail) || 'Validée',
    'Détail du règlement': detail
      ? detail.tranches
        .map((t) => `${t.montant} ${t.moyen}${t.codes.length ? ` → ${t.codes.join(' + ')}` : ''}`)
        .join(' ; ')
      : '',
    'Email utilisateur': transaction.userEmail || ''
    }
  })
}

/**
 * Génère un nom de fichier pour l'export
 */
export const generateExportFilename = (transactionCount) => {
  const now = new Date()
  const dateStr = now.toLocaleDateString('fr-FR').replace(/\//g, '-')
  return `Historique_${dateStr}_${transactionCount}_transactions.xlsx`
}

/**
 * Fonction de debounce pour optimiser les recherches
 */
export const debounce = (func, wait) => {
  let timeout
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout)
      func(...args)
    }
    clearTimeout(timeout)
    timeout = setTimeout(later, wait)
  }
}

/**
 * Le ton d'un statut, pour la pastille qui l'entoure.
 *
 * ⚠ LA COULEUR NE DOIT JAMAIS CONTREDIRE LE TEXTE. La pastille a longtemps été
 *   `bg-success-soft` en dur : une opération ANNULÉE s'affichait en vert, comme
 *   une opération validée. Sur un écran d'argent, c'est le genre de détail qui
 *   fait relire une ligne trois fois.
 *
 * ⚠ PARTAGÉE PAR DEUX ÉCRANS, ET C'EST LE BUT. `HistoriqueTable` et
 *   `LigneHistorique` montrent les mêmes opérations ; deux règles de couleur
 *   séparées finiraient par diverger sur un statut rare, et la même ligne
 *   changerait de sens selon l'écran où on la regarde.
 */
export const tonStatut = (statut) => {
  const s = String(statut || 'Validée').toLowerCase()
  if (s.includes('annul') || s.includes('rejet') || s.includes('échou') || s.includes('echou')) return 'rejected'
  if (s.includes('valid') || s.includes('termin')) return 'confirmed'
  return 'pending'
}

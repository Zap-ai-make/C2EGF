/**
 * historiqueClient.js — ce qu'une boutique voit du travail d'une autre.
 *
 * PUR : aucune I/O, aucun Firestore. `listClientHistory.js` apporte les
 * documents ; ce module décide ce qu'ils deviennent. Même séparation que
 * `aggregateOutstandingDrafts`, et pour la même raison : une lecture qui
 * traverse la frontière entre boutiques doit être éprouvable cas par cas.
 *
 * ⚠ CE MODULE NE PEUT RIEN IMPORTER DE `src/`. Le dossier `functions/` est
 *   déployé seul : un import vers l'application casserait le déploiement. D'où
 *   la réimplémentation de `montantRestant`, qui existe aussi dans
 *   `src/utils/argentDehors.js`. `listOutstandingDrafts.js` fait de même.
 */

import { estRembSiege } from '../storeTransactions/rembSiege.js'
import { estTransfertArgent } from '../storeTransactions/transfertArgent.js'
import { estBanque } from '../storeTransactions/banque.js'

/** Les mouvements de la BOUTIQUE, qui ne sont pas des opérations d'agent. */
export const TYPES_MOUVEMENT_BOUTIQUE = Object.freeze(['ravitaillement', 'cloture'])

/**
 * Accents et casse retirés — « Dépôt » et « Depot » deviennent « depot ».
 *
 * ⚠ « Dépôt » ET « Depot » COEXISTENT en base, et ce n'est pas une hypothèse :
 *   `src/utils/caisse.js` plie déjà les accents pour cette raison exacte. Toute
 *   comparaison directe en manquerait la moitié — d'où le pli, et aucune liste
 *   de variantes à tenir à jour.
 */
export const plierType = (valeur) => String(valeur ?? '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .trim()
  .toLowerCase()

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * Le montant qu'une non terminée laisse réellement dehors.
 *
 * `remainingAmount` fait autorité dès qu'il est lisible : il vaut 0 sur une
 * transaction soldée. On ne retombe sur `montant` que s'il est absent.
 */
export function montantRestant(ligne) {
  if (estNombre(ligne?.remainingAmount)) return ligne.remainingAmount
  if (estNombre(ligne?.montant)) return ligne.montant
  return null
}

/** Un Timestamp Firestore, une Date ou une chaîne, ramenés en millisecondes. */
export const enMillisecondes = (brut) => {
  if (!brut) return 0
  if (typeof brut.toMillis === 'function') return brut.toMillis()
  const date = brut instanceof Date ? brut : new Date(brut)
  const t = date.getTime()
  return Number.isNaN(t) ? 0 : t
}

/**
 * L'instant de la DERNIÈRE ACTION — c'est lui qui classe.
 *
 * Une opération notée le matin et validée le soir garde le `createdAt` du
 * brouillon : le serveur le recopie tel quel. Classée là-dessus, elle
 * réapparaîtrait au milieu de la matinée alors qu'on vient de la traiter.
 * Même règle que `src/context/transactions.jsx`.
 */
export const instantDerniereAction = (ligne) => Math.max(
  Number(ligne?.createdAt) || 0,
  Number(ligne?.validatedAt) || 0,
)

/**
 * La date affichable, TOUJOURS une chaîne.
 *
 * ⚠ `date` N'EST PAS TOUJOURS DU TEXTE EN BASE, et c'est mesuré, pas supposé.
 *   Tous les écrivains d'opération y mettent une chaîne « JJ/MM/AAAA »
 *   (`dateFr()` dans storeTransactions/storeTransactionCommand.js), SAUF
 *   `collaborations/confirmStoreCollaboration.js` qui y pose un
 *   `serverTimestamp()`. Cette ligne-là porte un `clientId` : elle sort donc de
 *   la requête de groupe comme les autres.
 *
 * ⚠ CE QUI ARRIVAIT SANS CETTE FONCTION. L'encodage du callable transforme un
 *   Timestamp en objet nu `{_seconds, _nanoseconds}` ; `LigneHistorique` rend
 *   `{ligne.date}` ; React refuse un objet comme enfant et jette. L'unique
 *   ErrorBoundary enveloppe `AppContent` ENTIER (src/App.jsx) : l'écran complet,
 *   navigation comprise, était remplacé par la carte d'erreur, et toute
 *   réouverture de cet agent y ramenait. Un seul document mal typé emportait
 *   l'application.
 *
 * ⚠ L'HEURE VIENT DE `createdAt`, PAS DU CHAMP `date`. Les boutiques écrivent
 *   `dateFr()`, qui ne rend que le JOUR : « 14/10/2026 ». Le panneau affichait
 *   donc une date sans heure alors qu'on lui en demandait une — l'heure n'avait
 *   simplement jamais été dans ce champ. Elle est dans `createdAt`, à la
 *   seconde près. On s'en sert dès qu'il existe ; le champ texte ne sert plus
 *   que de repli pour les vieilles lignes sans horodatage.
 *
 * Le fuseau est celui de la boutique, jamais celui de la machine : un conteneur
 * en UTC daterait de la veille les opérations d'après 23 h.
 */
const HORODATAGE_BOUTIQUE = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Africa/Ouagadougou',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const dateLisible = (brut, instantMs) => {
  if (Number.isFinite(instantMs) && instantMs > 0) {
    // `format` insère « à » en fr-FR selon la version d'ICU ; on le retire pour
    // garder « 14/10/2026 08:30 », lisible en colonne et stable d'une version
    // de Node à l'autre.
    return HORODATAGE_BOUTIQUE.format(new Date(instantMs)).replace(' à ', ' ')
  }
  if (typeof brut === 'string') return brut.trim()
  return ''
}

/** « clients/store-a/history/h1 » → « store-a ». Null si le chemin n'a pas cette forme. */
const boutiqueDuChemin = (chemin) => {
  const morceaux = String(chemin ?? '').split('/')
  return morceaux.length >= 2 && morceaux[0] === 'clients' ? morceaux[1] : null
}

/**
 * Une ligne affichable, ou `null` si le document n'en est pas une.
 *
 * ⚠ LA BOUTIQUE VIENT DU CHEMIN. `storeName` recopié dans le document peut
 *   dater d'un renommage ; le chemin, lui, ne ment pas. Le nom est résolu
 *   depuis `stores`, puis depuis le champ recopié, puis depuis l'identifiant —
 *   une boutique fermée reste nommée par quelque chose plutôt que par rien.
 */
export function ligneDeDocument({ id, chemin, donnees = {}, source, nomsDeBoutique }) {
  const type = plierType(donnees.type)
  if (TYPES_MOUVEMENT_BOUTIQUE.includes(type)) return null

  const storeId = boutiqueDuChemin(chemin)
  const storeName = (storeId && nomsDeBoutique?.get?.(storeId))
    || String(donnees.storeName ?? '').trim()
    || storeId
    || '—'

  const creeA = enMillisecondes(donnees.createdAt)

  return {
    id,
    source,
    storeId,
    storeName,
    type: donnees.type ?? '',
    typePlie: type,
    montant: estNombre(donnees.montant) ? donnees.montant : null,
    // L'agent a payé son remboursement au siège : ce qui reste est à la
    // boutique d'envoyer, pas à lui (TC-255).
    // Un transfert d'argent n'est la dette de personne (TC-407), une opération
    // en banque non plus (TC-544).
    reste: estRembSiege(donnees) || estTransfertArgent(donnees) || estBanque(donnees) ? 0 : montantRestant(donnees),
    statut: donnees.statut ?? '',
    reseau: donnees.reseau ?? '',
    code: donnees.code ?? '',
    date: dateLisible(donnees.date, creeA),
    createdAt: creeA,
    validatedAt: enMillisecondes(donnees.validatedAt),
    deletedAt: enMillisecondes(donnees.deletedAt) || null,
    paidAmount: estNombre(donnees.paidAmount) ? donnees.paidAmount : null,
    refundedAmount: estNombre(donnees.refundedAmount) ? donnees.refundedAmount : null,
    settlementStatus: donnees.settlementStatus ?? null,
    // ⚠ OÙ L'ARGENT EST PARTI, quand un règlement a été envoyé sur un compte
    //   agent au lieu d'être remis en main propre. `HistoriqueTable` l'affiche
    //   sous le code du client (« → 1234345 ») ; sans ce champ, le panneau
    //   montrait la même opération en taisant sa destination.
    settlementAgentCode: donnees.settlementAgentCode ?? '',
    operatorName: donnees.operatorName ?? '',
  }
}

/**
 * Les deux sources, réunies et classées.
 *
 * ⚠ LES NON TERMINÉES SORTENT À PART. Ce sont des opérations EN COURS, peu
 *   nombreuses, et ce qu'on vient voir en premier. Les mêlées à la liste paginée
 *   produirait un défaut visible : une non terminée vieille de trois mois
 *   s'afficherait dès la première page, puis se ferait dépasser par des lignes
 *   plus récentes à chaque « charger plus ».
 */
export function construireHistoriqueClient({ history = [], drafts = [], nomsDeBoutique = new Map() } = {}) {
  const convertir = (documents, source) => documents
    .map((d) => ligneDeDocument({ ...d, source, nomsDeBoutique }))
    .filter(Boolean)

  // Les non terminées sont chargées EN ENTIER, donc `instantDerniereAction` les
  // classe sans risque : il n'y a pas de page suivante avec laquelle se brouiller.
  const enCours = convertir(drafts, 'draft')
    .sort((a, b) => instantDerniereAction(b) - instantDerniereAction(a))

  // ⚠ `lignes` SE CLASSE SUR `createdAt`, LA MÊME CLÉ QUE LA PAGINATION, et
  //   c'est le seul choix cohérent. Le serveur pagine en
  //   `orderBy('createdAt','desc')` ; reclasser la page sur
  //   `max(createdAt, validatedAt)` trie BIEN chaque page et MAL leur cumul.
  //   Mesuré : quatre lignes de createdAt décroissant d>c>b>a avec b validée
  //   après d, en pages de 2, donnent « d, c, b, a » — non décroissant, et b,
  //   l'opération la plus récemment traitée, se retrouve en 3e position sous
  //   deux lignes plus anciennes. Trier globalement sur la dernière action
  //   demanderait d'écrire ce maximum dans le document à chaque validation ;
  //   tant qu'il n'existe pas, l'ordre affiché est celui de la SAISIE.
  const lignes = convertir(history, 'history')
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))

  const attente = { resteAEncaisser: 0, resteAPayer: 0, nbEnAttente: enCours.length }
  for (const ligne of enCours) {
    const reste = Number(ligne.reste) || 0
    if (ligne.typePlie === 'depot') attente.resteAEncaisser += reste
    else if (ligne.typePlie === 'retrait') attente.resteAPayer += reste
  }

  return { enCours, lignes, attente }
}

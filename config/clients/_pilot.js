/**
 * Profil PILOTE — le produit standard « AKAYIS CRM » (référence).
 * ─────────────────────────────────────────────────────────────────────────────
 * Politique : OPT-OUT. Ici, TOUT est activé (superset complet). Un client réel
 * hérite de ce profil et DÉSACTIVE ce qu'il n'utilise pas (voir taofic-ajagbe.js).
 *
 * Ce fichier ne contient AUCUNE logique — uniquement des drapeaux déclaratifs.
 * Les 3 couches en dérivent (une seule source de vérité) :
 *   • Front     : listes de réseaux / types / méthodes, affordances UI.
 *   • Règles    : firestore.rules GÉNÉRÉ depuis le profil (enforcement strict).
 *   • Functions : réseaux dealer valides, etc.
 *
 * Convention : ne jamais lire une variation ailleurs qu'ici. Ajouter un axe =
 * ajouter un champ nommé + commenté dans ce profil, défaut « le plus riche ».
 *
 * ⚠ Phase 0 : ce module n'est encore IMPORTÉ nulle part. Le câblage des 3 couches
 * se fait aux phases suivantes, chacune prouvée sans régression pour les clients.
 */

// Ensemble figé des réseaux supportés par le produit (ordre = ordre d'affichage).
export const RESEAUX_SUPPORTES = ['Orange', 'Moov', 'Telecel', 'Coris', 'Sank']

// Les 6 méthodes de règlement supportées (les callables serveur les acceptent déjà toutes).
export const METHODES_PAIEMENT_SUPPORTEES = [
  'Orange Money', 'Moov Money', 'Telecel Money', 'Coris Money', 'Sank Money', 'Cash',
]

export const pilotProfile = Object.freeze({
  // ── Identité (pour le registre + le script de déploiement) ─────────────────
  id: '_pilot',
  label: 'Pilote (standard)',
  firebaseProject: null,          // le pilote ne se déploie pas tel quel

  // ── Marque ─────────────────────────────────────────────────────────────────
  branding: Object.freeze({
    appName: 'AKAYIS',
    pwaName: 'AKAYIS CRM',
    theme: 'green',
  }),

  // ── Admission des boutiques ───────────────────────────────────────────────
  // true  = création publique d'une boutique et de son store_admin.
  // false = comptes provisionnés par un gérant via les scripts administratifs.
  onboarding: Object.freeze({
    selfRegistration: true,
  }),

  // ── Réseaux boutique (cartes réseau + choix dans le formulaire) ────────────
  // Superset = les 5 réseaux. Un client mono-réseau met p. ex. ['Orange'].
  networks: Object.freeze({
    enabled: [...RESEAUX_SUPPORTES],
  }),

  // ── Transactions ───────────────────────────────────────────────────────────
  transactions: Object.freeze({
    types: ['Dépôt', 'Retrait', 'Crédit'],                  // Crédit inclus
    paymentMethods: [...METHODES_PAIEMENT_SUPPORTEES],       // les 6 méthodes
  }),

  // ── Ravitaillement : qui envoie l'argent à la boutique ─────────────────────
  // La boutique reçoit du stock ou des espèces de plusieurs personnes dans la
  // journée, et doit rendre à CHACUNE ce qu'elle a reçu d'elle. L'argent n'est
  // donc pas fongible d'un expéditeur à l'autre : on ne solde pas une livraison
  // de l'un avec ce qu'on doit à l'autre.
  //
  // Liste fermée plutôt que saisie libre : en texte libre, « Mme Sawadogo »,
  // « sawadogo » et « Mme S. » deviennent trois créanciers distincts, et les
  // totaux par personne — la seule chose qu'on lit le soir — sont faux sans que
  // rien ne le signale. La saisie libre reste possible via « Ajouter un nom »,
  // mais le nom ajouté est alors MÉMORISÉ pour la boutique et rejoint la liste.
  replenishment: Object.freeze({
    senders: [],
  }),

  // ── Remboursement au siège ─────────────────────────────────────────────────
  // Le siège donne du stock à crédit aux agents la nuit ; le lendemain, l'agent
  // rembourse dans une boutique, qui envoie l'argent au siège. Cet argent n'est
  // pas à la boutique : « Remb. siège » est une troisième nature du formulaire,
  // à côté de Dépôt et Retrait, avec ses propres commandes et son bouton
  // « Envoyer au siège » (docs/superpowers/specs/2026-11-14-remboursement-siege-design.md).
  //   enabled → true : la nature est proposée et le serveur accepte ses commandes.
  //             false : ni l'une ni les autres.
  siegeRepayment: Object.freeze({
    enabled: false,
  }),

  // ── Transferts d'argent (Western Union, Ria, MoneyGram, autres) ──────────
  // Certaines boutiques font aussi un service de transfert : l'argent de ces
  // clients ordinaires passe par leur caisse. Chaque boutique coche l'option
  // dans Profil → Configuration (champ `transfertsArgent` de sa fiche) ; un
  // onglet de saisie apparaît alors dans « Enregistrer une transaction »
  // (docs/superpowers/specs/2026-11-23-transferts-argent-design.md).
  //   enabled → true : la case est proposée et le serveur accepte les commandes.
  //             false : ni l'une ni les autres.
  moneyTransfer: Object.freeze({
    enabled: false,
  }),

  // ── Opérations avec la banque ──────────────────────────────────────────────
  // Un onglet « Banque » dans « Enregistrer une transaction » : la boutique y
  // verse des espèces pour du stock, ou l'inverse
  // (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md).
  //   enabled → true : l'onglet est proposé et le serveur accepte les commandes.
  //             false : ni l'un ni les autres.
  bankOperations: Object.freeze({
    enabled: false,
  }),

  // ── Édition directe des soldes réseau par la boutique (caissière) ──────────
  // true  = la boutique saisit ses soldes en direct (règle Firestore permissive,
  //         exception V1 assumée, sans piste d'audit serveur).
  // false = soldes pilotés UNIQUEMENT côté serveur.
  //   ⚠ Dépendance : passer à false avec enforcement strict impose de router les
  //   écritures de solde (y compris celles des flux de transaction) via des
  //   callables auditées — une règle Firestore ne distingue pas le chemin de code.
  //   Voir docs/client-profiles.md (« Dépendance canEditBalances »).
  cashier: Object.freeze({
    canEditBalances: true,
  }),

  // ── Parcours visible dans l'espace boutique ──────────────────────────────
  // Ces drapeaux simplifient l'apprentissage sans désactiver les capacités
  // métier ni leurs routes. Le pilote expose tout ; une instance peut masquer
  // temporairement les écrans avancés puis les réactiver sans supprimer le code.
  storeWorkspace: Object.freeze({
    // Écran d'arrivée du gérant : 'dashboard' ou 'transactions'. Voir le
    // tableau de bord et y arriver sont deux décisions : une instance dont le
    // gérant travaille toute la journée dans Transactions y arrive, et garde
    // le tableau de bord dans la rangée. `/` — l'adresse du raccourci PWA —
    // redirige toujours vers cette arrivée ; le tableau de bord a sa propre
    // adresse, `/tableau-de-bord`. Une arrivée sur un tableau de bord masqué
    // retombe sur Transactions (voir App.jsx et utils/roleRouting.js).
    landing: 'dashboard',
    navigation: Object.freeze({
      // Affiche le tableau de bord dans la navigation de la boutique. Masqué,
      // sa route disparaît avec son entrée.
      dashboard: true,
      // Affiche la page autonome d'ajout client dans la navigation principale.
      // Une instance peut la masquer quand l'ajout est proposé depuis Clients.
      standaloneClientForm: true,
      dealerRequests: true,
      internalDebts: true,
    }),
    transactions: Object.freeze({
      dealerOperations: true,
      collaborations: true,
    }),
    history: Object.freeze({
      dealer: true,
      dealerLabel: 'Dealer',
      collaborations: true,
      internalDebts: true,
      // Affiche « Utilisateur » et « Email utilisateur » dans l'historique
      // client. Une boutique dont tout le monde partage le même compte y lit
      // deux fois la même valeur sur chaque ligne : deux colonnes de largeur
      // pleine qui n'apprennent rien et repoussent les actions hors de l'écran.
      // Masquer n'efface RIEN : les champs restent écrits sur chaque
      // transaction, l'export XLSM garde sa colonne « Email utilisateur », et
      // l'audit serveur conserve l'uid de l'auteur. Seul l'affichage recule.
      operatorColumns: true,
    }),
  }),

  // ── Circuit dealer (ravitaillement stock/liquidité) ────────────────────────
  // enabled=false → pas d'espace dealer du tout.
  // networks     → réseaux qu'UN dealer approvisionne (multi-réseaux supporté).
  //   Invariant produit conservé : un seul dealer actif dans tout le système.
  // seuilBas → montant EN FCFA sous lequel une caisse est signalée comme basse,
  //   dans l'inventaire du dealer comme dans celui des boutiques qu'il alimente.
  //   UN SEUL seuil pour tout le réseau : c'est la décision prise au cadrage de
  //   la refonte dealer. Un seuil par boutique serait plus juste (Ouaga ne
  //   tourne pas comme Niaogho) mais demande un champ sur chaque fiche — il
  //   deviendra un axe à part le jour où le besoin sera avéré.
  //   ⚠ Il remplace les constantes 10000 / 25000 qui vivaient en dur dans
  //   NetworkCard.jsx : un seuil est une donnée client, pas une valeur magique.
  dealer: Object.freeze({
    enabled: true,
    networks: [...RESEAUX_SUPPORTES],
    seuilBas: 500000,
  }),

  // ── Collaborations inter-boutiques et dettes internes ─────────────────────
  // Une boutique à court de stock fait exécuter l'opération Mobile Money par une
  // consœur qui en a ; la contrepartie devient une dette interne, réglée en
  // tranches ou compensée contre la dette opposée.
  //   ⚠ Le besoin naît du STOCK, pas de la SIM : la fonctionnalité est donc
  //   INDÉPENDANTE du nombre de réseaux. Un client mono-réseau en a autant besoin
  //   qu'un multi-réseaux — d'où ce drapeau explicite plutôt qu'une déduction
  //   depuis networks.enabled.length.
  // enabled=false → aucune trace du module : ni menu, ni onglet, ni abonnement,
  //   et les callables serveur refusent (COLLABORATIONS_DISABLED).
  collaborations: Object.freeze({
    enabled: true,
  }),

  // ── Liaison à l'app agent Oxygen ───────────────────────────────────────────
  // Un agent relie son compte Oxygen à sa fiche grâce à un code de liaison que
  // la caissière génère depuis le panneau de l'agent. Contrat :
  // C:\dev\oxygen\docs\contrats\liaison-agent.md (version 3).
  //   enabled         → bouton « Code de liaison Oxygen » et point d'entrée privé.
  //                     false = ni bouton, et le serveur refuse ou répond « absent ».
  //   distributeurId  → l'identifiant sous lequel CE CRM répond à Oxygen. Constant
  //                     pour une instance : minuscules, chiffres, « _ » ou « - ».
  //                     ⚠ Rien à voir avec `dealerUid` : ici « dealer » désigne le
  //                     fournisseur des boutiques, « distributeur » l'entreprise.
  //   nomDistributeur → le nom que l'agent lit dans son app.
  //   remboursement   → l'agent rembourse son crédit depuis l'app (contrat
  //                     demande-operation v10 §11). false = ni actions, ni drapeau.
  oxygen: Object.freeze({
    enabled: true,
    distributeurId: 'akayis',
    nomDistributeur: 'AKAYIS',
    remboursement: false,
  }),

  // ── Régional ────────────────────────────────────────────────────────────────
  // Fuseau horaire de référence pour l'affichage/formatage des dates : fixe le
  // rendu quel que soit le fuseau du navigateur de l'utilisateur.
  regional: Object.freeze({
    timezone: 'Africa/Ouagadougou',   // Burkina Faso (UTC+0)
  }),
})

export default pilotProfile

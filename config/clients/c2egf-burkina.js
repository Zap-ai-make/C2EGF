/**
 * Profil CLIENT — C2EGF BURKINA.
 * ─────────────────────────────────────────────────────────────────────────────
 * Hérite du pilote (opt-out) puis restreint ce que C2EGF n'utilise pas.
 * Aucun fichier front n'est édité pour ce client : le profil est la seule
 * source de variation (front, firestore.rules générées, functions).
 *
 * `firebaseProject` = id réel du projet Firebase (tiret), distinct de `id` qui est
 * l'identifiant client normalisé (souligné). Les deux diffèrent volontairement.
 * Ce projet est aussi référencé dans les garde-fous des scripts admin
 * (scripts/lib/assertFirebaseProject.mjs, scripts/lib/assertResetProject.mjs).
 */

import { pilotProfile } from './_pilot.js'

export const c2egfProfile = Object.freeze({
  ...pilotProfile,

  // ── Identité ────────────────────────────────────────────────────────────────
  // id = identifiant client NORMALISÉ (= VITE_CLIENT_ID normalisé, souligné) ;
  // firebaseProject = id réel du projet Firebase (tiret), à créer côté client.
  id: 'c2egf_burkina',
  label: 'C2EGF BURKINA',
  firebaseProject: 'c2egf-b0b5a', // projet Firebase du client

  // ── Marque ─────────────────────────────────────────────────────────────────
  // appName  = wordmark dans l'UI ; pwaName = titre d'onglet + nom PWA installée.
  // theme    = thème de marque (bleu/blanc), voir THEMES.c2egf dans
  //            src/constants/themes.js.
  branding: Object.freeze({
    appName: 'C2EGF BURKINA',
    pwaName: 'C2EGF',
    theme: 'c2egf',
  }),

  // Les boutiques C2EGF sont admises par le gérant ; aucun internaute ne peut
  // s'auto-enrôler et obtenir accès au répertoire clients partagé.
  onboarding: Object.freeze({
    selfRegistration: false,
  }),

  // ── Réseaux boutique : 1 seul (Orange) ─────────────────────────────────────
  networks: Object.freeze({
    enabled: ['Orange'],
  }),

  // ── Transactions ───────────────────────────────────────────────────────────
  // types : PAS de Crédit (décision client). La logique de crédit reste dans le
  //   produit — statut « Remboursé par X », paiements partiels, remboursements,
  //   annulations — mais n'est pas proposée à C2EGF. La réactiver = ajouter
  //   'Crédit' ici, rien d'autre.
  // paymentMethods : les 2 méthodes du client. Cohérent avec un unique réseau
  //   actif — un règlement impacte le réseau de SA méthode de paiement
  //   (applySettlementImpact) : autoriser « Moov Money » alors que Moov n'est pas
  //   dans networks.enabled créditerait un solde sans carte réseau correspondante.
  transactions: Object.freeze({
    types: ['Dépôt', 'Retrait'],
    paymentMethods: ['Orange Money', 'Cash'],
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
    senders: ['Patron', 'Mme Sawadogo', 'Mohamed', 'DG', 'Maï', 'Yasmine'],
  }),

  // ── Remboursement au siège : allumé (demande du 2026-11-14) ───────────────
  // Le siège C2EGF travaille la nuit et donne du stock à crédit aux agents ;
  // les caissières encaissent leur remboursement le lendemain et l'envoient au
  // siège. Le siège n'a pas de compte dans le logiciel.
  siegeRepayment: Object.freeze({
    enabled: true,
  }),

  // ── Transferts d'argent : allumé (demande du 2026-11-23) ──────────────────
  // Des boutiques C2EGF font aussi Western Union, Ria ou MoneyGram ; chacune
  // coche l'option elle-même dans son Profil.
  moneyTransfer: Object.freeze({
    enabled: true,
  }),

  // ── Opérations avec la banque : allumé (demande du 2026-12-18) ─────────────
  // Toutes les boutiques vont à la banque : pas d'option par boutique.
  bankOperations: Object.freeze({
    enabled: true,
  }),

  // ── Édition directe des soldes réseau par la boutique ──────────────────────
  // false = affordance masquée dans l'UI. Option la moins exposante entre les
  // deux (SECURITY.md §0) : l'édition directe est une exception V1 sans piste
  // d'audit serveur. À rebasculer à true si C2EGF exige la saisie directe.
  cashier: Object.freeze({
    canEditBalances: false,
  }),

  // ── Démarrage simplifié pour les caissières ──────────────────────────────
  // Les capacités restent présentes et testées. Seuls leurs points d'entrée
  // avancés sont retirés du parcours initial, le temps de la prise en main.
  storeWorkspace: Object.freeze({
    // Le gérant C2EGF travaille dans Transactions du matin au soir : il y
    // arrive à chaque ouverture, et le tableau de bord l'attend dans la rangée.
    landing: 'transactions',
    navigation: Object.freeze({
      // Masqué au démarrage, rallumé le 2026-12-14 pour être amélioré.
      dashboard: true,
      standaloneClientForm: false,
      dealerRequests: false,
      internalDebts: false,
    }),
    transactions: Object.freeze({
      dealerOperations: false,
      collaborations: false,
    }),
    history: Object.freeze({
      dealer: true,
      dealerLabel: 'Ravitaillement',
      collaborations: false,
      internalDebts: false,
      // Toute la boutique opère sous le compte « C2EGF SIEGE » : les deux
      // colonnes répétaient le même nom et le même e-mail sur chaque ligne.
      // Elles reviendront le jour où chaque caissière aura son compte.
      operatorColumns: false,
    }),
  }),

  // ── Dealer : présent, mono-réseau (Orange) ─────────────────────────────────
  dealer: Object.freeze({
    enabled: true,
    networks: ['Orange'],
    // 500 000 FCFA — ordre de grandeur retenu au cadrage pour un réseau de
    // 84 boutiques. À réviser avec le client une fois l'écran en service.
    seuilBas: 500000,
  }),

  // ── Oxygen : C2EGF répond pour lui-même (confirmé le 2026-11-12) ───────────
  // Le serveur Oxygen interroge ce CRM sous l'identifiant « c2egf ».
  oxygen: Object.freeze({
    enabled: true,
    distributeurId: 'c2egf',
    nomDistributeur: 'C2EGF',
    // Demandé par l'utilisateur le 2026-11-26 (contrat demande-operation v10 §11).
    remboursement: true,
  }),

  // regional : hérité du pilote (Africa/Ouagadougou) — C2EGF est au Burkina Faso.
})

export default c2egfProfile

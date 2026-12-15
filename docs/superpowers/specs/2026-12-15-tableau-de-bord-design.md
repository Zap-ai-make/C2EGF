# Tableau de bord de la boutique et du gérant — conception

> Brainstorming du 2026-12-14 et du 2026-12-15, validé par l'utilisateur écran par
> écran (maquettes dans `.superpowers/brainstorm/`, hors dépôt). Branche
> `feat/tableau-de-bord`, worktree `c2egf-tableau-de-bord`.

## 1. Intention

Le tableau de bord de la boutique existait, masqué par le profil C2EGF. Rallumé, il
s'est révélé obsolète : il répondait à des questions de distributeur (balance stock /
liquidité, commerciaux, derniers enrôlés) que les caissières ne se posent pas, et
plusieurs de ses blocs (volume sur 14 jours, décrochages) se calculaient sur la seule
journée chargée en mémoire, donc faux.

On le refait pour répondre à **comment se passe ma journée au comptoir** :

- **La caissière** regarde sa boutique, et seulement la sienne. Elle travaille dans
  Transactions ; le tableau de bord est un coup d'œil entre deux opérations.
- **Le gérant** (rôle `system_manager`, l'espace patron) regarde le total du réseau et
  ouvre chaque boutique pour voir exactement ce que voit sa caissière.

Chaque boutique est indépendante des autres.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs (étape 1)**

- Caissière : chiffre d'affaires, dépôts et retraits (nombre et montant), agents servis,
  plus grosse opération, activité heure par heure, et quatre classements de 5 agents
  (dépôts par montant, dépôts par nombre, retraits par montant, retraits par nombre),
  **pour aujourd'hui**.
- Gérant : un troisième onglet « Tableau de bord » avec les totaux du réseau
  (chiffre d'affaires, dépôts, retraits ; aujourd'hui ou un mois au choix) et la liste
  des boutiques, chacune ouvrant son tableau de bord.

**Non-objectifs (étape 2, plus tard)**

- Les filtres semaine, 15 jours, mois et « choisir un mois » côté boutique : **dessinés et
  grisés** dès l'étape 1, inactifs.
- Le classement des boutiques et le chiffre de chaque boutique dans la liste du gérant.
- Ces trois points demandent un résumé par jour tenu par le serveur (§4, approche 1), à
  décider une fois les écritures quotidiennes mesurées.

**Anti-objectifs — ce qui serait un échec même si « ça marche »**

- **Un chiffre faux.** En particulier un double comptage entre une non terminée et sa
  ligne validée, ou un règlement compté comme une opération (§6).
- **Faire exploser le quota gratuit** (≈ 600 lectures par boutique et par jour, 50 000
  pour la flotte ; `docs/rester-dans-le-quota-gratuit.md`). Le tableau de bord de la
  caissière ne doit coûter **aucune** lecture.
- **Faire attendre la caissière** (mémoire : local d'abord, messages courts). L'écran
  s'affiche sur ce que le téléphone a déjà, hors connexion compris.

## 3. Contraintes

- Budget Firestore : lire un mois d'opérations brutes coûterait ≈ 1 800 lectures par
  ouverture (≈ 60 opérations par boutique et par jour). Exclu.
- Écritures : ≈ 17 600 par jour estimées à pleine adoption pour un quota de 20 000
  (`rester-dans-le-quota-gratuit.md` §B1). L'étape 1 n'ajoute **aucune** écriture.
- Aucun déploiement par un agent (`AGENTS.md`). Index Firestore, règles et front sont
  déployés par l'utilisateur.
- Interface : `DESIGN.md` ; jetons existants de `src/index.css` ; aucune dépendance
  nouvelle.

## 4. Approches considérées

1. **Résumé par jour tenu par le serveur à chaque écriture d'opération** (déclencheur
   sur `clients/{storeId}/history` et `drafts`). Toujours juste, ≈ 30 lectures pour un
   mois, mais ≈ +1 écriture par opération, une function de plus, un rattrapage des mois
   passés. **Retenue pour l'étape 2.**
2. **Résumé figé chaque nuit.** Peu d'écritures, mais faux dès qu'une opération d'un jour
   passé change — et elles changent : une non terminée réglée trois jours plus tard garde
   son `createdAt` d'origine (`storeTransactionCommand.js:378`, `:430`). **Écartée.**
3. **Rien côté serveur.** La caissière calcule sur sa mémoire (gratuit, hors ligne) ; le
   gérant agrège côté Firestore (`getAggregateFromServer`, ≈ 1 lecture par millier de
   documents) pour les totaux, et lit une boutique quand il l'ouvre. Les classements
   sur une période longue sont impossibles sans tout lire. **Retenue pour l'étape 1**,
   limitée à « aujourd'hui » côté boutique, par choix de l'utilisateur : économiser le
   quota d'abord.

## 5. Ce qui a été décidé

### 5.1 Déjà fait (même branche, non commité)

- Le tableau de bord a sa propre adresse, `/tableau-de-bord` (`DASHBOARD_PATH`).
- Nouvel axe de profil `storeWorkspace.landing` : C2EGF arrive sur Transactions, le
  tableau de bord est dans la rangée. `/` (adresse du raccourci PWA) redirige toujours
  vers l'arrivée. Tests TC-480 et cinq tests mis à jour.

### 5.2 Écran de la caissière (`/tableau-de-bord`)

Maquette validée : `tableau-caissiere-v3.html`. De haut en bas :

1. **En-tête** : « Tableau de bord », la date en clair (« Mardi 15 décembre, mis à jour à
   14 h 20 »), et à droite un contrôle segmenté : Aujourd'hui (actif), Semaine,
   15 jours, Mois, Choisir un mois (grisés, inactifs).
2. **La journée**, un seul panneau en deux zones :
   - à gauche : « Chiffre d'affaires » et son montant, le seul gros chiffre de l'écran ;
     dessous, **la signature** : une barre partagée dépôts (vert `inflow`) / retraits
     (brun `outflow`), longueurs proportionnelles aux montants, 2 px d'écart ; dessous,
     de chaque côté : pastille + « Dépôts » / « Retraits », montant, « N opérations » ;
   - à droite, sur `surface-2` : « Agents servis » (nombre d'agents différents) et
     « Plus grosse opération » (« Dépôt de 250 000 F », « SOUDRE Assiata, à 10 h 12 »).
3. **Activité heure par heure** : barres en miroir, dépôts au-dessus de l'axe, retraits
   en dessous, en **nombre d'opérations** ; l'heure en cours marquée (« 14 h, en
   cours »), les heures à venir en pointillés ; l'heure la plus chargée étiquetée
   (« 9 opérations ») et redite en phrase sous le graphique. Légende écrite
   (« Dépôts, au-dessus » / « Retraits, en dessous »). Le détail en francs au survol
   **et au focus clavier**.
4. **Classements**, rangés par sens de l'argent : un panneau « Dépôts », un panneau
   « Retraits », chacun avec deux listes de 5 : « Les plus gros montants » et « Le plus
   d'opérations ». Rang, nom, valeur à droite, fine barre proportionnelle au premier.

Retiré : Balance, Couverture, Décrochages, Concentration, Volume 14 jours, Portefeuille,
Commerciaux, Derniers agents enrôlés. Écartés après proposition : moyenne par opération,
non terminées et reste dû.

Téléphone : même ordre en une colonne ; le contrôle segmenté défile de côté ; les deux
faits de droite passent sous la barre, côte à côte.

### 5.3 Espace gérant

Maquette validée : `vue-gerant.html`, option B.

- **Troisième onglet en pied, « Tableau de bord »** (`ADMIN_NAV_ITEMS`), à côté de
  Clients et Boutiques. L'arrivée du gérant reste Clients.
- **Totaux du réseau** en haut : même dessin que la journée de la caissière (chiffre
  d'affaires, barre partagée, dépôts et retraits en montant et en nombre), avec
  « Aujourd'hui » / « Choisir un mois » (six derniers mois, comme la carte actuelle).
- **Liste des boutiques** dessous, avec recherche ; chaque ligne ouvre
  `/admin/tableau-de-bord/:storeId`.
- **Une boutique ouverte** : l'écran de la caissière (§5.2), pour aujourd'hui, avec
  « ‹ Toutes les boutiques » et le nom de la boutique.
- La carte « Chiffre d'affaires du réseau » **quitte l'onglet Boutiques** pour ce nouvel
  onglet (voir §6.5 : sa définition change, deux chiffres différents ne doivent pas
  coexister).

## 6. La règle de calcul (cœur du chantier)

### 6.1 Ce qui compte

Une opération compte si :

- son `type` est `Dépôt` ou `Retrait` pour les colonnes dépôts / retraits ;
- son `statut` n'est ni `Annulée` ni `Supprimée` ;
- elle est **validée** (ligne de `clients/{storeId}/history`) **ou non terminée** (fiche
  de `clients/{storeId}/drafts`) — décision de l'utilisateur ;
- son `createdAt` tombe dans la journée d'exploitation (`getBusinessDayBounds`, fuseau
  du profil).

**Chiffre d'affaires** : même définition que `chiffreAffairesService.js` (toutes les
opérations, moins `TYPES_HORS_CA` — Ravitaillement, Retour, Clôture, Remb. siège,
Transfert argent — moins `Annulée` / `Supprimée`), **étendue aux non terminées**. Pour
C2EGF (types `Dépôt`, `Retrait`) il vaut dépôts + retraits. Si un autre type apparaît
un jour, la barre gagne un troisième segment « Autres » nommé en clair, plutôt que de
le perdre en silence (*décision prise pendant la conception*).

**Montant compté** : le champ `montant`, c'est-à-dire le montant complet de
l'opération. Jamais `paidAmount`, `settlementAmount`, `remainingAmount` ni une tranche.

### 6.2 Pourquoi il n'y a pas de doublon — vérifié dans le code

| Situation | Ce que fait le serveur | Conséquence |
|---|---|---|
| Non terminée validée | `validateDraft` écrit la ligne d'historique **et** supprime le brouillon dans la même transaction (`storeTransactionCommand.js:875-876`). La ligne reprend `...draft`, donc le même `montant` et le même `createdAt` (`:430`). L'identifiant peut changer (`:856-857`). | Jamais les deux en base. Le total ne change pas à la validation. |
| Règlement par tranches, encaissement, remboursement | Écrits dans la sous-collection `drafts/{id}/settlements` puis `history/{id}/settlements` (`tranche.js:159`, `:230`), jamais comme ligne d'opération. Le solde final crée l'historique **sous l'identifiant du brouillon** (`tranche.js:64`). | Ne sont jamais comptés. |
| Correction d'une ligne validée | Nouvelle ligne écrite, ancienne **supprimée** (`t.delete`, `:1081`), `createdAt` d'origine conservé. | Une seule ligne, au bon jour. |
| Opération rouverte | Ligne remise en brouillon avec son `createdAt` (`:378`). | Une seule fiche. |

### 6.3 Sur le téléphone de la caissière

Le tableau de bord lit **exactement les listes que montre l'écran Transactions** : la
valeur de `useTransactions()` (`affichees.nonTerminees` et `affichees.historique`, après
application de la file d'envoi, `transactions.jsx:460`, `:883-884`). Conséquences :

- les opérations saisies hors connexion et pas encore parties comptent déjà ;
- une validation faite hors connexion déplace la ligne localement sans la dupliquer ;
- déduplication par identifiant (comme `useAllTransactions`) en filet de sécurité ;
- filtre par `createdAt` du jour : les non terminées des jours précédents, présentes
  en mémoire, ne comptent pas aujourd'hui ;
- la mémoire contient aussi l'historique d'une période consultée dans Historique : le
  filtre par jour l'écarte.

Coût : **0 lecture**. Fonctionne hors connexion.

### 6.4 Côté gérant

- **La liste des boutiques** : `lireBoutiquesActives()` (`dealerService.js`), déjà
  utilisée par l'onglet Boutiques, sans les soldes ; ≈ 1 lecture par boutique active à
  l'ouverture de l'onglet (*décision prise pendant la conception*).
- **Une boutique ouverte** : lecture de son historique et de ses brouillons du jour
  (`createdAt` dans la journée), ≈ 60 à 80 lectures. Même fonction de calcul que la
  caissière (§9).
- **Totaux du réseau** : agrégations Firestore (`count` et `sum('montant')`) en
  collection-group sur `history` **et** `drafts`, par type, moins `Annulée` /
  `Supprimée`, par inclusion-exclusion comme `chiffreAffairesService.js`. Quelques
  dizaines de lectures, jour ou mois. Les règles le permettent déjà
  (`firestore.rules:659-666`, `isSystemManager()`). **Nouveaux index composites**
  collection-group sur `drafts` à prévoir dans `firestore.indexes.json`, à déployer
  par l'utilisateur.
- **Limite acceptée** : les agrégations `history` et `drafts` ne sont pas atomiques. Une
  validation qui tombe entre les deux requêtes (quelques millisecondes) peut être
  comptée deux fois ou pas du tout, sur ce seul affichage. Même parti que
  `chiffreAffairesService.js` (« total négatif — assumé, pas masqué ») ; un
  rafraîchissement corrige.

### 6.5 Changement de définition côté gérant

La carte actuelle « Chiffre d'affaires du réseau » ne compte que l'historique. Avec la
règle de l'utilisateur, elle compte aussi les non terminées, donc **son chiffre va
monter**. C'est voulu ; c'est pourquoi la carte déménage (§5.3) plutôt que de coexister
avec un second chiffre différent.

## 7. Tous les états (DESIGN.md §10)

- **Vide** (aucune opération aujourd'hui) : « Aucune opération aujourd'hui pour
  l'instant. » Le chiffre d'affaires affiche 0 F, la barre est vide (grise), le
  graphique garde son axe, les classements disent « Personne pour l'instant ».
- **Clairsemé** : moins de 5 agents dans un classement, la liste est courte, sans lignes
  vides.
- **Chargement** : caissière, sur ce qui est en mémoire, sans attente ; gérant, « Lecture
  en cours… » comme la carte actuelle.
- **Hors connexion** : caissière, rien ne change ; gérant, totaux du réseau « Hors
  connexion : les totaux reviendront avec le réseau », boutique ouverte depuis le cache
  s'il y en a un.
- **Erreur** (gérant) : « Chiffre indisponible » + Réessayer ; jamais un 0 à la place
  d'un échec (principe de `PatronBoutiques.jsx`).
- **Filtres grisés** : `disabled`, nom accessible « Semaine, bientôt disponible ».
- **Noms longs** : coupés avec « … » dans les classements, nom complet au survol et dans
  le nom accessible.
- **Changement de jour** : à minuit d'exploitation l'écran repart à zéro (même horloge
  que `useTodayTransactions`).

## 8. Accessibilité et design

- Couleurs : `inflow` / `outflow` validés au script dataviz (contraste ≥ 3:1, ΔE
  daltonien 7,5) : légal **seulement** avec un second codage, ici la position (au-dessus /
  en dessous) et la légende écrite. Les textes restent en `ink` / `ink-muted`, jamais
  dans la couleur de série.
- Chiffres tabulaires partout ; « F » après les montants ; heures « 10 h 12 ».
- Le graphique a une alternative textuelle (liste lisible par lecteur d'écran des
  heures et de leurs nombres) ; chaque colonne est atteignable au clavier.
- Pas de dégradé, pas de cartes identiques, pas de majuscules espacées en étiquette ;
  panneaux `surface` à bord `line`, rayon 12 px, sans ombre.

## 9. Laissé au constructeur

- Une **fonction pure** de calcul (`src/utils/…`) : (lignes, bornes du jour) → totaux,
  série horaire, classements, agents servis, plus grosse opération. Partagée par la
  caissière et la boutique ouverte côté gérant. **Tests d'abord**, au minimum :
  validation non terminée → validée (total inchangé, pas de doublon) ; tranches et
  remboursements ignorés ; correction ; `Annulée` / `Supprimée` exclues ; types hors CA
  exclus ; non terminée d'hier exclue ; opération en file d'envoi comptée ; même
  identifiant dans les deux listes compté une fois ; égalités dans les classements
  (montant puis nom).
- Plage horaire du graphique : de la première heure d'activité (au plus tard 7 h) à la
  dernière (au moins 19 h) — *décision prise pendant la conception*.
- Clé d'un agent dans les classements : `clientId`, nom affiché `client`.
- Écoute ou lecture unique pour la boutique ouverte côté gérant ; bouton
  « Actualiser » s'il s'agit d'une lecture unique.
- Graphique en HTML/CSS ou avec Recharts déjà installé, sans dépendance nouvelle.
- Composants devenus orphelins (`Balance`, `ReseauCards`, `FluxChart`, `Commerciaux`,
  `LastClientsTable`, `useReseauStats`, `useDashboardData`, `preview.jsx`) : suppression
  selon la procédure d'`AGENTS.md` (import statique et dynamique, scripts, usage
  métier, tests avant/après), dans un lot séparé du changement de comportement.
- Assistant : décrire `accueil` (`src/lib/ia/destinations.js`) selon le nouveau contenu.
- Tests du shell patron (TC-266, TC-271) à ajuster au troisième onglet et au
  déménagement de la carte.

## 10. Déploiement (par l'utilisateur)

1. Index Firestore collection-group sur `drafts` (avant le front, sinon les totaux du
   réseau échouent : « Chiffre indisponible »).
2. Front (push de la branche, Preview puis Production).

Aucune function nouvelle à l'étape 1.

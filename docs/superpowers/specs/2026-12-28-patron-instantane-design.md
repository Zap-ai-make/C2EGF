# L'espace patron, instantané — conception

Demande de l'utilisateur (28 décembre 2026) : rendre l'espace patron, installé
sur le téléphone, aussi proche que possible d'une app native. « À chaque
ouverture ça prend un peu plus de temps à tout charger, recalculer, pourtant dans
l'espace boutique c'est de façon instantanée […] on ne doit pas tout charger à
chaque fois. » Les quatre points ci-dessous ont été validés, y compris
l'affichage des derniers chiffres avant la vérification du compte.

## Pourquoi c'est lent (causes vérifiées)

1. **La connexion attend Google.** `getAuth()` branche le résolveur des fenêtres
   de connexion Google. Sur mobile, le SDK charge `apis.google.com/js/api.js`
   AVANT de dire qui est connecté, et Firestore attend cette réponse. Mesuré
   avec un réseau simulé (script Google 3 s, API 300 ms) : téléphone 3 685 ms ;
   sans le résolveur, 459 ms. L'application n'ouvre jamais de fenêtre Google.
2. **Une chaîne d'attentes** : compte, puis profil au serveur, puis le code de la
   page, puis la confirmation des 84 boutiques, puis leurs soldes.
3. **Rien n'est gardé.** Chaque onglet tient ses chiffres dans un `useState` :
   changer d'onglet démonte la page, y revenir relit tout.
4. **Trop de calculs** : 54 agrégations à chaque ouverture du tableau de bord, et
   toutes les non terminées du réseau relues par `listOutstandingDrafts` à
   chaque ouverture des Boutiques.

L'espace boutique est instantané parce que ses écoutes restent ouvertes pour
toute la session et que ses écrans lisent la mémoire.

## Ce qui change

### 1. Ouverture immédiate

- `config/firebase.js` : `initializeAuth` avec les persistances de `getAuth`
  (IndexedDB, puis localStorage, puis sessionStorage), sans résolveur. Mêmes
  persistances, donc les sessions ouvertes restent ouvertes.
- `services/reservePatron.js` : la **réserve**, dans `localStorage`. Elle garde
  la session du patron (identifiant, nom, rôle — jamais un jeton) et les derniers
  chiffres de chaque écran.
- `AuthContext` part de cette session gardée : l'espace s'affiche tout de suite,
  la vérification suit.

| La vérification répond | L'écran |
|---|---|
| même compte, profil valide | rien ne bouge, le profil est mis à jour |
| réseau absent ou en panne | on garde l'affichage |
| déconnecté, compte inactif, rôle changé, refus | tout est effacé du téléphone, puis page de connexion ou accès bloqué |

Seul le rôle `system_manager` a une session gardée. Les règles Firestore restent
le seul contrôle d'accès : une session gardée falsifiée n'affiche qu'une coquille
vide.

### 2. Les boutiques en direct

`services/reseauEnDirect.js` : une seule source pour l'espace patron, vivante
tant qu'une page la lit.

- Trois écoutes : boutiques actives (déjà partagée), soldes, non terminées. Les
  règles autorisent déjà `system_manager` : rien à déployer.
- **Une réponse du cache de Firestore n'est jamais servie comme un total** tant
  que le serveur n'a pas confirmé une première fois : ce cache peut ne contenir
  que les non terminées d'une boutique. En attendant, l'écran montre la réserve.
- Le crédit et les retraits sont calculés sur le téléphone avec les règles de
  `aggregateOutstandingDrafts` ; un test passe le même jeu aux deux.
- L'écran dit toujours d'où viennent les chiffres : « En direct », « Chiffres de
  14 h 05 · mise à jour… », « Hors connexion : chiffres de 14 h 05 ».
- L'heure de référence des « 24 h » est celle de l'ouverture des écoutes : une
  boutique peut devenir active sous les yeux du patron, jamais l'inverse.
- Les écoutes se ferment 30 s après le passage en arrière-plan, et à la
  déconnexion.
- La fenêtre « Crédit » lit les lignes déjà en mémoire. Si l'écoute n'a pas
  encore répondu, elle lit la boutique seule, comme avant.

### 3. Tableau de bord, journée, clients, historique

- **Totaux du jour** : 27 agrégations sur `history`. La part des non terminées
  vient de l'écoute, lue 1 s après les agrégations (ordre `history` puis
  `drafts` conservé : une validation peut manquer un instant, pas compter
  double). Sans écoute, les 54 agrégations d'avant. Relus au plus toutes les
  2 minutes, seulement si le réseau a bougé et si l'écran est visible.
- **Journée d'une boutique** : dernière journée connue affichée tout de suite,
  puis une écoute sur la journée, tant que la page est ouverte.
- **Clients** : l'écoute de l'annuaire est partagée et gardée 5 minutes après
  avoir quitté l'onglet. L'annuaire est préparé au repos après l'ouverture.
- **Historique d'un client** : la première page des 20 derniers clients ouverts
  reste en mémoire ; elle s'affiche tout de suite, puis se met à jour.
- **Un chiffre du jour d'hier ne s'affiche jamais sous « Aujourd'hui ».**

### 4. Sensation d'app native

- Les trois onglets restent montés (`Activity`) : saisie, position et contenu
  gardés, sans écran vide.
- Pas de rechargement en tirant vers le bas, pas de halo au toucher, pas de délai
  de double toucher, marges des bords de l'écran.
- Au lancement, l'en-tête et les onglets s'affichent à la place du disque qui
  tourne. Le code des pages est préchargé.

## Ce qui ne change pas

- Aucune fonction, règle ni index à déployer.
- Les espaces boutique et dealer. Le point 1 touche la connexion de tous : la
  conservation des sessions est testée.
- « Inconnu » ≠ 0 ; « … » en lecture ; « — » en échec ; jamais « 0 F » pour un
  chiffre qu'on n'a pas.

## Coût

Voir `docs/rester-dans-le-quota-gratuit.md` §A12.

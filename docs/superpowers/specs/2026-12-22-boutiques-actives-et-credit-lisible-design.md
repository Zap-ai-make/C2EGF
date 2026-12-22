# Boutiques actives, crédit lisible, et le chiffre d'affaires qui revient — conception

Chantier 6 de l'espace patron. Maquette validée au format téléphone :
https://claude.ai/artifact/1dhrP2kMLEfyQZ9ggTsKxu. L'utilisateur l'a validée avec
trois réponses :
- « une boutique inactive ne compte pas, on ne prend aucune de ses données » ;
- retirer la phrase « 7 boutiques sans mouvement… » : la rubrique « Sans
  mouvement depuis 24 h » suffit ;
- « le chiffre d'affaires global ne marche pas, c'est marqué indisponible tout
  le temps ».

## Pourquoi

Le patron est âgé et ne se sert de l'espace que sur téléphone. Trois problèmes :

- **Les fenêtres « Crédit » et « Retraits non payés » ne se lisent pas d'un coup
  d'œil** : il faut 5 à 6 s pour comprendre qui doit à qui.
- **Les sommes du réseau sont faussées** par les boutiques qui n'utilisent pas le
  logiciel : leurs soldes restent figés et gonflent le stock et les espèces.
- **Le chiffre d'affaires du réseau dit « Chiffre indisponible » en permanence.**

## Ce qui change

### 1. Les fenêtres « Crédit » et « Retraits non payés »

Tout est en haut, et en couleur :

- **Un en-tête** : une tuile d'icône (flèche entrante bleue pour le crédit,
  flèche sortante brune pour les retraits), le titre, le nom de la boutique, et
  « Fermer ».
- **Un bandeau de couleur** — bleu pour le crédit, brun pour les retraits, les
  couleurs des pastilles des cases. Il porte :
  - une phrase qui dit qui doit à qui : « 4 agents doivent à la boutique »
    (« 1 agent doit à la boutique ») ou « La boutique doit payer 2 agents » ;
  - le total, en très gros ;
  - deux pastilles : « N en retard » (blanche, texte rouge) et « N récents ».
    Une pastille à zéro ne s'affiche pas.
- **Deux groupes**, d'abord « En retard » en rouge, puis « Récents ». Un groupe
  vide ne s'affiche pas.

| Fenêtre | « En retard » au-delà de | Pourquoi |
|---|---|---|
| Crédit | 1 jour | le seuil d'ambre actuel |
| Retraits non payés | 2 h | là où le badge de paiement devient « Mauvais » (`BORNES_BADGE_MS[2]`) |

- **Une carte par agent** :
  - une barre de couleur à gauche (rouge en retard, sinon la couleur de la
    fenêtre) ;
  - le nom ;
  - « Code X · N opérations » ;
  - le montant à droite ;
  - l'ancienneté dans une pastille (« 2 jours », « 5 h », « 40 min »), rouge
    en retard, grise sinon.

Les règles de lecture, de regroupement et de total ne changent pas (chantier 5).
Les états ne changent pas non plus : lecture, échec, hors connexion, liste vide,
opérations illisibles.

### 2. Seules comptent les boutiques qui ont travaillé ces dernières 24 h

**Le signal, sans lecture de plus.** Une boutique a travaillé si son document
`clients/{id}/networkBalances/current` a été réécrit il y a moins de 24 h
(`updatedAt`). Chaque opération (`add`, encaisser, annuler, ravitailler…) le
réécrit. L'onglet Boutiques lit déjà ce document : `listNetworkCaisses` rend en
plus `derniereActivite` (une `Date` ou `null`) pour chaque caisse. Le dealer, qui
lit la même liste, n'en fait rien : son écran ne change pas.

**Le bilan du réseau.** Il ne prend AUCUNE donnée d'une boutique inactive :
stock, espèces, crédit et retraits non payés. Le crédit et les retraits viennent
de `parBoutique` (la callable), filtré sur les boutiques actives.

- À côté du titre, une pastille verte « 80/87 boutiques » : les boutiques
  actives sur les boutiques en service.
- Dessous, une ligne : « Comptées : les boutiques qui ont travaillé ces
  dernières 24 h ».
- La phrase « 7 boutiques sans mouvement… » n'existe pas.

**La liste des boutiques.**

- D'abord les boutiques actives, par nom.
- Puis la rubrique « Sans mouvement depuis 24 h (7) », en ambre, avec les
  boutiques inactives par nom. Leurs cartes sont grisées (bordure pointillée,
  montants en gris) et portent « Rien depuis 3 jours » (« Rien depuis 1 jour » ;
  « Aucun mouvement » si la date manque).
- La recherche filtre les deux groupes.
- Les cases « Crédit » et « Retraits » d'une carte inactive s'ouvrent toujours.

**L'heure de référence** est celle de la lecture (`charger()`), pas une horloge
qui tourne : une boutique ne change pas de groupe pendant que le patron regarde.

### 3. Le tableau de bord

- La carte « Aujourd'hui » porte la même pastille « 80/87 boutiques » à la place
  de « tout le réseau ». Elle lit `listNetworkCaisses` à l'ouverture, soit ≈ 90
  lectures.
  - En lecture : « … ».
  - Échec : retour à « tout le réseau ». Le chiffre d'affaires ne dépend pas de
    ce compte.
- **Le chiffre d'affaires, les dépôts et les retraits ne changent pas de calcul.**
  Une opération d'aujourd'hui réécrit le document des soldes de sa boutique, et
  « aujourd'hui » tient dans les dernières 24 h. Une boutique inactive n'a donc
  aucune opération du jour, et elle compte déjà 0.

### 4. « Chiffre indisponible » : les index des sommes

**La cause.** Firestore calcule une somme (`sum()`) en parcourant un index. Il
faut donc un index qui contient les champs filtrés ET le champ sommé ; à défaut,
la requête échoue (`failed-precondition`). Nos index du total du réseau couvrent
`createdAt`, `type` et `statut`, mais pas `montant`. L'émulateur des tests
n'applique aucun index, d'où une suite verte et une production en échec.

**La même cause frappe la carte « Paiement des retraits et banque »** de la page
d'une boutique : `sum('statsMesure.ms')` et `sum('passageBanque.depot')`.

**Les index à ajouter** (`firestore.indexes.json`) :

| Portée | Groupe | Champs (tous ASCENDING) |
|---|---|---|
| COLLECTION_GROUP | `history` | `createdAt`, `montant` |
| COLLECTION_GROUP | `history` | `statut`, `createdAt`, `montant` |
| COLLECTION_GROUP | `history` | `type`, `createdAt`, `montant` |
| COLLECTION_GROUP | `history` | `type`, `statut`, `createdAt`, `montant` |
| COLLECTION_GROUP | `drafts` | les quatre mêmes |
| COLLECTION | `history` | `statsMesure.type`, `statsMesure.jour`, `statsMesure.ms` |
| COLLECTION | `history` | `passageBanque.jour`, `passageBanque.depot` |
| COLLECTION | `drafts` | `passageBanque.jour`, `passageBanque.depot` |

Un test (TC-562) vérifie, pour chaque forme d'agrégation que l'app pose
(`requetesTotaux`, `requetesBoutique` du jour), qu'un index de la bonne portée
contient ses champs d'égalité, son champ d'intervalle et son champ sommé. Un
index qui manque fait échouer la suite, au lieu de la production.

**Le déploiement** est fait par l'utilisateur : `firestore:indexes` seul, dans le
guide `docs/deployer-les-functions.md` §28. Pas de function, pas de règle.

**Si l'erreur n'était pas là**, la console du navigateur le dira : `[totauxReseau]
agrégat indisponible` y écrit déjà l'erreur exacte. Un index Firestore manquant y
donne même le lien qui le crée.

## Approches

1. **Retenue — des index qui contiennent le champ sommé.** Le total reste une
   somme calculée par Firestore, ≈ 60 lectures, et le compte des boutiques
   actives vient du document de soldes déjà lu.
2. **La somme des chiffres d'affaires de chaque boutique, lus un à un.** C'est la
   suggestion de l'utilisateur, au sens littéral. Écartée : il faudrait lire la
   journée de chaque boutique (≈ 70 documents × 87 ≈ 6 000 lectures à chaque
   ouverture), soit plus que le quota d'une journée de patron. Le calcul actuel
   EST déjà cette somme, faite par Firestore ; il ne lui manque que l'index.
3. **Un résumé du jour tenu par le serveur, boutique par boutique.** Écarté pour
   ce chantier : il toucherait tous les chemins d'écriture (saisie, encaisser,
   annuler, corriger, rouvrir, corbeille) et exigerait un déploiement de
   functions et un rattrapage.

## Ce qui ne change pas

- Le dealer.
- La caissière.
- Les règles et les functions.
- La définition du chiffre d'affaires.

## Laissé au constructeur

- Les noms des fonctions.
- La forme exacte des tests.
- La place des sous-composants.

Il suit les motifs du dépôt : les trois états jamais confondus avec zéro,
`vivant` contre les réponses en retard, et `Dialog` (variantes `bas` et
`fermerEnClair`).

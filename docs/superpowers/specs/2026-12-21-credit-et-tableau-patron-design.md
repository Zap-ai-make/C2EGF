# Le crédit d'une boutique, et un tableau de bord épuré — conception

Chantier 5 de l'espace patron. Maquette validée au format téléphone :
https://claude.ai/artifact/Yaj7UTQd6fpa6Jji9cjGXj (« oui tout va bien », avec un
ajout : le nombre de dépôts et de retraits sous leurs montants).

## Pourquoi

Le patron est âgé, peu familier du numérique, et ne se sert de l'espace que sur
téléphone. Il veut « comprendre en un coup d'œil tout son business »
(mémoire `espace-patron-telephone-seulement`). Ce chantier :

- répond à la question qu'il se pose devant une case « Crédit » : **chez qui ?** ;
- lui permet d'appeler une boutique d'un geste ;
- vide le tableau de bord de tout ce qui n'est pas le total du jour ;
- range la moyenne des paiements de retrait et les passages à la banque dans la
  page de chaque boutique, là où il les cherche.

## Ce qui change

### 1. Onglet Boutiques

**Crédit et Retraits non payés s'ouvrent.** Sur chaque carte, les deux cases
deviennent des boutons, avec une flèche « › ». Toucher « Crédit » ouvre une
fenêtre par le bas de l'écran :

- en titre, « Crédit » ; dessous, « <NOM DE LA BOUTIQUE> · dépôts non terminés » ;
- un grand bouton « Fermer » (48 px), en haut à droite ;
- une ligne de total : « 4 agents » et le montant ;
- une ligne par agent :
  - à gauche, son nom et « Code 45441020 » ;
  - à droite, ce qui reste dû et « depuis 2 jours » ;
  - les plus anciens en premier ;
  - l'ancienneté en ambre au-delà de 24 h.

« Retraits non payés » ouvre la même fenêtre, titrée « Retraits non payés »,
sous-titre « <NOM> · retraits à payer ».

**Les règles sont celles de la case**, c'est-à-dire de la callable
`listOutstandingDrafts` (`aggregateOutstandingDrafts`) :

- ce qui est compté : les opérations non terminées de la boutique
  (`clients/{storeId}/drafts`) ;
- ce qui est écarté : le remboursement au siège, le transfert d'argent et
  l'opération en banque ;
- le montant d'une opération : `remainingAmount`, sinon `montant` ;
- le sens : le type normalisé (sans accents, en minuscules), `depot` ou `retrait`.

Le total de la fenêtre est donc celui de la case, à l'instant de la lecture.

**Une ligne par agent.** Ses opérations sont additionnées et son ancienneté est
celle de la plus vieille. Quand il en a plusieurs, la ligne le dit :
« Code 45441020 · 2 opérations ». L'agent est reconnu par `clientId`, sinon son
`code`, sinon son nom, sinon l'opération seule.

**Ce que la fenêtre dit quand elle n'a pas de liste.**

| Situation | Ce que la fenêtre affiche |
|---|---|
| Lecture en cours | « Lecture en cours… » |
| Échec de la lecture | « La liste n'a pas pu être lue », avec Réessayer |
| Liste lue, vide | « Rien en attente » |
| Lue depuis l'appareil, sans réseau | La liste, et le bandeau « Hors connexion : liste gardée sur cet appareil. » |
| Lue depuis l'appareil, vide | « Hors connexion : la liste n'a pas pu être lue. » |

Une opération dont le montant est illisible n'entre pas dans le total, et une
phrase le dit : « 1 opération sans montant lisible n'est pas comptée ». Jamais
un total faux en silence.

**Coût.** Les opérations non terminées de cette boutique sont lues au moment où
le patron touche la case : une lecture par opération, quelques dizaines au plus.
Rien n'est lu à l'ouverture de l'onglet. Aucune règle ni function ne change :
`firestore.rules` (`/{path=**}/drafts/{docId}`) autorise déjà le gérant
système, et la journée d'une boutique lit déjà ce chemin.

**L'appel.** À côté de « Flotte 70 44 55 66 », un rond vert de 44 px avec
l'icône d'un téléphone. C'est un lien `tel:70445566` : le téléphone ouvre son
composeur, et l'application reste ouverte derrière.

- Nom pour le lecteur d'écran : « Appeler la flotte 70 44 55 66 ».
- Le lien n'existe que si le numéro a ses 8 chiffres (`/^\d{8}$/`, le format
  du serveur, `functions/src/boutiques/numeros.js`).

### 2. Tableau de bord

**Une carte épurée.** Elle porte « Aujourd'hui » en titre et « tout le réseau »
à droite. Trois lignes, le libellé à gauche et le montant à droite :

| Ligne | Montant | Sous le montant |
|---|---|---|
| Chiffre d'affaires | en grand | rien |
| Dépôts, pastille verte | grand | « 612 dépôts » (« 1 dépôt », « 0 dépôt ») |
| Retraits, pastille brune | grand | « 431 retraits » |

Le chiffre d'affaires est la somme de celui des boutiques. Le service existant
le calcule déjà ainsi : `totauxReseau`, avec la même règle que la journée d'une
boutique (`constants/chiffreAffaires.js`, partagé).

Ce qui disparaît de la carte :

- la barre partagée ;
- « N opérations » ;
- « Aujourd'hui » et « Choisir un mois… ».

Les quatre états restent, et aucun ne ressemble à un zéro :

- lecture en cours ;
- chiffre indisponible, avec Réessayer ;
- total incomplet, avec Réessayer ;
- hors connexion.

**Toujours aujourd'hui.** La journée d'exploitation, qui passe au lendemain à
minuit si l'écran reste ouvert (`usePeriodeReseau`, sans son choix de mois).

**Dessous :**

- la recherche « Chercher une boutique » ;
- la liste des boutiques, une ligne de 56 px par boutique, triée par nom :
  - le nom et un chevron ;
  - le tout est un lien vers `/admin/tableau-de-bord/<id>`.

Ce qui disparaît sous la carte :

- les colonnes « Moyenne des paiements de retrait » et « Banque » ;
- la ligne « Tout le réseau » ;
- « Classer » ;
- « Actualiser ».

Ouvrir le tableau de bord ne coûte plus que les totaux. Avant, il coûtait aussi
≈ 500 lectures pour 84 boutiques.

### 3. La page d'une boutique

**La rangée de période grisée disparaît** côté patron. La caissière la garde :
même composant, valeur par défaut inchangée.

**Une nouvelle carte, entre le chiffre d'affaires et « Activité heure par
heure ».** Elle s'intitule « Paiement des retraits et banque » ; « Paiement des
retraits » seul si la banque n'est pas active au profil (`BANQUE_ACTIVE`).
Elle a deux lignes :

- **« Moyenne des paiements de retrait »** : la durée (`dureeLisible`) et son
  badge (`BadgeRemboursement`), ou « — » si aucun retrait n'a été mesuré ;
- **« Passages à la banque »** : le nombre, et dessous « 2 dépôts · 1 retrait »
  (`detailPassages`).

Elle porte sur la journée de cette boutique seule (`chiffresBoutique`, de 1 à 3
agrégations, ≈ 2 à 6 lectures). « Actualiser » la relit avec le reste de la
page. Ses états :

- lecture : « … » ;
- échec : « Indisponible », avec Réessayer ;
- hors connexion : « Hors connexion ».

## Ce qui ne change pas

- La caissière : son tableau de bord, sa rangée de période, ses classements.
- Le bilan du réseau et les montants des cases (la callable reste la source de
  la case ; la fenêtre ne réécrit pas la case).
- Les functions, les règles, les index : **rien à déployer côté serveur.**

## Approches

1. **Retenue — tout côté écran.** La fenêtre lit les opérations de la boutique
   touchée, et la carte de la boutique réutilise `chiffresBoutique` (chantier 3).
   Aucun déploiement de function, un coût payé seulement quand le patron le
   demande.
2. **Étendre `listOutstandingDrafts` pour qu'elle rende le détail par agent.**
   Écarté, pour trois raisons :
   - le détail de 84 boutiques transiterait à chaque ouverture de l'onglet ;
   - il faudrait un déploiement ;
   - on mélangerait un agrégat et des données nominatives que le dealer, son
     autre appelant, n'a pas à voir.
3. **Garder la carte paiement/banque du réseau en la repliant.** Écarté :
   l'utilisateur a demandé de la retirer du tableau de bord.

## Code devenu inutile

On le retire, preuve à l'appui (aucun importeur, suites vertes) :

- la carte des boutiques du chantier 3, sa mémoire (`memoireTableauReseau.js`),
  `chiffresReseau`, `resumerReseau`, `classerBoutiques`, `libelleDePeriode` et
  les tests qui ne portent que sur eux ;
- `derniersMois.js`, s'il n'a plus d'importeur.

`chiffresBoutique`, `requetesBoutique`, `combinerBoutique` et `detailPassages`
restent : la carte de la boutique s'en sert.

## Laissé au constructeur

- Les noms des composants et du service.
- L'emplacement des sous-composants.
- La forme exacte des tests.

Le constructeur suit les motifs du dépôt :

- les trois états, jamais un zéro ;
- `vivant` contre les réponses en retard ;
- `Dialog` pour la fenêtre : piège à focus, Échap, retour du focus. On y
  ajoute une variante « par le bas » et un bouton « Fermer » en toutes lettres,
  sans changer les fenêtres existantes.

# Statistiques du client et badges de remboursement — conception

```
Statut     : conception, en attente d'approbation
Date       : 2026-12-18 (brainstorming du même jour)
Branche    : feat/stats-clients, worktree ../c2egf-stats-clients (d'autres
             fenêtres travaillent dans c2egf.log)
Chantier   : 1 sur 3 — voir §2
```

---

## 1. Intention

Le gérant et les boutiques veulent des chiffres vrais sur chaque client (un
agent) pour mieux décider, en particulier avant de lui faire crédit. Un dépôt
laissé en non terminée, c'est un crédit : la boutique a envoyé l'unité, l'agent
doit l'argent. Le temps qu'il met à rembourser dit s'il est fiable.

Aujourd'hui, seule la page patron d'un client montre un chiffre, « Temps mis
avant remboursement » (`src/pages/admin/PatronHistoriqueClient.jsx`). C'est une
moyenne seule, arrondie au jour, et calculée sur les 50 lignes chargées : pas
sur tout l'historique.

## 2. Trois chantiers, dans cet ordre (accord de l'utilisateur, 2026-12-18)

1. **Ce document** — les statistiques du client et ses badges, pour le gérant
   et pour la boutique.
2. **La banque dans le formulaire de transaction** — une boutique dépose ou
   retire de l'argent à la banque, avec le sens inverse d'un dépôt ou d'un
   retrait d'agent. Touche aux soldes : conception et tests à part.
3. **Le tableau réseau du patron** — temps moyen de paiement des retraits par
   boutique, nombre de passages à la banque par boutique. Il a besoin des
   durées du chantier 1 et des lignes de banque du chantier 2.

## 3. Ce que l'utilisateur a décidé

- **Pour qui** : le gérant (rôle `system_manager`, espace patron) et la
  boutique (`store_admin`, `member`).
- **Remboursement** = un dépôt mis en non terminée puis encaissé en entier :
  durée moyenne, la plus longue, la plus courte.
- **Retrait payé** = un retrait mis en non terminée puis payé en entier par la
  boutique : les mêmes trois chiffres.
- **Boutiques** : le nombre de boutiques différentes avec lesquelles le client
  travaille, lu dans ses opérations.
- **Périodes** : 7 jours, mois, année.
- **Comment il rembourse** : espèces ou Orange Money.
- **Activité** : rythme par semaine. Pas d'alerte pour l'instant.
- **Badges**, sur la moyenne de remboursement :

  | Moyenne de remboursement | Badge |
  |---|---|
  | 0 à 30 min | Très bon |
  | 30 min à 1 h | Bon |
  | 1 h à 2 h | Moyen |
  | 2 h à 4 h | Mauvais |
  | plus de 4 h | Très mauvais |

- **Où vit le badge** : sur la fiche du client (page patron et panneau
  boutique) **et** dans le formulaire de transaction, à côté du client choisi.
- **Le coût** : toujours viser le quota gratuit. 15 lectures de plus par
  client ouvert, c'est trop ; un recalcul nocturne de l'annuaire aussi.
- **La voie retenue** : une fiche de statistiques par client, tenue par le
  serveur au moment du règlement (§6, approche D).
- Écarté : « ce qu'il doit maintenant » et les alertes.

## 4. Objectifs, non-objectifs, anti-objectifs

**Objectifs**

- Sur la fiche du client, pour 7 jours, 30 jours et 12 mois au choix :
  - remboursements : moyenne, plus court, plus long, nombre mesuré, répartition
    sur les cinq tranches du badge, part espèces / Orange Money ;
  - retraits payés : moyenne, plus court, plus long, nombre mesuré, répartition
    sur les mêmes cinq tranches ;
  - rythme : opérations par semaine.
- Le nombre de boutiques et le détail par boutique, sur tout l'historique.
- Le badge sur la fiche et dans le formulaire de transaction.
- Des chiffres sur **tout** l'historique, pas sur la page chargée.

**Non-objectifs**

- Le chantier 2 (banque) et le chantier 3 (tableau réseau) — §2.
- Les alertes, l'encours actuel du client.
- Un classement des clients entre eux.
- Le badge dans la liste des clients ou dans l'annuaire.

**Anti-objectifs — un échec même si « ça marche »**

- **Un chiffre faux.** En particulier : une correction comptée comme un
  remboursement de plusieurs jours (§7.3), une opération supprimée qui reste
  dans la moyenne ou dans le plus long, un règlement rejoué hors connexion
  compté deux fois.
- **Faire sortir du quota gratuit** (50 000 lectures et 20 000 écritures par
  jour pour la flotte, `docs/rester-dans-le-quota-gratuit.md`).
- **Faire attendre la caissière** : le formulaire ne bloque jamais sur le
  badge (mémoire : local d'abord, messages courts).
- **Toucher à l'argent** : aucun solde, aucun statut, aucun montant ne change.
  Les commandes de règlement écrivent une donnée de plus, rien d'autre.

## 5. Contraintes

- `AGENTS.md` : tests de caractérisation avant de toucher une règle métier ;
  pas de refactorisation dans le même lot qu'un changement de comportement ;
  émulateurs seulement ; aucun déploiement ni `git push` par un agent.
- **Aucune function nouvelle** : le quota CPU de la région compte chaque
  function (~20 au plus, `docs/deployer-les-functions.md`).
- **Ne jamais écrire dans `globalClients`** pour ces statistiques : toute
  écriture y déclenche `majAnnuaireClients`, qui réécrit une tranche de
  l'annuaire renvoyée en entier à chaque téléphone connecté.
- `functions/` ne peut rien importer de `src/` (déployé seul). Le badge et les
  calculs vivent côté serveur ; le front affiche ce qu'il reçoit.
- Les règles Firestore finissent par `match /{document=**} { allow read,
  write: if false; }` : une collection nouvelle est fermée au navigateur sans
  rien écrire. On le garde ainsi : seul l'Admin SDK lit et écrit.
- Interface : `DESIGN.md`, jetons existants de `src/index.css`, aucune
  dépendance nouvelle.

## 6. Approches considérées

- **A. Calcul à chaque ouverture par agrégations Firestore** (moyenne, comptes,
  `orderBy().limit(1)` pour plus court et plus long, sur un champ de durée noté
  sur chaque ligne). Toujours juste, mais ~15 lectures par fiche ouverte, et
  autant à chaque client choisi dans le formulaire. **Écartée par
  l'utilisateur : trop cher.**
- **B. Recalcul chaque nuit, copié dans l'annuaire.** Badge en retard d'un
  jour ; chaque tranche modifiée repart vers tous les téléphones (~6 000
  lectures chaque matin, 12 % du quota) ; une function planifiée de plus.
  **Écartée.**
- **C. Calcul local sur le téléphone de la boutique.** Gratuit, mais le
  téléphone ne connaît que les opérations récentes de SA boutique : un agent
  qui fait attendre trois autres boutiques serait « Très bon » ici.
  **Écartée.**
- **D. Une fiche de statistiques par client, tenue par le serveur au moment du
  règlement — retenue (« vas y », 2026-12-18).** Une lecture et une écriture
  de plus par règlement ; une lecture pour afficher le badge ; aucune
  function nouvelle.

## 7. Ce qui se mesure

### 7.1 Les définitions

- **Ligne mesurable** : une ligne d'historique qui passe de `drafts` à
  `history` réglée en entier, dont le type plié (`plierType`) vaut `depot` ou
  `retrait`, qui porte un `clientId`, et dont `validatedAt − createdAt > 0`.
- **Durée** = `validatedAt − createdAt`, en millisecondes. Les deux sont déjà
  l'instant de la caisse (`faitLe`) quand l'opération est faite hors
  connexion.
- **Remboursement** : ligne mesurable de type `depot`. **Retrait payé** : ligne
  mesurable de type `retrait`.
- **Jour et mois de la mesure** : ceux de `validatedAt`, au fuseau de la
  boutique (`Africa/Ouagadougou`, `STORE_TIME_ZONE`). Un remboursement compte
  le jour où il s'achève.
- **Mode** (remboursements seulement) : les montants par mode de règlement.
  Pour une ligne réglée par tranches, chaque tranche de `reglements` apporte
  son `montant` à son `mode`. Pour une ligne réglée d'un coup, `paymentMethod`
  et le montant réglé. `Cash` s'affiche « Espèces ». Une validation sans mode
  (« Valider » d'une non terminée, `directValidation`) va dans « non précisé ».

### 7.2 Ce qui ne se mesure pas

- Une opération validée d'un geste au formulaire : elle n'a pas de
  `validatedAt`, personne n'a attendu.
- Le remboursement au siège, le transfert d'argent, le ravitaillement et ses
  retours, la clôture : ce ne sont ni des dépôts ni des retraits d'agent.
- Une ligne sans `clientId` (« client non enregistré »).

### 7.3 La mesure voyage avec la ligne

Chaque ligne comptée porte sa mesure, dans le même document que le règlement
écrit déjà :

```
statsMesure: { type: 'depot'|'retrait', ms, jour: 'AAAA-MM-JJ', mois: 'AAAA-MM',
               modes?: { Cash: montant, 'Orange Money': montant, nonPrecise: montant } }
```

C'est la seule marque de « déjà comptée », et elle règle les cas difficiles :

- **Rejeu hors connexion** : une commande rejouée sort avant toute écriture
  (`commandeId`, chemins idempotents existants). La fiche de statistiques n'est
  mise à jour que si la ligne d'historique est réellement écrite.
- **Réouverture et correction** (`reopenHistory`, `correctHistory`, puis
  revalidation) : la ligne rouverte garde son `createdAt` d'origine. Sa
  revalidation mesurerait donc des jours qui n'ont jamais été un
  remboursement. Règle : `brouillonDeLigneRouverte` recopie `statsMesure` dans
  le brouillon ; une ligne qui arrive dans `history` **avec** `statsMesure` ne
  modifie pas les statistiques et garde sa mesure d'origine. Si la correction
  change le type (dépôt ↔ retrait), la mesure d'origine est retirée et rien
  n'est ajouté. Une ligne rouverte **sans** `statsMesure` (réglée avant la mise
  en service) porte `reopenedFromHistoryId` : son vrai temps de remboursement
  est perdu avec la ligne d'origine, elle n'est pas comptée.
- **Suppression et annulation** (`trashHistory`, `cancelHistory`, `trashDraft`
  d'un brouillon rouvert) : si la ligne porte `statsMesure`, sa mesure est
  retirée des statistiques (§8.3). Sans `statsMesure`, rien.

## 8. La fiche de statistiques

### 8.1 Forme

Collection `statsClients`, un document par `clientId`, écrit par le seul
serveur :

```
statsClients/{clientId}
  jours: {                         // 31 jours au plus
    'AAAA-MM-JJ': { depot: Compartiment, retrait: Compartiment }
  }
  mois: {                          // 13 mois au plus
    'AAAA-MM':    { depot: Compartiment, retrait: Compartiment }
  }
  majLe: serverTimestamp

Compartiment = {
  n, sommeMs, minMs, maxMs,
  tranches: { tresBon, bon, moyen, mauvais, tresMauvais },   // des nombres
  modes?:   { Cash, 'Orange Money', nonPrecise }             // des montants, dépôts seulement
}
```

À chaque écriture, les jours de plus de 31 jours et les mois de plus de 13
mois sont retirés du document.

### 8.2 Ajouter une mesure

Dans la transaction qui écrit la ligne réglée : lire `statsClients/{clientId}`
(avec les autres lectures, avant toute écriture), ajouter la mesure à son jour
et à son mois, écrire le document, poser `statsMesure` sur la ligne. Les
chemins concernés :

- `validateDraft` (`validationDuBrouillon`) ;
- une tranche qui solde la ligne (`ecrireTranche` quand `fullySettled`),
  appelée par `addTransactionPayment` et par `storeTransactionCommand`
  (remboursement demandé depuis l'app, `acceptAgentRequest`) ;
- tout autre chemin qui fait passer une ligne de `drafts` à `history` réglée.
  `ecrireTranche` « écrit sans rien lire » : c'est l'appelant qui lit la fiche
  de statistiques et la lui passe.

### 8.3 Retirer une mesure

Retirer le nombre, la somme, la tranche et les modes du jour et du mois de la
mesure, s'ils sont encore dans le document. Si la durée retirée était le plus
court ou le plus long d'un compartiment, ce compartiment est recalculé en
relisant les lignes du client qui portent ce `statsMesure.jour` (ou ce
`statsMesure.mois`). C'est rare, et c'est le prix d'un plus long qui ne cite
jamais une opération supprimée.

### 8.4 Les fiches réunies

Chaque mesure porte le nom de la fiche de statistiques où elle a été comptée
(`statsMesure.fiche`) : le `clientId` de la ligne au règlement, la fiche gardée
pour le rattrapage. Un retrait vise donc toujours la bonne fiche.

`listClientHistory` lit déjà les `anciennesFiches` d'une fiche réunie
(`reunirFiches.mjs`). La fiche du client lit donc les statistiques de chacune
et les additionne. Le formulaire ne lit que celles de la fiche choisie
(§10.2). Le script de rattrapage (§11) range les lignes des anciennes fiches
sous la fiche gardée. `reunirFiches.mjs` n'est pas modifié (précision du plan,
2026-12-18) : après une réunion à venir, l'historique d'avant la réunion reste
sur la fiche du client, pas dans le badge du formulaire.

## 9. Les calculs

Un module pur côté serveur (`functions/src/clients/statsClient.js`), testé
cas par cas, rend tout ce que l'écran affiche :

- **Périodes** : 7 jours et 30 jours = somme des compartiments `jours` ;
  12 mois = somme des compartiments `mois` (le mois en cours et les 11
  d'avant). `maintenant` est un paramètre, jamais lu à l'intérieur.
- **Pour chaque période et chaque type** : `n`, moyenne (`sommeMs / n`), plus
  court (min des `minMs`), plus long (max des `maxMs`), les cinq tranches.
  Modes pour les remboursements.
- **Badge** : moyenne des remboursements sur les **30 derniers jours**,
  quelle que soit la période affichée. Bornes hautes incluses : jusqu'à 30 min
  compris « Très bon », jusqu'à 1 h « Bon », jusqu'à 2 h « Moyen », jusqu'à
  4 h « Mauvais », au-delà « Très mauvais ». Aucun remboursement mesuré sur
  30 jours : aucun badge (`null`), jamais un badge par défaut.
- **Tranches de la répartition** : les mêmes cinq bornes, pour les
  remboursements comme pour les retraits payés.
- **Rythme** : nombre de lignes d'historique du client créées dans la période
  (lignes supprimées et annulées exclues ; les non terminées en cours, peu
  nombreuses, n'y sont pas), divisé par le nombre de semaines couvertes. La
  période commence au plus tôt à la création de la fiche (`createdAt` de
  `globalClients`, déjà lue) : un agent arrivé il y a deux semaines n'est pas
  divisé par 52. Compté par agrégation `count()` à l'ouverture (§10.1), pas
  tenu dans la fiche : le tenir coûterait une écriture par opération. Firestore
  refuse `not-in` avec un `in` (fiche réunie) : dans ce cas, compter tout puis
  soustraire le compte des lignes supprimées et annulées.
- **Boutiques** : déjà calculé par `listClientHistory` (`totaux.parBoutique`,
  sur tout l'historique). Pas de filtre par période : il coûterait une lecture
  par boutique à chaque changement.

## 10. Où et comment c'est lu

### 10.1 La fiche du client (page patron et panneau boutique)

`listClientHistory`, à la première page seulement (comme `totaux`), lit
`statsClients` pour la fiche et ses anciennes fiches et lance trois `count()`
pour le rythme (7 j, 30 j, 12 mois). Il rend un objet `statistiques` déjà
calculé par le module du §9 : périodes, badge, rythme. Une lecture qui échoue
ne fait pas tomber la réponse : `statistiques: null`, comme `totaux` en repli.

- **Page patron** (`PatronHistoriqueClient.jsx`) : le bloc « Temps mis avant
  remboursement » (calculé sur la page) est remplacé par le bloc des
  statistiques. Le nombre de boutiques, déjà dans la réponse, y est ajouté.
- **Panneau boutique** (`HistoriqueClientPanel.jsx`) : le même bloc, au-dessus
  de la liste par boutique qui existe déjà.
- **Message WhatsApp** (`ficheWhatsApp.js`) : il dit la moyenne de
  remboursement sur 30 jours, le nombre mesuré et le badge, au lieu de la
  moyenne de la page et de sa réserve « opérations déjà chargées ».

Esquisse du bloc (le détail visuel suit `DESIGN.md`) :

```
┌ Remboursements ───────────────────── [ Bon ] ┐
│  [ 7 j ]  [ 30 j ]  [ 12 mois ]               │
│  Moyenne 42 min · sur 18 remboursements       │
│  Plus court 3 min · Plus long 5 h 10          │
│  Très bon 9 · Bon 5 · Moyen 2 · Mauvais 1 · Très mauvais 1 │
│  Espèces 70 % · Orange Money 30 %             │
├ Retraits payés par les boutiques ────────────┤
│  Moyenne 1 h 05 · sur 7 retraits              │
│  Plus court 10 min · Plus long 4 h            │
│  Très bon 2 · Bon 1 · Moyen 3 · Mauvais 1 · Très mauvais 0 │
├ Activité ────────────────────────────────────┤
│  12 opérations par semaine                    │
│  Travaille avec 3 boutiques                   │
│  Boutique A 40 · Boutique B 12 · Boutique C 3 │
└──────────────────────────────────────────────┘
```

La période par défaut est 30 jours, celle du badge. Le badge du titre reste
celui des 30 jours quand on change de période.

### 10.2 Le formulaire de transaction

La caisse appelle déjà `listClientHistory` en mode `credits` à chaque client
choisi (`useCreditsReseau`). Quand la demande porte un `clientId`, ce mode lit
aussi `statsClients/{clientId}` et rend `badge` (le libellé, ou `null`) à côté
des crédits. Une lecture de plus par appel.

- Le badge s'affiche à côté du client choisi (`ClientInfoDisplay` ou
  équivalent), en texte : « Remboursement : Bon ». Jamais une couleur seule.
- Rien n'attend le badge : la saisie continue, il apparaît quand la réponse
  arrive. Hors connexion, pas d'appel (décision du 2026-12-16 pour les
  crédits) ; le badge déjà appris aujourd'hui reste affiché.
- Le poste garde le badge de chaque client pour la journée de la boutique, et
  demande au serveur de ne pas relire `statsClients` quand il l'a déjà : au
  plus une lecture par client, par poste et par jour.

## 11. Le rattrapage de l'historique déjà réglé

Un script `scripts/rattraperStatsClients.mjs`, sur le modèle des scripts admin
existants, **lancé par l'utilisateur** :

- Essai à blanc par défaut ; `--execute` explicite (`AGENTS.md`).
- Boutique par boutique (`--boutique <id>` ou toutes), avec un plafond de
  lectures et d'écritures par passage, pour s'étaler sur plusieurs nuits sous
  le quota. L'essai à blanc affiche le nombre de lignes et d'écritures prévues.
- Ne traite que les lignes réglées dans les 13 derniers mois, mesurables
  (§7.1), non supprimées, non annulées, **sans** `statsMesure` et sans
  `reopenedFromHistoryId` (§7.3). Sur un document, « passée par les non
  terminées » se lit ainsi : type `depot` ou `retrait` et `validatedAt` présent.
  Une opération validée d'un geste n'a pas de `validatedAt`, y compris une
  demande d'agent acceptée validée (`directValidation` sans `validatedAt`).
- Pour chaque client, dans une transaction : lit sa fiche de statistiques,
  ajoute les mesures, l'écrit, et pose `statsMesure` sur chacune de ces lignes
  sans toucher `updatedAt`. Relancé, il saute ce qui est déjà marqué.
- Se lance **après** le déploiement des functions : à partir de là, chaque
  nouveau règlement est marqué par le serveur et le script le saute. Aucun
  trou, aucun double compte, hors connexion compris.
- Les lignes des anciennes fiches d'une fiche réunie vont à la fiche gardée.

## 12. Ce que ça coûte

Estimations, à mesurer après la mise en service (§13) :

| Geste | Lectures en plus | Écritures en plus |
|---|---|---|
| Un règlement complet (dépôt ou retrait) | 1 | 1 |
| Une suppression d'une ligne comptée | 0, parfois quelques-unes (§8.3) | 1 |
| Une fiche client ouverte | 4 à 7 (statistiques + 3 à 6 comptes) | 0 |
| Un client choisi au formulaire | 1, au plus une fois par jour et par poste | 0 |
| Rattrapage | une par ligne lue, une seule fois | une par ligne + une par client |

Pour le réseau, avec ~1 500 clients servis par jour (spec crédits du réseau)
et ~1 000 règlements par jour (hypothèse) : environ 2 500 lectures (5 % du
quota) et 1 000 écritures (5 % du quota) par jour. Ouvrir une fiche coûte déjà
~170 lectures (les 84 boutiques lues, puis un compte par boutique) : à traiter
à part, hors de ce chantier.

## 13. Vérification

- **Module pur** : mesure d'une ligne (chaque cas du §7), ajout, retrait,
  recalcul d'un compartiment, purge des vieux jours et mois, périodes, badge à
  chaque borne (30 min, 1 h, 2 h, 4 h pile et juste au-dessus), aucun badge sans
  mesure.
- **Functions sur émulateur, deux boutiques au moins** : `validateDraft` et
  tranche finale comptent une fois ; un rejeu par `commandeId` ne compte pas
  deux fois ; une réouverture puis revalidation ne change rien ; une
  suppression et une annulation retirent ; `listClientHistory` rend
  `statistiques` et les additionne pour une fiche réunie ; le mode `credits`
  rend `badge` ; `statsClients` est refusé au navigateur (boutique et patron).
- **Caractérisation d'abord** : les soldes, statuts et lignes écrites par les
  commandes de règlement sont figés avant d'y toucher, et identiques après,
  `statsMesure` mis à part.
- **Script** : essai à blanc et exécution sur émulateur, relance sans double
  compte, plafond respecté.
- **Écrans** : le bloc des statistiques (chaque état : chargement, sans
  mesure, erreur), les trois périodes, le badge du formulaire en ligne, lent et
  hors connexion. Captures à 390 px et 1440 px.
- **Après déploiement** : lectures et écritures du jour dans la console
  Firebase, comparées au §12.

## 14. Déploiement (par l'utilisateur)

1. Index Firestore éventuels (comptes du rythme, recalcul du §8.3).
2. Functions : `storeTransactionCommand`, `addTransactionPayment`,
   `listClientHistory`.
3. Front (push de la branche, Preview puis Production).
4. Le script de rattrapage, sur plusieurs nuits.

Les règles Firestore ne changent pas (§5).

## 15. Laissé au constructeur

- Le découpage en lots et l'ordre des tests.
- Le nom exact des champs, tant que `statsMesure` et `statsClients` restent
  reconnaissables.
- Les index exacts et leur sens, vérifiés sur émulateur.
- Le format des durées à l'écran (« 42 min », « 1 h 05 », « 3 j 4 h »).
- Les jetons de couleur des cinq badges, dans les jetons existants, avec un
  texte lisible sans la couleur.
- Garder ou supprimer `delaiMoyen.js` et `phraseDelai.js` une fois sans
  lecteur, selon la règle de suppression d'`AGENTS.md`.
- La façon dont le poste signale « badge déjà connu aujourd'hui » au serveur.

## 16. Choix faits par l'assistant, à vérifier par l'utilisateur

- Périodes glissantes : 7 derniers jours, 30 derniers jours, 12 derniers mois.
- Badge calculé sur les 30 derniers jours, sans nombre minimum de
  remboursements : un seul remboursement de 5 h donne « Très mauvais » pour
  30 jours.
- Bornes des badges incluses en haut (30 min pile = « Très bon »).
- Répartition sur les cinq tranches du badge, aussi pour les retraits payés.
- Modes en montant ; « Valider » sans mode compté « non précisé ».
- Le message WhatsApp porte le badge et la moyenne sur 30 jours.
- Le nombre de boutiques reste sur tout l'historique.
- Le rythme compte les lignes d'historique, sans les non terminées en cours,
  et part au plus tôt de la création de la fiche.
- Une ligne corrigée avant la mise en service n'est pas comptée : son vrai
  temps de remboursement n'existe plus en base.

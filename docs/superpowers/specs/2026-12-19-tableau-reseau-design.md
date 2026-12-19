# Le tableau réseau du patron : paiement des retraits et passages à la banque

**Date :** 2026-12-19 · **Branche :** `feat/tableau-reseau` (partie de `feat/espace-patron` 3e0cc6d)
**Maquette validée :** https://claude.ai/artifact/EJYZYKpsLNsoNMz1Tk9L8B (« xa me va »), au
format téléphone : classé par nom, puis classé par paiement des retraits.
**S'appuie sur :** `2026-12-18-statistiques-client-design.md` (la mesure `statsMesure` posée
sur chaque retrait payé) et `2026-12-19-banque-formulaire-design.md` (les lignes
`type: 'Banque'`). **Modèle suivi :** les totaux du réseau (`TotauxReseau.jsx`,
`2026-12-15-tableau-de-bord-design.md` §6.4).

## Objectif

Le patron veut comparer ses boutiques : combien de temps chacune met à payer le retrait
d'un agent qui attend son argent, et combien de fois elle va à la banque. Il regarde
son espace **sur téléphone uniquement** et doit « comprendre en un coup d'œil tout son
business ».

## Ce que l'utilisateur a décidé (2026-12-18 et 2026-12-19)

- **L'idée** (2026-12-18, à propos de ma proposition) : « côté réseau pour le patron une
  superbe idée : le temps moyen des paiements des retraits pour chaque boutique, le
  nombre de fois qu'une boutique se rend à la banque ».
- **Ce que la moyenne compte : réponse A.** Seulement les retraits **mis en attente puis
  payés**, comme sur la fiche client. Un retrait payé tout de suite n'entre pas dans la
  moyenne.
- **Le nom de la colonne :** « Moyenne des paiements de retrait ».
- **Pas de nombre de retraits** à côté de la moyenne.
- **L'écran doit être très clair, intuitif, lisible d'un coup d'œil.** Le patron est
  **sur téléphone uniquement** ; la disposition de tout l'espace patron sera le chantier
  suivant.
- **La voie : approche 1** (« vas y avec le 1 ») : le téléphone du patron interroge
  Firestore boutique par boutique, aucune écriture en plus.
- **La maquette** (« xa me va ») fixe le reste :
  - la carte « Boutiques » remplace la liste actuelle, sous les totaux du réseau ;
  - deux colonnes : la moyenne avec son badge, la banque avec son nombre de passages et
    le détail dépôts / retraits ;
  - une ligne « Tout le réseau » en tête ;
  - « Classer » : Nom, Paiement, Banque ;
  - l'heure de lecture et « Actualiser » ;
  - chaque boutique ouvre toujours sa journée, la recherche par nom reste.
- **Un passage à la banque = une opération en banque** (ma proposition, non contestée),
  qu'elle se fasse en un ou deux temps ; les non terminées comptent, les annulées non.

## Objectifs

- Une ligne par boutique active : la moyenne des paiements de retrait (durée + badge) et
  les passages à la banque (nombre + dépôts / retraits), sur la période choisie.
- Une ligne « Tout le réseau » qui résume les deux.
- Trois classements, la recherche, et l'ouverture de la journée de chaque boutique.
- Rester dans le quota gratuit : aucune écriture de plus, une lecture seulement quand le
  patron le demande.

## Non-objectifs

- Le plus long et le plus court par boutique (ils exigeraient de relire les lignes).
- Le chiffre d'affaires par boutique, le classement des agents lents.
- Une alerte, un seuil, une notification.
- La refonte de la disposition de l'espace patron (chantier suivant).
- Les mêmes chiffres dans la journée d'une boutique (`PatronJourneeBoutique`).

## Anti-objectifs (un échec même si ça marche)

- **Un chiffre faux, ou un « 0 » qui veut dire « je ne sais pas ».** Une boutique dont
  la lecture a échoué n'affiche ni « 0 » ni « — » : elle dit qu'elle est indisponible.
- **Compter une opération annulée**, ou compter deux fois une opération en banque passée
  des non terminées à l'historique.
- **Payer le quota à chaque passage sur l'onglet.**
- **Un écran qui ne se lit qu'en grand.** Tout se vérifie à 390 px d'abord.

## Approches

1. **Le téléphone interroge Firestore, boutique par boutique** (retenue). Trois
   agrégations par boutique ; une petite marque posée sur chaque opération en banque.
   ≈ 250 lectures par lecture du tableau, aucune écriture, aucune function nouvelle.
2. **Une function calcule le tableau.** Mêmes lectures, une seule requête du téléphone,
   mais une function de plus dans le plafond de CPU du projet. C'est le repli si le
   téléphone se révèle trop lent : les mêmes requêtes passent côté serveur.
3. **Un résumé par boutique tenu par le serveur.** 84 lectures, mais une écriture de plus
   par retrait payé et par passage, alors que le quota d'écritures est le plus serré
   (≈ 17 600 estimées sur 20 000), plus la logique d'annulation et un rattrapage.
   Écartée.

## Ce que le patron voit (onglet « Tableau de bord », téléphone)

```
┌ C2EGF BURKINA ─────────────── [Se déconnecter] ┐
│ Chiffre d'affaires du réseau      Aujourd'hui   │   (inchangé)
│ … [Aujourd'hui] [Choisir un mois… ▾]            │
│ Chercher une boutique                           │   (inchangé)
│ Boutiques                          [↻ Actualiser]│
│ Aujourd'hui · à 14 h 20                         │
│ Classer [Nom] [Paiement] [Banque]               │
│ Moyenne des paiements de retrait       Banque   │   (en-tête des colonnes)
│ TOUT LE RÉSEAU                                  │
│ 1 h 05 [Moyen]                              13  │
│                           9 dépôts · 4 retraits │
│ C2EGF BOBO-DIOULASSO                          > │
│ 45 min [Bon]                                 4  │
│                           3 dépôts · 1 retrait  │
│ C2EGF KAYA                                    > │
│ —                                            1  │
│                                        1 dépôt  │
└─────────────────────────────────────────────────┘
```

- **La période** est celle de la carte des totaux : « Aujourd'hui » ou un des six
  derniers mois. Un seul choix pour tout l'écran : l'état de la période monte de
  `TotauxReseau` à `PatronTableauDeBord`, qui le passe aux deux cartes. Le passage de
  minuit de « Aujourd'hui » (l'écran resté ouvert passe au jour suivant, `TotauxReseau`
  ronde I3) monte avec lui et vaut pour les deux cartes.
- **La moyenne** s'écrit avec `dureeLisible` (« 45 min », « 1 h 05 ») suivie du badge du
  chantier 1 (`BadgeRemboursement`, mêmes cinq tranches, mêmes couleurs). Aucun retrait
  mis en attente sur la période : « — », sans badge.
- **La banque** : le nombre de passages, gros ; dessous, petit, « 2 dépôts · 1 retrait »
  (singulier et pluriel ; une seule nature : « 1 dépôt »). Zéro passage : « 0 » en gris,
  sans détail.
- **« Tout le réseau »** : la moyenne pondérée (somme des durées ÷ nombre de retraits
  mesurés, toutes boutiques) et la somme des passages. Elle ne suit pas la recherche.
- **Classer** : « Nom » (défaut, ordre alphabétique), « Paiement » (la moyenne la plus
  longue en haut, les « — » à la fin), « Banque » (le plus de passages en haut, à égalité
  par nom). Le bouton actif est plein (bleu marine), comme « Aujourd'hui ».
- **Chaque boutique** est un lien vers `/admin/tableau-de-bord/:storeId`, comme aujourd'hui.
- **Sans la banque au profil** (`bankOperations.enabled` faux) : pas de colonne Banque,
  pas de bouton « Banque » dans « Classer ».

### Les états (aucun ne ressemble à un zéro)

- **Lecture en cours** : chaque ligne montre « … » dans ses colonnes et se remplit dès
  que ses trois réponses sont là ; « Tout le réseau » attend toutes les boutiques.
- **Une boutique illisible** (une de ses agrégations a échoué) : « Indisponible » dans ses
  colonnes ; « Tout le réseau » dit « Incomplet » au lieu de ses chiffres ;
  « Actualiser » relit tout.
- **Hors connexion, rien en mémoire** : « Hors connexion : les chiffres reviendront avec
  le réseau. » dans la carte, la liste des boutiques reste cliquable.
- **Hors connexion, chiffres en mémoire** : ils s'affichent avec leur heure de lecture.

## Les chiffres, exactement

Pour une boutique `s` et une période `cle` (« AAAA-MM-JJ » pour aujourd'hui,
« AAAA-MM » pour un mois), `champ` = `jour` ou `mois` :

1. **Retraits payés** — `clients/{s}/history`, où `statsMesure.type == 'retrait'` et
   `statsMesure.<champ> == cle` : `count()` et `sum('statsMesure.ms')`. Moyenne =
   somme ÷ nombre ; nombre nul → « — ». `statsMesure.jour` est le jour du **paiement
   complet** (spec du chantier 1) : « Aujourd'hui » = les retraits finis de payer
   aujourd'hui.
2. **Passages validés** — `clients/{s}/history`, où `passageBanque.<champ> == cle` :
   `count()` et `sum('passageBanque.depot')`.
3. **Passages en attente** — la même requête sur `clients/{s}/drafts`.

Passages = count(2) + count(3) ; dépôts = sum(2) + sum(3) ; retraits = passages − dépôts.

Une ligne est dans `drafts` ou dans `history`, jamais les deux (l'encaissement complet la
déplace dans une seule transaction) : comme pour les totaux du réseau, lire `history`
puis `drafts` peut manquer une opération qui passe entre les deux, jamais la compter deux
fois.

**Le badge.** Les bornes (30 min, 1 h, 2 h, 4 h, comprises) n'existent aujourd'hui qu'au
serveur (`functions/src/clients/statsClient.js`, `BORNES_MS`) : le front ne faisait que
nommer le badge rendu par le serveur. Ici c'est le front qui calcule la moyenne ; il lui
faut donc une copie des bornes (`src/utils/badgeRemboursement.js`, `badgeDeMoyenne(ms)`)
et un test qui la compare à `BORNES_MS`, comme TC-537 compare l'ordre des badges.

## Le modèle de données : la marque `passageBanque`

Chaque opération en banque porte, dès sa saisie :

```js
passageBanque: { jour: 'AAAA-MM-JJ', mois: 'AAAA-MM', depot: 1 | 0 }
```

- **Posée par `addBankOperation`**, dans le document qu'il écrit déjà (aucune écriture de
  plus) ; `jour` et `mois` datent l'**instant de la caisse** (`faitLe ?? now`, comme
  `createdAt`) dans le fuseau de la boutique (`cleJour` / `cleMois` de `statsClient.js`).
  `depot` vaut 1 pour un dépôt, 0 pour un retrait : `sum` donne les dépôts sans une
  requête de plus.
- **Suit la ligne** : l'encaissement complet copie le brouillon dans l'historique
  (`{ ...draft, … }`), la marque avec ; une tranche partielle ne la touche pas ; la
  modification du montant non plus.
- **Retirée à l'annulation** : la copie en corbeille d'un brouillon ne la porte pas ;
  l'annulation d'une ligne d'historique la supprime (`FieldValue.delete()`), comme
  `statsMesure` à l'annulation d'un retrait.
- **Rejouée par la file** : rien de neuf — `addBankOperation` rejouée est reconnue avant
  toute écriture, l'annulation rejouée aussi.
- **Aucun rattrapage** : la banque n'est pas encore en service ; toute ligne de banque
  naîtra avec sa marque.

`statsMesure` ne change pas. Les retraits payés avant la mise en service n'ont de mesure
qu'après le script de rattrapage du chantier 1 (`scripts/rattraperStatsClients.mjs`,
§25) : jusque-là, les mois passés montrent « — ».

## Les requêtes, leur coût, leur mémoire

- **3 agrégations par boutique**, chacune facturée 1 lecture par tranche de 1 000
  entrées d'index : ≈ 3 × 84 = **≈ 250 lectures par lecture du tableau** (un mois chargé
  ne dépasse pas 1 000 retraits payés par boutique).
- **Index** : deux index composites **de collection** sur `history` —
  (`statsMesure.type`, `statsMesure.jour`) et (`statsMesure.type`, `statsMesure.mois`).
  Ceux du chantier 1 sont des index de **groupe** commençant par `statsMesure.fiche` : ils
  ne servent pas ici. `passageBanque.jour` / `.mois` : une seule égalité, l'index simple
  automatique suffit (vérifié : les `fieldOverrides` ne touchent que `annuaireClients.entrees`
  et `createdAt`, `clientId`, `code` de `history` / `drafts`).
- **Règles** : rien à changer — le patron lit déjà `clients/{s}/history` et, par la règle
  récursive, `drafts`.
- **Au plus 8 boutiques à la fois**, pour ne pas lancer 250 requêtes d'un coup depuis un
  téléphone ; les lignes se remplissent au fur et à mesure.
- **En mémoire sur le téléphone** (`localStorage`, `getStorageKey('tableau_reseau_v1')`,
  dans un try/catch) : les chiffres de chaque période avec leur heure de lecture.
  - Revenir sur l'onglet ou changer de période vers une période déjà lue : **aucune
    lecture**.
  - « Actualiser » relit la période affichée.
  - Un jour passé est purgé ; les mois restent (six au plus).
  - Une période jamais lue se lit à son premier affichage.

## Ce qui est laissé au constructeur

- Le nom du service (`services/tableauReseauService.js` proposé) et du module pur
  (`utils/tableauReseau.js` : combiner, résumer le réseau, classer, phrase du détail).
- Le nom du composant (`components/patron/BoutiquesReseau.jsx` proposé).
- La doublure du banc (`src/preview-doubles/`) et l'alias dans `scripts/lib/banc.mjs`,
  pour capturer `?espace=gerant` à 390 px.
- La façon de borner à 8 boutiques simultanées.

## Les décisions prises par moi (à relire)

- **Le badge sur la moyenne d'une boutique** : les mêmes cinq tranches que pour les
  agents, pour que le patron lise les deux de la même façon.
- **La marque `passageBanque`** plutôt que compter les lignes `Banque` par date et statut :
  2 requêtes par boutique au lieu de 6, sans index composite, et une annulée sort du
  compte d'elle-même.
- **Le jour d'un passage = le jour de la saisie** (l'argent ou le stock part ce jour-là),
  même si l'encaissement vient plus tard.
- **« Tout le réseau » ne s'affiche qu'entier** : une boutique illisible le rend
  « Incomplet » plutôt qu'une moyenne fausse.
- **8 boutiques à la fois** et la mémoire par période, pour le téléphone et le quota.

## Découpage en lots

1. **Serveur — la marque** : `passageBanque` posée, suivie, retirée
   (`storeTransactionCommand.js`) ; tests sur l'émulateur.
2. **Les chiffres** : index ; service d'agrégation par boutique (tests sur l'émulateur,
   comme TC-485) ; module pur (combiner, réseau, classer, phrases) ; bornes du badge
   côté front et leur test d'égalité.
3. **L'écran** : la période remonte à la page ; la carte « Boutiques » (états, classer,
   recherche, profil sans banque, mémoire, « Actualiser ») ; doublure du banc et captures
   à 390 px.
4. **Docs** : `rester-dans-le-quota-gratuit.md` §A9, `deployer-les-functions.md` §27
   (index, puis `storeTransactionCommand` — déjà dans la liste du §26 —, puis front).

## Tests d'acceptation

- **Marque** : un dépôt saisi en non terminée porte `{ jour, mois, depot: 1 }` ; encaissé
  en deux tranches, la ligne d'historique la porte encore ; un retrait validé d'un coup
  porte `depot: 0` ; annulé (brouillon ou historique), plus de marque ; rejoué hors
  connexion, une seule marque ; saisi hors connexion la veille, le `jour` est la veille.
- **Chiffres** : deux boutiques sur l'émulateur — retraits payés en 30 min et 90 min chez
  A → moyenne 60 min, badge « Bon » ; un dépôt en attente + un retrait validé + un dépôt
  annulé chez B → 2 passages, 1 dépôt · 1 retrait ; un mois choisi ne compte pas le jour
  d'un autre mois ; « Tout le réseau » pondère par le nombre de retraits.
- **Badge** : les bornes du front égalent `BORNES_MS` ; 30 min pile → « Très bon ».
- **Écran** : « — » sans retrait mesuré ; « 0 » gris sans passage ; « Indisponible » et
  « Incomplet » quand une lecture échoue ; les trois classements ; la recherche ne cache
  pas « Tout le réseau » ; sans la banque au profil, ni colonne ni bouton Banque ; une
  période relue depuis la mémoire ne relance aucune agrégation ; « Actualiser » relance ;
  le changement de période dans la carte des totaux change aussi la carte « Boutiques ».
- **Vue** : captures à 390 px (classé par nom, par paiement, lecture en cours,
  hors connexion), comparées à la maquette.

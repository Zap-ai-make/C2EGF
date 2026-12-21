# Réunir sur une fiche les SIM d'une même personne

```
Statut     : conception, à valider par l'utilisateur (2026-12-16)
Reprend    : « La fusion des agents qui ont déjà plusieurs fiches »,
             spec 2026-12-04-fiche-multi-sim-design.md (le « plan 3 », jamais
             construit). Ce document la remplace là où il en diffère.
Périmètre  : un script d'administration (rapport, fusion, annulation), et la
             lecture des anciennes fiches dans l'historique d'une fiche
```

---

## Pourquoi

Depuis le 5 décembre, une fiche porte toutes les SIM d'une personne. Mais les
fiches d'avant sont restées une par SIM : un agent à trois SIM apparaît comme
trois clients. Côté Oxygen, son patron doit relier chaque fiche à part, au
lieu de récupérer d'un coup toutes ses SIM.

L'utilisateur veut (2026-12-16) un script qui réunisse ces fiches. Une
personne y est reconnue par son **numéro d'identité** et son **numéro
personnel**.

## Ce que l'utilisateur a décidé

1. **La règle A** (2026-12-16) : deux fiches sont la même personne si elles ont
   le **même numéro d'identité**, **ou** au moins un **numéro personnel en
   commun**. Le nom n'entre pas dans la règle. Elle suit sa décision du
   9 décembre : un numéro personnel ne se répète pas d'une personne à l'autre.
2. **Un script d'administration seul** (approche 1 ci-dessous), sans nouvelle
   function.
3. **L'historique de la fiche gardée montre aussi les opérations des fiches
   supprimées**, comme le prévoyait la spec du 4 décembre.
4. Repris de la spec du 4 décembre, toujours valables :
   - un rapport d'abord ; l'utilisateur valide la liste ; puis il lance lui-même
     la fusion ;
   - les anciennes fiches sont supprimées, avec une copie gardée pour les
     restaurer ;
   - **aucune opération n'est réécrite, déplacée ni archivée**.
5. **La règle de la SIM** (2026-12-19, après la première fusion : 827 groupes
   réunis, 26 abandonnés) : une **SIM en commun** relie aussi deux fiches. Les
   26 avaient une SIM aussi portée par une autre fiche, sans même identité ni
   même numéro — sans doute de vieux doublons. La SIM en double est réunie en
   une, et complétée de ce qui lui manquait ; le rapport signale les fiches que
   seule une SIM rattache à la gardée, et l'utilisateur les valide une par une
   (une SIM commune peut être un code mal saisi ou un commerce passé de main,
   arbitrage d'octobre). Voir « La règle de la SIM » plus bas.

## Objectifs

- Une fiche par personne, qui porte toutes ses SIM. Chaque SIM garde **sa**
  localité, **son** commercial, **sa** boutique et **sa** date.
- Rien ne change pour la caissière qui tape un code : la SIM sort, sur la
  fiche gardée.
- L'historique de la fiche gardée montre tout le passé de la personne.
- Chaque fusion se défait.

## Non-objectifs

- Réécrire, repointer ou archiver des opérations.
- Fusionner sans validation humaine, groupe par groupe.
- Corriger les noms, les orthographes ou les consignes écrites dans les noms :
  le rapport les signale, l'utilisateur les reporte à la main.
- Prévenir Oxygen tout de suite (voir « Oxygen »).

## Ce qui serait un échec, même si tout « marche »

- Deux personnes réunies sur une fiche à cause d'un numéro de remplissage (un
  70000000, le numéro de la boutique). En octobre, 18 numéros portaient 182
  fiches, dont un seul 66 fiches aux 53 noms différents.
- Une fusion qui montre dans Oxygen l'activité future d'une SIM à un autre
  agent que son titulaire.
- Une SIM qui change de boutique ou de date d'ajout en passant sur la fiche
  gardée : la boutique décide qui peut la retirer.
- Une consigne commerciale écrite dans un nom (« INTERDIT », « PAS DE DEPOT »)
  qui disparaît avec une fiche supprimée, sans que personne ne le sache.
- Une fusion écrite sans copie relue, ou impossible à défaire.
- Un groupe à moitié fusionné.

## Contraintes

- `AGENTS.md` : aucun agent n'écrit en production. L'utilisateur lance le
  script, `--execute` sur sa seule décision. Tests sur émulateur, projets
  `demo-*`.
- Quota gratuit (`docs/rester-dans-le-quota-gratuit.md`) : chaque lecture compte.
- La fiche est commune à toutes les boutiques. La liste des SIM n'est écrite que
  par le serveur ; un script d'administration (SDK admin) passe outre les
  règles, et porte donc lui-même les contrôles de `commandeSim`.
- Dix SIM au plus par fiche (`MAX_SIMS`), donc dix fiches au plus par groupe :
  `anciennesFiches` reste sous les 30 valeurs d'un `in`.

---

## Approches considérées

1. **Un script d'administration seul. — RETENU.** Il lit, écrit un rapport,
   puis fusionne les groupes validés, une transaction par groupe. Il réutilise
   le module pur des SIM (`functions/src/clients/simsFiche.js`) et laisse dans
   `journalSims` la trace d'un déplacement. Aucune function de plus à déployer.
   Le prix : Oxygen n'est pas prévenu sur le moment.
2. **Une nouvelle function de fusion, appelée par le script.** Oxygen serait
   prévenu tout de suite. Écartée : une function de plus en production, à
   protéger et à déployer, sur un quota déjà serré (~20 functions).
3. **« Déplacer » SIM par SIM, avec un compte de boutique.** Écartée : la fusion
   serait attribuée à une boutique, les champs de la personne ne seraient pas
   réunis, et un groupe pourrait rester à moitié fait.

---

## Repérer

### Les clés

- **Numéro d'identité** : en majuscules, sans espaces ni ponctuation. Vide, ou
  de moins de 5 caractères (« 0 », « B », « NEANT ») : pas de clé *(choix du
  constructeur de la conception ; une vraie pièce en a bien plus)*.
- **Numéros personnels** : ceux de `numerosPersonnelsDe` (le premier et les
  autres), chacun scindé et normalisé par `clesNumerosPersonnels`
  (`src/utils/agentFields.js`), les mêmes que le contrôle de l'écran.

### Les numéros de remplissage

Une clé portée par **5 fiches ou plus, sous 3 noms différents ou plus**, est
écartée : c'est un numéro de remplissage, pas une personne. Même seuil que
`numerosSurRepresentes` (`scripts/lib/doublonsClients.mjs`), appliqué aux
numéros personnels **et** aux numéros d'identité. Le rapport liste les clés
écartées, avec le nombre de fiches et de noms.

### Les groupes

Deux fiches partageant une clé retenue sont liées. Un groupe est l'ensemble des
fiches liées de proche en proche : A et B partagent un numéro, B et C une
identité, alors A, B et C forment un groupe.

### Ce qui est signalé, et ce qui bloque

Chaque groupe porte ses signaux. L'utilisateur les lit avant de valider.

| Signal | Effet |
|---|---|
| Noms ou prénoms différents | signalé |
| Numéros d'identité différents, tous deux remplis | signalé en tête : probablement deux personnes |
| Consigne écrite dans un nom (`annotationsDansLeNom`) | signalé, avec le texte |
| Plus de 3 numéros personnels en tout | signalé : ceux en trop sont nommés |
| Opérations « Non terminées » sur une fiche à supprimer | signalé : elles restent encaissables |
| Fiches rattachées à la gardée par une SIM seulement *(19 décembre)* | signalé, avec leurs identifiants ; **en tête** s'il y a une liaison Oxygen active dans le groupe |
| Une même SIM (code ou numéro) sur deux fiches du groupe | signalé *(19 décembre ; bloquait avant)* : réunie en une |
| Une même SIM enregistrée par plusieurs boutiques *(19 décembre)* | signalé : une seule copie, donc une seule boutique, reste |
| **Plus de 10 SIM en tout**, une SIM en double comptant une fois | **bloque** |
| **Une SIM de remplissage sur une fiche à supprimer** *(19 décembre)* | **bloque** : d'autres fiches la portent, la fusion l'abandonnerait |
| **Une même SIM aux code et numéro contradictoires entre deux fiches** *(19 décembre)* | **bloque** (« Fusion impossible », trois messages : valeurs différentes, champs croisés, deux SIM de la gardée) : à réunir à la main |
| **Liaisons Oxygen actives de comptes différents** | **bloque** : plusieurs personnes tiennent ces SIM. À régler dans Oxygen d'abord *(choix du constructeur de la conception)* |
| **Une demande d'agent en attente sur une fiche à supprimer** | **bloque à la fusion**, pas au rapport : à l'acceptation, la caisse relit la fiche de la demande |

### La règle de la SIM (2026-12-19)

- **La clé** : `sim:<chiffres>` pour chaque code et numéro agent, tels que la
  caisse les lit (`simsDe` : l'ancien `orange` seulement sur une fiche sans
  `codeAgent` ni `numeroAgent`), plus `identifiantsAgent`. Au moins 7
  chiffres, pas un seul chiffre répété. Le seuil de remplissage s'y applique
  comme aux numéros.
- **La SIM en double** : une SIM d'une fiche à supprimer dont le code ou le
  numéro est déjà sur une SIM de la gardée n'est pas ajoutée. Elle est réunie
  à celle-ci, qui reçoit le code, le numéro, la localité ou le commercial qui
  lui manque ; sa boutique et sa date restent. Un champ rempli des deux côtés
  avec deux valeurs différentes, un code égal au numéro de l'autre, ou deux
  SIM de la gardée concernées : refus, le groupe est bloqué au rapport.
- **Le journal** : son départ s'écrit comme un déplacement vers la SIM
  existante, avec `doublon: true` ; Oxygen la voit quitter la fiche supprimée.
  Défait, il n'a pas de retour : la SIM ne part pas de la gardée.
- **La garde « hors du groupe »** cherche chaque SIM telle qu'écrite et en
  chiffres seuls.
- **Le signal** : les fiches qui ne sont pas reliées à la gardée par la règle A
  sont nommées ; le terminal donne le nombre de ces groupes.

### La fiche gardée

Celle qui a le plus d'opérations (historique et non terminées), la plus ancienne
en cas d'égalité. Les opérations se comptent par agrégation (`count()`), pour
les seules fiches des groupes.

## Le rapport

Mode par défaut : **aucune écriture**. Il lit l'**annuaire** (quelques
documents, qui portent déjà nom, identité, numéros personnels et SIM) plutôt
que les 15 679 fiches. Puis, pour les seules fiches des groupes : les liaisons
actives, et le compte des opérations.

Il écrit, dans `backups/reunion-<horodatage>/` (ignoré par git : on y trouve
des noms, des identités et des téléphones) :

- `groupes.csv` : une ligne par fiche, groupées. Colonnes : groupe, fiche,
  gardée (oui/non), nom, prénom, identité, numéros personnels, SIM (codes),
  boutique, opérations, non terminées, liaisons, signaux, et **`valider`, vide
  sur toutes les lignes**. Séparateur `;`, en UTF-8 avec BOM, pour Excel.
- `ecartes.csv` : les numéros de remplissage écartés.
- un résumé au terminal : nombre de groupes, de fiches à supprimer, de groupes
  bloqués, et pourquoi.

Un groupe se valide en écrivant `oui` dans la colonne `valider` de sa ligne
« gardée ». Un groupe bloqué ne se valide pas.

## Fusionner

`--execute --rapport=<dossier>`, avec les quatre verrous de
`fusionnerClients.mjs` : `--execute`, `--allow-production`, une variable propre
(`AKAYIS_ALLOW_REUNION='true'`) et le projectId tapé dans un vrai terminal.

Avant toute écriture :

1. Relire les fiches de chaque groupe validé. Un groupe dont une fiche a changé
   depuis le rapport (supprimée, SIM différentes, identité ou numéros
   différents) est **sauté**, et dit pourquoi : il faut refaire le rapport.
2. Rechercher les demandes d'agent en attente sur les fiches à supprimer : le
   groupe est sauté s'il y en a.
3. Vérifier qu'aucune fiche à supprimer ne porte de sous-collection.
4. Écrire la copie complète des fiches du groupe (gardée comprise, telle
   qu'avant), la relire depuis le disque et la comparer. Un écart abandonne
   tout.

Puis **une transaction par groupe** :

1. Relire les fiches du groupe dans la transaction. Une fiche changée depuis
   l'étape 1 fait abandonner le groupe, pas les suivants.
2. Pour chaque SIM d'une fiche à supprimer, dans l'ordre de sa date d'ajout :
   la retirer de sa fiche, puis l'ajouter à la fiche gardée, par
   `appliquerGeste`. **La boutique et la date d'ajout passées au geste sont
   celles de la SIM** : contrairement à « Déplacer », la SIM ne change pas de
   mains. La SIM principale de la fiche gardée reste principale. Une fiche sans
   aucun code ni numéro n'apporte pas de SIM : seuls ses champs de personne
   comptent, puis elle est supprimée *(choix du constructeur de la
   conception)*.
3. Les champs de la personne : ceux de la fiche gardée restent. Un champ vide
   est complété par une autre fiche du groupe (la plus ancienne d'abord). Les
   numéros personnels sont réunis sans doublon, 3 au plus ; ceux en trop restent
   dans la copie et dans le rapport.
4. `anciennesFiches` de la fiche gardée reçoit les identifiants des fiches
   supprimées, et leurs propres `anciennesFiches`.
5. Contrôle de doublon : les SIM réunies ne doivent être portées par aucune
   fiche hors du groupe (les quatre chemins de `refuserDoublons`). Sinon, le
   groupe est abandonné.
6. Les fiches vidées sont supprimées. La fiche gardée est écrite.
7. `journalSims` reçoit une entrée par SIM réunie : `action: 'deplacer'`,
   `sourceId`, `clientId`, `avant`, `apres`, `identifiants`, `ficheSupprimee`
   sur la dernière SIM de chaque fiche, et `motif: 'reunion'`, `lot` (le dossier
   du rapport) et `uid: 'script'`. C'est la trace d'un déplacement : Oxygen et
   l'historique d'une SIM la lisent déjà ainsi.

À la fin : le compte des groupes fusionnés, sautés et abandonnés, avec leurs
raisons. L'annuaire se met à jour seul, par son déclencheur
(`majAnnuaireClients`).

## Défaire une fusion

`--annuler=<dossier>`, avec les mêmes verrous, groupe par groupe :

- recrée les fiches supprimées depuis la copie ;
- remet la fiche gardée dans son état d'avant ;
- **seulement si la fiche gardée n'a pas bougé depuis la fusion** (ses SIM et
  sa personne sont celles que la fusion a écrites). Sinon, le groupe est sauté,
  et le script dit ce qui a changé ;
- écrit dans `journalSims` les déplacements inverses (`motif: 'annulation'`).

## Oxygen

Le script **n'envoie pas de signal**. Le signal est un meilleur effort ;
Oxygen rattrape un signal perdu quand l'agent tire l'accueil, ou quand une
demande revient `code_inconnu` (`functions/src/oxygen/simsPoussees.js`).

**Les liaisons des fiches supprimées restent actives** *(choix du constructeur
de la conception)*. La spec du 4 décembre voulait les fermer. Le plan 6, plus
récent et validé par l'utilisateur, a fait le contraire pour « Déplacer » : une
SIM partie ne coupe pas l'agent, qui garde ses anciennes lignes et voit la SIM
« partie ». La fusion laisse la même trace qu'un déplacement, et suit donc la
même règle. Le patron de l'agent se relie une fois à la fiche gardée pour en
voir toutes les SIM. La liaison de la fiche gardée ne lit pas les opérations
des anciennes fiches (spec du 4 décembre, « L'historique ») : l'activité passée
reste à qui la voyait.

## L'historique de la fiche gardée

`listClientHistory` lit `anciennesFiches` sur la fiche demandée et cherche les
opérations de `[fiche, ...anciennesFiches]` (`clientId in`, 30 au plus) :

- les pages de l'historique, les totaux, le compte par boutique, les non
  terminées ;
- une lecture de plus, la fiche, et seulement si elle n'est pas déjà lue ;
- sans `anciennesFiches`, rien ne change.

Le constructeur vérifie les index composites nécessaires, et que la saisie
d'une opération sur une fiche supprimée reste possible (le formulaire relit le
client).

## Ordre d'exécution, en production

1. **Déployer `listClientHistory`** (et ses index s'il en faut), puis le front
   s'il change. Sans cela, l'historique de la fiche gardée paraîtrait vide du
   passé des autres.
2. Tous les postes caisse sur la version multi-SIM (rechargés).
3. Lancer le rapport. Le relire, valider les groupes.
4. Lancer la fusion, un soir, quand personne ne saisit.
5. Reporter à la main les consignes signalées.

---

## Risques

- **Fusion à tort.** Garde-fous : validation par groupe, numéros de remplissage
  écartés, identités différentes signalées en tête, comptes Oxygen différents
  bloquants, copie relue, annulation.
- **Une opération saisie hors ligne** sur une fiche supprimée, envoyée après la
  fusion : elle garde son `clientId`, l'historique de la fiche gardée la lit par
  `anciennesFiches`.
- **Coût.** Le rapport : l'annuaire, puis les liaisons et un `count()` par fiche
  des groupes. La fusion : quelques lectures et écritures par groupe, une fois.
  Le relancer plusieurs fois le même jour reste sous le quota.

## Laissé au constructeur

Les noms du script et de ses options, la façon de lire l'annuaire, le
découpage des lots, les index Firestore, et les tests (émulateur
`demo-akayis-test`, avec de vraies fiches à une et plusieurs SIM, un numéro de
remplissage, des liaisons et une demande en attente).

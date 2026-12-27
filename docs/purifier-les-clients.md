# Purifier la liste des clients

> Chantier du 2026-10-11 au 2026-10-12. Base passée de **16 127** à **15 679** fiches.

## Ce qu'on croyait, et ce que la base a dit

La demande partait d'un écart : « on a normalement 13 000 clients, le logiciel en
enregistre plus de 16 000 ». L'hypothèse naturelle était donc ~3 000 doublons.

**Elle était fausse.** La règle la plus large — mêmes nom et prénom — comptait bien
4 196 fiches « en trop », mais le croisement avec les identifiants agent a tranché :

| Grappes de même nom | Verdict |
|---|---|
| 1 901 | identifiants agent **tous différents** → commerces distincts, à garder |
| 2 | un seul identifiant → doublon confirmé |
| 2 | mélange → à regarder |

Un identifiant agent désigne un commerce. Les 44 fiches « OUEDRAOGO SOULEYMANE »
sont 44 commerçants homonymes, pas 44 doublons. Les vrais doublons étaient **~473**.

L'écart avec le compte de la boutique est donc à chercher ailleurs : commerces
fermés jamais retirés, ou périmètre du comptage.

## La règle de comparaison

Donnée par la boutique : **le code agent d'abord, le numéro seulement à défaut.**
Une fiche a donc UNE identité, pas une liste. Implémentée dans
`identiteAgent()` ([scripts/lib/doublonsClients.mjs](../scripts/lib/doublonsClients.mjs)),
qui délègue le tri code/numéro à `champsAgent()` de l'application — pour que le
rapport range les fiches exactement comme l'écran les montre.

Répartition réelle : 97 % identifiées par un code, 3 % par un numéro, 0 % sans
identité lisible.

## Les quatre lots, et ce qui a été exécuté

| Lot | Règle | Grappes | Fiches supprimées |
|---|---|---|---|
| A | noms identiques, aucune opération sur les perdantes | 111 | 113 |
| B | même identifiant, mais repointage et/ou report de nom | 179 | 181 |
| C | doublon de nom exact isolé dans une grappe à intruses | 3 | 3 |
| D | noms sans aucun rapport, réduits à une fiche **sur décision** | 177 | 179 |

Lot B : 79 opérations repointées, 76 noms reportés.
Sauvegardes dans `backups/fusion-<horodatage>/`, relues et vérifiées avant écriture.

### Ce qui distingue le lot D

Les lots A, B et C reposent sur une règle. **Le lot D est une décision**, prise
après arbitrage : 0 succession sur 175 grappes, des écarts d'orthographe
(`KOANDA`/`KAONDA`), et 174 grappes sur 175 à cheval sur plusieurs boutiques — ce
qui désignait le garde-fou manquant, pas un changement de titulaire.

Deux retenues dans son implémentation :

- **La survivante garde son nom.** Reporter « le nom le plus complet » comme
  ailleurs ferait gagner `BANQUE RETRAIT DEPOT` (trois mots) sur `MME SAWADOGO`
  (deux). Sur des noms étrangers l'un à l'autre, « plus complet » ne veut rien dire.
- **Le nom abandonné est nommé** — affiché avant écriture, puis écrit dans le
  journal d'audit (`nomsAbandonnes`) et la sauvegarde.

Le lot D **remplace** le lot C, il ne s'y ajoute pas : `--lot=CD` est refusé.

## La cause des nouveaux doublons, et sa correction

`_refuserDoublonAgent` ([src/services/firestore.js](../src/services/firestore.js))
interrogeait bien les trois champs (`codeAgent`, `numeroAgent`, et l'ancien
`orange`) — mais filtrait sur `registeredStoreId`. Il ne voyait donc que la
boutique de l'opérateur, et laissait créer un second enregistrement de tout ce que
les autres avaient déjà saisi. **Huit nouvelles grappes sont apparues dans les
24 h suivant la purge, par ce chemin.**

Corrigé le 2026-10-12 : le filtre est retiré, le contrôle porte sur toute la base.

- La lecture globale est permise par `firestore.rules` (`allow read: if hasProfile()`) ;
  seules création, mise à jour et suppression sont limitées à la boutique.
- Une seule égalité reste dans la requête : aucun index composite à déclarer.
- **Arbitrage assumé** : un agent légitimement client de deux boutiques C2EGF est
  désormais refusé à la seconde. Au mieux 1 cas sur 175 d'après les données — et
  c'est pour lui que le refus nomme la boutique détentrice, afin de dire qui appeler.

Le message de refus nomme le porteur et sa boutique (`messageDoublonAgent`,
[src/utils/agentFields.js](../src/utils/agentFields.js)). Un refus vérifiable en
trois secondes est un refus qu'on ne contourne pas ; « existe déjà dans cette
boutique », sans dire chez qui, poussait à retirer un chiffre ou à écrire le nom
autrement.

> **Trou connu, non corrigé** : `updateClient` n'appelle pas le garde-fou. Modifier
> une fiche pour y mettre un identifiant déjà pris passe donc toujours. Le corriger
> demande d'exclure la fiche d'elle-même du contrôle — un changement avec son propre
> risque, à décider à part.

## Les quatre scripts

Tous refusent un projet qui n'est ni `c2egf-b0b5a` ni `demo-*`, **avant toute requête**.

```powershell
node scripts/auditClients.mjs          # LECTURE SEULE — 7 sections, aucune écriture
node scripts/fusionnerClients.mjs      # dry-run par défaut ; --lot=A|B|C|D
node scripts/relireFusions.mjs         # relit les journaux : noms réécrits, noms abandonnés
node scripts/arbitrerCodesAgent.mjs    # dossier de décision, colonne `decision` vide exprès
```

Pour écrire, `fusionnerClients.mjs` exige **quatre verrous** :
`--execute`, `--allow-production`, `AKAYIS_ALLOW_CLIENT_MERGE='true'`, et le
projectId tapé au clavier sur un vrai terminal. La variable est propre à cette
opération : déverrouiller un reset ne déverrouille pas une fusion.

Puis une **porte de vérification** : sauvegarde écrite, relue depuis le disque,
comparée à ce que le plan détruirait. Un seul manque abandonne tout. Et un
**abandon sur sous-collection inconnue** : `delete()` ne supprime pas les
sous-collections, elles survivraient invisibles à leur parent.

L'ordre des écritures ne se discute pas : **repointer, compléter, supprimer,
journaliser**, une transaction par grappe.

## Ce qui reste à faire à la main

1. **Deux consignes de gestion perdues** par le lot D — `ZERBO YACOUBA PLUS DE
   DEPOT A CREDIT` et `ILBOUDO ZACHARIA INTERDI DG`. La fiche qui reste ne porte
   plus l'interdiction : un client banni peut obtenir du crédit.
   `relireFusions.mjs` les retrouve seul (section « À CORRIGER À LA MAIN »).
2. **9 orthographes arbitraires** parmi les 76 noms reportés — `relireFusions.mjs`
   les sépare des 67 justifiés.
3. **Le numéro agent n'a jamais été collecté** pour 97 % des fiches. Rien n'est
   perdu (les valeurs à huit chiffres de `orange` sont bien des téléphones : 4 %
   seulement ont une tête qu'aucun téléphone de la base n'utilise) — il faut le
   saisir, ou l'importer : voir « Importer les numéros agent » ci-dessous.
4. **18 numéros de remplissage** portant 182 fiches, dont un porté par 66 fiches
   aux 53 noms distincts. Les règles « téléphone » les excluent déjà, mais ils
   restent en base.
5. **Des libellés techniques utilisés comme fiches clients** : `BANQUE RETRAIT
   DEPOT`, `ADELE MOBICASH`, `DARIS MS`.
6. **1 suite de chiffres existe à la fois comme code et comme numéro**, sur 2
   fiches : elles échappent à la comparaison par construction.

## Tests

| Fichier | Objet |
|---|---|
| `tests/unit/tc-247-doublons-clients.test.js` | reconnaître deux fiches, et les annotations dans les noms |
| `tests/unit/tc-248-fusion-clients.test.js` | qui survit, ce qui se reporte, ce qui se supprime |
| `tests/unit/tc-249-arbitrage-codes-agent.test.js` | la lecture du temps et de l'orthographe |
| `tests/unit/tc-062-client-duplicate-agent-code.test.js` | le garde-fou — réécrit, il protégeait le défaut |

---

# Importer les numéros agent

> Ajouté le 2026-10-12. Complète le **Numéro agent** des fiches existantes depuis
> un fichier à deux colonnes, sans créer un seul doublon.

## Les trois champs ne se confondent jamais

| Champ | Rôle dans l'import |
|---|---|
| **Code agent** | sert à **retrouver** la fiche, à l'exact, zéros initiaux compris |
| **Numéro agent** | c'est ce qu'on **ajoute**, et seulement s'il est vide |
| **Numéro personnel** | **jamais touché**, et jamais lu comme un numéro agent |

Les deux derniers font huit chiffres : les confondre écrirait le téléphone du
commerçant dans sa case agent sans qu'aucune règle de longueur ne s'en plaigne.
Le script **refuse** donc un fichier dont la colonne « Numéro agent » manque,
même s'il contient « Numéro personnel », et le dit en clair.

Les en-têtes sont en revanche **tolérants sur le style** : `codeAgent`,
`code_agent`, `CODE AGENT`, `Code agent (7 chiffres)` sont tous reconnus. Le style
du séparateur n'a rien à voir avec le risque de confusion, et refuser un fichier
juste pour ça obligeait seulement celui qui le fabrique à deviner une convention.
Le rapprochement reste **exact** après normalisation, jamais par inclusion : un
« Ancien numéro agent » n'est pas un « Numéro agent ».

La validation du fichier se fait **avant toute authentification** : savoir si un
fichier est bien formé ne demande aucun accès à la production. C'est celui qui
fabrique le fichier qui a besoin de la réponse, et il n'a pas cet accès.

## Les commandes

```powershell
# Aperçu — aucune écriture. 16 000 lignes ne se lisent pas au terminal : --csv les écrit toutes.
node scripts/importerNumerosAgent.mjs --fichier=numeros.xlsx --csv=apercu.csv

# Plusieurs lots : désigner le DOSSIER. Tous ses tableurs sont lus, triés par
# nom, réunis en UN seul plan — donc une seule sauvegarde et une seule annulation.
node scripts/importerNumerosAgent.mjs --dossier=numeros-agent --csv=apercu.csv

# Application, quatre verrous comme la fusion
$env:AKAYIS_ALLOW_AGENT_IMPORT='true'
node scripts/importerNumerosAgent.mjs --fichier=numeros.xlsx --execute --allow-production

# Annulation
node scripts/importerNumerosAgent.mjs --annuler=backups/import-numeros-<horodatage> --execute --allow-production
```

`.xlsx` et `.csv` sont acceptés. Le CSV détecte son séparateur (`;`, `,`, tabulation),
avale le BOM d'Excel et gère les guillemets. Un classeur à plusieurs feuilles lit
la première **et dit lesquelles il n'a pas lues** ; `--feuille=<nom>` en choisit
une autre.

## Les six règles, et comment chacune est tenue

1. **Correspondance exacte du code agent, zéros conservés.** Le code d'une fiche
   est lu par `champsAgent()` — la fonction de l'écran —, donc une fiche d'avant la
   séparation est trouvée par la valeur de son ancien champ `orange`. Aucun
   rapprochement par le nom, nulle part.
2. **Le numéro agent n'est complété que s'il est vide.** La mise à jour ne porte
   que sur deux champs ; `numeroPersonnel`, `orange` et tout le reste sont intacts.
3. **Tout est stocké en texte.** 7 chiffres → un zéro devant. Espaces retirés.
4. **Vide, invalide ou multiple → ignoré.** « 06629924/55772628 » existe vraiment
   dans cette base : on ne choisit pas l'un des deux, on ignore la ligne.
5. **Même numéro → rien. Numéro différent → conflit, jamais écrasé.** La
   comparaison porte sur la forme normalisée, pour qu'un espace résiduel ne crée
   pas un faux conflit à vérifier à la main.
6. **Aucune fiche créée.** Codes introuvables, répétés dans le fichier, ou portés
   par plusieurs fiches : signalés, jamais devinés.

## Les deux pièges qui ne se verraient pas

### Écrire le numéro seul effacerait le code agent de l'écran

`champsAgent()` décide qu'une fiche est « rangée » par la **présence** des clés
`codeAgent`/`numeroAgent`, pas par leur valeur. Une fiche héritée n'en a aucune :
son code vient de `orange`. Écrire `numeroAgent` tout seul y ferait apparaître une
clé — et l'application cesserait aussitôt de lire `orange`.

**Le code agent disparaîtrait de l'écran, sur des milliers de fiches, sans erreur
et sans compteur.** L'import écrit donc les deux champs ensemble : le code tel que
`champsAgent()` le lit aujourd'hui, et le numéro. `orange` n'est pas touché.

C'est la même raison qui oblige l'**annulation** à *supprimer* les clés plutôt
qu'à les vider : remettre `codeAgent: ''` laisserait la fiche en mode « rangée
puis vidée exprès », et l'annulation aurait causé le dégât qu'elle venait réparer.

### Excel mange les zéros initiaux

C'est le format de travail de la boutique, donc le zéro perdu n'est pas un cas
secondaire : c'est **le** problème. Une cellule Excel porte trois informations,
et il faut les trois.

| Cellule | `t` | `v` | `w` | Le zéro |
|---|---|---|---|---|
| texte `0123456` | `s` | `"0123456"` | `"0123456"` | **conservé** |
| nombre, format `0000000` | `n` | `123456` | `"0123456"` | **récupérable par le format** |
| nombre, format Général | `n` | `123456` | `"123456"` | perdu dans le fichier |
| nombre, milliers | `n` | `1234567` | `"1,234,567"` | `w` est piégé, `v` est juste |
| nombre, scientifique | `n` | `123456` | `"1.23E+05"` | idem |

Se fier à `w` casse les deux derniers cas ; se fier à `v` jette le zéro que le
format `0000000` avait conservé. La règle retenue : **prendre `w` quand il n'est
que des chiffres et au moins aussi long que `v`**, sinon prendre `v`.

Quand le zéro est vraiment perdu — cellule en format Général —, il n'est pas
deviné : **il est retrouvé dans la base.** Le code est complété jusqu'aux
longueurs qui existent réellement en base, et la variante n'est retenue que si
elle est **unique** :

- correspondance exacte → c'est elle, aucun remplissage ;
- **une seule** variante → c'est le même code, restitué et signalé ;
- **plusieurs** variantes → `ZÉRO AMBIGU`, on s'arrête. `0999888` et `00999888`
  existent tous les deux : choisir serait tirer au sort sur la fiche d'un commerce ;
- aucune → introuvable, et le rapport dit si une variante existait.

Une cellule **texte** n'est jamais rattrapée : `123456` écrit en texte est ce que
la boutique a saisi, et le compléter serait corriger une saisie plutôt que
réparer un dégât du tableur. La même dissymétrie vaut pour le numéro : une case
nombre se complète jusqu'à huit chiffres, une case texte seulement depuis sept.

Le script annonce avant d'écrire combien de lignes ont traversé Excel en nombre,
liste toutes les restitutions, et le bilan les recompte. Et **le code écrit dans
la fiche vient toujours de la base**, jamais du fichier : recopier le code du
fichier y ferait entrer la version tronquée.

Dernier cas : Excel convertit volontiers une saisie en **date**. `23/01/2026` est
reconnu comme tel et refusé sous ce motif — pas sous « plusieurs numéros », qui
enverrait chercher une barre de séparation dans une case qui n'en a jamais eu.

## Garanties vérifiées

- **Idempotence** : un second import du même fichier ne modifie rien. Vérifié sur
  émulateur, de bout en bout : le second passage rend « 0 à mettre à jour ».
- **Par lots** : 400 écritures par batch (limite Firestore : 500), groupées par
  boutique, chacune avec son journal d'audit **dans le même batch**. Mesuré :
  1 050 fiches en 8,2 s sur quatre lots — soit environ deux minutes pour 16 000.
- **Annulation** : l'état d'avant de chaque fiche est sauvegardé, relu depuis le
  disque et vérifié **avant** la première écriture. L'annulation refuse de toucher
  une fiche modifiée depuis l'import : une saisie humaine est toujours plus récente
  et plus juste que ce que le script avait mis.
- **84 tests unitaires** (`tests/unit/tc-250-import-numeros-agent.test.js`) et
  34 contrôles de bout en bout sur émulateur, dont un classeur abîmé exactement
  comme Excel l'abîme : zéros mangés, format `0000000`, cellule texte, cas
  ambigu, deux feuilles.

---

# Importer les agents commerciaux

> Ajouté le 2026-10-13, après l'import des numéros. Même fichier à deux colonnes,
> même mécanique, mais **« Agent commercial » est un nom** — et un nom n'a pas de
> forme qui le valide.

```powershell
# Aperçu — aucune écriture
node scripts/importerAgentsCommerciaux.mjs --dossier=commerciaux --csv=apercu.csv

# Application, les mêmes quatre verrous
$env:AKAYIS_ALLOW_AGENT_IMPORT='true'
node scripts/importerAgentsCommerciaux.mjs --dossier=commerciaux --execute --allow-production

# Annulation
node scripts/importerAgentsCommerciaux.mjs --annuler=backups/import-commerciaux-<horodatage> --execute --allow-production
```

Le fichier porte **« Code agent »** (retrouve la fiche) et **« Agent commercial »**
(ce qu'on ajoute). Toutes les options de l'import de numéros s'appliquent :
`--dossier=`, `--fichier=`, `--feuille=`, `--csv=`, `--taille-lot=`.

Donner un fichier au mauvais script n'est plus un mystère : le refus **nomme la
commande** qui sait le lire, puisque les en-têtes disent de quel champ il s'agit.

## Ce qui change quand la valeur est un nom

L'import de numéros s'appuie partout sur la longueur : huit chiffres valident,
sept se complètent, six sont une erreur. **Rien de tel ici** — « KONE » et
« OUEDRAOGO W. Jean-Baptiste » sont tous deux justes, et une faute de frappe est
un nom parfaitement valide. Les refus portent donc sur ce qui n'est *pas* un nom :

| Cas | Décision |
|---|---|
| `23/01/2026` | refusé : date convertie par le tableur |
| `N/A`, `NÉANT`, `RAS`, `aucun`, `xxx` | refusé : dit « pas de commercial ». Écrit en base, ce serait un commercial de plus dans le tableau de bord |
| `KONE / OUEDRAOGO`, `KONE et OUEDRAOGO` | refusé : une fiche n'a qu'un commercial |
| `OUEDRAOGO, Salif` | **accepté** — c'est « Nom, Prénom », la forme la plus courante. La virgule n'est pas un séparateur ici, contrairement au numéro |
| `70112233`, `-`, `0` | refusé : aucune lettre, donc ce n'est pas un nom |
| plus de 60 caractères | refusé : une phrase est tombée dans la colonne |

`N/A` porte une barre, donc le contrôle « plusieurs commerciaux » le verrait comme
deux noms. Il est reconnu **avant** — le bon refus pour la bonne raison, sinon on
part chercher un second commercial dans une case qui n'en nomme aucun.

## Le piège propre à ce champ : couper un commercial en deux

`calculerCommerciaux()` groupe les agents par la **chaîne exacte** de
`agentCommercial`. Écrire `ouedraogo s.` à côté des fiches qui portent
`OUEDRAOGO S.` crée un **second commercial** dans le tableau de bord, avec une
part du portefeuille et du volume de l'autre. Aucune règle de forme ne s'en
plaindrait : les deux chaînes sont des noms valides.

C'est l'analogue exact du zéro restitué depuis la base, et la réponse est la
même — **la base est la référence, pas le fichier** :

- une orthographe **domine strictement** en base → le fichier est aligné dessus,
  la ligne est comptée et listée dans l'aperçu ;
- deux orthographes **à égalité** → on ne tranche pas. Choisir serait tirer au
  sort le nom affiché sur des centaines de fiches : le fichier est gardé tel quel
  et le partage est signalé ;
- nom **absent de la base** → gardé tel quel, et marqué comme nouveau.

Deux sections de l'aperçu existent uniquement pour ça, parce qu'une faute de
frappe ne se voit **pas** ligne par ligne :

- **RÉPARTITION** — combien de fiches par commercial, parmi les lignes à écrire ;
- **les noms que la base ne porte sur aucune fiche** — un nouveau commercial est
  normal ; `OUEDRAGO S.` avec une fiche au compteur ne l'est pas. C'est le seul
  endroit où cette faute-là se montre.

## Ce qui n'est PAS écrit

**Une seule clé : `agentCommercial`.** Le piège de l'import de numéros ne se pose
pas ici — `agentCommercial` n'entre pas dans le calcul de `champsAgent()`, donc
l'écrire sur une fiche héritée ne fait pas cesser la lecture de `orange`. Y
ajouter `codeAgent`/`numeroAgent` « pour ranger la fiche au passage » serait une
écriture que personne n'a demandée, sur des milliers de fiches, dans un import qui
parle d'autre chose. Le banc d'essai le vérifie fiche par fiche.

## La mécanique est commune aux deux imports

| Fichier | Rôle |
|---|---|
| `scripts/lib/champsImportables.mjs` | **ce qui diffère** : colonnes, validation, comparaison, clés écrites |
| `scripts/lib/importChampsAgent.mjs` | la décision ligne par ligne, pure, sans I/O |
| `scripts/lib/executerImportAgent.mjs` | verrous, sauvegarde relue, lots de 400, annulation |
| `scripts/importerNumerosAgent.mjs` | point d'entrée « Numéro agent » |
| `scripts/importerAgentsCommerciaux.mjs` | point d'entrée « Agent commercial » |

La partie dangereuse — les quatre verrous, la sauvegarde relue depuis le disque
avant la première écriture, les lots avec leur journal d'audit dans le même batch,
l'annulation qui refuse de toucher une fiche modifiée depuis — est **identique**
pour les deux. En avoir deux copies voudrait dire corriger deux fois chaque défaut
qu'on y trouvera, et n'en corriger qu'une le jour où on l'oublie.

`scripts/importerNumerosAgent.mjs` **garde son nom** : les imports déjà passés en
production ont affiché « Pour annuler : node scripts/importerNumerosAgent.mjs
--annuler=… », et cette ligne doit continuer de marcher telle quelle.

### La forme des sauvegardes a changé, les anciennes restent annulables

`avant` est devenu une table `clé → { present, valeur }`, pour accueillir un champ
de plus. Les sauvegardes écrites **avant le 2026-10-13** portent la forme à plat
(`codeAgentPresent`, …) : l'annulation sait lire les deux. Ce n'est pas de la
compatibilité décorative — c'est la seule façon d'annuler l'import des 15 000
numéros déjà passé en production, et un banc d'essai dédié le vérifie.

Pointer une sauvegarde de numéros vers le script des commerciaux (ou l'inverse)
est **refusé**, en nommant le bon script : les deux laissent des dossiers voisins,
et se tromper supprimerait des clés que ce script n'a jamais écrites.

## Garanties vérifiées

- **50 tests unitaires** (`tests/unit/tc-251-import-agents-commerciaux.test.js`)
  et **36 contrôles de bout en bout** sur émulateur : aperçu sans écriture,
  alignement d'orthographe, conflit non écrasé, fiche héritée dont `orange` et
  l'absence des clés agent survivent, journal d'audit, second passage à zéro
  écriture, annulation rendant l'**absence** de la clé, fiche modifiée depuis
  laissée en place, mauvaise sauvegarde refusée, fichier de numéros redirigé.
- **Non-régression de l'import de numéros** : même banc, plus l'annulation d'une
  sauvegarde à l'ancienne forme.

---

# Réunir les fiches d'une même personne

> Spec : [2026-12-16-reunir-fiches-personne-design.md](superpowers/specs/2026-12-16-reunir-fiches-personne-design.md).
> Script : [scripts/reunirFiches.mjs](../scripts/reunirFiches.mjs), logique dans
> [scripts/lib/reunionFiches.mjs](../scripts/lib/reunionFiches.mjs).

Depuis le 5 décembre, une fiche porte toutes les SIM d'une personne. Les fiches
d'avant sont restées une par SIM : ce script les réunit.

## La règle

Deux fiches sont la même personne si elles ont **le même numéro d'identité**, ou
**un numéro personnel en commun** (décision de l'utilisateur, 2026-12-16), de
proche en proche. Le nom n'entre pas dans la règle.

**Depuis le 19 décembre, une SIM en commun** (code ou numéro agent, en chiffres
seuls, tels que la caisse les lit, plus `identifiantsAgent`) relie aussi deux
fiches. La première fusion (lot `reunion-20261218-095148` : 827 groupes réunis)
en avait abandonné 26 : une de leurs SIM était aussi sur une fiche sans même
identité ni même numéro, sans doute un vieux doublon d'avant le garde-fou.

⚠ **Une SIM commune n'est pas toujours une même personne** : l'arbitrage
d'octobre a vu des codes mal saisis et des commerces passés de main, deux noms
sous un même code (`scripts/lib/arbitrageCodesAgent.mjs`). Les groupes signalés
« Rattachées à la gardée par une SIM seulement » se valident un par un, en
comparant les noms — jamais en bloc.

Un numéro, une identité ou une SIM, portés par **5 fiches ou plus sous 3 noms ou
plus**, sont du remplissage (le téléphone de la boutique, un 70000000) : ils ne
relient personne, et `ecartes.csv` les liste. Une identité de moins de 5
caractères, ou « NEANT », n'en est pas une ; une SIM de moins de 7 chiffres, ou
d'un seul chiffre répété (« 00000000 »), non plus. L'ancien champ `orange`
n'est lu que sur une fiche qui n'a ni `codeAgent` ni `numeroAgent`, comme à la
caisse.

## Les commandes

```powershell
# 1. Le rapport — aucune écriture. Il lit l'annuaire (64 lectures).
node scripts/reunirFiches.mjs

# 2. Ouvrir backups/reunion-<horodatage>/groupes.csv dans Excel, et écrire « oui »
#    dans la colonne « valider » de la ligne gardée de chaque groupe à réunir.

# 3. Ce que ferait la fusion — aucune écriture.
node scripts/reunirFiches.mjs --rapport=backups/reunion-<horodatage>

# 4. La fusion, les quatre verrous.
$env:AKAYIS_ALLOW_REUNION = "true"
node scripts/reunirFiches.mjs --rapport=backups/reunion-<horodatage> --execute --allow-production

# Défaire : d'abord l'aperçu, puis l'annulation (mêmes verrous).
node scripts/reunirFiches.mjs --annuler=backups/reunion-<horodatage>
node scripts/reunirFiches.mjs --annuler=backups/reunion-<horodatage> --execute --allow-production
```

Le script demande ensuite de taper le projectId, dans un vrai terminal. Un
terminal où traîne `FIRESTORE_EMULATOR_HOST` est refusé en production. Le dossier
`backups/` est ignoré par git : on y trouve des noms, des identités et des
téléphones. Le terminal, lui, n'affiche aucun nom.

**Avant la première fusion** : `listClientHistory` déployée
(`docs/deployer-les-functions.md` §24), et tous les postes caisse rechargés.

## Ce que dit le rapport

`groupes.csv` : une ligne par fiche, la **gardée** d'abord. C'est la fiche qui a
le plus d'opérations (historique et non terminées), la plus ancienne en cas
d'égalité. Sur sa ligne, les signaux et les blocages du groupe :

| Signal | Ce qu'il faut regarder |
|---|---|
| Identités différentes et liaison Oxygen active | en tête de tout : si ce sont deux personnes, le compte Oxygen relié verrait l’activité de l’autre. Signalé, pas bloqué (décision du 16 décembre) |
| Fiches rattachées par une SIM seulement et liaison Oxygen active | en tête aussi, le même danger par l'autre chemin : si la SIM commune n'est pas la même personne, le compte relié verrait l'activité des SIM de l'autre |
| Identités différentes : sans doute deux personnes | toujours en tête : deux pièces sur un même téléphone, c'est souvent une famille |
| Rattachées à la gardée par une SIM seulement | ces fiches n'ont avec la gardée ni identité ni numéro personnel en commun : seule une SIM les relie. Comparer les noms. Le terminal en donne le nombre |
| Noms différents | une faute de frappe, ou deux personnes |
| Consigne dans le nom | « INTERDIT », « PAS DE DEPOT »… à reporter à la main sur la gardée |
| Plus de 3 numéros personnels | ceux en trop ne restent que dans la copie |
| Non terminées sur une fiche à supprimer | elles restent encaissables à la caisse |
| Liaison Oxygen active sur une fiche à supprimer | l'agent relié à cette fiche ne pourra plus rien demander tant que son patron ne s'est pas relié à la gardée |
| Même SIM sur plusieurs fiches, réunie en une | la SIM n'est gardée qu'une fois ; il lui manquait un code, un numéro, une localité ou un commercial, il est complété |
| Même numéro agent sous un autre code : ce code devient une SIM à part | deux fiches portent le même numéro agent avec deux codes différents. Le second code est ajouté comme une SIM à part, sans le numéro, qui reste sur la SIM de la gardée (décision du 27 décembre : « si code différent, alors ça devient un deuxième code agent ») |
| Même SIM enregistrée par plusieurs boutiques, une seule la gardera | la SIM reste à la boutique de sa copie gardée : c'est elle seule qui pourra la retirer. Un second code garde sa boutique : il n'est pas compté ici |

La colonne `sims` montre chaque SIM : son code, puis « n° » et son numéro
(`4082157 n° 70445566 / 4082311`) ; une SIM sans code, « n° 70445566 ».

Un numéro agent tapé dans la case du code (une fiche porte `70445566` comme
code, une autre l'a comme numéro, avec un code) est **la même SIM** : rien
n'est ajouté ni recopié, la fiche supprimée apporte seulement la localité ou le
commercial qui manquait.

**Bloquent** : plus de 14 SIM (une SIM en double compte une fois ; un second
code compte pour une SIM, et la réunion en mémoire le voit) ; plus de 30
fiches ; une SIM de remplissage sur une fiche à supprimer (la fusion
l'abandonnerait : d'autres fiches la portent) ; des liaisons Oxygen de comptes
différents (à régler dans Oxygen d'abord) ; « Fusion impossible : … », quand le
rapport a essayé la réunion en mémoire et qu'elle échouerait (une localité trop
longue, plus de 14 SIM avec les seconds codes, un même code sous deux numéros
différents, ou une SIM qui en recouvre deux de la gardée — le message dit
lequel des cas). Un groupe bloqué n'est jamais fusionné, même validé.

La limite est passée de 10 à 14 SIM par fiche le 27 décembre (« lève le
maximum ») : 14 est le plafond, car le verrou Oxygen et les crédits du réseau
lisent la fiche et deux identifiants par SIM dans des requêtes bornées à 30
termes (1 + 2 × 14 = 29). La caisse et `commandeSim` appliquent la même limite
une fois déployées (`docs/deployer-les-functions.md` §30).

La gardée est celle du rapport. Déplacer « oui » de la colonne `gardee` sur une
autre fiche ne la change pas : la fusion saute alors le groupe.

## Ce que fait la fusion

- Chaque SIM passe sur la gardée avec **sa** boutique, **sa** date, **sa**
  localité et **son** commercial : elle ne change pas de mains. Une SIM déjà
  sur la gardée n'y est pas ajoutée une seconde fois : elle y est réunie, et
  reçoit le code, le numéro, la localité ou le commercial qui lui manquait —
  jamais un autre à la place. Elle garde la boutique et la date de la copie
  gardée : celle de la gardée, sinon celle de la plus ancienne fiche qui l'a
  apportée.
- Un second code (même numéro agent, autre code) est **ajouté** : une SIM
  nouvelle, avec sa boutique, sa date, sa localité et son commercial, mais sans
  le numéro. Son journal est un déplacement ordinaire, pas un doublon : défait,
  la SIM repart de la gardée comme les autres.
- Un champ vide de la gardée (nom, prénom, identité) est complété ; son nom
  n'est jamais remplacé. Une identité « NEANT » compte pour vide. Les numéros
  personnels sont réunis, 3 au plus ; d'une autre fiche, seuls les vrais
  numéros sont repris (ni « NEANT », ni un numéro de remplissage, ni un texte
  que les règles refuseraient). Un code écrit « 70-12-34-56 » passe en
  chiffres seuls.
- `anciennesFiches` de la gardée reçoit les fiches supprimées : son historique
  les lit. Aucune opération n'est écrite.
- Le journal des SIM garde, pour chaque SIM, la trace d'un déplacement : Oxygen
  voit la SIM « partie » de l'ancienne fiche, comme après « Déplacer ». Celui
  d'une SIM réunie à la sienne porte `doublon: true` ; défait, il n'a pas de
  retour (la SIM ne part pas de la gardée). La garde « hors du groupe »
  cherche chaque SIM telle qu'écrite et en chiffres seuls. Les
  liaisons des fiches supprimées restent actives (plan 6) ; le patron de l'agent
  se relie une fois à la gardée. Oxygen n'est pas prévenu sur le moment : il
  rattrape au prochain accueil de l'agent.
- Un groupe est **sauté** si une fiche a changé depuis le rapport, si une
  liaison Oxygen y est apparue depuis (même d'un seul compte : la validation
  ne l'a pas vue), ou si une fiche à supprimer a une demande d'agent en
  attente : refaire le rapport. Une liaison terminée depuis ne fait rien
  sauter. Un rapport fait avant le 24 décembre ne garde pas les liaisons : ses
  groupes sont tous sautés. Il est
  **abandonné** si une de ses SIM est aussi sur une fiche hors du groupe. Dans
  les deux cas, rien n'est écrit.
- La copie des fiches (`copie-<horodatage>.ndjson`, une par lancement) est
  écrite et relue avant la première écriture. Une fiche modifiée entre la copie
  et sa transaction fait sauter le groupe.
- Chaque groupe fusionné laisse en base une marque (`journalSims`,
  `reunion-<lot>-<groupe>`) qui dit quelle copie le défait et ce qui a été
  écrit. `fusion.ndjson` en garde une trace locale.
- Relancée, la fusion ne refait pas un groupe déjà fait. Les dates sont celles
  du serveur, pas du poste.

## Défaire

`--annuler` lit les marques du lot en base (puis `fusion.ndjson`) : un groupe
fusionné se défait même si le script s'est arrêté avant d'écrire sa ligne
locale. La gardée retrouve ses données d'avant, les supprimées sont recréées,
et le journal dit le retour de chaque SIM.

Un groupe est sauté si la gardée a bougé depuis la fusion — même sa seule
localité, et le script nomme les champs changés — ou si une supprimée existe
de nouveau. **Défaire avant la réouverture des caisses** : une simple
modification de la fiche par une caissière bloque l'annulation.

Un groupe annulé ne se refusionne pas avec le même dossier : refaire un rapport.

## Où en est la réunion (27 décembre 2026, en pause)

Toutes les fusions ont été lancées par l'utilisateur en production, sans un
groupe sauté ni abandonné, sauf les 26 du 19 décembre.

| Lot (`backups/…`) | Règle | Groupes | Fiches supprimées |
|---|---|---|---|
| `reunion-20261218-095148` (19 déc.) | règle A : même identité ou même numéro personnel | 827 (26 abandonnés : SIM aussi hors du groupe) | 1 050 |
| `reunion-20261224-141022` (24 et 25 déc.) | règle de la SIM : 245 groupes sûrs, 137 d'après les cinq règles de l'utilisateur, 84 aux noms presque pareils | 466 | 685 |
| `reunion-20261227-104930` (27 déc.) | décisions du 27 : second code, 14 SIM, banques par localité, un mot du nom en commun | 178 | 302 |

Chaque lot se défait avec `--annuler=<dossier>`, groupe par groupe, tant que
la gardée n'a pas bougé.

**À reporter à la main** : 37 consignes (« INTERDIT », « PAS DE DEPOT »…)
écrites dans le nom d'une fiche supprimée, et absentes de la gardée. Elles
sont listées dans `consignes-a-reporter.csv` (23) et
`consignes-a-reporter-25-12.csv` (11), dans le lot du 24, puis dans
`consignes-a-reporter-27-12.csv` (3), dans le lot du 27.

**Laissé, sur décision de l'utilisateur** (rapport du 27,
`a-relire-27-12-647-groupes.csv`) :
- 455 groupes sans rien en commun dans les noms. C'est sans doute un ancien et
  un nouveau détenteur de la SIM, ou une CNIB et un téléphone recopiés. Ils
  sont reliés par une SIM (environ 200), par une CNIB (environ 160) ou par un
  téléphone (environ 90) ;
- 5 groupes de banques (BOA, BSIC, SONAPOST, le prénom est la localité) : ils
  mêlent deux localités, ou une banque et une autre fiche ;
- 9 groupes avec une liaison Oxygen, à regarder un par un.

**Questions sans réponse :**
- **B.** La SIM restée sur la fiche de l'ancien détenteur : faut-il la lui retirer ?
- **C.** Une CNIB recopiée sur la fiche d'un autre fait échouer « Vérifier mon
  compte » (`numeroSurAutreFiche`) : faut-il la corriger, et sur quelle fiche ?

**Pour reprendre** : un nouveau rapport, puis le tri. Les assistants de tri,
qui n'affichent que des nombres, sont gardés dans `backups/outils-reunion/` :
- `preRemplir27.mjs` applique les décisions du 27 et pose les « oui » avec
  `--ecrire` ;
- `consignesAReporter.mjs` liste les consignes après une fusion ;
- `toutCeQuiReste.mjs` range les groupes restants par famille, mais il lit
  l'ancien format des SIM.

## Tests

| Fichier | Objet |
|---|---|
| `tests/unit/tc-476-reunion-fiches.test.js` | les clés, les groupes, l'analyse, la réunion en mémoire, le rapport |
| `tests/functions/tc-477-reunir-fiches-script.test.js` | le script sur émulateur : rapport, fusion, annulation, verrous |

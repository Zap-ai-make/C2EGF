# Une fiche par agent, avec toutes ses SIM

```
Statut     : conception validée par l'utilisateur sur maquette (2026-12-04) ;
             plan 1 (modèle, gestes, écrans) fusionné en local dans
             feat/espace-patron le 2026-12-05, non déployé ; plan 4 (v6 et
             v11, contrats relus et repris par Oxygen le 2026-12-05) construit
             sur feat/oxygen-v6, non déployé ; plans 2 (historiques) et 3
             (fusion) à venir
Maquette   : https://claude.ai/artifact/NXixrB11ChCbxt3ZveDZxz (six écrans)
Périmètre  : CRM C2EGF (fiches, liste, saisie, historiques, statistiques,
             export, règles, functions), script de fusion, et la part CRM du
             contrat liaison-agent v6 avec Oxygen
Dépend de  : la purge des doublons (2026-10-12), l'annuaire des clients (A1),
             la file d'envoi (G3-G4), la liaison Oxygen v5 (2026-12-03)
```

---

## Pourquoi

Un agent qui a plusieurs SIM agent a aujourd'hui une fiche par SIM chez C2EGF.
Il apparaît comme plusieurs clients, et côté Oxygen il doit relier chaque code
à la main, avec un code de liaison pour chacun.

L'utilisateur veut (2026-12-04) :

- **une seule fiche par agent**, qui porte toutes ses SIM ;
- dans Oxygen, que le **patron** ouvre un compte sur son téléphone et récupère
  d'un coup toutes les SIM de sa fiche. Il partage ensuite, depuis Oxygen, à
  chacune de ses boutiques les SIM qu'elle utilise, en cochant. Un employé ne
  se relie pas lui-même à C2EGF.

## Ce que l'utilisateur a décidé

1. **Un document par agent, avec la liste de ses SIM** (choix B ci-dessous).
2. **Ce qui appartient à la personne**, une fois par fiche : nom, prénom,
   numéro d'identité, **jusqu'à 3 numéros personnels**.
3. **Ce qui appartient à chaque SIM** : code agent, numéro agent, localité,
   agent commercial, boutique qui l'a enregistrée, date d'ajout.
4. **La liste des clients montre une ligne par SIM.** Le numéro d'identité et
   les numéros personnels quittent le tableau, derrière un bouton **Détails**
   qui montre la personne et toutes ses SIM.
5. **La caissière tape le code ou le numéro agent dans la barre, et le client
   s'affiche** : c'est le geste de tous les jours, il doit rester celui-là.
   Dans le formulaire d'opération, taper le code choisit la SIM du même coup.
6. **Historique** sur une ligne : toutes les opérations de la personne, avec
   une colonne Code qui dit quelle SIM.
7. **Supprimer** sur une ligne retire cette SIM ; la fiche disparaît avec sa
   dernière SIM. **Modifier** ouvre la fiche entière.
8. **Toute caissière peut ajouter une SIM** à une fiche existante. **Pas de
   geste « Déplacer »** : une SIM qui change de mains se retire chez l'un et
   s'ajoute chez l'autre. Retirer reste réservé à la boutique qui a enregistré
   la SIM et au patron de C2EGF (rôle `system_manager`, l'espace patron).

> ⚠ DEUX PATRONS DANS CE DOCUMENT. « Le patron de C2EGF » est le
> `system_manager` du CRM. « Le patron de l'agent » est le titulaire de la
> fiche, celui qui ouvre le compte Oxygen. Le texte précise lequel à chaque
> fois.
9. **Les agents qui ont déjà plusieurs fiches sont fusionnés d'un coup, à la
   mise à jour** : un script repère les fiches du même agent, l'utilisateur
   valide la liste, puis lance lui-même le script.
10. **Les anciennes fiches sont supprimées. L'historique des opérations n'est
    ni réécrit, ni déplacé, ni archivé : il reste tel qu'il est.**
11. **Un historique de la SIM** : chez qui elle a été, le nombre d'opérations,
    les dépôts et les retraits avec leurs montants, et toutes ses transactions,
    quel que soit le titulaire. Il s'ouvre depuis Détails, un bouton par SIM
    (voir « L'historique d'une SIM »).

## Objectifs

- Une fiche par agent, ses SIM dedans, chacune avec ses informations propres.
- Rien ne change pour la caissière qui tape un code : la bonne ligne sort en
  tête, et l'opération porte le code de cette SIM.
- Les chiffres par commercial restent justes : une SIM compte pour une SIM,
  avec son commercial.
- Aucune opération existante n'est touchée.
- Oxygen peut relier le patron une fois pour toutes ses SIM (contrat v6).
- Tout marche sans connexion, comme aujourd'hui, sauf ce qui l'exige déjà.

## Non-objectifs

- Réécrire, repointer ou archiver des opérations.
- D'autres réseaux qu'Orange : C2EGF n'opère qu'Orange
  (`STORE_NETWORKS = ['Orange']`). Le champ `moov` dort dans le formulaire et
  reste tel quel.
- Le partage des SIM entre les boutiques du patron : il se fait dans Oxygen.
- Une fusion sans validation humaine.
- Les comptes commerciaux (abandonnés le 2026-12-03).

## Ce qui serait un échec, même si tout « marche »

- Une opération portée sur la mauvaise SIM.
- Une fusion qui montre dans Oxygen l'activité d'un autre agent.
- Un poste caisse resté sur l'ancienne version qui abîme une fiche à plusieurs
  SIM sans que personne ne le voie.
- Une consigne commerciale écrite dans un nom (« INTERDIT », « PAS DE DEPOT »)
  qui disparaît avec une fiche supprimée.
- Les 15 679 fiches réécrites pour l'occasion.

## Contraintes

- `AGENTS.md` : aucun agent n'écrit en production ni ne déploie. Le script de
  fusion se lance par l'utilisateur, `--execute` sur sa seule demande. Tests
  sur émulateur, projets `demo-*`.
- Quota gratuit : chaque lecture compte (`docs/rester-dans-le-quota-gratuit.md`).
- Local d'abord : la caisse ne doit jamais attendre le réseau ; messages courts.
- Les postes caisse peuvent tourner longtemps sur une ancienne version.
- La fiche est commune à toutes les boutiques : toute boutique peut la
  modifier, seule la boutique d'origine la supprime (`firestore.rules`).

---

## Approches considérées

**A. Une fiche par SIM, comme aujourd'hui, reliées par un même titulaire.**
L'historique reste attaché à chaque SIM, une fusion fausse se défait en vidant
un champ, les anciens postes continuent de marcher. Mais il n'y a pas une
fiche par agent dans la base : nom et identité recopiés sur chaque SIM.

**B. Un document par agent, avec la liste de ses SIM. — RETENU**
Une seule fiche par agent dans la base. L'utilisateur l'a choisi en posant
deux conditions : **aucune opération réécrite**, et **les anciennes fiches
supprimées**. Le prix : chaque lecteur du code, de la localité ou du
commercial doit savoir lire une liste de SIM.

**C. Une sous-collection de SIM sous chaque fiche.** Écartée : plus de
lectures pour charger la liste, sans rien apporter de plus que B.

---

## Le modèle de données

### Une fiche à une seule SIM ne change pas

C'est l'immense majorité de la base. **Elle reste exactement comme
aujourd'hui** : `codeAgent`, `numeroAgent` (ou l'ancien `orange`), `localite`,
`agentCommercial`, `registeredStoreId`/`registeredStoreName`, `dateAjout`. Une
fiche sans liste de SIM se lit comme une fiche à une SIM, tirée de ces champs.
C'est la règle de la maison : **le tri se fait à la lecture, rien n'est
réécrit en base** (même principe que `champsAgent`, `src/utils/agentFields.js`).

### Une fiche à plusieurs SIM

Elle porte en plus :

- `sims` : la liste de TOUTES ses SIM, la principale en premier. Chaque SIM :
  `{ id, codeAgent, numeroAgent, localite, agentCommercial,
  registeredStoreId, registeredStoreName, dateAjout }`. `id` est tiré au
  hasard et ne change jamais : c'est lui que visent l'interface et les gestes.
- `identifiantsAgent` : les codes et numéros de toutes ses SIM, en chiffres
  seuls, à plat. Il sert aux recherches serveur par `array-contains`
  (une lecture).
- Les champs du haut (`codeAgent`, `numeroAgent`, `orange`, `localite`,
  `agentCommercial`) restent remplis et **valent ceux de la SIM principale**.
  Un poste pas rechargé, l'annuaire, l'export et tout lecteur d'aujourd'hui
  continuent donc de voir une fiche cohérente : la SIM principale.
- `anciennesFiches` : les identifiants des fiches supprimées par la fusion
  (voir « L'historique »). Absent hors fusion.

**Dix SIM au plus par fiche** (*choix du constructeur de la conception*).
Firestore borne `in` et `array-contains-any` à 30 valeurs, et le verrou Oxygen
compte la fiche plus jusqu'à deux identifiants par SIM : 1 + 2 × 10 = 21. Un
groupe de fusion qui dépasserait dix SIM est mis à part dans le rapport.

### Les numéros personnels

`numeroPersonnel` reste le premier. `autresNumerosPersonnels` : deux de plus
au maximum, même format (la règle `validClient` actuelle, appliquée à chacun).
Les valeurs d'aujourd'hui qui contiennent déjà plusieurs numéros séparés par
« / » restent telles quelles ; la recherche les scinde déjà
(`numerosDe`, `scripts/lib/doublonsClients.mjs`).

### Qui écrit quoi

- **La personne** (nom, prénom, identité, numéros personnels) : le formulaire,
  comme aujourd'hui, par écriture directe.
- **La liste des SIM** (`sims`, `identifiantsAgent`, et les champs miroirs de
  la principale sur une fiche à plusieurs SIM) : **seulement une Cloud
  Function**, qui vérifie l'anti-doublon dans une transaction et journalise.
  Raison : toute boutique peut modifier toute fiche, et accrocher une SIM à
  une fiche reliée à Oxygen ouvre l'activité future de cette SIM au compte du
  patron de l'agent.
- **Le journal des SIM** : chaque ajout, modification ou retrait y laisse une
  entrée (date, fiche, boutique, auteur, identifiants de la SIM). Il doit se
  lire par code ou numéro de SIM : c'est lui qui date les passages d'un
  titulaire à l'autre dans l'historique de la SIM.
- **Les règles Firestore** refusent qu'un client touche à ces champs. Effet
  voulu : un poste resté sur l'ancienne version qui tente de modifier le code
  d'une fiche à plusieurs SIM voit sa modification refusée, au lieu de
  désaccorder la fiche en silence. Sa modification est une écriture directe,
  hors file d'envoi : le refus se voit en ligne, par l'erreur du formulaire.
- Créer une fiche reste une écriture directe, à une seule SIM, sans `sims`.

---

## Les gestes

Une function (nom laissé au constructeur), appelée par la file d'envoi comme
les autres commandes, pour marcher sans connexion :

| Geste | Qui | Ce qu'il fait |
|---|---|---|
| **Ajouter une SIM** | toute caissière | Ajoute la SIM, avec sa boutique et sa date. Refuse une SIM déjà portée par une autre fiche. Une fiche à une SIM devient une fiche à plusieurs SIM (`sims` écrit pour la première fois, la SIM d'origine en premier). |
| **Modifier une SIM** | toute caissière | Code, numéro, localité, commercial de cette SIM. Même anti-doublon. Si c'est la principale, les champs miroirs suivent. |
| **Retirer une SIM** | la boutique qui l'a enregistrée, ou le patron de C2EGF | Retire la SIM de la fiche. La dernière SIM ne se retire pas : on supprime alors la fiche, comme aujourd'hui (boutique d'origine). |

**Une SIM qui change de mains** : on la retire chez l'ancien titulaire, puis
on l'ajoute chez le nouveau. Les opérations passées restent où elles sont ; les
suivantes iront à la nouvelle fiche, et le compte Oxygen de l'ancienne ne les
verra plus. Le journal garde la date du passage.

L'anti-doublon, partout (`_refuserDoublonAgent` côté app, et le serveur),
cherche dans `codeAgent`, `numeroAgent`, `orange` **et** `identifiantsAgent` :
une requête de plus par valeur.

---

## L'écran

### La liste des clients : une ligne par SIM

```
Boutique  Nom  Prénom  Code agent  N° agent  Localité  Commercial  Ajout
KARPALA   NOM  Prénom  1861815     —         Saaba     A           04/11  [Historique][Détails][Modifier][Supprimer]
TANGHIN   NOM  Prénom  6820202     65255062  Tanghin   B           04/12  [Historique][Détails][Modifier][Supprimer]
```

- « Boutique », « Localité », « Commercial », « Ajout » : ceux de la SIM.
- Colonnes retirées du tableau : « Numéro d'identité », « Numéro personnel ».
- Les lignes d'une personne qui a plusieurs SIM portent un repère « N SIM »
  à côté du prénom.
- « Supprimer » n'est actif que sur les SIM enregistrées par la boutique de la
  caissière ; ailleurs il est grisé, avec la raison au survol. Dans l'espace
  patron, il est actif partout.
- Même tableau dans l'espace patron (`PatronClients`).

### La recherche

La recherche est déjà commune à la liste et au formulaire d'opération
(`src/utils/rechercheClients.js`). Elle cherche désormais **par SIM** : chaque
fiche donne une entrée par SIM, avec le nom de la personne et les identifiants
de cette SIM, plus les numéros personnels de la personne.

- Un code ou un numéro agent tapé en entier met **la ligne de cette SIM** en
  tête (le rang 0 d'aujourd'hui).
- Un nom tapé montre toutes les SIM de la personne, chacune avec sa localité.

### Le formulaire d'opération

Choisir une entrée, c'est choisir la fiche **et** la SIM. L'objet client
transmis à `preparerTransaction` porte les champs de cette SIM, dont
`orange` = son code : l'opération porte donc son code et `clientId` = la
fiche, sans changer `preparerTransaction`. La caissière n'a aucune étape de
plus.

### Détails

La personne (nom, prénom, identité, jusqu'à 3 numéros personnels) et la liste
de ses SIM, chacune avec ses informations et ses boutons « Historique de la
SIM », « Modifier », « Retirer ». Une SIM qui a eu un autre titulaire le dit :
« Avant le 12/11/2026, cette SIM était chez KONÉ Ali. » On y trouve aussi
« Ajouter une SIM » et le code de liaison Oxygen. Celui-ci reste un code par
fiche ; sur une fiche à plusieurs SIM, la caissière lit : « Ce code ouvre les
N SIM de cette fiche. »

### Modifier, Supprimer

- **Modifier** ouvre la fiche entière : la personne, puis ses SIM.
- **Supprimer** sur une ligne retire cette SIM (geste « Retirer une SIM ») ;
  sur la dernière SIM, c'est la suppression de fiche d'aujourd'hui.

### Historique de la personne

Toutes les opérations de la personne, toutes SIM, avec le code de la SIM sur
chaque ligne. En tête : le total, puis le nombre d'opérations de chaque SIM,
et un filtre par SIM. Les opérations faites par l'ancien titulaire d'une SIM
n'y sont pas : elles sont dans l'historique de la SIM. Voir « L'historique »
pour les fiches fusionnées.

### Historique de la SIM

Voir « L'historique d'une SIM ».

---

## Les chiffres et l'export

- **Commerciaux et couverture** (`src/utils/reseauStats.js`) : le portefeuille
  se compte **en SIM**. Une opération revient à la SIM dont le code est le
  sien (comparé en chiffres seuls), donc au commercial de cette SIM. Repli : la
  SIM principale, puis la clé d'aujourd'hui (`cleAgent`). Sans ce
  changement, la fusion ferait baisser les chiffres des commerciaux.
- **Export Excel** : une ligne par SIM, les champs de la personne répétés, les
  numéros personnels réunis.
- **Annuaire** (`functions/src/clients/annuaireClients.js`) : il garde aussi
  `sims`, `identifiantsAgent` et `autresNumerosPersonnels`. La liste continue
  de se charger en 64 lectures.

---

## La fusion des agents qui ont déjà plusieurs fiches

### Repérer

Un script en lecture seule, qui s'appuie sur `scripts/lib/doublonsClients.mjs`
(plis, numéros scindés). Deux fiches sont proposées ensemble si elles ont :

- **le même numéro d'identité** (non vide, pas un numéro de remplissage), ou
- **même nom et même prénom** (pliés) **et** au moins un numéro personnel en
  commun.

Jamais sur le nom seul : sur 1 905 groupes de même nom mesurés en octobre,
1 901 étaient des homonymes. Le cas « un propriétaire et ses points de vente »,
que la purge laissait de côté, est justement celui qu'on veut fusionner
maintenant.

Le rapport, pour l'utilisateur, montre pour chaque groupe :
- toutes les fiches et leurs champs, avec la fiche gardée proposée ;
- les noms ou identités qui diffèrent ;
- les **consignes écrites dans les noms** ;
- les opérations en attente et les **demandes d'agent en attente** sur les
  fiches à supprimer ;
- les liaisons Oxygen de ces fiches. Un groupe dont les fiches ont été reliées
  par des **comptes Oxygen différents** est mis à part : plusieurs personnes
  tiennent ces SIM, et l'utilisateur décide.

### Fusionner

Lancé par l'utilisateur, groupe validé par groupe validé, une transaction par
groupe :

1. **Fiche gardée** : celle qui a le plus d'opérations, la plus ancienne en cas
   d'égalité (*choix du constructeur de la conception*). Ses champs de
   personne sont gardés ; un champ vide est complété par une autre fiche ; les
   numéros personnels sont réunis, 3 au plus (les autres listés dans le
   rapport).
2. Les SIM de toutes les fiches du groupe passent dans `sims` de la fiche
   gardée, chacune avec **sa** localité, **son** commercial, **sa** boutique
   et **sa** date. Rien à trancher pour elles.
3. `anciennesFiches` reçoit les identifiants des autres fiches.
4. Les autres fiches sont **supprimées**. Le script en garde une copie
   complète dans un fichier local, pour les restaurer si une fusion était
   fausse.
5. Les liaisons Oxygen actives sur les fiches supprimées sont fermées
   (`finLe`), avec la fusion pour motif. Le patron de l'agent se relie une
   fois, avec un code généré sur la fiche gardée.
6. Un groupe qui a une demande d'agent en attente sur une fiche à supprimer est
   refusé tant qu'elle n'est pas traitée : à l'acceptation, la caisse relit la
   fiche de la demande, qui n'existerait plus.
7. Après la fusion : l'annuaire est reconstruit.

**Avant la première fusion, tous les postes caisse sont rechargés** sur la
nouvelle version.

---

## L'historique

**Aucune opération n'est touchée** : chacune garde son `clientId`, son
`client` recopié et son `code`.

- Les listes de la boutique (non terminées, historique) ne changent pas : les
  opérations d'une fiche supprimée y restent, avec le nom recopié à la saisie.
- Un crédit « Non Terminées » d'une fiche supprimée reste **encaissable à la
  caisse**. L'agent ne peut plus le rembourser depuis Oxygen : accepté par
  l'utilisateur.
- **Historique d'une fiche fusionnée** (*choix du constructeur de la
  conception*) : il lit aussi les opérations de ses `anciennesFiches`, sans
  rien leur écrire (`clientId in [...]`, 30 au plus). C'est ce qui garde
  l'historique « tel qu'il est », au lieu de le rendre invisible depuis la
  fiche.
- **Côté Oxygen**, rien ne change pour le passé : les opérations d'une fiche
  supprimée ne se voient que par les liaisons qui étaient sur elle, comme
  aujourd'hui. La liaison du patron de l'agent sur la fiche gardée ne lit pas
  les anciennes fiches. C'est ce qui empêche une fusion de montrer l'activité
  passée d'une SIM qui avait un autre titulaire.
- Une opération saisie hors ligne sur une fiche supprimée, envoyée après la
  fusion, garde son `clientId`. L'historique de la fiche gardée la lit par
  `anciennesFiches`. Le constructeur vérifie que la modifier reste possible
  quand sa fiche n'existe plus (le formulaire relit le client).

---

## L'historique d'une SIM

Demandé par l'utilisateur le 2026-12-04, validé sur la maquette.

### Ce qu'il montre

- **En tête** : le code et le numéro de la SIM, son titulaire d'aujourd'hui,
  sa localité, son commercial.
- **« Chez qui elle a été »** : un bloc par titulaire, le plus récent en
  premier. Pour chacun : son nom, la période, le nombre d'opérations, les
  dépôts (nombre et montant) et les retraits (nombre et montant).
- **« Ses opérations »** : toutes les opérations faites avec cette SIM, quel
  que soit le titulaire, les plus récentes en premier, page par page. Chaque
  ligne porte le nom du titulaire. Un filtre par titulaire. Un bandeau à
  chaque changement de titulaire (« 12/11/2026 · la SIM passe de KONÉ Ali à
  TRAORÉ Moussa »).

On l'ouvre depuis Détails (un bouton par SIM) et depuis l'historique de la
personne.

### Comment il se lit, sans rien réécrire

Chaque opération porte déjà le code de la SIM au moment de la saisie (`code`,
tiré de `client.orange` par `preparerTransaction`), la fiche du titulaire
(`clientId`) et son nom recopié (`client`). L'historique de la SIM se lit donc
dans les opérations telles qu'elles sont :

- Une function, comme celle de l'historique de la personne, cherche dans
  `history` et `drafts` les opérations dont `code` vaut l'un des identifiants
  de la SIM (code agent, numéro agent, sous leurs écritures connues).
- **Titulaire = la fiche** de l'opération. Une fiche supprimée par la fusion
  compte pour la fiche qui l'a absorbée (`anciennesFiches`) : c'est la même
  personne, pas deux titulaires. Le nom vient de la fiche si elle existe, sinon
  du nom recopié sur l'opération.
- **La période** : après la mise à jour, le journal des SIM date exactement
  chaque passage. Avant, ce sont les dates de la première et de la dernière
  opération du titulaire avec cette SIM.
- **Les montants ne comptent que les opérations validées** (*choix du
  constructeur de la conception*) : une opération annulée garde son montant
  alors que l'argent est revenu aux soldes, et l'historique de la personne
  refuse déjà de les additionner pour cette raison (`HistoriqueClientPanel`).
- **Les totaux se calculent côté serveur par agrégation** (nombre, somme), pas
  en lisant chaque opération ; la liste se charge page par page. Rien n'est
  chargé tant que la caissière n'ouvre pas l'historique.
- Comme l'historique de la personne, il demande la connexion ; hors ligne, un
  message court le dit.

### Qui le voit

Toute caissière, comme l'historique de la personne aujourd'hui : toute
boutique lit déjà l'historique de toute fiche. **Rien ne passe à Oxygen** : le
compte du patron de l'agent ne voit toujours pas les opérations de l'ancien
titulaire d'une SIM.

### À vérifier avant de construire

**L'écriture du code sur les anciennes opérations.** `code` est la valeur du
champ `orange` de la fiche au moment de la saisie : selon les époques, un code
agent ou un numéro, peut-être avec des espaces ou un indicatif. Un script en
lecture seule, lancé par l'utilisateur, mesure les écritures réellement
présentes. La function interroge ensuite toutes celles d'une SIM (`in`, 30
valeurs au plus). Si une écriture n'est pas couverte, les opérations qui la
portent manquent à l'historique de la SIM sans que rien ne le signale.

---

## La part CRM du contrat liaison-agent v6

Oxygen a écrit le contrat : `C:\dev\oxygen\docs\contrats\liaison-agent.md` §10
(version 6) et `demande-operation.md` §12 (version 11), branche securite-codes,
commit f2680b7. Relu par le CRM le 2026-12-05 : d'accord sur le fond, quatre
corrections (A à D ci-dessous) envoyées à la session oxygen-df, et les
décisions de l'utilisateur sur les noms et l'affichage. Le contrat fait foi ;
ce qui suit est ce que le CRM en fait.

- **Verrou « un seul compte actif »** : chaque NOUVELLE liaison porte
  `clesVerrou` = l'id de la fiche + les identifiants de toutes ses SIM, en
  chiffres seuls (21 au plus : 10 SIM × code et numéro). `relier` ferme les
  liaisons actives qui partagent une clé (`array-contains-any`, 30 au plus).
  Les liaisons d'avant n'ont que `cleVerrou` : la requête d'aujourd'hui sur
  `cleVerrou`, et celle sur `clientId`, restent. Il ne peut donc y avoir qu'un
  compte, celui du patron de l'agent, par fiche.
  ⚠ Depuis le plan 6 (`2026-12-07-sim-partie-oxygen-design.md`), une liaison
  d'une AUTRE fiche trouvée par ces clés n'est fermée que si cette fiche porte
  encore une SIM de la fiche reliée : une SIM partie ne coupe plus son ancien
  titulaire.
- **`relier`** (et son rejeu par `resultat`) : `codes: [{ code?, numero? }]`,
  toutes les SIM de la fiche, la principale en premier, en chiffres seuls,
  au moins l'un des deux (correction A : une SIM peut n'avoir qu'un numéro).
- **Deux refus de `relier`**, rendus sans consommer le code et seulement une
  fois le code reconnu bon, quand le compte a déjà une liaison active sur une
  AUTRE fiche :
  - `autre_nom` : cette autre fiche est à un autre nom ;
  - `fiche_double` : elle est au même nom.
  **Même nom** (décision de l'utilisateur, 2026-12-05) : nom avec nom, prénom
  avec prénom, à l'identique ; seules la casse et les espaces en trop ne
  comptent pas. Les accents comptent. Une liaison dont la fiche n'existe plus
  ne compte pas.
- **`lireActivite`** :
  - première page d'une liaison active : `codes`, comme les noms en v5 ;
  - entrée `codes` (1 à 20, code ou numéro d'une SIM, correction B) : seules
    les lignes et les non terminées de ces SIM reviennent. Une ligne dont le
    code n'est celui d'aucune SIM de la fiche est comptée à la principale.
    Filtré après lecture : la réponse s'allège, pas les lectures, tant que les
    écritures du code ne sont pas mesurées (voir l'historique de la SIM). La
    liste des non terminées est complète pour ces codes seulement
    (correction C) ;
  - entrée `depuis` (ms), sans curseur seulement, sinon 400 (correction D) :
    le premier remplissage part du plus tardif du début des périodes et de
    `depuis`. Les non terminées n'en dépendent pas ;
  - une ligne née d'une demande rend `pointDeVente?` et `demandeur?` ; chaque
    tranche de `reglements`, `demandeur?`.
- **`liaison_remplacee`** : une liaison fermée qui porte `remplaceePar`, quand
  la liaison qui la remplace est au même compte, répond
  `{ ok: false, raison: 'liaison_remplacee', remplaceePar }` en 200, dans
  toutes les actions qui reçoivent une liaison. Seule la fusion (plan 3) pose
  `remplaceePar` : avant elle, aucune liaison n'est remplacée.
- **`rechercher`** : trouve la fiche par n'importe quel code ou numéro (une
  requête de plus, sur `identifiantsAgent`) ; rend toujours seulement trouvé +
  distributeur, jamais les autres codes. `relier` cherche de même.
- **`demander`, `rembourser`, `rembourserSiege`** gagnent en entrée :
  - `code` : code ou numéro d'une SIM de la fiche, en chiffres (correction B),
    sinon `code_inconnu`. Obligatoire quand la fiche porte plusieurs SIM ;
    absent, la SIM principale. Pour `rembourser`, la SIM de la ligne visée ;
  - `pointDeVente` : 1 à 40 caractères, facultatif. Gardé, rendu, jamais
    affiché à la caisse (décision de l'utilisateur, 2026-12-05) ;
  - `demandeur: { compte, personne, nom, titre }`, facultatif : `compte` et
    `personne` au format des comptes, `nom` de 1 à 80 caractères, `titre`
    parmi 'Gérante', 'Gérant', 'Patron'. Affichage seulement : il n'autorise
    rien, ne va dans aucun journal.
  La demande rendue gagne `code?`, `pointDeVente?` et `demandeur?`, tels
  qu'ils sont arrivés.
- **À l'acceptation**, dans la même transaction : la SIM est revérifiée sur la
  fiche (sinon refus, la caissière rejette) ; l'opération prend le code de
  cette SIM et recopie `pointDeVente` et `demandeur` ; une tranche de
  remboursement recopie `demandeur`. Une ligne rouverte les garde, comme
  `demandeId`.
- **À la caisse** (décision de l'utilisateur, 2026-12-05) : à côté du nom de
  l'agent, une étiquette « Patron », ou « Awa Ouédraogo · Gérante » pour une
  gérante ou un gérant. Pas de point de vente. La colonne Code montre la SIM
  de la demande. Une demande sans ces champs s'affiche comme aujourd'hui.
- **`genererCodeLiaison`** : un code par fiche.
- **Ordre** : le CRM d'abord (plan 1 déployé, puis cette part), postes
  rechargés, puis Oxygen sur le « publie » de l'utilisateur. Un champ d'entrée
  inconnu reste refusé : Oxygen n'envoie les nouveaux champs qu'une fois cette
  part en service.

---

## Risques

- **Fusion à tort.** Le compte relié voit l'activité future des SIM d'un autre agent
  et peut faire des demandes sur elles. Garde-fous : validation humaine, mise
  à part des groupes à plusieurs comptes Oxygen, copie des fiches supprimées.
  L'activité passée reste protégée.
- **Postes non rechargés.** Ils voient la SIM principale seulement. Leur
  anti-doublon ne voit pas les autres SIM et pourrait recréer une fiche pour
  l'une d'elles. Les règles refusent qu'ils touchent aux SIM. Il faut les
  recharger avant la fusion.
- **Consignes dans les noms.** Elles sont signalées par le rapport, à reporter
  à la main sur la fiche gardée.
- **Coût.** Une requête de plus pour `rechercher`, `relier` et l'anti-doublon ;
  une lecture de plus pour l'historique d'une fiche fusionnée ; une fusion
  écrit une fiche et en supprime quelques-unes, par groupe, une fois.
  L'historique d'une SIM ne coûte qu'à l'ouverture : quelques agrégations et
  une page d'opérations.
- **Historique d'une SIM incomplet.** Une écriture du code oubliée fait
  manquer des opérations en silence : d'où la mesure préalable (« À vérifier
  avant de construire »).

## Laissé au constructeur

Les noms des champs et des functions, la mise en page de Détails, les index
Firestore, le découpage des lots, les tests (émulateur, `demo-*`), et la façon
de réutiliser `doublonsClients.mjs`.

## Ordre de livraison

1. Le modèle et la lecture « une fiche = ses SIM », avec les fiches
   d'aujourd'hui lues comme des fiches à une SIM.
2. La recherche par SIM, la liste, Détails, la saisie.
3. Les gestes sur les SIM (function, règles, journal), les 3 numéros
   personnels.
4. L'historique de la SIM, après la mesure des écritures du code.
5. Les chiffres, l'export, l'annuaire.
6. Le script : rapport d'abord, fusion ensuite.
7. La part CRM du v6, quand Oxygen aura écrit le contrat.

Déploiement par l'utilisateur. Postes rechargés. Rapport relu et validé. Puis
fusion.

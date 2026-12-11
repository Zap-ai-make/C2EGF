# Fiche à plusieurs SIM : améliorations après la mise en service

Statut : design court, approuvé par l'utilisateur le 2026-12-06 (« vas y ») ;
construit le 2026-12-06 sur `feat/sim-ameliorations` (plan 5), non déployé
(docs/deployer-les-functions.md §11).
Suite de `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md` (plan 1, en ligne le 2026-12-06).

## Pourquoi

Après avoir parcouru le back-office en production, l'utilisateur veut moins
d'écrans et des gestes plus directs :

- ajouter une SIM ne doit pas ouvrir tout le formulaire de la fiche ;
- une SIM qui change de mains se déplace d'un geste, au lieu de « retirer chez
  l'un, puis ajouter chez l'autre », que la règle de retrait rend souvent
  impossible au comptoir ;
- ce qui est déjà dans Détails n'a pas à être répété ailleurs.

## Ce que l'utilisateur a décidé

1. **Détails › « + Ajouter une SIM »** ouvre une petite fenêtre qui ne demande
   que cette SIM (code, numéro, localité, commercial), au lieu du formulaire
   « Modifier la fiche ».
2. **Déplacer une SIM** : quand le code ou le numéro tapé est déjà sur la fiche
   d'une autre personne, l'alerte (« Cette SIM est sur la fiche de KONÉ Ali. »)
   propose un bouton qui déplace la SIM vers la fiche ouverte, avec une petite
   animation de migration.
3. **Toute caissière** peut déplacer une SIM, quelle que soit la boutique qui
   l'a enregistrée (réponse du 2026-12-06 ; « comme Retirer » était proposé).
4. **« Modifier » disparaît du tableau des clients** : on passe par Détails ›
   Modifier la fiche.
5. **Le code de liaison Oxygen disparaît de l'historique** : il reste dans
   Détails.

## Approches considérées

- **Une action « déplacer » dans `commandeSim` (retenue).** Une seule commande,
  une seule transaction : retirer la SIM de la fiche A et l'ajouter à la fiche
  B, anti-doublon compris, une entrée de journal. Elle part par la file d'envoi
  comme les autres gestes, donc sans connexion.
- **Enchaîner « retirer » puis « ajouter » depuis la caisse (écartée).** Deux
  commandes dans la file : hors connexion, si la première passe et pas la
  seconde, la SIM n'est plus sur aucune fiche. Et « retirer » reste réservé à
  la boutique qui a enregistré la SIM, ce qui contredit la décision 3.

## Le design

### La fenêtre « Ajouter une SIM »

```
Ajouter une SIM — OUEDRAOGO Issa
Code agent  [76445566      ]   N° agent [        ]
Localité    [Tanghin       ]   Commercial [ B    ]
⚠ Cette SIM est déjà sur la fiche de KONÉ Ali.
  La fiche de KONÉ Ali sera supprimée.      ← seulement si c'est sa dernière SIM
  [ Déplacer vers cette fiche ]
                                   [Annuler] [Ajouter]
```

- Ouverte depuis Détails (le bouton « + Ajouter une SIM » existant), côté
  caisse. Grisée à `MAX_SIMS` comme aujourd'hui.
- « Ajouter » envoie le geste `ajouter` existant, puis ferme la fenêtre ; la
  nouvelle carte apparaît dans Détails.
- Même validation et même alerte de doublon (`porteurDe`) que « Modifier la
  fiche ». « Ajouter » est bloqué tant qu'un doublon est affiché.

### Déplacer une SIM

- **Où** : sous l'alerte de doublon, dans la fenêtre « Ajouter une SIM » et
  dans « Modifier la fiche » (groupe d'une SIM **ajoutée** ; une SIM existante
  modifiée vers un code pris garde l'alerte seule — y déplacer remplacerait une
  SIM par une autre, ce que personne n'a demandé ; choix du plan 5). Jamais
  quand le porteur est la fiche ouverte elle-même. L'alerte garde son texte
  actuel, déjà testé : « Cette SIM est déjà sur la fiche de KONÉ Ali. » À la
  création d'une fiche aussi (`ClientForm`) : voir « Créer la fiche avec cette
  SIM » plus bas (ajout du 2026-12-07).
- **Un clic, tout de suite** : le bouton envoie le geste, sans attendre
  « Enregistrer » ; la file d'envoi l'applique d'abord sur l'appareil (les
  deux fiches), puis au serveur.
- **Ce qui part** : la SIM entière (code et numéro ensemble), quel que soit
  l'identifiant tapé. Elle garde sa localité et son commercial, sauf les
  champs que la caissière a remplis dans le groupe. Elle est réenregistrée
  par la boutique de la caissière, à la date du jour (c'est elle qui pourra la
  retirer ensuite).
- **La dernière SIM de l'autre fiche** : elle part quand même, et l'ancienne
  fiche est supprimée, **même si une autre boutique l'a créée** (conséquence
  de la décision 3). L'alerte l'annonce avant le clic : « La fiche de KONÉ Ali
  sera supprimée. »
- **La principale de l'autre fiche** : si elle part, la SIM suivante devient
  la principale, et les champs miroirs suivent (comme un retrait).
- **Côté serveur** (`commandeSim`, action `deplacer`) : lit les deux fiches
  dans la transaction, retire la SIM de la source, l'ajoute à la cible
  (`MAX_SIMS` de la cible, anti-doublon sur toutes les autres fiches), écrit
  les deux fiches (ou supprime la source) et une entrée `journalSims` (action
  `deplacer`, fiche source, fiche cible, SIM avant et après, boutique, auteur,
  heure). Refus clairs : la SIM n'est plus sur la fiche source (déjà
  déplacée), la cible est pleine, la cible n'existe plus.
- **L'animation** : la carte de la SIM glisse du nom de l'autre personne vers
  la liste des SIM de cette fiche (environ 400 ms). Sans mouvement (réglage du
  système), elle apparaît simplement.

### Créer la fiche avec cette SIM (ajout du 2026-12-07)

> Le bouton et son envoi en un clic sont remplacés le 2026-12-09 par
> « Déplacer la SIM dans cette fiche » (section « Retours de l'essai en
> production » plus bas). Restent valables : les deux envois (la fiche sans
> code, puis le déplacement), l'essai du déplacement avant tout envoi, et la
> fiche sans code qui reçoit sa première SIM.

L'utilisateur a voulu le déplacement dès la création d'une fiche (« Ajouter un
client »), d'abord laissé hors du plan 5 ; il a accepté cette proposition le
2026-12-07 (« vas y avec ta proposition »).

- **Où** : sous l'alerte de doublon de `ClientForm`, en création seulement
  (jamais en modification). Un bouton « Créer la fiche avec cette SIM », à
  côté de « Ouvrir sa fiche pour la modifier ». Si c'est la dernière SIM de
  l'autre fiche, la même phrase qu'ailleurs : « La fiche de X sera supprimée. »
- **Un clic** : le nom et le prénom sont contrôlés comme à l'enregistrement ;
  la fiche part SANS code ni numéro agent, puis la SIM entière y est déplacée
  (geste `deplacer`, la localité et le commercial tapés remplacent ceux de la
  SIM). Deux envois, dans cet ordre, par la file : hors connexion aussi.
- **Le déplacement est essayé avant d'envoyer la fiche** : refusé sur
  l'appareil, rien ne part. Refusé plus tard par le serveur (la SIM partie
  ailleurs entre-temps), la fiche reste créée sans SIM, et la liste des envois
  le dit.
- **L'animation** : le message « SIM … déplacée depuis la fiche de X. » glisse
  à la place de l'alerte, environ 600 ms, puis la fenêtre se ferme comme après
  un enregistrement.
- **Une fiche sans code ni numéro qui reçoit une SIM** (ajoutée ou déplacée) :
  cette SIM devient sa première, au lieu de s'ajouter derrière une carte vide.
  Vaut aussi pour les vieilles fiches sans code, et côté serveur
  (`commandeSim`, déjà au §11 du déploiement).

### Retours de l'essai en production (2026-12-09)

Demandés par l'utilisateur après son premier essai ; les choix marqués
« (choix) » sont ceux de l'assistant.

- **Le message dit ce qui est pris** : « Ce code agent est déjà celui de… »
  quand la valeur tapée est le code agent d'une SIM de l'autre fiche, « Ce
  numéro agent est déjà celui de… » quand c'est son numéro agent (au lieu de
  « Cet identifiant agent »). La ligne d'identité sous le message montre cette
  SIM-là, pas la principale (choix : « kafando ibrahim · Code 1111111 »
  affiché pour un 2222222 tapé égarait).
- **Les numéros personnels ne se répètent pas** (« les nom, prénom, localité et
  commercial peuvent se répéter, mais pas les numéros personnels ») : un
  numéro personnel tapé (les trois cases) qui est déjà un numéro personnel
  d'une autre fiche est signalé pendant la saisie et bloque Enregistrer, à la
  création comme dans « Modifier la fiche ». À la création, avec « Ouvrir sa
  fiche pour la modifier » ; dans une transaction, le texte « Ajoutez cette
  SIM à sa fiche depuis l'onglet Clients. » à la place (choix, relecture du
  plan 8 : choisir sa fiche y prendrait sa SIM principale, et la SIM tapée
  serait perdue) ; dans « Modifier la fiche », le message seul (choix : une
  fiche est déjà ouverte). Une case peut porter plusieurs numéros
  (« A / B ») : chacun compte. L'import d'un fichier refuse aussi un numéro
  en double dans le fichier même, et dit la raison du premier refus. Comparaison sur les 8 derniers chiffres (choix : « +226 70 12
  34 56 » et « 70123456 » sont le même numéro). Seuls les numéros tapés ou
  changés sont contrôlés : un doublon déjà en base ne bloque pas une fiche
  qu'on modifie sans toucher ce numéro. Pas de comparaison avec les codes et
  numéros agent (choix). Contrôle sur la liste en mémoire (l'annuaire porte
  les numéros personnels) : aucune lecture de plus.
- **« Déplacer la SIM dans cette fiche »** remplace « Créer la fiche avec
  cette SIM » : un clic prend la SIM tout de suite — l'alerte laisse la place
  au message « SIM … déplacée depuis la fiche de X. » (animation), le code et
  le numéro agent de la SIM remplissent leurs cases, la localité et le
  commercial aussi s'ils sont vides — et la caissière continue de remplir.
  « Enregistrer » crée la fiche puis y déplace la SIM (les deux envois de
  l'ajout du 2026-12-07). Fermer le formulaire sans enregistrer ne déplace
  rien (choix : la fiche n'existe pas encore). Changer ensuite le code ou le
  numéro agent annule la prise.

### Une personne déjà connue : ajouter la SIM à sa fiche (2026-12-09)

Demande de l'utilisateur : quand la caissière enregistre un « nouveau » client
qui a déjà une fiche, sans le savoir, il faut seulement ajouter la nouvelle SIM
à sa fiche. Décisions de l'utilisateur : la personne est reconnue par son
**numéro personnel** et son **numéro d'identité**, et par eux seuls (« ne tiens
pas compte de nom et prénom, on s'en sortira pas ») ; ce lot part avec le
plan 8.

- **Le numéro d'identité ne se répète pas** non plus, comme le numéro
  personnel : signalé pendant la saisie, bloque Enregistrer (création,
  « Modifier la fiche » pour un numéro changé, ajout, import). Comparé en
  majuscules, lettres et chiffres seuls (choix). Ignorés (choix, contre les
  valeurs de remplissage) : moins de 5 caractères, un seul caractère répété
  (« 00000000 »), « NEANT », « AUCUN », « AUCUNE », « INCONNU », « NONE ». Même
  garde pour le numéro personnel : un seul chiffre répété ne compte pas.
- **« C'est elle : ajouter la SIM à sa fiche »** : dans l'alerte du numéro
  personnel ou d'identité, à la création seulement (et dans une transaction,
  à la place du texte « Ajoutez cette SIM… »). Un clic fait basculer le
  formulaire : « Nouvelle SIM pour OUEDRAOGO Awa », les champs de la personne
  se cachent, restent ceux de la SIM (code, numéro, localité, commercial), et
  « Annuler » revient à la création. « Ajouter la SIM » ajoute la SIM à sa
  fiche (geste `ajouter`) ; si la SIM a été prise à une autre fiche
  (« Déplacer la SIM dans cette fiche »), elle y est déplacée (geste
  `deplacer`). Aucune fiche n'est créée, la personne n'est pas modifiée.
- Une SIM déjà sur la fiche de cette personne : l'alerte de doublon habituelle,
  sans « Déplacer » ; Enregistrer reste bloqué.
- **Dans une transaction**, l'opération part sur cette nouvelle SIM de la
  personne.
- Front seul : `commandeSim` sait déjà ajouter et déplacer.
- Relecture du plan 9 (choix de l'assistant) :
  - une valeur (numéro personnel ou d'identité) portée par **trois fiches ou
    plus** est traitée comme du remplissage : elle ne désigne personne ;
  - l'identité désigne une fiche et un numéro personnel une autre : les deux
    sont dites, sans « C'est elle » (on ne sait pas laquelle est la personne) ;
  - en mode « Nouvelle SIM », la fenêtre s'intitule « Ajouter une SIM à sa
    fiche », le focus va au titre, et « Annuler » le rend à « C'est elle » ;
    la fiche choisie, supprimée entre-temps, ramène à la création ;
  - une SIM prise à la fiche même de la personne est refusée avant la file ;
  - la page Clients dit ce qui vient d'être enregistré.

### Une SIM paie le crédit d'une autre (2026-12-10)

Demande d'Oxygen après l'essai du 2026-12-09 : un dépôt à crédit pris avec la
SIM A, que le patron veut rembourser depuis la SIM B de la même fiche. Le
contrat v11 §12.2 l'interdisait (`code_inconnu`).

Décisions de l'utilisateur :

- **Toute SIM de la fiche peut payer** le crédit d'une autre SIM de la fiche,
  et celui d'une SIM partie de la fiche. La dette est celle du patron.
- **En Orange Money, l'argent part du numéro de la SIM qui paie.** La caisse
  le dit, la caissière le compare à son SMS.

Le contrat (`rembourser`, réponse envoyée à Oxygen) :

- le même champ `code`, qui désigne désormais la SIM qui paie : accepté s'il
  est une SIM actuellement sur la fiche, ou le code de la ligne elle-même
  (une SIM partie qui paie son propre crédit, comme avant) ; sinon
  `code_inconnu` ;
- `operationId`, sans `code`, `rembourserSiege` : inchangés ;
- la réponse rendue à Oxygen ne change pas.

Côté C2EGF :

- la demande garde `agent.code` (la SIM du crédit, ce que la caissière lit sur
  la ligne) et reçoit `payePar` (le code de la SIM qui paie, à défaut son
  numéro) quand cette SIM ne porte pas le code de la ligne ;
- sous la ligne de crédit, la demande dit « Payé par la SIM … », et la
  demande seule aussi quand la ligne n'est pas à l'écran. Quel que soit le
  mode, espèces comprises ;
- retour de l'essai (2026-12-11, décision de l'utilisateur) : la caisse dit
  le **code** de la SIM qui paie, plus son numéro, et dans tous les modes
  (avant : le numéro, en Orange Money seulement) ;
- relecture (choix) : `payePar` est posé dès que le code affiché sur la ligne
  ne dit pas d'où vient l'argent — aussi pour une ligne sans code ou au code
  corrigé depuis, même payée par la SIM à laquelle elle est comptée ;
- l'acceptation ne change pas : la tranche va sur la ligne visée, l'argent
  dans la caisse selon le mode.
- `pointEntreeOxygen` à redéployer, puis le front. Oxygen ne publie qu'après.

### Les SIM poussées à Oxygen (2026-12-10)

Pendant l'essai, une SIM ajoutée à une fiche n'est arrivée dans l'app Oxygen
que jusqu'à 6 h plus tard : Oxygen relisait la fiche toutes les 6 h. Oxygen
proposait de relire toutes les 30 min, ce qui coûtait 150 à 250 lectures par
liaison et par jour sur notre quota gratuit.

Décision de l'utilisateur : **C2EGF prévient Oxygen et lui pousse la SIM tout
de suite.** Oxygen ne relit plus rien d'automatique (décision prise aussi
chez eux). Approches écartées : relire toutes les 30 min (coût, retard), et les
deux à la fois.

- **Quand** : après chaque geste réussi de `commandeSim` (ajouter, modifier,
  retirer, déplacer), rejeu compris. Fiches touchées : la fiche du geste, et
  celle de départ pour un déplacement.
- **À qui** : un signal par liaison active (`finLe` nul) de chaque fiche
  touchée, sur le canal du signal v9 §10, avec la même identité.
- **Quoi** : `{ action: 'signal', liaison, codes?, anciennesSims, etatLe }`, le
  contenu de la première page de `lireActivite` pour cette liaison, sans le
  nom. Fiche supprimée : `codes` absent. `etatLe` : l'heure de la lecture ;
  Oxygen ignore un état qui n'est pas plus récent que le dernier appliqué.
- **Meilleur effort** : un envoi, 3 s au plus, jamais rejoué ; un échec est
  journalisé et ne fait jamais échouer le geste. Les rattrapages d'Oxygen
  restent : tirer l'accueil, relecture sur `code_inconnu`.
- **Coût** : une requête des liaisons par fiche touchée ; quand il y en a,
  la fiche, deux requêtes du journal, et une requête des périodes par liaison.
- Relecture (choix) : une modification qui ne touche ni le code ni le numéro
  (localité, commercial) n'envoie rien ; les fiches signalées sont celles du
  résultat du geste, pas de la requête (un rejeu forgé ne vise rien d'autre) ;
  chaque fiche et chaque liaison échouent seules, avec le code de l'erreur
  dans le journal ; le délai reste celui du signal v9 (3 s), à surveiller.
- Contrat Oxygen : liaison-agent §10.6.5. `commandeSim` à redéployer ;
  Oxygen ne publie qu'après.

### Nettoyage

- `TableRow` : plus de bouton « Modifier » dans le tableau des clients (caisse).
  Détails et Supprimer restent.
- `HistoriqueClientPanel` : plus de `CodeLiaisonOxygen`.

## Ce que cela change ailleurs

- **Oxygen** : les opérations suivantes de la SIM vont à la nouvelle fiche ;
  les passées restent à l'ancienne. Si c'était la dernière SIM, le compte
  Oxygen de l'ancienne fiche ne voit plus rien. Rien à changer côté contrat.
- **Règles Firestore** : inchangées (la liste des SIM n'est déjà écrite que
  par `commandeSim`).
- **Historique de la SIM (plan 2)** : il lira l'entrée `deplacer` du journal
  pour dater le passage d'un titulaire à l'autre.

## Non-objectifs

- Demander une validation du patron avant un déplacement.
- L'historique de la SIM (plan 2).

## Laissé au constructeur

Les noms (composant de la fenêtre, champs du journal), le détail de
l'animation, la forme exacte des messages de refus.

## Mise en service

`commandeSim` à redéployer seule (docs/deployer-les-functions.md §1-§2), puis
le front et le rechargement des postes. Un poste non rechargé ne propose pas
de déplacer et garde « Modifier » dans le tableau ; il ne casse rien.

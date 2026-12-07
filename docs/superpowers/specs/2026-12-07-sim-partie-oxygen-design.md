# Une SIM qui quitte la fiche d'un agent relié à Oxygen

Statut : design court ; l'utilisateur a demandé le 2026-12-06 « fonce avec tes
propositions ». Construit le 2026-12-07 sur `feat/sim-ameliorations` (plan 6),
non déployé (docs/deployer-les-functions.md §12). Suite de `2026-12-06-fiche-multi-sim-ameliorations-design.md`
(plan 5, déplacer une SIM).

## Pourquoi

Une SIM peut quitter la fiche d'un agent : déplacée vers la fiche d'une autre
personne (plan 5), ou retirée. L'utilisateur veut que cela n'abîme pas
l'activité de l'agent qui a d'autres SIM :

- son app Oxygen reste reliée, ses autres SIM marchent comme avant ;
- la SIM partie s'affiche grisée parmi ses SIM, avec l'annonce qu'elle ne lui
  appartient plus ;
- il voit les anciennes opérations de cette SIM, sans pouvoir en faire de
  nouvelles.

## Ce qui se passe aujourd'hui (le défaut)

- `relier` ferme toute liaison active trouvée par le verrou : la fiche, et
  chaque identifiant de SIM figé dans `clesVerrou` au moment de la liaison.
  Quand le NOUVEAU titulaire d'une SIM partie relie son app, le verrou trouve
  la liaison de l'ANCIEN par cet identifiant et la ferme : l'ancien perd son
  app, ses autres SIM comprises.
- `lireActivite` ne connaît que les SIM actuelles : une ligne au code d'une SIM
  partie est comptée à la principale (règle v6).

## Décisions (propositions de l'assistant, acceptées en bloc)

1. **Le verrou ne ferme plus une liaison d'une autre fiche qui ne porte plus
   l'identifiant.** Une liaison trouvée par le verrou est fermée si elle est
   sur la fiche reliée, ou si sa fiche porte encore un identifiant de la fiche
   reliée (le doublon d'avant la purge reste couvert). Une liaison sur une
   fiche supprimée, ou dont la fiche ne partage plus rien, reste active. Une
   liaison sans `clientId` est fermée, comme avant.
2. **`lireActivite` rend les SIM parties**, sur la première page d'une liaison
   active (comme `codes`), même si la fiche n'existe plus :
   `anciennesSims: [{ code?, numero?, partieLe }]` — chiffres seuls,
   `partieLe` en ms, la plus récente d'abord. Source : le journal
   `journalSims` (retraits de la fiche, déplacements depuis elle). Seulement
   les SIM parties depuis le début des périodes de ce compte sur cette fiche,
   et pas celles revenues depuis sur la fiche.
3. **Une ligne au code d'une SIM partie compte à cette SIM**, plus à la
   principale : `codes: [<code de la SIM partie>]` rend ses anciennes lignes,
   `codes: [<principale>]` ne les rend plus.
4. **Rien de nouveau sur une SIM partie** : `demander` et `rembourserSiege`
   avec son code restent refusés `code_inconnu` (déjà le cas). **Rembourser un
   ancien crédit reste possible** : la dette est celle de l'agent (déjà le cas,
   le code d'origine de la ligne est accepté).
5. **Même traitement pour une SIM retirée et pour la dernière SIM** (fiche
   supprimée) : la liaison reste active pour relire le passé.
6. **L'annonce est faite par l'app Oxygen**, à la lecture suivante (le CRM
   fournit `anciennesSims`) ; pas de signal nouveau — l'app relit déjà à
   l'ouverture. Texte proposé à Oxygen : « Cette SIM ne vous appartient plus
   depuis le JJ/MM/AAAA. »

## Coût

Deux petites requêtes sur `journalSims` (retraits par `clientId` + `action`,
départs par `sourceId`, 100 au plus chacune ; index `journalSims (clientId,
action)`). Elles ne partent que sur la première page d'une liaison active, ou
quand un code demandé, une ligne ou une non terminée de la page porte un code
qu'aucune SIM de la fiche ne porte — Oxygen filtre presque chaque lecture par
`codes`, et les relire à chaque fois doublait son coût (relecture finale du
plan 6). Une lecture de fiche par liaison d'une autre fiche trouvée par le
verrou, dans `relier` (rare).

## Contrat

Proposé à Oxygen en v7 (liaison-agent), à envoyer avec le déploiement :
`anciennesSims` sur la première page, même quand `codes` est absent (fiche
supprimée). Deux règles du §10.3 changent : une ligne au code d'une SIM partie
compte à elle, plus à la principale ; `codes: [<SIM partie>]` rend ses
anciennes lignes au lieu de rien. Sans la v7 chez Oxygen : une non terminée
d'une SIM partie peut disparaître de l'app du patron, et la tenue d'une SIM
d'une fiche supprimée n'y est pas fermée. Le verrou est un changement côté CRM
seulement.

## Mise en service

`pointEntreeOxygen` seule (docs/deployer-les-functions.md §12), AVANT ou avec
le déplacement d'une SIM (§11) : sans elle, un déplacement suivi d'une
liaison du nouveau titulaire coupe l'ancien.

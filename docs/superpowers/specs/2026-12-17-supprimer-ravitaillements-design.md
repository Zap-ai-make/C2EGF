# Supprimer des ravitaillements — design court

Date : 2026-12-17. Un script d'administration, rien à déployer.

## Pourquoi

Pendant la phase de test, les caissières ont saisi des ravitaillements faux.
Ils restent dans la liste des ravitaillements, l'historique et les « restes à
rendre » par expéditeur, que la boutique règle le soir. Aujourd'hui, personne
ne peut supprimer un ravitaillement : le serveur le refuse
(`UNCANCELLABLE_TYPES`, `storeTransactionCommand.js`). Seul un retour se défait.

## Décisions de l'utilisateur (2026-12-17)

- **Ce soir** : effacer tous les ravitaillements d'avant le 15 décembre, avec
  leurs retours, **sans toucher aux soldes** (choix A) : les réserves
  d'aujourd'hui sont justes.
- **Pour les erreurs à venir** : un **script pour lui seul**. Quand il demande
  à une fenêtre de l'exécuter, elle doit le **retrouver aussitôt**.
- Il a validé le fonctionnement proposé : rapport d'abord, effacement des
  seules lignes du rapport, `--soldes` obligatoire, corbeille, annulation.
- **2026-12-18 : « ne touche pas aux soldes, pas de retour, supprime juste le
  tableau des ravitaillements ».** Les retours ne vont plus à la corbeille avec
  leur livraison : ils restent tels quels. En `corriger` (gardé pour une erreur
  récente, sur demande), seul le montant du ravitaillement ressort de sa
  réserve. Le refus des lignes dont un retour est postérieur à la date tombe :
  il protégeait un retour qu'on ne touche plus. Ce qui suit est à lire avec
  cette décision : là où le texte dit « et ses retours », c'est le
  ravitaillement seul.

## Approches considérées

- **Un seul script (retenu)**, `scripts/supprimerRavitaillements.mjs`, pour ce
  soir et pour la suite.
- Deux scripts (une purge ponctuelle, un effacement à l'unité) : la même
  logique en double, et une fenêtre pourrait prendre le mauvais.
- Un bouton ou une function : écarté par l'utilisateur (le bouton), ou une
  function à déployer qui n'apporte rien à un usage réservé au propriétaire.

## Le fonctionnement

1. **Rapport, par défaut, sans écriture.** Choix des lignes :
   - `--avant=AAAA-MM-JJ` : toutes les boutiques, ravitaillements créés avant ce
     jour à 0 h, heure de Ouagadougou (UTC) ;
   - ou `--boutique=<id ou nom> --jour=AAAA-MM-JJ`, avec `--montant=<FCFA>` au
     besoin.
   Le rapport (`backups/ravitaillements-<horodatage>/rapport.csv` +
   `plan.json`) donne, par ligne : boutique, date et heure, montant, réserve,
   expéditeur, reste à rendre, retours rattachés, et ce qui sera fait (ou
   pourquoi la ligne est refusée).
2. **`--soldes=garder|corriger`, obligatoire.**
   - `garder` : rien ne bouge dans `networkBalances` (les anciens, choix A).
   - `corriger` : le montant ressort de la réserve qu'il avait remplie, et
     chaque retour encore actif rend le sien à la réserve qu'il avait vidée.
     Si une réserve devait passer sous zéro, **la ligne est refusée** (le
     rapport le dit).
3. **L'effacement, `--rapport=<dossier> --execute`**, ne traite QUE les lignes
   du rapport. Une ligne changée depuis le rapport, ou déjà à la corbeille,
   est sautée. Quatre verrous comme la réunion des fiches : `--execute`,
   `--allow-production`, `AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS='true'`, le
   projectId tapé au clavier.
4. **Corbeille, pas destruction**, comme les suppressions de l'application :
   `statut: 'Supprimée'`, `deletedAt`, `deletedBy`, `deletedByName`, et un
   numéro de lot. Le ravitaillement et ses retours actifs. Un `auditLogs` par
   ravitaillement (soldes avant et après, même inchangés).
5. **Copie avant la première écriture** (documents + soldes des boutiques
   touchées), relue. **`--annuler=<dossier>`** remet les lignes et, en mode
   `corriger`, les soldes, seulement si rien n'a bougé depuis ; sinon la ligne
   est sautée et le dit.

## Pour qu'une fenêtre le retrouve aussitôt

- une fiche `docs/supprimer-des-ravitaillements.md` (les commandes PowerShell
  des deux cas, l'ordre rapport → relecture → effacement) ;
- une ligne dans `AGENTS.md`, au paragraphe des scripts admin ;
- une note dans la mémoire du projet.

## Contraintes

- Aucune function, règle ni index : les requêtes ne filtrent que sur `type`
  (index simple automatique), la date et la boutique se trient en mémoire. Les
  retours se lisent par `type == 'Retour'` dans chaque boutique touchée.
- Les écrans écartent déjà la corbeille : liste des ravitaillements
  (`estRavitaillementEnCours`), historique (`useHistoriqueFilters`), mouvements
  de l'archive (`estSupprimee`). Le constructeur vérifie les autres lecteurs
  (chiffre d'affaires, tableau de bord) et le note.
- Aucun `--execute` par un agent sans demande explicite (AGENTS.md, scripts
  admin) : le script est lancé par l'utilisateur, ou par une fenêtre sur sa
  demande.

## Laissé au constructeur

Les noms des fonctions pures, le format exact du CSV, les messages, les numéros
de tests (TC-503 et TC-504 sont libres).

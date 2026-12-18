# Supprimer des ravitaillements

> Script : [scripts/supprimerRavitaillements.mjs](../scripts/supprimerRavitaillements.mjs), logique dans
> [scripts/lib/suppressionRavitaillements.mjs](../scripts/lib/suppressionRavitaillements.mjs).
> Spec : [2026-12-17-supprimer-ravitaillements-design.md](superpowers/specs/2026-12-17-supprimer-ravitaillements-design.md).

Personne ne peut supprimer un ravitaillement depuis l'application : le serveur
le refuse, au gérant comme à la caissière. Ce script le fait, **pour le
propriétaire seul** (décision du 2026-12-17). Il met le ravitaillement et ses
retours à la **corbeille** : ils disparaissent de la liste des ravitaillements,
des « restes à rendre » et de l'historique, et on peut les remettre.

## Pour une fenêtre à qui l'utilisateur le demande

1. Faire le **rapport** (aucune écriture) avec la bonne commande ci-dessous, et
   résumer à l'utilisateur ce qu'il contient (`rapport.csv`).
2. Attendre que l'utilisateur ait **relu et dit oui**.
3. L'**effacement** est lancé par l'utilisateur dans son terminal : il demande
   le projectId tapé au clavier. Une fenêtre ne lance jamais `--execute` d'elle-même
   (AGENTS.md, « Scripts admin »).

## Les deux cas : `--soldes` est obligatoire

| Cas | Option | Ce qui arrive aux réserves |
|-----|--------|----------------------------|
| Des anciens ravitaillements, saisis il y a des jours (la phase de test) | `--soldes=garder` | Rien ne bouge : les réserves ont été remises justes depuis. |
| Une erreur récente (« le ravitaillement de 500 000 de Kossodo, ce matin ») | `--soldes=corriger` | Le montant ressort de la réserve qu'il avait remplie ; ses retours actifs y rendent ce qu'ils avaient vidé. |

En `corriger`, si une réserve devait passer sous zéro, la ligne est **refusée**
(le rapport le dit dans la colonne « action ») : l'argent a déjà été employé,
il faut voir avec la boutique.

## Les commandes

Dans un **terminal neuf** (un terminal où traîne `FIRESTORE_EMULATOR_HOST` est
refusé en production), à la racine de `c2egf.log`, avec les mêmes identifiants
que pour la réunion des fiches.

```powershell
# 1. Le rapport — aucune écriture.
#    Les anciens (ce soir du 2026-12-17 : la phase de test) :
node scripts/supprimerRavitaillements.mjs --avant=2026-12-15 --soldes=garder

#    Une erreur précise : la boutique (son id ou son nom exact), le jour, et au besoin le montant.
node scripts/supprimerRavitaillements.mjs --boutique="Boutique Kossodo" --jour=2026-12-18 --montant=500000 --soldes=corriger

# 2. Ouvrir backups/ravitaillements-<horodatage>/rapport.csv dans Excel et le relire.

# 3. Ce que ferait l'effacement — aucune écriture.
node scripts/supprimerRavitaillements.mjs --rapport=backups/ravitaillements-<horodatage>

# 4. L'effacement, les quatre verrous.
$env:AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS = "true"
node scripts/supprimerRavitaillements.mjs --rapport=backups/ravitaillements-<horodatage> --execute --allow-production

# Défaire : d'abord l'aperçu, puis l'annulation (mêmes verrous).
node scripts/supprimerRavitaillements.mjs --annuler=backups/ravitaillements-<horodatage>
node scripts/supprimerRavitaillements.mjs --annuler=backups/ravitaillements-<horodatage> --execute --allow-production
```

Les dates sont à 0 h, heure de Ouagadougou : `--avant=2026-12-15` prend tout
ce qui a été saisi jusqu'au 14 décembre à 23 h 59. `--jour` prend les 24 heures
du jour donné.

Avec `--avant`, un ravitaillement dont un **retour a été saisi après la date**
est **refusé** (« à traiter à part ») : ce retour peut être un vrai retour
d'argent au dealer. Le montrer à l'utilisateur ; s'il confirme, le supprimer
ensuite seul, avec `--boutique` et `--jour`.

## Ce que fait l'effacement

- Il ne traite **que les lignes du rapport**, jamais une nouvelle recherche.
  Une ligne qui a bougé depuis le rapport (un retour rendu entre-temps) ou déjà
  à la corbeille est **sautée** ; relancé, il ne refait rien.
- Avant la première écriture, il écrit une **copie** (`copie-<horodatage>.ndjson`,
  les documents et les soldes) et la relit.
- Puis une transaction par ravitaillement : la corbeille de l'application
  (`statut: 'Supprimée'`, `deletedAt`, `deletedBy: 'script'`, un numéro de lot),
  pour lui et ses retours encore actifs ; `replenishmentStatus: 'deleted'`, pour
  qu'il quitte l'écoute des livraisons dues ; les soldes en `corriger` ; une
  **marque** `clients/{boutique}/auditLogs/rav-<lot>-<id>`
  (`scriptSupprimerRavitaillement`, soldes avant et après, retours emportés, et
  le nom de la copie de CE lancement).
- `execution.ndjson` dit, ligne par ligne, ce qui a été fait ou sauté. C'est un
  journal pour l'humain : l'annulation, elle, part des marques en base.

L'annulation remet chaque document tel qu'il était dans la copie du lancement
qui l'a effacé, **seulement si rien n'a bougé depuis** (le document, hors les
marques de la corbeille, et aucun retour ajouté) ; sinon la ligne est sautée et
le dit. En `corriger`, elle rend l'argent aux réserves (refusée si un retour ne
peut plus ressortir). Relancée, elle ne refait rien.

## Ce que lisent les écrans (vérifié le 2026-12-18)

- Liste des ravitaillements, « restes à rendre » et badge : `ravitaillementsEnCours`
  écarte la corbeille ; l'écoute des livraisons dues ne lit que `replenishmentStatus == 'open'`.
- Historique : les mouvements de la boutique (`HistoriqueArchives`) écartent la
  corbeille ; la corbeille, elle, les montre, comme toute suppression.
- Chiffre d'affaires et tableau de bord : les ravitaillements n'y entrent jamais
  (`TYPES_DEALER`).
- Assistant : les lignes `Supprimée` sont écartées des totaux.
- La liste des noms d'expéditeurs proposés garde les noms des lignes supprimées :
  sans conséquence.

## Tests

- `tests/unit/tc-503-suppression-ravitaillements.test.js` : la logique (choix
  des lignes, soldes, refus, CSV sans formule).
- `tests/functions/tc-504-supprimer-ravitaillements-script.test.js` : le script
  sur l'émulateur (rapport, effacement, relance, ligne changée, `corriger`,
  refus, annulation).

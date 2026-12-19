# La banque dans le formulaire de transaction

**Date :** 2026-12-19 · **Branche :** `feat/banque` (partie de `feat/espace-patron` 2b3f3cb)
**Maquette validée :** https://claude.ai/artifact/Ro7z34tzxmQJfkxLszVYBd (onglet Agent, onglet
Banque vide et rempli, non terminées).
**Modèle suivi :** `docs/superpowers/specs/2026-11-23-transferts-argent-design.md`.

## Objectif

La boutique va à la banque : elle y verse des espèces pour recevoir du stock, ou elle y
envoie du stock pour recevoir des espèces. Aujourd'hui le logiciel l'ignore : les soldes
dérivent, et le patron ne sait pas combien de fois chaque boutique se rend à la banque.
Ce chantier enregistre ces opérations dans le formulaire de transaction ; le tableau
réseau du patron (chantier 3) les comptera ensuite.

## Ce que l'utilisateur a décidé (2026-12-18 et 2026-12-19)

- La banque se saisit **dans le formulaire « Enregistrer une transaction »**, dans un
  **onglet « Banque »**, **épuré, dans le même design** que l'onglet Agent : pas de texte
  d'explication (« ce que tu m'as pondu est dégueulasse »).
- **Dépôt et Retrait au sens inverse de ceux des agents.**
- **Une opération en banque peut se faire en deux temps** : « Non Terminées » à côté de
  « Valider ».
- **L'ordre des deux temps** (confirmé : « oui c'est bon ») :
  - dépôt en banque : les espèces partent d'abord, le stock arrive après ;
  - retrait en banque : le stock part d'abord, les espèces arrivent après.
- **« Encaisser » termine l'opération**, sans choix de mode, avec un montant pré-rempli
  du reste et modifiable si la banque ne verse qu'une partie (proposé, puis accepté dans
  le même « oui c'est bon »). Une ligne de banque se modifie, s'annule et va à la
  corbeille comme les autres.
- Ni push ni déploiement avant la fin des chantiers 2 et 3.

## Objectifs

1. La caissière enregistre une opération en banque en trois gestes : onglet, montant,
   nature, puis « Valider » ou « Non Terminées ».
2. Les soldes (stock, liquidité) suivent chaque temps de l'opération.
3. Une opération en attente se termine par « Encaisser », en une ou plusieurs fois.
4. Chaque opération est retrouvable par boutique et par date : le chantier 3 compte les
   passages à la banque.

## Non-objectifs

- Le nom de la banque, un numéro de bordereau, des frais : non demandés.
- Le tableau du patron (chantier 3).
- Une option par boutique pour masquer l'onglet : toutes les boutiques vont à la banque.

## Anti-objectifs (un échec même si ça marche)

- Un geste d'agent qui change de comportement : le moteur des dépôts et retraits
  d'agent ne bouge pas.
- Une opération en banque comptée comme un agent servi, dans le chiffre d'affaires, les
  statistiques d'un client, l'alerte des crédits du réseau ou Oxygen.
- Du texte d'explication dans l'onglet.
- Une opération rejouée hors connexion qui bouge les soldes deux fois.

## Approches

### Le formulaire

- **Un onglet « Banque » (retenu par l'utilisateur, « l'onglet banque doit être épuré
  comme ça »).** La rangée d'onglets existe déjà (« Agent | Western Union · Ria ·
  MoneyGram », `Transactions.jsx`) ; elle n'apparaît aujourd'hui que pour les boutiques
  qui font les transferts. Elle devient toujours visible.
- Deux natures de plus dans la rangée « Nature » : écarté (cinq cases, la case de
  l'agent s'éteint après coup).

### Le serveur (mon choix, l'utilisateur m'a laissé le comment : « vas y »)

- **Une famille à part, sur le modèle exact des transferts d'argent (retenu).** Un type
  de ligne propre, des actions propres dans `storeTransactionCommand`, chaque jambe par
  `applyReplenishmentImpact` / `applyReplenishmentReturnImpact` ; les commandes
  génériques apprennent seulement à refuser la ligne.
- Les types Dépôt / Retrait existants avec un drapeau « banque » qui inverse l'impact :
  écarté. Il faudrait toucher `applyInitialTransactionImpact`, les règlements, les
  corrections et les statistiques : une erreur de signe y toucherait les gestes faits
  cent fois par jour.
- Un 5ᵉ service des transferts d'argent : écarté. Le dépôt en banque y correspondrait
  (un retrait de transfert payé en espèces), mais le retrait en banque ferait ses deux
  temps dans le mauvais ordre.

## Ce que la caissière voit

### La fenêtre « Enregistrer une transaction »

Maquette, planches « Onglet Agent », « Onglet Banque », « Onglet Banque, rempli ».

- Onglets toujours visibles : `Agent`, puis `Western Union · Ria · MoneyGram` si la
  boutique fait les transferts (inchangé), puis `Banque`. Même style que la rangée
  actuelle. `Agent` est ouvert par défaut ; après un enregistrement, la fenêtre reste sur
  l'onglet utilisé, champs vidés.
- L'onglet Banque : **Montant (FCFA)**, **Nature** (deux cases, « Dépôt » et
  « Retrait », mêmes boîtes et mêmes teintes que l'onglet Agent), puis
  **[Non Terminées] [Valider]**. Rien d'autre : pas de recherche d'agent, pas de texte
  d'aide.
- Aucune nature cochée par défaut. Tant que montant et nature manquent, le bandeau
  existant « Veuillez remplir tous les champs requis » et les deux boutons grisés, comme
  l'onglet Agent.
- La réserve qui part doit contenir le montant : la liquidité pour un dépôt, le stock
  pour un retrait. Sinon les boutons restent grisés avec « Espèce insuffisante. » ou
  « Stock insuffisant. » dans le bandeau, et le serveur refuse de même.
- La fenêtre « Confirmer la transaction » existante sert aussi : Client « Banque »,
  Nature, Montant, Statut.
- En modification d'une ligne de banque, la fenêtre s'ouvre sur l'onglet Banque, les
  autres onglets inactifs.

### Les règles d'impact

| Geste | Stock | Liquidité |
|---|---|---|
| Dépôt, « Non Terminées » | | − montant |
| Dépôt, « Encaisser » (une tranche) | + tranche | |
| Dépôt, « Valider » | + montant | − montant |
| Retrait, « Non Terminées » | − montant | |
| Retrait, « Encaisser » (une tranche) | | + tranche |
| Retrait, « Valider » | − montant | + montant |

« Liquidité » est celle de `STORE_NETWORKS[0]`, comme pour les transferts. Chaque geste
applique **le + d'abord** (en-tête de `functions/src/storeTransactions/rembSiege.js`) :
seul le net peut refuser.

### La ligne en attente

Maquette, planche « Non terminées ».

- Colonnes existantes : Client **« Banque »**, Type **« Dépôt »** ou **« Retrait »** dans
  les teintes d'agent, Code « - », Montant. Après une première tranche, sous le montant :
  « Encaissé : … · Reste : … », comme les transferts.
- Boutons : **Modifier**, **Encaisser**, et l'annulation, comme la ligne de transfert.
- « Encaisser » ouvre le menu du montant des transferts, sans choix de mode : pré-rempli
  avec tout le reste, plafonné au reste. Reste à zéro : la ligne passe dans l'historique,
  validée, sous le même identifiant.
- Le compteur d'attente et la teinte de retard s'appliquent comme aux autres lignes.

### L'historique

- Client « Banque », Type « Dépôt » ou « Retrait ».
- Une ligne validée s'annule (tout est défait) ; elle ne se corrige pas : l'annuler et la
  ressaisir.

## Le modèle de données

Une ligne de banque, en attente (`clients/{storeId}/drafts/{id}`) ou réglée
(`clients/{storeId}/history/{id}`) :

```js
{
  type: 'Banque',                    // constante partagée, TYPE_BANQUE
  operation: 'depot' | 'retrait',
  montant,
  montantTraite,                     // cumul encaissé
  resteATraiter,                     // montant − montantTraite
  tranches: [{ id, montant, at, by, byName }],  // bornées à 50, comme les transferts
  reseau,                            // STORE_NETWORKS[0], posé par le serveur
  statut: 'Non Terminées' | 'Validée' | 'Supprimée',
  // + storeId, storeName, operator*, date, createdAt, updatedAt, validatedAt,
  //   modifications (journal borné)
}
```

- **Ni `client`, ni `clientId`, ni `code`** : ces champs désignent un agent, et une ligne
  sans eux n'entre dans aucun historique ni aucune statistique d'agent.
- **Un type unique `'Banque'`, jamais `'Dépôt'` / `'Retrait'`** : `normaliserLibelle` les
  reconnaîtrait partout comme des gestes d'agent. Le libellé affiché se construit depuis
  `operation`.
- `'Banque'` n'entre ni dans `STORE_TRANSACTION_TYPES` ni dans les types du profil :
  `add` refuse donc de créer une telle ligne.

## Le drapeau de profil (mon choix)

`bankOperations: Object.freeze({ enabled })` dans les profils (`_pilot.js` : false,
`c2egf-burkina.js` : true), `BANK_OPERATIONS_ENABLED` dans
`functions/src/config/storeProfile.js`, comme `moneyTransfer` / `MONEY_TRANSFER_ENABLED`. Éteint : pas d'onglet, et le serveur refuse les quatre actions.
Pas d'option par boutique.

## Les commandes du serveur (`storeTransactionCommand`)

Quatre actions, sur le modèle exact de `addMoneyTransfer`, `settleMoneyTransfer`,
`updateMoneyTransfer`, `trashMoneyTransfer` : `commandeId` facultatif vérifié avant tout
impact, datation par `instantDeLaCaisse`, une entrée `auditLogs` avec les soldes avant et
après.

- **`addBankOperation`** `{ transaction: { operation, montant }, statut }`, `statut` =
  `'Non Terminées'` ou `'Validée'`.
  Non Terminées : la jambe de saisie (tableau), `montantTraite: 0`, `resteATraiter:
  montant` → `drafts`. Validée : les deux jambes, `montantTraite: montant`,
  `resteATraiter: 0` → `history`.
- **`settleBankOperation`** `{ draftId, amount }` : `amount ≤ resteATraiter` ; la jambe
  d'encaissement. Idempotence et passage à l'historique à l'identique de
  `settleMoneyTransfer`.
- **`updateBankOperation`** `{ draftId, updates: { montant } }` : seulement avant la
  première tranche ; défait l'ancienne saisie, applique la nouvelle, le + d'abord ;
  journal `modifications`. La nature ne se modifie pas (annuler et ressaisir).
- **`trashBankOperation`** `{ draftId }` ou `{ historyId }` : défait toutes les jambes, à
  tout moment, le + d'abord. Dépôt : `+montant` à la liquidité puis `−montantTraite` du
  stock. Retrait : `+montant` au stock puis `−montantTraite` de la liquidité. Refus avec
  le disponible si une réserve ne contient plus de quoi rendre. La ligne finit dans
  `history`, `statut: 'Supprimée'`.

**Les gardes** : partout où une ligne de transfert est déjà refusée par les commandes
génériques (`updateDraft`, `deleteDraft`, `validateDraft`, `trashDraft`, `cancelHistory`,
`trashHistory`, `reopenHistory`, `correctHistory`, `addTransactionPayment`,
`addTransactionRefund`) et par les actions du siège et des transferts, la ligne de banque
l'est de même, avant tout calcul. Message : « Une ligne de banque se traite par ses
propres boutons. », code `STORE_TRANSACTION_INVALID`. Et les quatre actions de banque
refusent toute autre ligne.

## Le hors connexion

Quatre opérations de plus dans la file (`fileEnvoi.js`), envoyées par
`services/envois.js` : saisie, tranche, modification, annulation. Chacune projette son
effet sur les soldes provisoires et sur les lignes affichées, avec les règles du
tableau, comme les opérations des transferts. `EnvoisListe` et `envoisEnAttente.js` leur
donnent un libellé.

## Les lecteurs à adapter

**Règle :** chaque fichier qui traite `estTransfertArgent` (20 fichiers au 2026-12-19,
liste par `grep`) est un lecteur à examiner. Les principaux :

| Lecteur | Ce qu'il fait d'une ligne de banque |
|---|---|
| `getAvailableActions` (`helpers.js`) | Modifier, Encaisser (menu sans mode), annulation ; ni Payer par, ni Rembourser |
| `TransactionTable` | Client « Banque », Type « Dépôt » / « Retrait » teinté, Code « - », « Encaissé · Reste » |
| `HistoriqueTable`, styles de type | Client « Banque », Type construit depuis `operation` |
| `transactions.jsx` (ligne validée) | « Annuler » part vers `trashBankOperation` ; pas de « Corriger » |
| `caisse.js` | voir « Le total de la caisse » ; une case de filtre « Banque » dans les non terminées |
| `chiffreAffaires.js` | **exclure** (`TYPES_HORS_CA`) |
| `reseauStats.js`, tableau de bord | ni agent servi, ni volume d'agent |
| `argentDehors.js`, `listOutstandingDrafts.js` | ignorer, sans compter la ligne parmi les illisibles |
| `historiqueClient.js`, statistiques des clients, crédits du réseau | sans `clientId`, la ligne n'y arrive pas ; à verrouiller par un test |
| `pointEntreeOxygen.js` | **exclure** |
| export remis au gérant (`helpers.js`) | garder la ligne, avec son libellé |
| `src/lib/ia` | ni dépôt ni retrait d'agent |
| `aideFiches.js` | une fiche d'aide courte pour l'onglet |

### Le total de la caisse

Une ligne de banque en attente a fait sortir de l'argent d'une réserve, qui reviendra
dans l'autre : on **ajoute** le reste à traiter, pour un dépôt comme pour un retrait.
Le total ne bouge ainsi ni à la saisie, ni à chaque tranche. Le détail du total montre ce
reste sur le modèle de la ligne des transferts.

## Le chantier 3, en vue

Une opération en banque = une ligne `type: 'Banque'` de la boutique, hors `Supprimée`,
datée par `createdAt`. Le chantier 3 décidera comment compter (requête, index, ou compteur
tenu au fil de l'eau) ; ce chantier n'écrit rien pour lui.

## Les décisions prises par moi (à relire)

1. Serveur en famille à part, comme les transferts.
2. Modifier : le montant seulement, avant la première tranche ; la nature ne change pas.
3. « Annuler » défait tout, à tout moment, en attente comme validée.
4. Refus si la réserve qui part ne contient pas le montant.
5. Exclue du chiffre d'affaires, des statistiques d'agent, d'Oxygen et du tableau de bord.
6. Total caisse : + reste des opérations en banque en attente.
7. Un drapeau de profil, pas d'option par boutique.
8. Une case de filtre « Banque » dans les non terminées, sur le modèle des cases des
   transferts.
9. Les mêmes droits que les actions des transferts (le compte de la boutique).

## Laissé au constructeur

- Les noms exacts des opérations de file et des fonctions pures, sur le modèle de
  `src/utils/transfertArgent.js` et de `functions/src/storeTransactions/transfertArgent.js`.
- Le découpage : l'onglet Banque est son propre composant, comme `TransfertArgentForm` ;
  l'onglet Agent ne change pas de comportement.
- Réutiliser ou généraliser `TrancheTransfertMenu` pour « Encaisser ».
- Les numéros de TC.

## Découpage en lots

1. **Caractérisation.** Figer ce que font aujourd'hui les commandes génériques, les
   règlements et les lecteurs listés devant un type inconnu. Aucun code de production.
2. **Serveur.** Drapeau de profil, les quatre actions, les gardes. Tests sur l'émulateur :
   chaque ligne du tableau d'impact, les refus, l'idempotence de chaque action.
3. **Écran et file.** Onglets, onglet Banque, ligne en attente, menu Encaisser,
   historique, file d'envoi et soldes provisoires. Tests de composant et de la file ;
   capture de l'écran à 390 et 1440 px.
4. **Lecteurs.** Caisse, chiffre d'affaires, statistiques, tableau de bord, Oxygen,
   assistant, export, aide.

**Ordre de déploiement : les functions avant le front.** Un serveur qui ne connaît pas
`addBankOperation` répond « Commande inconnue. », que la file prend pour un refus
définitif. Une section du guide `docs/deployer-les-functions.md`. Le déploiement reste un
geste humain, après la fin du chantier 3.

## Tests d'acceptation

Boutique à stock 300 000 et liquidité 1 250 000.

| Cas | Gestes | Stock | Liquidité |
|---|---|---|---|
| D1 | Dépôt 500 000, Valider | 800 000 | 750 000 |
| D2 | Dépôt 500 000, Non Terminées ; Encaisser 500 000 | 300 000 puis 800 000 | 750 000 dès la saisie |
| D3 | D2 en deux tranches, 200 000 puis 300 000 | 500 000 puis 800 000 | 750 000 |
| D4 | Dépôt 2 000 000 | refusé, boutons grisés, « Espèce insuffisante. » | inchangé |
| R1 | Retrait 200 000, Valider | 100 000 | 1 450 000 |
| R2 | Retrait 200 000, Non Terminées ; Encaisser 200 000 | 100 000 dès la saisie | 1 250 000 puis 1 450 000 |
| R3 | Retrait 400 000 | refusé, « Stock insuffisant. » | inchangé |
| A1 | D3 annulé après la tranche de 200 000 | 300 000 | 1 250 000 |
| A2 | R1 annulé dans l'historique | 300 000 | 1 250 000 |
| G1 | `validateDraft`, `addTransactionPayment`, `correctHistory` sur une ligne de banque | refusés | inchangé |
| S1 | Une ligne de banque validée | absente des statistiques d'agent, du chiffre d'affaires, des crédits du réseau et du tableau de bord | — |
| H | D2 entièrement hors ligne, puis retour du réseau | mêmes soldes, une seule fois | même |

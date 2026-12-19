# La banque dans le formulaire de transaction — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enregistrer les opérations de la boutique avec la banque (dépôt, retrait, en un ou deux temps) dans un onglet « Banque » du formulaire de transaction, avec les soldes justes.

**Architecture:** Une famille de lignes à part (`type: 'Banque'`), calquée sur les transferts d'argent : un module pur côté serveur et son miroir côté navigateur, quatre actions dans `storeTransactionCommand`, une opération de file, un onglet et une action « Encaisser ». Le moteur des dépôts et retraits d'agent ne bouge pas ; les commandes génériques refusent la ligne.

**Tech Stack:** React 19 + Vite + Tailwind v4 ; Firebase (Firestore, Cloud Functions Node 22, Admin SDK) ; Vitest (projets `calcul` et `ecrans`), émulateur Firestore `demo-akayis-test`.

**Spec:** `docs/superpowers/specs/2026-12-19-banque-formulaire-design.md` (maquette : https://claude.ai/artifact/Ro7z34tzxmQJfkxLszVYBd).

## Global Constraints

- Type de ligne : `'Banque'` ; `operation: 'depot' | 'retrait'` ; jamais `client`, `clientId`, `code` sur la ligne.
- Champs de suivi : `montant`, `montantTraite`, `resteATraiter`, `tranches` (≤ 50), `reseau` = `STORE_NETWORKS[0]`.
- Impacts (tableau de la spec) : dépôt saisi → liquidité − ; dépôt encaissé → stock + ; retrait saisi → stock − ; retrait encaissé → liquidité + ; « Valider » → les deux jambes. Toujours **le + d'abord**.
- Annuler défait tout, à tout moment : dépôt → liquidité + montant puis stock − montantTraite ; retrait → stock + montant puis liquidité − montantTraite.
- Message des gardes : « Une ligne de banque se traite par ses propres boutons. », code `STORE_TRANSACTION_INVALID`.
- Refus de saisie : « Espèce insuffisante. » (dépôt), « Stock insuffisant. » (retrait).
- Libellés affichés : Client « Banque », Type « Dépôt » / « Retrait » ; jamais le texte « Banque » comme type d'agent.
- Onglet épuré : Montant, Nature, [Non Terminées] [Valider] ; aucun texte d'explication.
- Drapeau de profil `bankOperations: { enabled }` (`c2egf-burkina` : true, `_pilot` : false) → `BANK_OPERATIONS_ENABLED`.
- Ne jamais déployer ni pousser (décision de l'utilisateur : après le chantier 3). Émulateur `demo-akayis-test` seulement. Le port 8080 peut être pris par une autre fenêtre : config de secours `--config <scratchpad>/emu/firebase.json` (port 8188).
- Répondre et écrire en français ; commentaires dans le style du code voisin.

## Review Focus

1. **Deux postes encaissent la même ligne en même temps** (tranches qui dépassent ensemble le reste) : la seconde est refusée « Montant supérieur au reste », les soldes ne bougent qu'une fois. → TC-542-09.
2. **Annuler un dépôt déjà encaissé alors que le stock a été dépensé depuis** : refus avec le disponible, rien ne bouge. → TC-542-11.
3. **Une opération saisie puis annulée hors connexion, avant tout envoi** : les soldes provisoires reviennent au point de départ, et au retour du réseau le serveur applique saisie puis annulation une seule fois. → TC-546-05.
4. **Un poste pas encore rechargé voit une ligne de banque** et tente « Modifier », « Encaisser » d'agent ou « Valider » : le serveur refuse avec le message des gardes, sans toucher aux soldes. → TC-543-01..04.
5. **Une ligne de banque dans les recherches et l'export** : « banque » dans la recherche des non terminées la trouve ; l'export du gérant la garde avec Client « Banque » et Type « Dépôt »/« Retrait ». → TC-548-06.

---

### Task 1: Le module pur du serveur et le drapeau de profil

**Files:**
- Create: `functions/src/storeTransactions/banque.js`
- Modify: `config/clients/c2egf-burkina.js`, `config/clients/_pilot.js` (après `moneyTransfer`), `scripts/lib/generateStoreProfile.mjs`, `functions/src/config/storeProfile.js` (régénéré par `node scripts/generate-functions-config.mjs`)
- Test: `tests/unit/tc-541-banque-impacts-serveur.test.js`

**Interfaces:**
- Produces (`banque.js`) : `TYPE_BANQUE = 'Banque'`, `OPERATIONS_BANQUE = ['depot', 'retrait']`, `MESSAGE_GESTE_BANQUE`, `PAS_UNE_BANQUE = 'Cette ligne n’est pas une opération en banque.'`, `estBanque(doc): boolean`, `impactSaisieBanque(balances, network, { operation, montant })`, `impactEncaissementBanque(balances, network, { operation }, montant)`, `impactValidationBanque(balances, network, { operation, montant })`, `impactModificationBanque(balances, network, avant, apres)`, `impactAnnulationBanque(balances, network, { operation, montant, montantTraite })` — chacune rend de nouveaux soldes, s'appuie sur `applyReplenishmentImpact` / `applyReplenishmentReturnImpact`, et lève le refus de `adjustBalanceValue` si une réserve passerait sous zéro.
- Produces (profil) : `BANK_OPERATIONS_ENABLED` exporté par `functions/src/config/storeProfile.js`.

- [ ] **Step 1: Écrire les tests qui échouent** (`tc-541`, projet `calcul`). Soldes de départ `{ Orange: { stock: 300_000, liquidite: 1_250_000 } }`, réseau `'Orange'` :
  - `[TC-541-01]` `impactSaisieBanque(.., { operation: 'depot', montant: 500_000 })` → liquidité 750 000, stock 300 000 ; retrait 200 000 → stock 100 000, liquidité 1 250 000.
  - `[TC-541-02]` `impactEncaissementBanque` dépôt 200 000 → stock +200 000 ; retrait 200 000 → liquidité +200 000.
  - `[TC-541-03]` `impactValidationBanque` dépôt 500 000 → stock 800 000, liquidité 750 000 ; retrait 200 000 → stock 100 000, liquidité 1 450 000.
  - `[TC-541-04]` refus : saisie dépôt 2 000 000 et saisie retrait 400 000 lèvent (message avec « insuffisant ») ; `impactValidationBanque` dépôt 2 000 000 lève aussi.
  - `[TC-541-05]` `impactAnnulationBanque` dépôt `{ montant: 500_000, montantTraite: 200_000 }` appliqué après saisie + tranche de 200 000 → retour exact aux soldes de départ ; même chose pour un retrait.
  - `[TC-541-06]` `impactModificationBanque` dépôt 500 000 → 300 000 : liquidité 950 000 depuis 750 000.
  - `[TC-541-07]` `estBanque({ type: 'Banque' })` vrai, `estBanque({ type: 'Dépôt' })` faux.
  - `[TC-541-08]` `generateStoreProfileFile(resolveProfile('c2egf_burkina'))` contient `export const BANK_OPERATIONS_ENABLED = true`, `_pilot` → `false` ; `bankOperations: { enabled: 'oui' }` lève « bankOperations.enabled doit être un booléen » (modèle : TC-403).
- [ ] **Step 2: Lancer** `npx vitest run tests/unit/tc-541-banque-impacts-serveur.test.js` — Expected: FAIL (module introuvable).
- [ ] **Step 3: Écrire `banque.js`** (en-tête dans le style de `transfertArgent.js`, le tableau des impacts, « le + d'abord »), ajouter `bankOperations` aux deux profils, la lecture et la ligne `BANK_OPERATIONS_ENABLED` (avec sa puce de commentaire) dans `generateStoreProfile.mjs`, puis régénérer `storeProfile.js`.
- [ ] **Step 4: Relancer** — Expected: PASS ; puis `npx vitest run tests/unit/tc-403-transfert-argent-impacts-serveur.test.js tests/unit/tc-382-remb-siege-profil.test.js tests/unit/tc-110-collaborations-profile-config.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): le calcul des soldes d'une opération en banque, et son drapeau de profil (TC-541)`.

### Task 2: Les quatre actions du serveur

**Files:**
- Modify: `functions/src/storeTransactions/storeTransactionCommand.js` (après le bloc des transferts, l. ~1490-1655 ; constantes près de `ACTIONS_TRANSFERT_ARGENT`)
- Test: `tests/functions/tc-542-banque-commandes.test.js`

**Interfaces:**
- Consumes: Task 1 (`banque.js`, `BANK_OPERATIONS_ENABLED`).
- Produces: actions `addBankOperation { transaction: { operation, montant }, statut }` → `{ id }` (Non Terminées) ou `{ id, historyId }` (Validée) ; `settleBankOperation { draftId, amount }` → `{ settled, resteATraiter, historyId? }` ; `updateBankOperation { draftId, updates: { montant } }` → `{ id }` ; `trashBankOperation { draftId } | { historyId }` → `{ trashed, historyId }`. Toutes : `commandeId`, `ageMs`, `idempotent: true` au rejeu. `ACTIONS_BANQUE` éteintes par `BANK_OPERATIONS_ENABLED` (« Les opérations en banque sont désactivées. »).

- [ ] **Step 1: Écrire les tests qui échouent** (émulateur, modèle `tc-405`/transferts ; boutique à stock 300 000, liquidité 1 250 000) :
  - `[TC-542-01]` D1 : `addBankOperation` dépôt 500 000 `statut: 'Validée'` → `history/{id}` `type 'Banque'`, `statut 'Validée'`, `montantTraite 500 000`, `resteATraiter 0`, pas de `clientId` ; soldes stock 800 000, liquidité 750 000.
  - `[TC-542-02]` D2 : dépôt 500 000 Non Terminées → `drafts/{id}`, liquidité 750 000 ; `settleBankOperation` 500 000 → ligne dans `history` sous le même id, stock 800 000.
  - `[TC-542-03]` D3 : deux tranches 200 000 puis 300 000 → stock 500 000 puis 800 000, `tranches` de longueur 2.
  - `[TC-542-04]` D4 : dépôt 2 000 000 → refus, soldes inchangés, aucune ligne.
  - `[TC-542-05]` R1 : retrait 200 000 Validée → stock 100 000, liquidité 1 450 000.
  - `[TC-542-06]` R2 : retrait 200 000 Non Terminées → stock 100 000 ; encaisser 200 000 → liquidité 1 450 000.
  - `[TC-542-07]` R3 : retrait 400 000 → refus « Stock insuffisant » (le message du serveur contient le disponible).
  - `[TC-542-08]` A1/A2 : D3 annulé après la tranche de 200 000 (`trashBankOperation { draftId }`) → soldes de départ, ligne `history` `statut 'Supprimée'` ; R1 annulé (`{ historyId }`) → soldes de départ ; ré-annuler → refus, sauf rejeu du même `commandeId` → `idempotent`.
  - `[TC-542-09]` deux tranches de 300 000 sur un reste de 500 000 → la seconde refusée « Montant supérieur au reste », stock +300 000 une seule fois.
  - `[TC-542-10]` `updateBankOperation` montant 300 000 avant tranche → liquidité 950 000, `resteATraiter 300 000`, journal `modifications` ; après une tranche → `SETTLED_DRAFT_IMMUTABLE`.
  - `[TC-542-11]` dépôt encaissé 500 000 puis le stock tombe à 100 000 (écrit directement) → `trashBankOperation { historyId }` refusé, soldes inchangés.
  - `[TC-542-12]` rejeu du même `commandeId` pour chacune des quatre actions → `idempotent: true`, soldes bougés une seule fois.
  - `[TC-542-13]` `addBankOperation` avec `operation: 'virement'`, `montant: 0`, `statut: 'Annulée'` → `STORE_TRANSACTION_INVALID`.
- [ ] **Step 2: Lancer** `npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-542-banque-commandes.test.js"` — Expected: FAIL (« Commande inconnue. »).
- [ ] **Step 3: Écrire les quatre actions** à l'identique des transferts (`journalDeCommande`/`dejaAppliquee` pour `add`, garde d'idempotence des tranches de `settleMoneyTransfer`, `derniereCommande` pour `update`, deux branches pour `trash`), avec `cleanBanque(input)` → `{ operation, montant }` près de `cleanTransfertArgent`. `addBankOperation` Validée écrit directement `history/{id}` avec `validatedAt` et `impactValidationBanque`.
- [ ] **Step 4: Relancer** — Expected: PASS ; puis les transferts et le siège (`tc-404 tc-405` et les tests fonctions des transferts/remboursement listés par `grep -l MoneyTransfer tests/functions`) — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): saisir, encaisser, modifier et annuler une opération en banque (TC-542)`.

### Task 3: Les gardes

**Files:**
- Modify: `functions/src/storeTransactions/storeTransactionCommand.js` (`refuserSiBanque` à côté de `refuserSiTransfertArgent`, appelée aux mêmes endroits ; `TYPE_BANQUE` dans `UNCANCELLABLE_TYPES`), `functions/src/settlements/addTransactionPayment.js`, `functions/src/settlements/addTransactionRefund.js`
- Test: `tests/functions/tc-543-banque-gardes.test.js`

**Interfaces:**
- Consumes: Task 1 (`estBanque`, `MESSAGE_GESTE_BANQUE`, `PAS_UNE_BANQUE`).

- [ ] **Step 1: Écrire les tests qui échouent** (une ligne `type 'Banque'` posée directement dans `drafts` et dans `history`) :
  - `[TC-543-01]` `updateDraft`, `deleteDraft`, `validateDraft`, `trashDraft` sur la ligne en attente → `STORE_TRANSACTION_INVALID` + message des gardes, soldes inchangés.
  - `[TC-543-02]` `cancelHistory`, `trashHistory`, `reopenHistory`, `correctHistory` sur la ligne validée → même refus.
  - `[TC-543-03]` `addTransactionPayment` et `addTransactionRefund` sur la ligne en attente → même refus.
  - `[TC-543-04]` `settleMoneyTransfer`, `sendToSiege`, `trashMoneyTransfer` sur une ligne de banque → refus ; `settleBankOperation` et `trashBankOperation` sur un dépôt d'agent et sur un transfert → `PAS_UNE_BANQUE`.
- [ ] **Step 2: Lancer** (commande émulateur de Task 2 sur `tc-543`) — Expected: FAIL.
- [ ] **Step 3: Ajouter les gardes.**
- [ ] **Step 4: Relancer** `tc-543` puis la caractérisation des commandes génériques (`tc-210 tc-222 tc-351 tc-357 tc-358 tc-359 tc-381 tc-406`) — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): les commandes génériques refusent une ligne de banque (TC-543)`.

### Task 4: Les lecteurs du serveur

**Files:**
- Modify: `functions/src/dealerMetrics/listOutstandingDrafts.js`, `functions/src/clients/historiqueClient.js`, `functions/src/oxygen/pointEntreeOxygen.js` (là où `estTransfertArgent` est déjà testé)
- Test: `tests/unit/tc-544-banque-lecteurs-serveur.test.js` (fonctions pures exportées par ces fichiers ; à défaut, émulateur)

- [ ] **Step 1: Écrire les tests qui échouent** :
  - `[TC-544-01]` `listOutstandingDrafts` ignore un brouillon de banque (ni compté, ni parmi les illisibles).
  - `[TC-544-02]` `historiqueClient` : une ligne de banque a `reste: 0` (comme un transfert).
  - `[TC-544-03]` `pointEntreeOxygen` : la ligne de banque est exclue (`null`).
  - `[TC-544-04]` `mesureDeLigne` (`statsClient.js`) d'une ligne de banque validée → `null` (verrou, passe déjà).
- [ ] **Step 2: Lancer** — Expected: FAIL pour 01-03.
- [ ] **Step 3: Ajouter `|| estBanque(...)`** à côté de chaque `estTransfertArgent`.
- [ ] **Step 4: Relancer** + les tests existants de ces trois fichiers — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): Oxygen, le dealer et l'historique d'agent ignorent la banque (TC-544)`.

### Task 5: Le module pur du navigateur

**Files:**
- Create: `src/utils/banque.js`
- Test: `tests/unit/tc-545-banque-pur.test.js`

**Interfaces:**
- Produces: `TYPE_BANQUE`, `OPERATIONS_BANQUE`, `BANQUE_ACTIVE` (`activeProfile.bankOperations?.enabled === true`), `estBanque(ligne)`, `libelleBanque(ligne)` → `'Dépôt' | 'Retrait'`, `evaluerBanque({ operation, montant, stock, liquidite })` → `{ ok, raison }`, `preparerBanque(champs)` → `{ ok: true, transaction: { operation, montant }, details: { clientName: 'Banque', type, amount } } | { ok: false, raison }`, `montantEncaissementPropose(ligne)` → texte du reste ou `''`, `verifierEncaissementBanque({ ligne, montant })` → `{ ok, valeur } | { ok: false, motif: 'montant'|'reste', raison }`, `consequenceAnnulationBanque(ligne)` → phrase, `resumeBanque(ligne)` → `{ operation, montant, montantTraite }`, `effetBanqueSurLesSoldes(soldes, reseau, commande, avant)` → soldes ou `null` (mêmes jambes et même ordre que Task 1, `addBankOperation` Validée compris).

- [ ] **Step 1: Écrire les tests qui échouent** :
  - `[TC-545-01]` `evaluerBanque` : sans nature ou sans montant → `raison: 'Veuillez remplir tous les champs requis'` ; dépôt 2 000 000 avec liquidité 1 250 000 → `'Espèce insuffisante.'` ; retrait 400 000 avec stock 300 000 → `'Stock insuffisant.'` ; dépôt 500 000 → ok.
  - `[TC-545-02]` `preparerBanque` → `transaction` exactement `{ operation: 'depot', montant: 500000 }` (aucun `client`, `clientId`, `code`), `details.clientName === 'Banque'`, `details.type === 'Dépôt'`.
  - `[TC-545-03]` `libelleBanque` ; `montantEncaissementPropose({ montant: 500000, montantTraite: 200000, resteATraiter: 300000 })` → `'300000'` ; `verifierEncaissementBanque` 400 000 sur un reste de 300 000 → `motif: 'reste'`.
  - `[TC-545-04]` `effetBanqueSurLesSoldes` reproduit D1, D2, R1, R2, A1 (mêmes chiffres que TC-541) ; une commande inconnue → `null`.
  - `[TC-545-05]` `consequenceAnnulationBanque` dépôt encaissé en partie : la phrase nomme les deux montants (`500 000 FCFA` et `200 000 FCFA`).
- [ ] **Step 2: Lancer** `npx vitest run tests/unit/tc-545-banque-pur.test.js` — Expected: FAIL.
- [ ] **Step 3: Écrire `banque.js`** sur le modèle de `src/utils/transfertArgent.js`.
- [ ] **Step 4: Relancer** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): le calcul et les contrôles côté navigateur (TC-545)`.

### Task 6: La file d'envoi et les actions du contexte

**Files:**
- Modify: `src/services/fileEnvoi.js` (`export const BANQUE = 'banque'`), `src/services/envois.js` (route `BANQUE` avec `REMB_SIEGE`/`TRANSFERT_ARGENT`), `src/utils/envoisEnAttente.js` (`EFFETS_BANQUE`, entrée dans la table des effets, `VISIBLES_REFUSEES`, `case BANQUE` des soldes provisoires), `src/context/transactions.jsx` (`envoyerBanque`, `ajouterBanque`, `encaisserBanque`, `modifierBanque`, annulation dans le chemin de `trashTransaction`, `getActionButtons`), `src/components/EnvoisListe.jsx` (libellés)
- Test: `tests/unit/tc-546-banque-file.test.js`

**Interfaces:**
- Consumes: Task 5.
- Produces (contexte) : `ajouterBanque(transaction, statut)` (`statut` `'Non Terminées'`|`'Validée'`), `encaisserBanque(draftId, montant)`, `modifierBanque(draftId, updates)` → `{ statut }` ; `trashTransaction` sait annuler une ligne de banque (`trashBankOperation`, id d'opération `${BANQUE}-annulation-${id}`) ; `getActionButtons` → `modifier: false` dès que `montantTraite > 0`.

- [ ] **Step 1: Écrire les tests qui échouent** (modèle : tests de `envoisEnAttente` des transferts) :
  - `[TC-546-01]` saisie Non Terminées en file → une ligne en attente `type 'Banque'`, `resteATraiter` = montant, `envoi` en attente ; soldes provisoires = liquidité − montant.
  - `[TC-546-02]` saisie Validée en file → ligne dans l'historique, aucune en attente ; soldes = les deux jambes.
  - `[TC-546-03]` tranche qui solde → la ligne passe à l'historique sous le même id.
  - `[TC-546-04]` modification → `resteATraiter` suit le nouveau montant.
  - `[TC-546-05]` saisie puis annulation, toutes deux en file → plus de ligne en attente, une ligne `Supprimée`, soldes provisoires égaux aux soldes du serveur.
  - `[TC-546-06]` `executerEnvoi` d'une opération `BANQUE` appelle `runStoreTransactionCommand` avec la commande, `commandeId` et `ageMs`.
  - `[TC-546-07]` `EnvoisListe` : libellés « Dépôt en banque de 500 000 FCFA », « Encaissement : … », « Correction : … », « Annulation : … ».
- [ ] **Step 2: Lancer** — Expected: FAIL.
- [ ] **Step 3: Brancher** sur le modèle exact des transferts.
- [ ] **Step 4: Relancer** `tc-546` + les tests existants de la file et du contexte (`grep -l "envoisEnAttente\|fileEnvoi\|EnvoisListe" tests/unit tests/components`) — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): l'opération en banque passe par la file hors connexion (TC-546)`.

### Task 7: L'onglet « Banque »

**Files:**
- Create: `src/components/transactions/BanqueForm.jsx` (props `{ onComplete, onCancel, annoncer, editingTransaction }`, sur le modèle de `TransfertArgentForm`)
- Modify: `src/pages/Transactions.jsx` (onglets `agent`, `transfert` si `ongletsVisibles`, `banque` si `BANQUE_ACTIVE` ; la rangée s'affiche dès qu'il y a deux onglets ; en modification d'une ligne de banque, l'onglet Banque est imposé)
- Test: `tests/components/tc-547-onglet-banque.test.jsx`

**Interfaces:**
- Consumes: Task 5 (`evaluerBanque`, `preparerBanque`, `BANQUE_ACTIVE`), Task 6 (`ajouterBanque`, `modifierBanque`).

- [ ] **Step 1: Écrire les tests qui échouent** :
  - `[TC-547-01]` onglets « Agent » et « Banque » visibles sans l'option des transferts ; « Agent » sélectionné par défaut.
  - `[TC-547-02]` onglet Banque : le champ « Montant (FCFA) », les natures « Dépôt » et « Retrait », les boutons « Non Terminées » et « Valider » ; aucune recherche d'agent ; bandeau « Veuillez remplir tous les champs requis », boutons désactivés.
  - `[TC-547-03]` dépôt 500 000 + « Valider » → confirmation (Client « Banque », Nature « Dépôt », Montant 500 000) → `ajouterBanque({ operation: 'depot', montant: 500000 }, 'Validée')`.
  - `[TC-547-04]` « Non Terminées » → `ajouterBanque(.., 'Non Terminées')`.
  - `[TC-547-05]` liquidité 100 000 et dépôt 500 000 → bandeau « Espèce insuffisante. », boutons désactivés.
  - `[TC-547-06]` en modification d'une ligne de banque : onglet Banque ouvert, Nature figée, seul « Sauvegarder » → `modifierBanque(id, { montant })`.
  - `[TC-547-07]` profil sans `bankOperations` : pas d'onglet Banque.
- [ ] **Step 2: Lancer** `npx vitest run --config vitest.config.js tests/components/tc-547-onglet-banque.test.jsx` — Expected: FAIL.
- [ ] **Step 3: Écrire `BanqueForm.jsx`** avec les classes exactes de `TransactionForm` (champ montant, boîtes de nature, bandeau, boutons) et brancher les onglets.
- [ ] **Step 4: Relancer** + `tests/components` des transferts et du formulaire (`grep -l "TransfertArgentForm\|TransactionForm\|Transactions.jsx" tests/components`) — Expected: PASS. Capture du banc à 390 et 1440 px (`scripts/capture-ecran.mjs`) comparée à la maquette.
- [ ] **Step 5: Commit** — `feat(banque): l'onglet Banque du formulaire de transaction (TC-547)`.

### Task 8: La ligne en attente et l'historique

**Files:**
- Modify: `src/utils/helpers.js` (`nomDeLigne` → « Banque », `libelleDeLigne` → `libelleBanque`, `getAvailableActions('Banque')` → `{ modifier: true, encaisserBanque: true }`, recherche « banque », export), `src/components/transactions/TransactionTable.jsx` (bouton « Encaisser » de `encaisserBanque`, Code « - », « Encaissé · Reste », teinte du type depuis `operation`, confirmation d'annulation avec `consequenceAnnulationBanque`), `src/components/transactions/TrancheTransfertMenu.jsx` ou un frère `EncaissementBanqueMenu.jsx` (montant pré-rempli, plafond au reste), `src/components/historique/HistoriqueTable.jsx` (Client « Banque », Type, annulation → `trashBankOperation`, pas de « Corriger »), styles de type (teinte Dépôt / Retrait depuis `operation`)
- Test: `tests/components/tc-548-banque-lignes.test.jsx`

**Interfaces:**
- Consumes: Tasks 5 et 6.

- [ ] **Step 1: Écrire les tests qui échouent** :
  - `[TC-548-01]` une ligne de banque en attente : Client « Banque », Type « Dépôt » en teinte de dépôt, Code « - », boutons « Modifier » et « Encaisser ».
  - `[TC-548-02]` « Encaisser » ouvre le menu pré-rempli à 300 000 (reste) ; 400 000 → refus « Supérieur au reste » ; 300 000 → `encaisserBanque(id, 300000)`.
  - `[TC-548-03]` après une tranche : « Encaissé : 200 000 FCFA · Reste : 300 000 FCFA », plus de « Modifier ».
  - `[TC-548-04]` historique : ligne validée Client « Banque », Type « Retrait » ; « Annuler » confirme avec la phrase de `consequenceAnnulationBanque` puis appelle l'annulation ; pas de « Corriger ».
  - `[TC-548-05]` les natures d'agent n'ont pas changé : une ligne « Dépôt » d'agent garde Encaisser (menu des modes) et son badge « Crédit ».
  - `[TC-548-06]` recherche « banque » dans les non terminées trouve la ligne ; `exportTransactions` (helpers) la garde avec Client « Banque » et Type « Dépôt ».
- [ ] **Step 2: Lancer** — Expected: FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: Relancer** + les tests existants de `TransactionTable`, `HistoriqueTable`, `helpers` — Expected: PASS. Capture du banc de la liste des non terminées.
- [ ] **Step 5: Commit** — `feat(banque): la ligne de banque en attente et dans l'historique (TC-548)`.

### Task 9: La caisse et les lecteurs du navigateur

**Files:**
- Modify: `src/utils/caisse.js` (`natureEnAttente` → `'banque'`, `sommesEnAttente` → `banqueARecevoir`, `nbBanqueARecevoir`, `totalCaisse` → `+ banqueARecevoir`), `TransactionTable.jsx` (case de filtre « Banque » sur le modèle des cases des transferts, visible quand le profil l'active), `src/constants/chiffreAffaires.js` (`TYPES_HORS_CA` + `'Banque'` : chiffre d'affaires et tableau de bord), `src/utils/reseauStats.js` (`compteCommeVisite`), `src/utils/argentDehors.js`, `src/hooks/useHistoriqueFilters.js`, `src/lib/ia/outils.js`, `src/lib/ia/preparations.js`, l'aide (`aideFiches.js` : une fiche courte « Banque »)
- Test: `tests/unit/tc-549-banque-lecteurs.test.js`

- [ ] **Step 1: Écrire les tests qui échouent** :
  - `[TC-549-01]` `sommesEnAttente` : un dépôt en banque en attente de 500 000 dont 200 000 encaissés → `banqueARecevoir 300 000`, `nbBanqueARecevoir 1` ; ni dépôt ni retrait d'agent.
  - `[TC-549-02]` `totalCaisse` ne bouge ni à la saisie ni à la tranche : soldes et sommes de D2 avant, après saisie, après tranche → même T.
  - `[TC-549-03]` `badgeCaisse` d'une ligne de banque → `null`.
  - `[TC-549-04]` `TYPES_HORS_CA` contient `'Banque'` ; le chiffre d'affaires et `journeeBoutique` ignorent une ligne de banque validée.
  - `[TC-549-05]` `compteCommeVisite` faux ; `argentDehors` ignore le brouillon ; l'assistant ne la compte ni en dépôt ni en retrait.
  - `[TC-549-06]` filtres de l'historique : une ligne de banque n'est pas un « mouvement d'agent » (même traitement qu'un transfert).
- [ ] **Step 2: Lancer** — Expected: FAIL.
- [ ] **Step 3: Implémenter** (chaque `estTransfertArgent` de ces fichiers reçoit son `estBanque` voisin).
- [ ] **Step 4: Relancer** + les tests existants de ces fichiers — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(banque): la caisse compte le reste, le reste ignore la banque (TC-549)`.

### Task 10: Mode d'emploi du déploiement et vérification complète

**Files:**
- Modify: `docs/deployer-les-functions.md` (§26 : functions avant front — `storeTransactionCommand`, `addTransactionPayment`, `addTransactionRefund`, `listOutstandingDrafts`, `pointEntreeOxygen` seule comme au §8 ; aucun index ni règle ; puis front et postes rechargés ; rappel « après le chantier 3 »), `docs/rester-dans-le-quota-gratuit.md` (§A8 : aucune lecture de plus que les transferts ; une écriture de ligne et une de soldes par geste)

- [ ] **Step 1: Suites complètes, une à la fois** : `npm run test:unit`, `npm run test:components`, la suite des functions sur émulateur, `npm run lint` sur les fichiers touchés, `npm run build`. Expected: tout vert (un test d'écran instable connu, TC-456-36, se relance seul).
- [ ] **Step 2: Écrire §26 et §A8.**
- [ ] **Step 3: Commit** — `docs(banque): déployer l'onglet Banque, et ce qu'il coûte`.

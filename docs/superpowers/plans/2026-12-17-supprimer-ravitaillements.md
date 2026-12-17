# Supprimer des ravitaillements — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un script d'administration qui met à la corbeille des ravitaillements (et leurs retours), en rapport d'abord, avec `--soldes=garder|corriger`, une copie et une annulation ; documenté pour qu'une fenêtre le retrouve aussitôt.

**Architecture:** La logique pure (sélection, plan, effets sur les soldes, marques de corbeille, CSV) dans `scripts/lib/suppressionRavitaillements.mjs`, testée sans base. Le script `scripts/supprimerRavitaillements.mjs` reprend le squelette de `scripts/reunirFiches.mjs` (projet, quatre verrous, dossier de rapport, copie NDJSON, transaction par ligne, annulation), testé sur l'émulateur par `spawnSync` comme TC-477.

**Tech Stack:** Node ESM, firebase-admin, Vitest (projet « calcul » pour `tests/unit/*.js`, `vitest.functions.config.js` + émulateur Firestore pour `tests/functions`).

**Spec:** `docs/superpowers/specs/2026-12-17-supprimer-ravitaillements-design.md`

## Global Constraints

- Rapport par défaut ; aucune écriture sans `--execute`.
- `--soldes=garder|corriger` obligatoire, sans valeur par défaut, même pour le rapport.
- Quatre verrous en production : `--execute`, `--allow-production`, `AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS='true'`, projectId `c2egf-b0b5a` tapé au clavier (TTY).
- Corbeille : `statut: 'Supprimée'`, `deletedAt`, `deletedBy: 'script'`, `deletedByName: 'Script ravitaillements'`, `suppressionLot: <lot>`, `updatedAt`. Jamais `delete()`.
- `avant` / `jour` : bornes à 0 h UTC (heure de Ouagadougou).
- Requêtes : `where('type', '==', 'Ravitaillement')` et `where('type', '==', 'Retour')` par boutique ; aucun index nouveau.
- Effets sur les soldes : `applyReplenishmentReturnImpact` (−montant du ravitaillement, sa réserve) et `applyReplenishmentImpact` (+montant de chaque retour actif, sa réserve), importés de `functions/src/settlements/financialUtils.js`, réseau `doc.reseau`, à défaut `STORE_NETWORKS[0]` (`functions/src/config/storeProfile.js`, comme le serveur). Une erreur « insuffisant » = ligne refusée.
- Dossier de travail : `.claude/worktrees/supprimer-ravitaillements` ; y lier `node_modules` et `functions/node_modules` du dépôt principal par jonction (`New-Item -ItemType Junction`), à retirer par `cmd /c rmdir` avant de supprimer le dossier.
- Chemins : `clients/{storeId}/history/{id}`, `clients/{storeId}/networkBalances/current` (champ `balances`), `clients/{storeId}/auditLogs`, `stores/{storeId}` (champ `name`).
- Tests du front : `sh <scratchpad>/front.sh` (variables demo) ; tests de script : `npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js <fichier>"`.

## Review Focus

1. **Retour déjà à la corbeille** sous un ravitaillement à supprimer : ignoré (son effet est déjà défait), jamais re-crédité. → TC-503 (Task 1).
2. **Ligne modifiée entre le rapport et l'effacement** (un retour ajouté, un `updatedAt` qui bouge) : sautée, dite, rien d'écrit pour elle. → TC-504 (Task 2).
3. **`corriger` qui ferait passer une réserve sous zéro** : refusée au rapport ET re-vérifiée dans la transaction. → TC-503 et TC-504.
4. **Relance de l'effacement** sur le même rapport : rien n'est refait (déjà à la corbeille avec le même lot). → TC-504.
5. **Annulation après qu'une boutique a rebougé** (solde ou ligne changés) : ligne sautée en `corriger` si la réserve ne peut pas reprendre ; les marques ne sont retirées que si `suppressionLot` est celui du dossier. → TC-504.

---

### Task 1: La logique pure

**Files:**
- Create: `scripts/lib/suppressionRavitaillements.mjs`
- Test: `tests/unit/tc-503-suppression-ravitaillements.test.js`

**Interfaces:**
- Produces:
  - `borneUtc(jourIso: string) -> Date` — `'2026-12-15'` → `2026-12-15T00:00:00.000Z` ; lève sur un format invalide.
  - `selectionner(ravitaillements, { avant?: Date, jour?: Date, montant?: number }) -> Array` — garde `type === 'Ravitaillement'`, sans `deletedAt`, `createdAt` (Timestamp `toMillis()` ou Date) `< avant`, ou dans `[jour, jour + 24 h)` ; `montant` exact si donné ; trié du plus ancien au plus récent.
  - `planifierLigne({ storeId, storeName, ravitaillement, retours, soldes, mode: 'garder'|'corriger' }) -> { storeId, storeName, id, createdAtMs, montant, balanceType, reseau, expediteur, reste, retoursIds, refus: string|null, soldesAvant, soldesApres }` — `retours` = ceux dont `replenishmentId === ravitaillement.id`, sans `deletedAt` ; en `garder`, `soldesApres === soldesAvant` ; en `corriger`, applique les effets (contrainte globale) et met `refus` au message d'erreur si une réserve passe sous zéro.
  - `marquesCorbeille({ lot: string, faitLe: Date }) -> object` — les champs de la contrainte « Corbeille ».
  - `rapportCsv(lignes) -> string` — en-tête `boutique;date;montant;reserve;expediteur;reste;retours;action`, séparateur `;`, `action` = `mettre à la corbeille` ou `refusé : <raison>`, montants entiers sans espaces.

- [ ] **Step 1: Écrire les tests** (TC-503-1 à -10) :
  - `borneUtc('2026-12-15').toISOString() === '2026-12-15T00:00:00.000Z'` ; `borneUtc('15/12/2026')` lève.
  - `selectionner` avec `avant` : garde un ravitaillement du 14 à 23:59 UTC, écarte celui du 15 à 00:00, écarte un `Retour`, écarte un ravitaillement à `deletedAt`.
  - `selectionner` avec `jour` + `montant` : un seul retenu.
  - `planifierLigne` `garder` : `soldesApres` égal à `soldesAvant`, `retoursIds` = les retours actifs seulement (un retour à `deletedAt` écarté).
  - `planifierLigne` `corriger` : stock 900 000, ravitaillement stock 500 000, retour stock 100 000 actif → stock 500 000 (900 000 − 500 000 + 100 000), `refus === null`.
  - `planifierLigne` `corriger` : stock 300 000, ravitaillement 500 000 sans retour → `refus` contient `insuffisant`, `soldesApres` égal à `soldesAvant`.
  - `marquesCorbeille` : `statut === 'Supprimée'`, `deletedBy === 'script'`, `suppressionLot === lot`.
  - `rapportCsv` : en-tête exact, une ligne refusée finit par `refusé : …`.
- [ ] **Step 2: Vérifier l'échec** — `sh <scratchpad>/front.sh tests/unit/tc-503-suppression-ravitaillements.test.js`, Expected: FAIL (module absent).
- [ ] **Step 3: Implémenter** `scripts/lib/suppressionRavitaillements.mjs` (pur : aucun import de firebase-admin).
- [ ] **Step 4: Vérifier le succès** — même commande, Expected: PASS.
- [ ] **Step 5: Commit** — `feat(scripts): la logique de la suppression des ravitaillements`

---

### Task 2: Le script, sur l'émulateur

**Files:**
- Create: `scripts/supprimerRavitaillements.mjs`
- Test: `tests/functions/tc-504-supprimer-ravitaillements-script.test.js`

**Interfaces:**
- Consumes: Task 1 en entier.
- Produces (ligne de commande) :
  - `node scripts/supprimerRavitaillements.mjs --avant=AAAA-MM-JJ --soldes=garder|corriger [--sortie=<dossier>]`
  - `node scripts/supprimerRavitaillements.mjs --boutique=<id ou nom> --jour=AAAA-MM-JJ [--montant=N] --soldes=…`
  - `… --rapport=<dossier> [--execute --allow-production]`
  - `… --annuler=<dossier> [--execute --allow-production]`
  - Dossier `backups/ravitaillements-<horodatage>/` : `plan.json` (`{ lot, mode, criteres, lignes }`, chaque ligne avec l'empreinte du ravitaillement et de ses retours), `rapport.csv`, puis à l'effacement `copie.ndjson` (documents et soldes avant) et `execution.ndjson` (une entrée par ligne traitée ou sautée, avec la raison).

- [ ] **Step 1: Écrire les tests** (modèle TC-477 : `spawnSync(process.execPath, [script, …])`, `env` avec `GCLOUD_PROJECT`, `FIRESTORE_EMULATOR_HOST`, dossiers temporaires nettoyés). Jeu : deux boutiques (`stores/store-a`, `stores/store-b`), dans `store-a` un ravitaillement du 10/12 (stock 500 000) avec un retour actif (100 000) et un retour déjà à la corbeille, un ravitaillement du 16/12 ; dans `store-b` un ravitaillement du 12/12 ; `networkBalances/current` connus.
  - `[TC-504-1]` `--avant=2026-12-15 --soldes=garder` sans `--execute` : `rapport.csv` liste 2 ravitaillements (store-a du 10, store-b du 12), rien d'écrit en base.
  - `[TC-504-2]` effacement `garder` : les deux ravitaillements et le retour actif ont `statut: 'Supprimée'` et le même `suppressionLot` ; le retour déjà supprimé n'a pas changé ; le ravitaillement du 16 intact ; `networkBalances` identiques ; un `auditLogs` par ravitaillement.
  - `[TC-504-3]` relancé sur le même rapport : aucune écriture nouvelle, `execution.ndjson` dit « déjà à la corbeille ».
  - `[TC-504-4]` ligne changée après le rapport (ajouter un retour au ravitaillement de store-b) : elle est sautée et le dit ; l'autre est traitée.
  - `[TC-504-5]` `--boutique=store-a --jour=2026-12-16 --soldes=corriger` puis effacement : stock de store-a diminué du montant.
  - `[TC-504-6]` `corriger` avec un stock trop bas : refusé au rapport, et refusé à l'effacement si le stock a baissé entre-temps.
  - `[TC-504-7]` `--annuler=<dossier> --execute` après TC-504-2 : marques retirées (`statut` et champs d'avant restitués depuis `copie.ndjson`), soldes inchangés ; après un `corriger`, la réserve reprend le montant.
  - `[TC-504-8]` sans `--soldes` : sortie en erreur, message qui demande `--soldes=garder` ou `--soldes=corriger`.
  - `[TC-504-9]` `--boutique=<nom>` (nom exact, accents et casse ignorés) résout l'id ; un nom ambigu ou inconnu échoue avec la liste des boutiques.
- [ ] **Step 2: Vérifier l'échec** — commande de la contrainte globale avec ce fichier, Expected: FAIL (script absent).
- [ ] **Step 3: Implémenter**, en reprenant de `reunirFiches.mjs` : lecture des identifiants, `resolveResetProject({ …, envAllowProductionReset: process.env.AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS, operation: 'Suppression de ravitaillements', variable: 'AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS' })`, refus `FIRESTORE_EMULATOR_HOST` en production, confirmation TTY, `horodatage()`, `NdjsonWriter` / `readNdjson` / `serializeValue` / `reviveValue`. Effacement : copie écrite PUIS relue et comparée avant la première écriture ; puis une transaction par ligne qui relit le ravitaillement, ses retours et les soldes, saute si l'empreinte diffère ou si `deletedAt` existe, recalcule `planifierLigne`, écrit marques + soldes (`corriger`) + `auditLogs` (`action: 'scriptSupprimerRavitaillement'`, `transactionId`, `retoursIds`, `mode`, `lot`, `beforeBalances`, `afterBalances`, `createdAt`). Annulation : par ligne, seulement si les documents portent encore `suppressionLot === lot` ; en `corriger`, applique l'inverse et saute si une réserve passerait sous zéro.
- [ ] **Step 4: Vérifier le succès** — même commande, Expected: PASS ; puis TC-477 pour s'assurer que l'émulateur partagé n'est pas perturbé.
- [ ] **Step 5: Commit** — `feat(scripts): supprimer des ravitaillements — rapport, corbeille, annulation`

---

### Task 3: Le retrouver aussitôt, et les lecteurs

**Files:**
- Create: `docs/supprimer-des-ravitaillements.md`
- Modify: `AGENTS.md` (paragraphe « Scripts admin », l. 123)
- Modify (si un lecteur compte la corbeille) : le fichier fautif + un test

- [ ] **Step 1:** Vérifier que chaque lecteur des ravitaillements écarte `deletedAt` : `grep -rn "Ravitaillement\|TYPE_RAVITAILLEMENT\|TYPES_DEALER\|STORE_MOVEMENT_TYPES" src functions/src`. Déjà vus sûrs : `estRavitaillementEnCours`, `useHistoriqueFilters`, `HistoriqueArchives` (`estSupprimee`). Noter le résultat de chaque autre lecteur dans la fiche. Un lecteur qui compterait une ligne à la corbeille : test rouge, correction, test vert.
- [ ] **Step 2:** Écrire la fiche : à quoi sert le script ; les deux cas (« anciens : `--soldes=garder` » ; « erreur récente : `--soldes=corriger` ») ; les commandes PowerShell complètes (variables d'environnement, `$env:GOOGLE_APPLICATION_CREDENTIALS`, `$env:AKAYIS_ALLOW_SUPPRESSION_RAVITAILLEMENTS = "true"`, terminal neuf) ; l'ordre rapport → relecture par l'utilisateur → effacement ; l'annulation ; la commande de ce soir prête à copier (`--avant=2026-12-15 --soldes=garder`). Ce qu'une fenêtre fait seule (le rapport, la lecture du CSV) et ce qu'elle ne fait jamais sans l'utilisateur (`--execute`).
- [ ] **Step 3:** `AGENTS.md`, sous « Scripts admin » : une ligne « Supprimer des ravitaillements : `scripts/supprimerRavitaillements.mjs`, mode d'emploi `docs/supprimer-des-ravitaillements.md` ; jamais d'`--execute` sans la demande de l'utilisateur. »
- [ ] **Step 4:** `npx eslint scripts/supprimerRavitaillements.mjs scripts/lib/suppressionRavitaillements.mjs tests/unit/tc-503-suppression-ravitaillements.test.js tests/functions/tc-504-supprimer-ravitaillements-script.test.js` → 0 erreur ; relancer TC-503 et TC-504.
- [ ] **Step 5: Commit** — `docs(scripts): supprimer des ravitaillements — le mode d'emploi, et AGENTS.md`

---

### Task 4: Vérification et remise

- [ ] **Step 1:** `npx eslint .` → 0 ; `sh <scratchpad>/front.sh tests/unit` → vert ; `npm run test:functions` → vert (un échec de charge se relance seul et se signale).
- [ ] **Step 2:** Relecture indépendante de la branche ; corriger ce qu'elle relève.
- [ ] **Step 3:** Proposer la fusion dans `feat/espace-patron` ; puis la note mémoire (pointeur vers la fiche), et donner à l'utilisateur la commande du rapport de ce soir. Le rapport en production est lancé par l'utilisateur (ou par une fenêtre sur sa demande) ; l'effacement, seulement après qu'il a relu le rapport.

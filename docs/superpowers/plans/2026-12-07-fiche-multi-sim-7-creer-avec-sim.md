# Fiche à plusieurs SIM, plan 7 — créer la fiche avec la SIM d'une autre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** À la création d'une fiche, une SIM tapée qui est sur une autre fiche se prend d'un clic : la fiche part sans code, puis la SIM y est déplacée.

**Architecture:** Les jumeaux `simsFiche.js` : une fiche sans code ni numéro reçoit sa première SIM au lieu d'une deuxième derrière une carte vide. `ClientsContext` : `addClient(newClient, { simDe })` essaie le déplacement, puis met en file la fiche et le geste `deplacer`. `ClientForm` : le bouton, l'animation (`SimDeplacee`), et `options.avantFermeture` que les trois appelants attendent avant de fermer.

**Tech Stack:** React 19, Vitest + Testing Library, émulateur Firestore `demo-akayis-test` pour `commandeSim`.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`, section « Créer la fiche avec cette SIM (ajout du 2026-12-07) ».

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Émulateur `demo-*` seulement (config de test à part : 8180) ; aucun déploiement.
- Les deux `simsFiche.js` restent identiques (TC-424).
- Libellé du bouton : « Créer la fiche avec cette SIM ». Dernière SIM : « La fiche de X sera supprimée. » Message après : celui de `SimDeplacee`.
- Le déplacement est essayé AVANT d'envoyer la fiche ; refusé, rien ne part.
- En modification (`initialData`), rien ne change.

## Review Focus

1. **Le code tapé et le numéro tapé sont sur deux fiches différentes** : la SIM du code part entière ; le numéro tapé ne part pas (règle du plan 5).
2. **Sans réseau** : la fiche en attente reçoit la SIM tout de suite (`appliquerSimsEnAttente`), et la transaction qui crée la fiche la prend avec son code.
3. **Le serveur refuse le déplacement après la création** : la fiche reste, sans SIM ; rien d'autre ne casse dans la file.
4. **Le nom ou le prénom manque** : le bouton ne crée rien et dit pourquoi, comme « Enregistrer ».
5. **Une vieille fiche sans code reçoit une SIM par « Ajouter une SIM »** : une seule carte, pas de carte vide en tête.

---

### Task 1: Une fiche sans code reçoit sa première SIM (jumeaux)

**Files:** Modify `src/utils/simsFiche.js`, `functions/src/clients/simsFiche.js` (`appliquerGeste`, ajouter) ; Test `tests/unit/tc-439-deplacer-sim.test.js` (TC-439-08), `tests/functions/tc-440-deplacer-sim.test.js` (TC-440-09).

- [ ] TC-439-08 : `appliquerGeste({nom, prenom}, ajouter s1 code 5550001)` → `sims` = `['s1']`, `codeAgent` 5550001 ; `deplacerSim(troisSim(), {nom, prenom}, geste())` → cible `['n1']`, miroirs de la SIM. TC-440-09 : `commandeSim` deplacer vers une fiche sans code → `sims` = `['n1']`. FAIL → implémenter (une fiche non multi-SIM dont la seule SIM n'a ni code ni numéro compte zéro SIM) → PASS, puis TC-424, TC-439, TC-440 → commit `fix(sims): une fiche sans code reçoit sa première SIM, pas une deuxième`.

### Task 2: `addClient(newClient, { simDe })`

**Files:** Modify `src/context/ClientsContext.jsx` ; Test `tests/unit/tc-441-deplacer-caisse.test.jsx` (TC-441-05, 06).

**Interfaces — Produces:** `addClient(newClient, { simDe?: { sourceId, sourceSimId } })` → la fiche créée (avec la SIM si `simDe`). La fiche part avec `codeAgent: ''`, `numeroAgent: ''` ; le geste porte `sim: { localite, agentCommercial }` de `newClient`.

- [ ] TC-441-05 (file : CLIENT `{id}` puis SIM `deplacer` vers cet id ; la fiche rendue porte la SIM) ; TC-441-06 (SIM absente de la source : rejet `SIM_INCONNUE`, rien en file) → FAIL → extraire de `commandeSim` la préparation (`preparerSim(geste, fiches)`) et l'envoi → PASS, puis TC-441 entier et TC-425 → commit `feat(clients): créer une fiche avec la SIM d'une autre, en deux envois`.

### Task 3: Le bouton dans `ClientForm`, et les trois appelants

**Files:** Modify `src/components/ClientForm.jsx`, `src/pages/Clients.jsx`, `src/pages/Formulaire.jsx`, `src/components/transactions/TransactionForm.jsx` ; Test `tests/components/tc-448-creer-avec-sim.test.jsx`.

**Interfaces — Consumes:** Task 2. **Produces:** `onSubmit(donnees, { simDe, avantFermeture })` ; chaque appelant passe `options` à `addClient` puis attend `options?.avantFermeture?.()` avant de fermer.

- [ ] TC-448-01 (code d'une autre fiche : bouton ; clic → `onSubmit(…, { simDe: { sourceId, sourceSimId } })` et `SimDeplacee`) ; 02 (dernière SIM : « La fiche de X sera supprimée. ») ; 03 (sans prénom : rien envoyé, message) ; 04 (modification : pas de bouton) ; 05 (refus : message, pas d'animation) ; 06 (`Clients` : la fenêtre se ferme après `avantFermeture`) → FAIL → implémenter → PASS, puis TC-253, TC-211 → commit `feat(clients): « Créer la fiche avec cette SIM » à la création`.

### Task 4: Vérification

- [ ] `docs/deployer-les-functions.md` §11 (le bouton de création, et la fiche sans code) ; suites complètes l'une après l'autre ; commit `docs: créer la fiche avec la SIM d'une autre (§11)`.

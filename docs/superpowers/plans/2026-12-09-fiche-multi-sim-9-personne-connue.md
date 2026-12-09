# Fiche à plusieurs SIM, plan 9 — une personne déjà connue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reconnaître, par son numéro personnel ou son numéro d'identité, une personne qui a déjà une fiche, et ajouter la nouvelle SIM à sa fiche au lieu d'en créer une seconde.

**Architecture:** `agentFields.js` : la clé et le porteur d'un numéro d'identité ; la garde contre les valeurs de remplissage. `addClient(newClient, { dansLaFiche, simDe })` : avec `dansLaFiche`, aucun client créé — `ajouter` (ou `deplacer` avec `simDe`) sur cette fiche, et la ligne de la nouvelle SIM rendue. `ClientForm` : l'alerte de la personne, le bouton, le mode « Nouvelle SIM pour X ». Front seul.

**Tech Stack:** React 19, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`, section « Une personne déjà connue : ajouter la SIM à sa fiche (2026-12-09) ».

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement ; push à la fin (le plan 8 part avec ce lot, décision de l'utilisateur).
- Pas de nom ni de prénom comme indice.
- Textes : « Ce numéro d'identité est déjà celui de « X ». », bouton « C'est elle : ajouter la SIM à sa fiche », titre « Nouvelle SIM pour X », bouton « Ajouter la SIM », lien « Annuler ».
- Valeurs ignorées : identité < 5 caractères, un seul caractère répété, NEANT/AUCUN/AUCUNE/INCONNU/NONE ; numéro personnel d'un seul chiffre répété.

## Review Focus

1. **La SIM prise à une autre fiche, puis « C'est elle »** : `deplacer` vers la fiche de la personne, pas `ajouter`.
2. **La SIM tapée est déjà sur la fiche de la personne** : bloqué, pas de « Déplacer ».
3. **Dans une transaction** : l'opération part sur la nouvelle SIM (ligne rendue par `addClient`).
4. **« Annuler »** : retour à la création, les champs de la personne revenus tels quels.
5. **Valeurs de remplissage** en base (« 0 », « NEANT », « 00000000 ») : ne bloquent personne.

---

### Task 1: Les fonctions pures

**Files:** `src/utils/agentFields.js` ; Test `tests/unit/tc-449-numeros-personnels.test.js`.

**Produces:** `cleNumeroIdentite(v) → string`, `porteurNumeroIdentite(fiches, v, idExclu) → fiche|null`, `messageNumeroIdentitePris(fiche)`. `cleNumeroPersonnel` ignore un seul chiffre répété.

- [ ] TC-449-06 à 08 → FAIL → implémenter → PASS → commit.

### Task 2: `addClient(…, { dansLaFiche })` et le contrôle d'identité

**Files:** `src/context/ClientsContext.jsx`, `src/pages/Clients.jsx` (import) ; Test `tests/unit/tc-441-deplacer-caisse.test.jsx`, `tests/components/tc-448-creer-avec-sim.test.jsx` (import).

- [ ] Tests : `dansLaFiche` → une commande `ajouter` sur cette fiche, aucun CLIENT, la ligne de la nouvelle SIM rendue ; avec `simDe` → `deplacer` vers cette fiche ; un numéro d'identité pris → refus avant la file ; import : identité en double dans le fichier. FAIL → implémenter → PASS → commit.

### Task 3: `ClientForm` et `ModifierFiche`

**Files:** `src/components/ClientForm.jsx`, `src/components/clients/ModifierFiche.jsx`, `src/components/transactions/TransactionForm.jsx` ; Test `tests/components/tc-450-personne-connue.test.jsx`, `tests/components/tc-443-modifier-deplacer.test.jsx`.

- [ ] Tests : alerte identité (bloque) ; « C'est elle » → mode « Nouvelle SIM pour X », champs de la personne cachés ; « Ajouter la SIM » → `onSubmit(sim, { dansLaFiche })` ; avec la SIM prise → `{ dansLaFiche, simDe }` ; SIM déjà sur sa fiche → bloqué, pas de « Déplacer » ; « Annuler » ; sans code ni numéro → message ; transaction → l'opération part sur la nouvelle SIM ; `ModifierFiche` : identité changée prise → bloque. FAIL → implémenter → PASS → commit.

### Task 4: Vérification

- [ ] Suites complètes ; commit.

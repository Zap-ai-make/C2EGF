# Fiche à plusieurs SIM, plan 10 — une SIM paie le crédit d'une autre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Qu'un remboursement d'Oxygen puisse être payé par une autre SIM de la fiche que celle du crédit, et que la caissière voie quelle SIM paie.

**Architecture:** `codeDuRemboursement` (pointEntreeOxygen.js) accepte comme `code` toute SIM actuellement sur la fiche, ou le code de la ligne ; il rend `payePar` quand la SIM qui paie ne porte pas le code de la ligne, et `rembourser` le garde sur la demande. `ligneDeDemande` (demandesAgent.js) le passe à l'écran ; `LigneRemboursementAgent` dit « Payé par la SIM … » hors Cash.

**Tech Stack:** Cloud Functions (Node), émulateur Firestore demo-akayis-test ; React 19, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`, section « Une SIM paie le crédit d'une autre (2026-12-10) ».

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement, aucun push sans demande.
- La réponse rendue à Oxygen (`demandeRendue`) ne change pas.
- `payePar` : le numéro de la SIM qui paie, à défaut son code ; absent quand la SIM qui paie porte le code de la ligne.
- Texte caisse : « Payé par la SIM {payePar} », pas pour le mode « Cash ».

## Review Focus

1. **Ligne d'une SIM partie, payée par une SIM restée** : acceptée, `payePar` posé.
2. **Ligne d'une SIM partie, payée avec son propre code** (ancienne app) : acceptée, sans `payePar`.
3. **Code qui n'est ni sur la fiche ni celui de la ligne** : `code_inconnu`, rien d'écrit.
4. **Fiche supprimée** : seul le code de la ligne passe, comme avant.
5. **Rejeu de la même clé** : la même demande, sans doublon.

---

### Task 1: `rembourser` accepte la SIM qui paie

**Files:** `functions/src/oxygen/pointEntreeOxygen.js` ; Test `tests/functions/tc-451-sim-payeuse.test.js`, `tests/functions/tc-436-demandes-v11.test.js` (TC-436-04, l'ancienne règle).

- [ ] TC-451-01 à 05 (Review Focus 1-5, plus le cas A payé par B) → FAIL → implémenter → PASS → commit.

### Task 2: La caisse dit quelle SIM paie

**Files:** `src/utils/demandesAgent.js`, `src/components/transactions/LigneDemandeAgent.jsx` ; Test `tests/components/tc-452-sim-payeuse-caisse.test.jsx`.

- [ ] `ligneDeDemande` garde `payePar` ; « Payé par la SIM … » sous un remboursement Orange Money, rien en Cash ni sans `payePar` → FAIL → implémenter → PASS → commit.

### Task 3: Vérification et mise en service

**Files:** `docs/deployer-les-functions.md` (§13).

- [ ] Suites complètes, lint, build ; §13 ; commit.

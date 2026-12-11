# Fiche à plusieurs SIM, plan 11 — les SIM poussées à Oxygen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Après chaque geste de `commandeSim`, envoyer à Oxygen les SIM de la fiche (et ses SIM parties) pour chaque liaison active, sans jamais faire échouer le geste.

**Architecture:** `functions/src/clients/journalSims.js` (nouveau, feuille) : la collection du journal et `departsDuJournal`, sortis de `pointEntreeOxygen.js` pour éviter un cycle d'imports. `functions/src/oxygen/signal.js` : `envoyerSignal(corps)` commun ; `signalerDemandeFermee` s'appuie dessus. `functions/src/oxygen/simsPoussees.js` (nouveau) : `signauxDesFiches(db, clientIds)` construit les signaux ; `pousserSimsAOxygen(db, clientIds, { signaler, logWriter })` les envoie. `commandeSimHandler` l'appelle après la transaction.

**Tech Stack:** Cloud Functions (Node), émulateur Firestore demo-akayis-test, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`, section « Les SIM poussées à Oxygen (2026-12-10) ».

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement, aucun push sans demande.
- Signal : `{ action: 'signal', liaison, codes?, anciennesSims, etatLe }` — `codes` = `codesDeFiche(fiche)`, `anciennesSims` = `simsPartiesDe(departs, fiche, debutMin)`, comme `lireActivite`. Fiche supprimée : `codes` absent.
- Un envoi, 3 s au plus (`DELAI_SIGNAL_MS`), rien sur un projet `demo-*`. Un échec : `WARNING` `OXYGEN_SIGNAL_SIMS_ECHEC`, le geste réussit.

## Review Focus

1. **Déplacement qui supprime la fiche de départ** : signal pour la liaison de départ sans `codes`, avec la SIM dans `anciennesSims`.
2. **Liaison fermée** (`finLe` posé) : aucun signal.
3. **Signal qui échoue ou lecture qui lève** : le geste rend son résultat.
4. **Rejeu** : le signal repart, avec l'état lu à ce moment.
5. **Deux comptes reliés à la même fiche** : un signal chacun, chacun avec ses propres `anciennesSims` (début de ses périodes).

---

### Task 1: Construire et envoyer les signaux

**Files:** `functions/src/clients/journalSims.js`, `functions/src/oxygen/signal.js`, `functions/src/oxygen/simsPoussees.js`, `functions/src/oxygen/pointEntreeOxygen.js`, `functions/src/clients/commandeSim.js` ; Test `tests/functions/tc-453-sims-poussees.test.js`.

- [ ] TC-453-01 à 07 (Review Focus 1-5, ajout simple, aucune liaison) → FAIL → implémenter → PASS → suite functions → commit.

### Task 2: Mise en service

**Files:** `docs/deployer-les-functions.md` (§14).

- [ ] §14 : déployer `commandeSim` seule, puis feu vert à Oxygen ; commit.

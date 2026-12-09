# Fiche à plusieurs SIM, plan 8 — retours de l'essai en production Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le message de doublon dit « code agent » ou « numéro agent » ; les numéros personnels ne se répètent pas ; « Déplacer la SIM dans cette fiche » prend la SIM tout de suite et la caissière continue de remplir.

**Architecture:** `agentFields.js` : le message prend la sorte d'identifiant ; une fonction pure trouve le porteur d'un numéro personnel. `ClientForm` : la SIM prise est un état du formulaire, envoyée avec `simDe` à « Enregistrer ». `ModifierFiche` et `addClient` refusent un numéro personnel pris. Front seul : aucune function.

**Tech Stack:** React 19, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`, section « Retours de l'essai en production (2026-12-09) ».

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement, aucun push sans demande.
- Textes : « Ce code agent est déjà celui de… », « Ce numéro agent est déjà celui de… », « Ce numéro personnel est déjà celui de « X ». », bouton « Déplacer la SIM dans cette fiche ».
- Numéro personnel : comparé sur les 8 derniers chiffres ; seuls les numéros tapés ou changés sont contrôlés.
- Rien ne part avant « Enregistrer » à la création.

## Review Focus

1. **La SIM prise, puis le code changé** : la prise est annulée, l'alerte revient, Enregistrer se rebloque.
2. **Un numéro personnel déjà en double dans la base, non modifié** : « Modifier la fiche » enregistre quand même.
3. **Un numéro personnel égal à un autre de la MÊME fiche** (les trois cases) : pas un doublon « ailleurs ».
4. **La SIM prise et un numéro personnel pris en même temps** : Enregistrer reste bloqué par le numéro personnel.
5. **Hors connexion** : la fiche et le déplacement partent par la file, dans l'ordre, comme au plan 7.

---

### Task 1: Les fonctions pures (`agentFields.js`)

**Files:** Modify `src/utils/agentFields.js` ; Test `tests/unit/tc-449-numeros-personnels.test.js`.

**Interfaces — Produces:**
- `messageFicheExistante(existant, storeIdCourant, sorte = 'code agent')` — `sorte` : `'code agent'` | `'numéro agent'`.
- `cleNumeroPersonnel(numero) → string` (les 8 derniers chiffres, `''` si moins de 8).
- `porteurNumeroPersonnel(fiches, numero, idExclu = null) → fiche | null`.
- `messageNumeroPersonnelPris(fiche) → string`.

- [ ] TC-449-01 à 04 (clé, porteur sur les trois cases, fiche exclue, messages code/numéro) → FAIL → implémenter → PASS → commit.

### Task 2: `ClientForm`

**Files:** Modify `src/components/ClientForm.jsx`, `src/pages/Clients.jsx`, `src/pages/Formulaire.jsx`, `src/components/transactions/TransactionForm.jsx` ; Test `tests/components/tc-448-creer-avec-sim.test.jsx` (réécrit), `tests/components/tc-253-doublon-agent-formulaire.test.jsx`.

- [ ] Tests : le message « Ce code agent » / « Ce numéro agent » et la ligne de la SIM trouvée ; « Déplacer la SIM dans cette fiche » : message, cases remplies, Enregistrer débloqué, `onSubmit(…, { simDe })` à l'enregistrement seulement ; code changé → prise annulée ; numéro personnel pris → alerte, Enregistrer bloqué. FAIL → implémenter (retirer `avantFermeture` des trois écrans) → PASS → commit.

### Task 3: `ModifierFiche` et `addClient`

**Files:** Modify `src/components/clients/ModifierFiche.jsx`, `src/context/ClientsContext.jsx` ; Test `tests/components/tc-443-modifier-deplacer.test.jsx`, `tests/unit/tc-441-deplacer-caisse.test.jsx`.

- [ ] Tests : numéro personnel changé vers un numéro d'une autre fiche → alerte, Enregistrer bloqué ; doublon déjà en base non touché → enregistre ; `addClient` (file) refuse un numéro personnel pris, rien en file. FAIL → implémenter → PASS → commit.

### Task 4: Vérification

- [ ] Suites complètes ; commit.

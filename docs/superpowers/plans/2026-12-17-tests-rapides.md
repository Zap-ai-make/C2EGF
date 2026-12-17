# Accélérer la suite de tests — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** les tests de calcul tournent sans navigateur, un essai borné de `vmThreads` pour les écrans, et une règle de travail commune à toutes les fenêtres.

**Architecture :** deux projets Vitest dans `vitest.config.js` — « calcul » (`tests/unit/**/*.test.js`, node) et « écrans » (`.jsx` + `tests/components` + `tests/integration`, jsdom). Les `.js` qui ont besoin du navigateur portent `// @vitest-environment jsdom`. `tests/setup.js` garde le verrou anti-production pour tous et ne charge la partie écran que s'il y a un `document`.

**Tech Stack :** Vitest 5.0.5 (`test.projects`, `extends: true`), jsdom 29, Testing Library.

**Spec :** `docs/superpowers/specs/2026-12-17-tests-rapides-design.md`

## Global Constraints

- Aucun test supprimé, sauté (`.skip`, `.todo`) ni affaibli ; aucune assertion modifiée.
- Le `vi.mock('../src/services/creditsReseauService.js', …)` de `tests/setup.js` reste inconditionnel : le `.env` du dossier principal vise la production.
- Aucune dépendance nouvelle ; `package.json` (scripts compris) inchangé.
- Les configs à émulateurs (`vitest.firestore.config.js`, `vitest.functions.config.js`, `vitest.functions-e2e.config.js`, `vitest.integration.config.js`) ne bougent pas.
- Référence : `tests/unit` 182 fichiers / 3 788 tests en 408 s ; `tests/components` 103 / 1 225 en 266 s (mesures du 2026-12-17, 994e9ef).
- Ne jamais lancer deux suites complètes en même temps ; sous charge, `--maxWorkers=2` et rejouer les fichiers qui n'ont pas démarré (0xC000026B).

## Review Focus

1. Un nouveau test `.js` de `tests/unit` qui a besoin du navigateur doit échouer bruyamment (« document/window is not defined »), jamais passer à vide — vérifié en Tâche 1, étape 7.
2. Le verrou anti-production actif dans les deux environnements — tc-500 (Tâche 1).
3. `npm run test:commands` (un seul fichier passé en argument) et `vitest run … tests/unit` (filtre par dossier) retrouvent bien les fichiers des deux projets — comptes vérifiés en Tâche 1.
4. `npx vitest related <fichier> --run` fonctionne avec les projets — vérifié en Tâche 3.
5. Les matchers jest-dom (`toBeInTheDocument`) toujours disponibles côté écrans après le chargement conditionnel — tc-500 navigateur (Tâche 1).

---

### Task 1 : deux projets, setup conditionnel, garde-fou

**Files :**
- Modify : `vitest.config.js`, `tests/setup.js`
- Modify (ligne `// @vitest-environment jsdom` en tête, rien d'autre) : `tests/unit/dashboardData.test.js`, `tc-021-auth-lastlogin`, `tc-025-auth-multi-role`, `tc-065-clients-filter`, `tc-313-ia-conversations-et-texte`, `tc-323-ia-memoire-rangee`, `tc-366-boutiques-actives`, `tc-496-credits-reseau-pur`, `useTodayTransactions` (tous en `.test.js`)
- Create : `tests/unit/tc-500-verrou-production.test.js`, `tests/unit/tc-500-verrou-production-navigateur.test.jsx`

**Interfaces :**
- Produces : projets nommés `calcul` et `ecrans` (Tâche 2 modifie `ecrans`).

- [ ] **Étape 1 : écrire tc-500**

`tc-500-verrou-production.test.js` :
- `VP-01` : `expect(typeof document).toBe('undefined')` (ce fichier tourne dans le groupe rapide).
- `VP-02` : `import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'` → `expect(vi.isMockFunction(chargerCreditsReseau)).toBe(true)` et `await chargerCreditsReseau('x')` rend `{ credits: [], total: 0 }`.

`tc-500-verrou-production-navigateur.test.jsx` :
- `VP-03` : `typeof document` vaut `'object'` et `vi.isMockFunction(chargerCreditsReseau)` vaut `true`.
- `VP-04` : `document.body` → `toBeInTheDocument()` (jest-dom chargé).

- [ ] **Étape 2 : les lancer — RED attendu**

Run : `npx vitest run --config vitest.config.js tests/unit/tc-500-verrou-production.test.js tests/unit/tc-500-verrou-production-navigateur.test.jsx`
Expected : VP-01 FAIL (`expected 'object' to be 'undefined'`) ; VP-02, VP-03, VP-04 PASS (caractérisation de l'existant).

- [ ] **Étape 3 : `vitest.config.js`**

Garder `plugins: [react()]`, `setupFiles`, `globals: false` au niveau racine ; retirer `environment` et `include` de la racine ; `test.projects` = deux entrées `extends: true` :
- `name: 'calcul'`, `environment: 'node'`, `include: ['tests/unit/**/*.test.js']` ;
- `name: 'ecrans'`, `environment: 'jsdom'`, `include: ['tests/unit/**/*.test.jsx', 'tests/components/**/*.test.{js,jsx}', 'tests/integration/**/*.test.{js,jsx}']`.
Un commentaire court en tête dit la règle : `.js` de `tests/unit` sans navigateur, sauf `// @vitest-environment jsdom`.

- [ ] **Étape 4 : `tests/setup.js`**

Le `vi.mock` reste en tête, inconditionnel. `jest-dom/vitest` et `cleanup` passent dans un `if (typeof document !== 'undefined')` avec `await import(…)` ; `afterEach(cleanup)` enregistré dans ce bloc. Commentaire : pourquoi (le groupe calcul n'a pas de `document`, et charger Testing Library y coûte ~14 % du temps).

- [ ] **Étape 5 : annoter les 9 fichiers**

Première ligne `// @vitest-environment jsdom` dans chacun des 9 fichiers listés. Aucune autre modification.

- [ ] **Étape 6 : GREEN**

Run : la commande de l'étape 2. Expected : 4/4 PASS.

- [ ] **Étape 7 : un test qui a besoin du navigateur échoue bruyamment**

Retirer temporairement la ligne de `tc-366-boutiques-actives.test.js`, lancer ce fichier : Expected FAIL avec `The property "onLine" is not defined`. Remettre la ligne, relancer : PASS.

- [ ] **Étape 8 : suites complètes et mesures**

Run : `npm run test:unit` puis `npm run test:components` puis `npm run test:commands`, chacun seul, sortie dans un fichier.
Expected : unit 184 fichiers / 3 792 tests verts ; components 103 / 1 225 verts ; commands vert. Noter les durées.

- [ ] **Étape 9 : commit**

```bash
git add vitest.config.js tests/setup.js tests/unit
git commit -m "test: les tests de calcul sans navigateur — deux projets Vitest, verrou anti-production gardé"
```

### Task 2 : essai borné de `vmThreads` pour les écrans

**Files :**
- Modify : `vitest.config.js` (projet `ecrans` seulement) ; `docs/superpowers/specs/2026-12-17-tests-rapides-design.md` (résultat de l'essai)

**Interfaces :**
- Consumes : le projet `ecrans` de la Tâche 1.

- [ ] **Étape 1 : `pool: 'vmThreads'` sur le projet `ecrans`**, puis `npm run test:components`.
Expected aujourd'hui : 30 fichiers plantent au chargement de `react-router-dom` (`Cannot use import statement outside a module`, `dom-export.mjs`).

- [ ] **Étape 2 : au plus trois réglages de configuration**, chacun suivi de `npm run test:components` :
`test.deps.optimizer.client` (ou `web`) avec `include: ['react-router', 'react-router-dom']` ; conditions de résolution `module-sync`/`import` pour ces paquets ; `test.server.deps.inline` combiné à l'un des deux. Déjà essayés sans succès : `server.deps.inline` seul (noms et regex), alias vers `dist/index.mjs`.

- [ ] **Étape 3 : décision**

Retenu seulement si `tests/components` (103) **et** les `.jsx` de `tests/unit` (25) passent tous, sans toucher à un test. Sinon : retirer `pool` et tout réglage ajouté. Dans les deux cas, écrire le résultat et les durées dans la section « Mesures » de la spec.

- [ ] **Étape 4 : commit**

```bash
git add vitest.config.js docs/superpowers/specs/2026-12-17-tests-rapides-design.md
git commit -m "test(ecrans): essai vmThreads — <retenu | abandonné, raison>"
```

### Task 3 : la règle commune dans `AGENTS.md`

**Files :**
- Modify : `AGENTS.md` (bloc « Le projet », ligne `TESTER`)

- [ ] **Étape 1 : vérifier `vitest related`**

Run : `npx vitest related src/utils/journeeBoutique.js --run`
Expected : seuls les tests qui importent ce fichier tournent, tous verts, dans leur projet.

- [ ] **Étape 2 : ajouter sous `TESTER`** deux lignes : pendant le travail, `npx vitest related <fichiers modifiés> --run` ; jamais deux suites complètes en même temps sur le PC (workers qui ne démarrent pas, 0xC000026B).

- [ ] **Étape 3 : `npm run lint`** — Expected : 0.

- [ ] **Étape 4 : commit**

```bash
git add AGENTS.md
git commit -m "docs(agents): pendant le travail, vitest related ; une seule suite complète à la fois"
```

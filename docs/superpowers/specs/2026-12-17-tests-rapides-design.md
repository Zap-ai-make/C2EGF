# Accélérer la suite de tests — conception courte

Validée par l'utilisateur le 2026-12-17 (« vas y »). Branche `feat/tests-rapides`.

## Intention

La suite complète prend 20 à 30 minutes sur le PC de l'utilisateur, davantage quand
plusieurs fenêtres la lancent en même temps (démarrages de workers qui plantent sous
Windows, code 0xC000026B). Le but : la rendre nettement plus rapide **sans retirer ni
affaiblir un seul test**.

## Mesures du 2026-12-17 (8 cœurs, 994e9ef)

| Suite | Fichiers | Tests | Aujourd'hui | Essai |
|---|---|---|---|---|
| `tests/unit` | 182 | 3 788 | 408 s (environnement 75 %, setup 14 %, tests 5 %) | sans navigateur (`--environment node`) : 125 s, 148 fichiers verts tels quels |
| `tests/components` | 103 | 1 225 | 266 s (environnement 60 %, tests 17 %) | `--pool=vmThreads` : 60 s, mais 30 fichiers plantent au chargement de `react-router` (4 contournements essayés, dont celui que propose Vitest) |

Les 34 fichiers de `tests/unit` qui ont besoin du navigateur : les 25 `.jsx`, et 9 `.js` —
`dashboardData`, `tc-021`, `tc-025`, `tc-065`, `tc-313`, `tc-323`, `tc-366`
(`navigator.onLine`), `tc-496`, `useTodayTransactions` (Testing Library, `renderHook`,
`localStorage`).

## Objectifs, non-objectifs, anti-objectifs

- **Objectif** : les tests de calcul tournent sans navigateur ; essai borné de `vmThreads`
  pour les écrans ; une règle de travail commune à toutes les fenêtres.
- **Non-objectifs** : CI GitHub (option B, écartée par l'utilisateur pour l'instant) ;
  les suites à émulateurs (`vitest.firestore`, `.functions`, `.functions-e2e`,
  `.integration`) ; trier ou supprimer des tests.
- **Anti-objectifs** — un échec même si « ça va plus vite » :
  - un test supprimé, sauté ou affaibli : les 3 788 + 1 225 tests tournent et passent ;
  - un test qui pourrait appeler un vrai callable : `tests/setup.js` simule
    `creditsReseauService` parce que le `.env` du dossier principal vise la **production** ;
    ce verrou doit valoir dans **les deux** environnements ;
  - une dépendance nouvelle.

## Approches

1. **Le type de fichier décide (retenue).** `.jsx` → jsdom ; `.js` de `tests/unit` → node ;
   les `.js` qui ont besoin du navigateur portent `// @vitest-environment jsdom` en tête.
   Un nouveau test de calcul est rapide d'office ; un nouveau test qui a besoin du
   navigateur échoue bruyamment (« document is not defined ») et reçoit la ligne.
2. Une liste de fichiers dans la configuration. Écartée : elle se périme à chaque test.
3. Annoter `@vitest-environment node` les 148 fichiers de calcul. Écartée : 148
   modifications pour le même résultat, et un nouveau test reste lent par défaut.

## Ce qui est décidé

1. `vitest.config.js` : deux projets Vitest, « calcul » (`tests/unit/**/*.test.js`,
   environnement `node`) et « écrans » (`tests/unit/**/*.test.jsx`, `tests/components/**`,
   `tests/integration/**`, environnement `jsdom`). Plugin React et `setupFiles` communs.
   Les commandes `npm run test:unit`, `test:components`, `test:commands`,
   `quality:check` ne changent pas.
2. `tests/setup.js` : le `vi.mock` de `creditsReseauService` reste inconditionnel ;
   `@testing-library/jest-dom/vitest` et le `cleanup` de Testing Library ne se chargent que
   si un `document` existe.
3. Un test garde-fou : dans un fichier node **et** dans un fichier jsdom,
   `chargerCreditsReseau` est une fonction simulée.
4. Les 9 fichiers `.js` listés ci-dessus reçoivent `// @vitest-environment jsdom`.
5. Essai `vmThreads` pour le projet « écrans », borné : retenu seulement si les 103 + 25
   fichiers passent sans toucher à une assertion ; sinon abandonné, la raison notée ici.
6. `AGENTS.md` (accord explicite de l'utilisateur) : pendant le travail,
   `npx vitest related <fichiers modifiés> --run` ; jamais deux suites complètes en même
   temps sur le PC.

## Laissé au constructeur

- La forme exacte des projets Vitest 5 (`test.projects`, `extends: true`).
- La façon de charger conditionnellement la partie écran du setup (import dynamique).
- Le nom et le numéro du test garde-fou (prochain TC libre).

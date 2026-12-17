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
   `tests/integration/**`, environnement `jsdom`). Plugin React commun ; chaque projet a
   sa liste de fichiers de préparation (point 2).
   ⚠ Un module qui teste `typeof window` ou `typeof document` (`src/lib/ia/conversations.js`,
   `src/config/appCheck.js`, `src/utils/cacheManager.js`) prend en node sa branche « hors
   navigateur » SANS erreur : son test porte `// @vitest-environment jsdom`, même s'il
   passe sans (relecture finale, I-2).
   Les commandes `npm run test:unit`, `test:components`, `test:commands`,
   `quality:check` ne changent pas.
2. La préparation des tests, en trois fichiers (changé à la construction, voir
   « Résultats ») : `tests/setup.js` ne garde que le `vi.mock` de
   `creditsReseauService`, chargé par les deux groupes ; `tests/setup-ecrans.js` reprend
   telles quelles les anciennes lignes (jest-dom et le `cleanup` de Testing Library,
   chargés d'emblée) pour le groupe écrans ; `tests/setup-calcul.js` ne les charge, pour
   le groupe calcul, que si un `document` existe.
3. Un test garde-fou : dans un fichier node **et** dans un fichier jsdom,
   `chargerCreditsReseau` est une fonction simulée.
4. Les 9 fichiers `.js` listés ci-dessus reçoivent `// @vitest-environment jsdom`.
5. Essai `vmThreads` pour le projet « écrans », borné : retenu seulement si les 103 + 25
   fichiers passent sans toucher à une assertion ; sinon abandonné, la raison notée ici.
6. `AGENTS.md` (accord explicite de l'utilisateur) : pendant le travail,
   `npx vitest related <fichiers modifiés> --run` ; jamais deux suites complètes en même
   temps sur le PC.

## Résultats de la construction (2026-12-17)

- **Groupe calcul** : `tests/unit` en 164 à 186 s au lieu de 408 s, 184 fichiers et
  3 792 tests verts (TC-502 compris).
- **Préparation** : un seul `setup.js` qui chargeait jest-dom et Testing Library en
  différé faisait échouer TC-456-28 dans la suite d'écran complète (2 fois sur 2 ;
  103/103 avec l'ancien setup). Le test déclenche le point du téléphone juste après
  l'apparition du QR code, alors que l'écoute s'abonne dans un `useEffect` : il est
  sensible au moindre décalage. D'où les trois fichiers du point 2 ; avec eux, la suite
  d'écran est verte deux fois de suite (1 225 tests).
- **`vmThreads` : abandonné.** Sans réglage, 30 fichiers sur 103 plantent au
  chargement de `react-router-dom` (paquet CommonJS qui charge un module ESM). Les trois
  réglages essayés :
  1. pré-assemblage de `react-router` et `react-router-dom` par l'optimiseur de Vitest :
     28 fichiers sur 30, mais les simulations de `react-router-dom` faites avec
     `vi.importActual` ou sans module réel (TC-223, TC-267) cassent ;
  2. le même avec `deps.interopDefault: false` : 7 fichiers en échec, dont des
     navigations simulées (`useNavigate`) qui ne sont plus prises en compte — des tests
     qui ne testeraient plus ce qu'ils croient ;
  3. la condition `module-sync` pour les dépendances externes : sans effet (39 sur 40
     en échec).
  Le groupe écrans garde donc le fonctionnement d'avant (~270 à 330 s selon la charge
  du PC).

## Laissé au constructeur

- La forme exacte des projets Vitest 5 (`test.projects`, `extends: true`).
- La façon de charger conditionnellement la partie écran du setup (import dynamique).
- Le nom et le numéro du test garde-fou (prochain TC libre).

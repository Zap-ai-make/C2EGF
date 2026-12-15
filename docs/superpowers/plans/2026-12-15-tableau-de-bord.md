# Tableau de bord, étape 1 « Aujourd'hui » — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** remplacer le tableau de bord obsolète de la boutique par la journée de la caissière (chiffre d'affaires, dépôts, retraits, agents servis, plus grosse opération, activité heure par heure, quatre classements), et donner au gérant un troisième onglet avec les totaux du réseau et chaque boutique ouverte.

**Architecture :** une fonction pure calcule la journée à partir de lignes (non terminées + validées). La caissière l'alimente avec ce que `useTransactions()` a déjà en mémoire (0 lecture). Le gérant l'alimente avec une lecture unique de la journée d'une boutique, et lit les totaux du réseau par agrégations Firestore sur `history` et `drafts`. Les mêmes composants d'affichage servent aux deux espaces.

**Tech Stack :** React 19, Vite, Tailwind v4 (jetons de `src/index.css`), Firebase JS SDK (`getAggregateFromServer`, `count`, `sum`), Vitest + Testing Library, émulateur Firestore pour `tests/functions`.

**Spec :** `docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md`

## Global Constraints

- Travailler dans le worktree `C:\Users\X1 Carbon\Desktop\c2egf-tableau-de-bord`, branche `feat/tableau-de-bord`. Ne jamais toucher le dossier `c2egf.log` : une autre session y travaille.
- Lancer les tests avec l'environnement du worktree (`.env.test.local` existe) : `npm run test:unit`, `npm run test:components` ; émulateur : `npm run test:functions`.
- Aucune dépendance nouvelle. Icônes : `lucide-react`. Graphique en HTML/CSS (pas de Recharts).
- Aucun déploiement, aucun `git push`. Les index et le front sont déployés par l'utilisateur.
- Numéros de tests : **TC-481 à TC-487** (l'autre session va jusqu'à TC-467).
- Tests d'abord, à chaque tâche. Un commit par tâche, message en français, terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Calcul (spec §6.1) : comptent `history` + `drafts`, `statut` ni `Annulée` ni `Supprimée`, jour = journée d'exploitation de création ; montant = champ `montant` (jamais `paidAmount`, `settlementAmount`, `remainingAmount`, ni une tranche) ; chiffre d'affaires = tout sauf `TYPES_HORS_CA` (`Ravitaillement`, `Retour`, `Clôture`, `Remb. siège`, `Transfert argent`).
- Montants affichés : chiffres groupés à la française puis « F » (`3 870 000 F`). Heures : `10 h 12`. Chiffres tabulaires (`tabular-nums`).
- Couleurs : `inflow` (`#0f7a52`) pour les dépôts, `outflow` (`#8a3324`) pour les retraits, jamais pour du texte ; textes en `ink` / `ink-muted`. Panneaux `bg-surface border border-line rounded-xl`, sans ombre, sans dégradé, sans étiquette en majuscules espacées.
- Textes fixés par la spec, à reprendre tels quels : « Tableau de bord », « Chiffre d'affaires », « Dépôts », « Retraits », « Agents servis », « Plus grosse opération », « Activité heure par heure », « Dépôts, au-dessus », « Retraits, en dessous », « Les plus gros montants », « Le plus d'opérations », « Aucune opération aujourd'hui pour l'instant. », « Personne pour l'instant », « Aujourd'hui », « Semaine », « 15 jours », « Mois », « Choisir un mois », « Chiffre d'affaires du réseau », « Lecture en cours… », « Chiffre indisponible », « Total incomplet », « Hors connexion : les totaux reviendront avec le réseau. », « Chercher une boutique », « Toutes les boutiques », « Réessayer ».

## Review Focus

1. **Validation en vol** : pendant l'instant où le téléphone voit encore la non terminée (id A) et déjà la ligne validée (id B), le total ne doit pas doubler. Même `createdAt` à la milliseconde + même `clientId` + même `type` + même `montant` = même opération (la validation recopie `...draft`, `storeTransactionCommand.js:430`) ; testé en tâche 1.
2. **Ligne abîmée** : sans `date` ni `createdAt`, ou `montant` absent ou non numérique. Pas de plantage ; une ligne sans jour est ignorée ; un montant illisible vaut 0 mais l'opération compte en nombre. Testé en tâche 1.
3. **Homonymes** : deux agents « ZONGO Salam » de `clientId` différents restent deux lignes de classement ; un même agent saisi sous deux orthographes reste un seul agent (clé = `clientId`). Testé en tâche 1.
4. **Minuit** : l'écran resté ouvert repart à zéro au changement de journée d'exploitation, sans rechargement. Testé en tâche 3.
5. **Boutique vide ou disparue côté gérant** : zéro opération → état vide ; boutique absente de la liste des actives → « Boutique introuvable » + lien retour. Testé en tâche 5.

---

### Task 1 : la fonction de calcul de la journée

**Files :**
- Create : `src/constants/chiffreAffaires.js`
- Modify : `src/services/chiffreAffairesService.js` (importer les constantes au lieu de les définir, comportement inchangé)
- Modify : `src/utils/businessDate.js` (nouvel export)
- Create : `src/utils/journeeBoutique.js`
- Test : `tests/unit/tc-481-journee-boutique.test.js`

**Interfaces :**
- Produces :
  - `src/constants/chiffreAffaires.js` : `TYPES_DEALER`, `TYPES_HORS_CA`, `STATUTS_DEFAITS` (mêmes valeurs qu'aujourd'hui dans le service).
  - `businessTimeParts(value, timeZone = BUSINESS_TIME_ZONE) -> { hour: number, minute: number }` (via `zonedParts`).
  - `calculerJournee({ nonTerminees: Ligne[], historique: Ligne[], jour: 'YYYY-MM-DD' }) -> Journee` où :
    ```
    Journee = {
      ca: number,
      depots:   { nombre: number, montant: number },
      retraits: { nombre: number, montant: number },
      autres:   { nombre: number, montant: number },   // types non exclus autres que Dépôt/Retrait
      agentsServis: number,                              // clientId distincts des opérations comptées
      plusGrosse: null | { type: string, montant: number, nom: string, heure: number, minute: number },
      parHeure: Array<{ heure: 0..23, depots: number, retraits: number, montantDepots: number, montantRetraits: number }>, // 24 entrées
      classements: {
        depotsMontant: Rang[], depotsNombre: Rang[], retraitsMontant: Rang[], retraitsNombre: Rang[],  // 5 au plus
      },
    }
    Rang = { clientId: string, nom: string, montant: number, nombre: number }
    ```
  - Jour d'une ligne : `storedBusinessDateKey(ligne.date ?? ligne.createdAt)` (même règle que `useTodayTransactions`) ; `createdAt` Firestore (`toMillis`), `Date` ou nombre acceptés. Heure : les `HH:mm` de `date` s'ils y sont, sinon `businessTimeParts(createdAt)`.
  - Nom affiché : `nomDeLigne(ligne)` (`src/utils/helpers.js`).

- [ ] **Step 1 : déplacer les constantes**

Créer `src/constants/chiffreAffaires.js` avec `TYPES_DEALER`, `TYPES_HORS_CA`, `STATUTS_DEFAITS` (et leurs commentaires), les importer dans `chiffreAffairesService.js`. Lancer `npx vitest run --config vitest.config.js tests/unit/tc-272-chiffre-affaires.test.js` : PASS inchangé. Commit `refactor(ca): constantes du chiffre d'affaires dans un module pur`.

- [ ] **Step 2 : écrire les tests TC-481**

Jeu de base : `jour = '2026-12-15'`, lignes au format réel (`{ id, type, montant, statut, clientId, client: { prenom, nom }, date: '15/12/2026 10:12', createdAt }`). Cas, un `it` chacun, avec les valeurs attendues écrites :
- `[JR-01]` 2 dépôts validés (100 000, 250 000) + 1 retrait non terminé (80 000) → `depots = { nombre: 2, montant: 350000 }`, `retraits = { nombre: 1, montant: 80000 }`, `ca = 430000`.
- `[JR-02]` validation, état avant/après : la même opération en non terminée (id `d1`) puis en validée (id `h9`, même `createdAt`, `montant`, `clientId`, `type`) → mêmes totaux.
- `[JR-03]` validation en vol : `d1` dans `nonTerminees` **et** `h9` dans `historique` en même temps → comptée une fois.
- `[JR-04]` même identifiant dans les deux listes → comptée une fois.
- `[JR-05]` ligne réglée en plusieurs tranches : `montant: 300000`, `paidAmount: 120000`, `settlementAmount: 120000`, `remainingAmount: 180000` → compte 300 000.
- `[JR-06]` `statut: 'Annulée'` et `statut: 'Supprimée'` → exclues partout.
- `[JR-07]` `Ravitaillement`, `Retour`, `Clôture`, `Remb. siège`, `Transfert argent` → hors `ca`, hors dépôts/retraits, hors classements, hors `agentsServis`.
- `[JR-08]` non terminée datée de la veille (`date: '14/12/2026 18:00'`) → exclue.
- `[JR-09]` ligne de la file d'envoi (pas de `createdAt`, `date` du jour) → comptée.
- `[JR-10]` type inattendu `'Crédit'` non exclu → `autres = { nombre: 1, montant }`, inclus dans `ca`.
- `[JR-11]` `agentsServis` : 3 opérations de 2 `clientId` → 2.
- `[JR-12]` `plusGrosse` : `{ type: 'Dépôt', montant: 250000, nom: 'Assiata SOUDRE', heure: 10, minute: 12 }` ; égalité de montant → la plus ancienne.
- `[JR-13]` `parHeure[10]` = `{ depots: 2, retraits: 1, montantDepots, montantRetraits }` ; heure prise dans `date`.
- `[JR-14]` classements : tri décroissant, 5 au plus, égalité → nom croissant (`localeCompare('fr')`) ; `depotsNombre` compte les dépôts seuls.
- `[JR-15]` homonymes : deux `clientId` différents, même nom → deux rangs ; un `clientId` avec deux orthographes → un seul rang.
- `[JR-16]` lignes abîmées : sans `date` ni `createdAt` → ignorée ; `montant: 'abc'` → montant 0, nombre +1 ; `montant: '7000'` → 7 000.
- `[JR-17]` listes vides → zéros partout, `plusGrosse: null`, classements vides.

- [ ] **Step 3 : vérifier l'échec**

Run : `npx vitest run --config vitest.config.js tests/unit/tc-481-journee-boutique.test.js` — Expected : FAIL, `calculerJournee` introuvable.

- [ ] **Step 4 : implémenter `calculerJournee` et `businessTimeParts`**

Dédoublonnage, dans cet ordre : par `id` (la validée l'emporte), puis empreinte `createdAt(ms)|clientId|type|montant` entre une non terminée et une validée (la validée l'emporte ; pas d'empreinte sans `createdAt`).

- [ ] **Step 5 : vérifier le succès**

Run : la commande du Step 3 — Expected : PASS (17 tests). Puis `npm run test:unit` : aucun autre échec.

- [ ] **Step 6 : commit** `feat(tableau-de-bord): calcul de la journée — validées et non terminées, sans doublon`.

---

### Task 2 : les composants d'affichage

**Files :**
- Create : `src/components/tableauDeBord/format.js`
- Create : `src/components/tableauDeBord/BarrePartagee.jsx`
- Create : `src/components/tableauDeBord/Journee.jsx`
- Create : `src/components/tableauDeBord/ActiviteHeures.jsx`
- Create : `src/components/tableauDeBord/Classements.jsx`
- Create : `src/components/tableauDeBord/FiltresPeriode.jsx`
- Create : `src/components/tableauDeBord/TableauJournee.jsx`
- Test : `tests/components/tc-482-tableau-journee.test.jsx`

**Interfaces :**
- Consumes : `Journee` (tâche 1).
- Produces :
  - `formatFrancs(n: number) -> string` (`'3 870 000 F'`, espaces de groupement de `Intl.NumberFormat('fr-FR')`) ; `formatHeure(h, m) -> '10 h 12'`.
  - `<BarrePartagee depots={number} retraits={number} autres={number} />` : segments proportionnels, 2 px d'écart, `role="img"` et nom accessible « Dépôts 60 %, retraits 40 % » (+ « autres N % » si `autres > 0`) ; barre grise si tout vaut 0.
  - `<Journee journee={Journee} />` : panneau §5.2-2 de la spec. Le segment et la ligne « Autres » n'existent que si `autres.montant > 0`.
  - `<ActiviteHeures parHeure={...} maintenant={Date} />` : §5.2-3 ; heures affichées de `min(7, première heure active)` à `max(19, dernière heure active)` ; colonne courante libellée « 14 h, en cours » ; heures futures en pointillés ; heure la plus chargée étiquetée « N opérations » et phrase « Le plus fort de la journée : entre 10 h et 11 h, 9 opérations. » (absente si 0 opération) ; chaque colonne focalisable (`tabIndex=0`) avec `aria-label` « 10 h : 6 dépôts (520 000 F), 3 retraits (240 000 F) » et le même texte en `title`.
  - `<Classements classements={...} />` : deux panneaux « Dépôts » / « Retraits », chacun « Les plus gros montants » et « Le plus d'opérations » ; rang, nom tronqué avec `title` = nom complet, valeur, barre proportionnelle au premier ; liste vide → « Personne pour l'instant ».
  - `<FiltresPeriode />` : contrôle segmenté ; « Aujourd'hui » `aria-pressed="true"` ; les quatre autres `disabled`, `aria-label` « Semaine, bientôt disponible » etc.
  - `<TableauJournee journee={Journee} maintenant={Date} titre={ReactNode} />` : en-tête (titre, date « Mardi 15 décembre, mis à jour à 14 h 20 », filtres) puis les trois blocs ; si `depots.nombre + retraits.nombre + autres.nombre === 0`, phrase « Aucune opération aujourd'hui pour l'instant. » sous l'en-tête, blocs conservés à zéro.

- [ ] **Step 1 : écrire TC-482** — rendu avec la `Journee` de la maquette (CA 3 870 000, 27 dépôts / 2 340 000, 19 retraits / 1 530 000, 31 agents, plus grosse 250 000 SOUDRE 10 h 12, pic 10 h = 9) :
  - `[TJ-01]` les montants, les nombres et « 27 opérations » sont affichés (comparer après `replace(/\s/g, ' ')`).
  - `[TJ-02]` la barre a le nom « Dépôts 60 %, retraits 40 % » ; pas de « Autres » ; avec `autres.montant = 50000` → segment et ligne « Autres » présents.
  - `[TJ-03]` filtres : « Aujourd'hui » pressé ; `getByRole('button', { name: 'Semaine, bientôt disponible' })` désactivé (idem 15 jours, Mois, Choisir un mois).
  - `[TJ-04]` graphique : colonne `aria-label` « 10 h : 6 dépôts (520 000 F), 3 retraits (240 000 F) » ; « 14 h, en cours » avec `maintenant` à 14 h 20 ; phrase du pic présente.
  - `[TJ-05]` classements : les quatre titres ; une liste de 3 rangs rend 3 lignes, sans ligne vide ; « Personne pour l'instant » quand une liste est vide ; nom long tronqué porte `title`.
  - `[TJ-06]` journée vide : « Aucune opération aujourd'hui pour l'instant. » ; pas de phrase de pic ; « 0 F ».
  - `[TJ-07]` aucun texte n'a la classe `text-inflow` ni `text-outflow` (la couleur reste sur les marques).
- [ ] **Step 2 : vérifier l'échec** — `npx vitest run --config vitest.config.js tests/components/tc-482-tableau-journee.test.jsx` : FAIL (modules introuvables).
- [ ] **Step 3 : implémenter les sept fichiers** d'après la maquette validée (`.superpowers/brainstorm/812-1797330135/content/tableau-caissiere-v3.html`) et les jetons de `src/index.css` ; une colonne sur téléphone, deux zones au-dessus de `lg`.
- [ ] **Step 4 : vérifier le succès** — même commande : PASS ; `npm run test:components` sans autre échec.
- [ ] **Step 5 : commit** `feat(tableau-de-bord): composants de la journée — chiffre, heures, classements`.

---

### Task 3 : l'écran de la caissière

**Files :**
- Modify : `src/pages/Dashboard.jsx` (réécrit)
- Create : `src/hooks/useMaintenant.js`
- Modify : `src/lib/ia/destinations.js` (`accueil.quand`)
- Modify : `src/preview.jsx` (le banc montre le nouvel écran)
- Test : `tests/components/tc-483-tableau-caissiere.test.jsx`

**Interfaces :**
- Consumes : `calculerJournee` (tâche 1), `TableauJournee` (tâche 2), `useTransactions()` → `{ pendingTransactions, completedTransactions }` (`src/context/transactions.jsx:883-884`), `businessDateKey`, `millisecondsUntilNextBusinessDay`.
- Produces : `useMaintenant() -> Date`, rafraîchi chaque minute et au changement de journée d'exploitation (+25 ms, comme `useTodayTransactions`).

- [ ] **Step 1 : écrire TC-483** (mock de `useTransactions`, faux minuteurs) :
  - `[TC-01]` une non terminée du jour + une validée du jour → les deux comptent ; une non terminée de la veille → non.
  - `[TC-02]` re-rendu où la non terminée devient validée sous un autre id → mêmes chiffres.
  - `[TC-03]` minuit : `vi.setSystemTime` à 23 h 59, opérations du jour ; avancer de 2 min → « Aucune opération aujourd'hui pour l'instant. ».
  - `[TC-04]` aucune lecture Firestore : `firestoreService` n'est jamais appelé par la page.
  - `[TC-05]` la page affiche le titre « Tableau de bord » en `h1`.
- [ ] **Step 2 : vérifier l'échec** — `npx vitest run --config vitest.config.js tests/components/tc-483-tableau-caissiere.test.jsx` : FAIL.
- [ ] **Step 3 : réécrire `Dashboard.jsx`** : `const { pendingTransactions, completedTransactions } = useTransactions()`, `maintenant = useMaintenant()`, `jour = businessDateKey(maintenant)`, `useMemo` sur `calculerJournee`, rendu `<TableauJournee titre={<PageHeader title="Tableau de bord" />} … />`. Plus aucun import de `components/dashboard/*`. Écrire `useMaintenant`.
- [ ] **Step 4 : assistant** — `accueil.quand` : « la journée de la boutique : chiffre d'affaires, dépôts et retraits, activité heure par heure, meilleurs agents ». Lancer `npx vitest run --config vitest.config.js tests/unit/tc-300-ia-modules-purs.test.js` : PASS.
- [ ] **Step 5 : banc d'essai** — dans `preview.jsx`, l'écran par défaut rend `TableauJournee` sur `calculerJournee` appliqué aux opérations factices existantes (les anciens blocs n'y sont plus montés ; leurs imports restent jusqu'à la tâche 7 si d'autres écrans du banc les utilisent).
- [ ] **Step 6 : vérifier** — commande du Step 2 : PASS ; `npm run test:unit && npm run test:components` : PASS ; capture `node scripts/qa-visuelle.mjs <scratchpad>/caissiere-1440.png 1440` puis `390`, aucune erreur console, rendu conforme à la maquette v3 (regarder les deux images).
- [ ] **Step 7 : commit** `feat(tableau-de-bord): la journée de la caissière, sur ce que le téléphone a déjà`.

---

### Task 4 : les lectures du gérant et leurs index

**Files :**
- Modify : `src/services/chiffreAffairesService.js`
- Create : `src/services/journeeBoutiqueService.js`
- Modify : `firestore.indexes.json`
- Test : `tests/unit/tc-484-totaux-reseau.test.js` (mock de `firebase/firestore`, comme TC-272)
- Test : `tests/functions/tc-485-totaux-reseau-emulateur.test.js` (émulateur, montage de TC-273)

**Interfaces :**
- Consumes : `bornesPeriode({ type, cle })` (existant), constantes de `src/constants/chiffreAffaires.js`.
- Produces :
  - `totauxReseau({ type: 'jour'|'mois', cle: string }) -> Promise<{ ca: number|null, depots: {nombre, montant}|null, retraits: {nombre, montant}|null, incomplet: boolean }>` : `history` **et** `drafts` en collection-group. CA = l'inclusion-exclusion existante appliquée à chaque groupe puis additionnée. Dépôts / retraits = par groupe et par type : `agg(type)` − `agg(type, 'Annulée')` − `agg(type, 'Supprimée')`, chaque agrégat portant `{ n: count(), total: sum('montant') }`. Ordre : tous les agrégats `history` d'abord, puis `drafts` (une validation en course fait au pire manquer une opération, jamais la doubler). Mêmes trois issues que `chiffreAffaires` : un échec → tout à `null`, `incomplet: false` ; une forme inattendue → tout à `null`, `incomplet: true`.
  - `chiffreAffaires` existant inchangé (TC-272, TC-273 restent verts).
  - `lireJourneeBoutique(storeId: string, jour: 'YYYY-MM-DD') -> Promise<{ nonTerminees: Ligne[], historique: Ligne[] }>` : deux `getDocs` sur `clients/${storeId}/drafts` et `clients/${storeId}/history`, `where('createdAt', '>=', start)`, `where('createdAt', '<', end)` (`getBusinessDayBounds(jour)`), lignes `{ id, ...data() }`.
  - Index : `fieldOverrides` `drafts.createdAt` (ASC/DESC en COLLECTION et COLLECTION_GROUP, comme `history.createdAt`) ; composites COLLECTION_GROUP `drafts` : (`type`, `createdAt`), (`statut`, `createdAt`), (`type`, `statut`, `createdAt`).

- [ ] **Step 1 : écrire TC-484** — `[TR-01]` les agrégats interrogent `history` puis `drafts` (ordre des appels `collectionGroup`) ; `[TR-02]` dépôts = total − annulées − supprimées, sur un jeu de réponses simulées ; `[TR-03]` un agrégat qui lève → `{ ca: null, depots: null, retraits: null, incomplet: false }` ; `[TR-04]` un agrégat sans `total` numérique → `incomplet: true` ; `[TR-05]` `lireJourneeBoutique('s1', '2026-12-15')` interroge `clients/s1/drafts` et `clients/s1/history` avec les bornes du jour.
- [ ] **Step 2 : écrire TC-485** (émulateur) — deux boutiques ; jeu : dépôt validé 100 000, dépôt non terminé 50 000, retrait validé 30 000, dépôt annulé 9 000, retrait supprimé 7 000, ravitaillement 2 000 000, remb. siège 40 000, dépôt sans `statut` 1 000, dépôt d'hier 5 000 → `ca = 181000`, `depots = { nombre: 3, montant: 151000 }`, `retraits = { nombre: 1, montant: 30000 }`.
- [ ] **Step 3 : vérifier l'échec** — `npx vitest run --config vitest.config.js tests/unit/tc-484-totaux-reseau.test.js` : FAIL ; `npm run test:functions -- tc-485` (ou la commande `firebase emulators:exec … tests/functions/tc-485…`) : FAIL.
- [ ] **Step 4 : implémenter** `totauxReseau`, `lireJourneeBoutique`, les index.
- [ ] **Step 5 : vérifier le succès** — les deux commandes : PASS ; TC-272 et TC-273 : PASS ; `node -e "JSON.parse(require('fs').readFileSync('firestore.indexes.json','utf8'))"` sans erreur.
- [ ] **Step 6 : commit** `feat(gerant): totaux du réseau avec les non terminées, journée d'une boutique, index`.

---

### Task 5 : le troisième onglet du gérant

**Files :**
- Modify : `src/constants/navigation.js` (`ADMIN_NAV_ITEMS`)
- Modify : `src/layouts/AdminLayout.jsx` (`ICONES` : `LayoutDashboard`)
- Modify : `src/App.jsx` (deux routes)
- Create : `src/utils/derniersMois.js` (déplacé depuis `PatronBoutiques.jsx`, qui l'importe)
- Create : `src/components/patron/TotauxReseau.jsx`
- Create : `src/pages/admin/PatronTableauDeBord.jsx`
- Create : `src/pages/admin/PatronJourneeBoutique.jsx`
- Test : `tests/components/tc-486-tableau-gerant.test.jsx`
- Modify : `tests/components/tc-266-shell-patron.test.jsx`, `tests/unit/tc-028-app-integration.test.jsx`

**Interfaces :**
- Consumes : `totauxReseau`, `lireJourneeBoutique` (tâche 4), `lireBoutiquesActives()` → `Promise<Array<{ id, data() }>>` (`src/services/boutiquesActives.js:114`), `calculerJournee` (tâche 1), `TableauJournee`, `BarrePartagee`, `formatFrancs` (tâche 2), `derniersMois(aujourdhui?) -> Array<{ cle, label }>`.
- Produces : routes `/admin/tableau-de-bord` → `PatronTableauDeBord`, `/admin/tableau-de-bord/:storeId` → `PatronJourneeBoutique` ; `ADMIN_NAV_ITEMS` = Clients, Boutiques, Tableau de bord (dans cet ordre) ; l'arrivée du gérant reste `/admin`.

- [ ] **Step 1 : écrire TC-486** (mocks des trois services) :
  - `[TG-01]` l'onglet liste « Chiffre d'affaires du réseau », le montant, dépôts et retraits (montant et nombre), et « Aujourd'hui » / « Choisir un mois… ».
  - `[TG-02]` choisir un mois rappelle `totauxReseau({ type: 'mois', cle })`.
  - `[TG-03]` totaux en vol → « Lecture en cours… » ; échec → « Chiffre indisponible » + bouton « Réessayer » qui relance ; `incomplet` → « Total incomplet » ; jamais « 0 F » dans ces trois états.
  - `[TG-04]` hors connexion (`navigator.onLine = false`) → « Hors connexion : les totaux reviendront avec le réseau. ».
  - `[TG-05]` « Chercher une boutique » filtre la liste par nom ; une ligne mène à `/admin/tableau-de-bord/<id>`.
  - `[TG-06]` boutique ouverte : lien « Toutes les boutiques », nom de la boutique, journée calculée depuis `lireJourneeBoutique` ; zéro opération → « Aucune opération aujourd'hui pour l'instant. ».
  - `[TG-07]` `:storeId` absent des boutiques actives → « Boutique introuvable » + lien retour ; `lireJourneeBoutique` non appelé.
  - `[TG-08]` échec de lecture d'une boutique → « Chiffre indisponible » + « Réessayer ».
- [ ] **Step 2 : vérifier l'échec** — `npx vitest run --config vitest.config.js tests/components/tc-486-tableau-gerant.test.jsx` : FAIL.
- [ ] **Step 3 : implémenter** onglet, routes, icône, `derniersMois`, `TotauxReseau` (dessin du panneau « La journée » : chiffre + `BarrePartagee` + dépôts/retraits), les deux pages ; chaque page porte son propre conteneur défilant (`min-h-0 flex-1 overflow-auto`, contrat de `AdminLayout.jsx`).
- [ ] **Step 4 : ajuster TC-266 et TC-028** au troisième onglet et aux deux routes.
- [ ] **Step 5 : vérifier** — commande du Step 2 : PASS ; `npm run test:unit && npm run test:components` : PASS.
- [ ] **Step 6 : commit** `feat(gerant): onglet Tableau de bord — totaux du réseau et journée de chaque boutique`.

---

### Task 6 : la carte quitte l'onglet Boutiques

**Files :**
- Modify : `src/pages/admin/PatronBoutiques.jsx` (retirer la carte `ca-reseau`, son état de période, son effet, l'import de `chiffreAffaires`)
- Modify : `tests/components/tc-271-boutiques-patron.test.jsx`

- [ ] **Step 1 : ajuster TC-271** : les tests de la carte `ca-reseau` deviennent `[TC-271-CA]` « l'onglet Boutiques n'affiche plus de chiffre d'affaires » (`queryByTestId('ca-reseau')` null) ; les autres restent.
- [ ] **Step 2 : vérifier l'échec** — `npx vitest run --config vitest.config.js tests/components/tc-271-boutiques-patron.test.jsx` : FAIL.
- [ ] **Step 3 : retirer la carte**.
- [ ] **Step 4 : vérifier** — même commande : PASS ; `npm run test:components` : PASS.
- [ ] **Step 5 : commit** `refactor(gerant): le chiffre d'affaires du réseau déménage dans l'onglet Tableau de bord`.

---

### Task 7 : nettoyage des orphelins (lot séparé, sans changement de comportement)

**Files (candidats, à confirmer un par un) :** `src/components/dashboard/{Balance,ReseauCards,FluxChart,Commerciaux,LastClientsTable}.jsx`, `src/hooks/useReseauStats.js`, `src/hooks/useDashboardData.js`, `src/utils/reseauStats.js`, `src/constants/dashboardTheme.js`, leurs tests (`tests/components/tc-106-tableau-de-bord.test.jsx`, `tests/unit/dashboardData.test.js`, `tests/unit/tc-105-reseau-stats.test.js`, fixture `tests/fixtures/dashboard.js`), leurs imports dans `src/preview.jsx`.

- [ ] **Step 1 : preuve d'orphelinat, fichier par fichier** (procédure `AGENTS.md`) : `rg` des imports statiques et dynamiques (`import(`), des scripts (`scripts/`, `package.json`), de `preview.jsx`, de l'usage métier (`src/lib/ia`). Noter le résultat dans le message de commit. Un fichier encore importé ailleurs reste.
- [ ] **Step 2 : avant** — `npm run test:unit && npm run test:components && npm run build` : PASS.
- [ ] **Step 3 : supprimer** les fichiers prouvés orphelins et leurs tests dédiés.
- [ ] **Step 4 : après** — mêmes commandes : PASS ; `npm run lint` : PASS.
- [ ] **Step 5 : commit** `chore(tableau-de-bord): retirer les blocs de l'ancien tableau de bord, devenus orphelins` (restaurable par `git revert`).

---

### Task 8 : vérification de bout en bout et consigne de déploiement

**Files :**
- Modify : `docs/deployer-les-functions.md` (nouvelle section « Tableau de bord, étape 1 : index puis front », numérotée à la fusion)

- [ ] **Step 1 : qualité** — `npm run quality:check` : PASS (générés, secrets, audit, lint, unit, components, build). `npm run test:functions` : PASS.
- [ ] **Step 2 : rendu** — captures du banc à 1440 et 390 ; les regarder ; comparer à la maquette v3.
- [ ] **Step 3 : consigne** — la section dit : 1) `firebase deploy --only firestore:indexes --project production`, attendre que les index soient « Activés » dans la console ; 2) push de `feat/tableau-de-bord` puis Preview, puis Production ; 3) contrôle : un compte boutique arrive sur Transactions et voit « Tableau de bord » ; le gérant voit trois onglets.
- [ ] **Step 4 : commit** `docs(deploiement): tableau de bord étape 1 — index puis front`.

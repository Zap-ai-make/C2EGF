# Crédit dans le réseau — plan d'exécution

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quand la caissière désigne un client dans le formulaire de transaction, une alerte dit s'il a un dépôt non terminé dans une boutique du réseau, avec le nom de la boutique et le reste dû.

**Architecture:** un mode `credits` dans le callable existant `listClientHistory` fait UNE requête de groupe sur `drafts` (`clientId` de la fiche OU un des codes de ses SIM) et rend les restes dus regroupés par boutique. L'écran construit la demande depuis la liste déjà sur l'appareil, l'envoie en fond, garde la réponse une minute et affiche l'alerte sous la fiche.

**Tech Stack:** React 19, Firebase Functions v2 (`onCall`), Firestore Admin (`Filter.or`), Vitest (jsdom + émulateur Firestore).

**Spec:** `docs/superpowers/specs/2026-12-15-credits-reseau-design.md`

## Global Constraints

- Aucune function nouvelle : le mode vit dans `listClientHistory` (`functions/src/clients/listClientHistory.js`).
- Aucune lecture de `stores` dans le mode `credits` : le nom vient du champ `storeName` de la non terminée, à défaut l'identifiant.
- Une seule requête Firestore par appel, en plus des deux lectures de contrôle existantes (profil, boutique active).
- Rien n'est bloqué, rien n'attend : l'alerte est informative, l'appel part en fond.
- Pas d'appel pendant une MODIFICATION de transaction, ni pour un nom tapé, ni pour chaque ligne de la liste.
- `codes` : au plus 29 (une disjonction de plus pour `clientId`, plafond Firestore 30), chacun `^[0-9 ]{1,20}$` une fois rogné.
- Textes : titre « Crédit en cours dans le réseau » ; ligne « {boutique} (ici) » pour la boutique de l'appelant ; « · {n} dépôts » si n > 1 ; « Total » si plusieurs boutiques ; hors ligne « Crédits du réseau non vérifiés : pas de connexion. » ; échec « Crédits du réseau non vérifiés. »
- Aucun test ne doit appeler un vrai callable : le service est simulé pour toute la suite dans `tests/setup.js` (le `.env` du dossier principal vise la production).
- Numéros de test : TC-495 (functions), TC-257 (index, existant), TC-496 (pur), TC-497 (écran).

## Review Focus

- Un crédit partiellement payé : l'alerte montre le RESTE (`remainingAmount`), pas le montant d'origine. → TC-495-07.
- Un dépôt pris « sans client enregistré » avec un code d'une SIM de la fiche : il doit remonter sur la fiche. → TC-495-05, TC-496-02.
- Un poste resté sur l'ancienne `listClientHistory` (mode inconnu → refus) : l'écran dit « non vérifiés », jamais d'erreur ni de blocage. → TC-497-04.
- La caissière désigne vite deux clients d'affilée : seule l'alerte du client affiché reste à l'écran. → TC-497-07.
- Le même client redésigné dans la minute ne refait pas d'appel. → TC-497-05.

---

### Task 1: Le mode `credits` côté serveur, et son index

**Files:**
- Create: `functions/src/clients/creditsReseau.js`
- Modify: `functions/src/clients/listClientHistory.js:197-205` (validation selon le mode, branche `credits` après les contrôles)
- Modify: `firestore.indexes.json` (`fieldOverrides`, à côté de `drafts.clientId`)
- Test: `tests/functions/tc-495-credits-reseau.test.js` (créé)
- Test: `tests/unit/tc-257-index-historique-client.test.js` (ajout)

**Interfaces:**
- Produces (serveur) :
  - `validerDemandeCredits(data) -> { clientId: string|null, codes: string[] }` — lève `DealerRequestError('INVALID_CREDITS_REQUEST', …)`.
  - `regrouperCredits(lignes, storeIdAppelant) -> { credits: Array<{storeId, storeName, reste, nombre, ici}>, total: number }` — pur ; `lignes` = sorties de `ligneDeDocument`.
  - `listerCreditsReseau(db, { clientId, codes, storeIdAppelant }) -> Promise<{credits, total}>`.
- Produces (contrat du callable) : `listClientHistory({ mode: 'credits', clientId?, codes? })` → `{ success: true, credits, total }`, `credits` trié par `reste` décroissant.

- [ ] **Step 1: Écrire les tests qui échouent** — `tests/functions/tc-495-credits-reseau.test.js`, même amorce que TC-256 (garde `demo-akayis-test`, `viderLaBase`, profils posés en parallèle, hook à 30 s). Appel : `listClientHistoryHandler({ auth: { uid }, data: { mode: 'credits', ...} }, { db })`. Boutiques : `store-a` (appelant, « C2EGF OUAGA ») et `store-b` dont le document `stores` dit « NOUVEAU NOM » mais dont les non terminées portent `storeName: 'C2EGF BOBO'`.
  - `[TC-495-01]` dealer → `HISTORY_ROLE_FORBIDDEN` ; profil inactif → `PROFILE_INACTIVE` ; boutique de l'appelant inactive → `STORE_INACTIVE`.
  - `[TC-495-02]` refusés en `INVALID_CREDITS_REQUEST` : ni `clientId` ni `codes` ; `codes` non tableau ; 30 codes ; un code `'12a4567'` ; `{ mode: 'credits', curseur: … }` (clé hors liste) ; `{ mode: 'autre', clientId: 'c1' }`.
  - `[TC-495-03]` deux dépôts non terminés de `c1` dans `store-b` (40 000 et 10 000) et un de 25 000 dans `store-a` → `credits` = `[{ storeId: 'store-b', storeName: 'C2EGF BOBO', reste: 50000, nombre: 2, ici: false }, { storeId: 'store-a', storeName: 'C2EGF OUAGA', reste: 25000, nombre: 1, ici: true }]`, `total: 75000`. Le nom « C2EGF BOBO » prouve que `stores` n'est pas lu.
  - `[TC-495-04]` écartés : un retrait non terminé, un dépôt de `c2`, un dépôt soldé (`remainingAmount: 0`), un remboursement au siège non terminé de `c1` → `credits: []`, `total: 0`.
  - `[TC-495-05]` un dépôt non terminé SANS `clientId`, `code: '4082311'` → trouvé par `{ mode: 'credits', clientId: 'c1', codes: ['4082311'] }` ET par `{ mode: 'credits', codes: ['4082311'] }`.
  - `[TC-495-06]` un même document qui répond aux deux critères (`clientId: 'c1'`, `code: '4082311'`) n'est compté qu'une fois (`nombre: 1`).
  - `[TC-495-07]` dépôt de 100 000 avec `remainingAmount: 30000` → `reste: 30000`.
  - `[TC-495-08]` le mode historique est inchangé : `{ clientId: 'c1' }` rend encore `enCours`, `lignes`, `totaux`.

- [ ] **Step 2: Lancer, constater l'échec** — `npm run test:functions -- tests/functions/tc-495-credits-reseau.test.js` → FAIL : aujourd'hui `validateInputPayload(['clientId', 'curseur'])` refuse les clés `mode` et `codes`.

- [ ] **Step 3: Écrire `functions/src/clients/creditsReseau.js`** — les trois fonctions de l'interface. `listerCreditsReseau` : `collectionGroup('drafts').where(filtre)` où `filtre` vaut `Filter.or(Filter.where('clientId','==',clientId), Filter.where('code','in',codes))` quand les deux existent, sinon le seul présent ; chaque document passe par `ligneDeDocument({ id, chemin: d.ref.path, donnees, source: 'draft', nomsDeBoutique: new Map() })` ; on garde `typePlie === 'depot' && reste > 0`. Les documents sont distincts par chemin (une requête OR ne rend pas deux fois le même). En-tête de module à la façon du dépôt : pourquoi ce mode existe, pourquoi aucune lecture de `stores`, pourquoi 29 codes.

- [ ] **Step 4: Brancher le mode dans `listClientHistoryHandler`** — si `request.data?.mode !== undefined` : `validateInputPayload(data, ['mode', 'clientId', 'codes'])`, `mode` doit valoir `'credits'`, puis `validerDemandeCredits` ; sinon le chemin actuel, intact. Les contrôles `readValidatedProfile` + `exigerBoutiqueActive` passent AVANT la branche. Retour : `{ success: true, ...(await listerCreditsReseau(db, { clientId, codes, storeIdAppelant: profile.storeId ?? null })) }`.

- [ ] **Step 5: Déclarer l'index** — dans `firestore.indexes.json`, un `fieldOverride` `drafts` / `code` avec les trois index de `drafts.clientId` (COLLECTION asc, COLLECTION desc, COLLECTION_GROUP asc). Ajouter à TC-257 : `[TC-257-xx] le mode crédits : collectionGroup(drafts).where(code in …)` qui vérifie `override('drafts', 'code')` porte la portée COLLECTION_GROUP **et** garde les deux de portée COLLECTION.

- [ ] **Step 6: Lancer, constater le succès** — `npm run test:functions -- tests/functions/tc-495-credits-reseau.test.js tests/functions/tc-256-list-client-history.test.js tests/functions/tc-464-boutique-desactivee-callables.test.js` puis `npm run test:unit -- tests/unit/tc-257-index-historique-client.test.js` → tout passe. `cd functions && npm test` (validate.js) → OK.

- [ ] **Step 7: Commit** — `feat(credits): le serveur rend les crédits d'un client dans tout le réseau`.

### Task 2: La demande, le service et le hook côté écran

**Files:**
- Create: `src/utils/creditsReseau.js`
- Create: `src/services/creditsReseauService.js`
- Create: `src/hooks/useCreditsReseau.js`
- Modify: `tests/setup.js` (simulation globale du service)
- Test: `tests/unit/tc-496-credits-reseau-pur.test.js` (créé)

**Interfaces:**
- Consumes: contrat du callable de la Task 1.
- Produces:
  - `demandeDeCredits({ client, lignes }) -> { cle: string, clientId?: string, codes: string[] } | null` — `client` = la fiche désignée (une ligne de `lignesSim`) ou le client manuel `{ isManual: true, orange }` ; `lignes` = la liste du formulaire.
  - `chargerCreditsReseau({ clientId, codes }) -> Promise<{ credits, total }>` — lève l'erreur du callable telle quelle.
  - `useCreditsReseau(demande) -> { etat: 'rien'|'credits'|'non-verifie', credits: object[], total: number, horsLigne: boolean }`.
  - `oublierCreditsReseau() -> void` — vide la mémoire d'une minute.

- [ ] **Step 1: Écrire les tests purs qui échouent** — `tests/unit/tc-496-credits-reseau-pur.test.js` sur `demandeDeCredits` :
  - `[TC-496-01]` fiche à deux SIM (deux lignes de même `id: 'f1'`, codes `4082311`/`70112233` et `5123456`/`' 76 00 11 22 '`, `orange` de chacune) → `clientId: 'f1'`, `codes` = les valeurs rognées, sans doublon, triées ; `cle` identique quelle que soit la ligne choisie.
  - `[TC-496-02]` client manuel `{ isManual: true, orange: '4082311' }` → `{ codes: ['4082311'] }` sans `clientId`.
  - `[TC-496-03]` `null` pour : client absent ; manuel de 6 chiffres ; manuel avec lettres (`'traore'`).
  - `[TC-496-04]` une fiche aux identifiants nombreux ne dépasse pas 29 codes.

- [ ] **Step 2: Lancer, constater l'échec** — `npm run test:unit -- tests/unit/tc-496-credits-reseau-pur.test.js` → module introuvable.

- [ ] **Step 3: Écrire `src/utils/creditsReseau.js`** — pur. Codes pris sur chaque ligne de même `id` : `codeAgent`, `numeroAgent`, `orange`, rognés, vides et doublons retirés, triés, coupés à 29. Un code n'entre que s'il passe `^[0-9 ]{1,20}$` (le serveur refuserait le lot entier). Manuel : chiffres seuls d'au moins 7. `cle` = `clientId` + `|` + codes joints.

- [ ] **Step 4: Lancer, constater le succès** — même commande → PASS.

- [ ] **Step 5: Écrire le service et le hook** — service : `httpsCallable(functions, 'listClientHistory')({ mode: 'credits', ...})`, rend `{ credits, total }` (même forme que `chargerHistoriqueClient`). Hook : mémoire de module `Map<cle, { valeur, a }>` valable 60 s ; hors ligne (`useEnLigne`) → `non-verifie` + `horsLigne: true` sans appel, et l'appel repart au retour du réseau ; une réponse arrivée pour une `cle` qui n'est plus la courante est jetée ; échec → `non-verifie`. `demande` nulle → `rien`. L'appel ne part qu'après 400 ms de `cle` stable : un numéro de 8 chiffres tapé au clavier passe par 7 chiffres, qui feraient sinon un appel pour rien.

- [ ] **Step 6: Simuler le service pour toute la suite** — dans `tests/setup.js` : `vi.mock('../src/services/creditsReseauService.js', () => ({ chargerCreditsReseau: vi.fn(async () => ({ credits: [], total: 0 })) }))`, avec un commentaire qui dit pourquoi (aucun test ne parle à un vrai callable ; le `.env` principal vise la production).

- [ ] **Step 7: Lancer toute la suite** — `npm run test:unit && npm run test:components` → aucun test existant ne casse.

- [ ] **Step 8: Commit** — `feat(credits): l'écran prépare la demande et la garde une minute`.

### Task 3: L'alerte dans le formulaire de transaction

**Files:**
- Create: `src/components/transactions/AlerteCreditsReseau.jsx`
- Modify: `src/components/transactions/TransactionForm.jsx` (sous `ClientInfoDisplay`, ~ligne 400 ; `oublierCreditsReseau()` après une sauvegarde réussie, ~ligne 274)
- Test: `tests/components/tc-497-alerte-credits-reseau.test.jsx` (créé)
- Modify: `docs/deployer-les-functions.md` (nouvelle section de déploiement)

**Interfaces:**
- Consumes: `demandeDeCredits`, `useCreditsReseau`, `oublierCreditsReseau` (Task 2).
- Produces: `<AlerteCreditsReseau etat credits total horsLigne />`.

- [ ] **Step 1: Écrire les tests d'écran qui échouent** — même amorce que TC-219 (contexte des transactions et `useSimpleNetworkData` simulés). Le service simulé de `tests/setup.js` est piloté par `vi.mocked(chargerCreditsReseau)` ; `oublierCreditsReseau()` en `beforeEach`. Le client se désigne en tapant son code entier (`45441020`).
  - `[TC-497-01]` réponse `{ credits: [{ storeId: 'b', storeName: 'Tanghin', reste: 25000, nombre: 1, ici: false }, { storeId: 'a', storeName: 'Gounghin', reste: 10000, nombre: 2, ici: true }], total: 35000 }` → dans un `role="status"` : « Crédit en cours dans le réseau », « Tanghin », « 25 000 FCFA », « Gounghin (ici) », « 2 dépôts », « Total », « 35 000 FCFA ». Le service a reçu `{ clientId: 'c-1', codes: [...] }`.
  - `[TC-497-02]` réponse vide → aucun texte « Crédit en cours ».
  - `[TC-497-03]` `navigator.onLine` à `false` → « Crédits du réseau non vérifiés : pas de connexion. » et AUCUN appel.
  - `[TC-497-04]` service rejeté → « Crédits du réseau non vérifiés. », et les boutons Non Terminées / Valider restent utilisables une fois le montant et la nature saisis.
  - `[TC-497-05]` désigner, vider, redésigner le même client → un seul appel.
  - `[TC-497-06]` taper un nom (`'BANA'`) → aucun appel ; modification d'une transaction (`editingTransaction` posé) → aucun appel.
  - `[TC-497-07]` deux clients désignés coup sur coup, la réponse du premier arrivant après celle du second → seule l'alerte du second est à l'écran.

- [ ] **Step 2: Lancer, constater l'échec** — `npm run test:components -- tests/components/tc-497-alerte-credits-reseau.test.jsx` → FAIL.

- [ ] **Step 3: Écrire `AlerteCreditsReseau.jsx`** — un conteneur `role="status"` toujours monté (pour que l'annonce parte) ; `credits` → encadré `border-warn/30 bg-warn-soft`, icône `AlertTriangle` (`aria-hidden`), une ligne par boutique, montants en `formatCurrency`, chiffres `tabular-nums` alignés à droite, ligne « Total » si plusieurs boutiques ; `non-verifie` → une ligne `text-sm text-gray-600` ; `rien` → rien.

- [ ] **Step 4: Brancher dans `TransactionForm`** — `demande = editingTransaction ? null : demandeDeCredits({ client: clientDesigne || manuel, lignes: clients })` (mémorisée), `manuel` = le client « Non enregistré » déjà construit pour `ClientInfoDisplay`, jamais quand `reconnaissance?.ambigus`. Alerte rendue juste sous `ClientInfoDisplay`. `oublierCreditsReseau()` après une sauvegarde réussie.

- [ ] **Step 5: Lancer, constater le succès** — `npm run test:components -- tests/components/tc-497-alerte-credits-reseau.test.jsx` → PASS ; puis `npm run test:unit && npm run test:components && npm run lint && npm run build` → tout vert.

- [ ] **Step 6: Regarder le rendu** — page de prévisualisation (`src/preview.jsx`) ou `npm run dev` avec le service simulé : capture à 390 px et 1440 px, encadré lisible, rien ne déborde.

- [ ] **Step 7: Écrire la marche à suivre du déploiement** — nouvelle section de `docs/deployer-les-functions.md` : 1) `npx firebase deploy --only firestore:indexes --project production`, attendre l'index `drafts.code` « Activé » ; 2) `listClientHistory` (les deux régions, guillemets autour de `--only`, découverte à 120 s) ; 3) le front. Ordre indifférent pour la sécurité : un front en avance affiche « non vérifiés ».

- [ ] **Step 8: Commit** — `feat(credits): l'alerte au comptoir sous la fiche du client`.

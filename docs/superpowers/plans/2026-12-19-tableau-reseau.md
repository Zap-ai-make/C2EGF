# Le tableau réseau du patron — plan d'exécution

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dans l'onglet Tableau de bord du patron, une carte « Boutiques » qui donne, pour chaque boutique et pour tout le réseau, la moyenne des paiements de retrait (durée + badge) et les passages à la banque (nombre + dépôts / retraits), sur la période choisie.

**Architecture:** Le serveur pose une marque `passageBanque` sur chaque opération en banque (aucune écriture de plus). Le téléphone du patron pose trois agrégations Firestore par boutique (8 boutiques à la fois), décrites et combinées par un module pur, exécutées par un service ; les chiffres de chaque période restent en mémoire sur le téléphone. La période monte de `TotauxReseau` à la page et pilote les deux cartes.

**Tech Stack:** React 19, Vite, Tailwind v4, Firebase Web SDK (`getAggregateFromServer`, `count`, `sum`), Cloud Functions Node 22 (Admin SDK), Vitest (projets `calcul` et `ecrans`), émulateur Firestore.

**Spec:** `docs/superpowers/specs/2026-12-19-tableau-reseau-design.md` (maquette validée : https://claude.ai/artifact/EJYZYKpsLNsoNMz1Tk9L8B).

## Global Constraints

- Textes exacts : « Boutiques », « Actualiser », « Classer », « Nom », « Paiement », « Banque », « Moyenne des paiements de retrait », « Tout le réseau », « Indisponible », « Incomplet », « Hors connexion : les chiffres reviendront avec le réseau. », « … » (lecture en cours), « — » (aucun retrait mesuré), « 0 » (aucun passage), détail « 2 dépôts · 1 retrait » / « 1 dépôt » / « 3 retraits », en-tête « Aujourd'hui · à 14 h 20 » (`<période> · à <H> h <MM>`).
- Jamais « 0 » ni « — » pour une valeur inconnue (lecture en cours, échec, hors connexion).
- Téléphone d'abord : tout se vérifie à 390 px ; jetons de `src/index.css` ; aucune dépendance nouvelle.
- Quota : au plus 8 boutiques lues à la fois ; une période déjà en mémoire ne relance aucune agrégation ; seul « Actualiser » relit.
- Sans `bankOperations.enabled` (`BANQUE_ACTIVE` faux) : ni colonne ni bouton « Banque », une seule agrégation par boutique.
- Émulateur seulement, projet `demo-akayis-test` ; aucun déploiement, aucun push. Tests functions :
  `npx firebase emulators:exec --config "C:/Users/X1CARB~1/AppData/Local/Temp/claude/c--Users-X1-Carbon-Desktop-c2egf-log/e10dff5e-e529-42e6-9e88-616ea5c430e4/scratchpad/emu/firebase.json" --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js <fichiers>"` (port 8188 ; 8080 est pris par une autre fenêtre).
- Jamais deux suites complètes en même temps.

## Review Focus

1. **La liste des boutiques change alors qu'une période est en mémoire** (une boutique ajoutée) : la nouvelle boutique est lue, les autres non ; elle n'apparaît jamais à « 0 » ou « — » faute de chiffres. → Task 5, TC-554-10.
2. **Changer de période pendant une lecture** : les réponses de l'ancienne période arrivées après coup n'écrivent pas dans la nouvelle. → Task 5, TC-554-11.
3. **Minuit passe, écran ouvert** : « Aujourd'hui » prend la nouvelle clé et relit ; la mémoire de la veille n'est pas montrée comme celle du jour. → Task 5, TC-554-12.
4. **Une saisie de banque rejouée en retard après son annulation** : la marque ne réapparaît pas. → Task 1, TC-550-07.
5. **84 boutiques** : jamais plus de 8 en vol, et une boutique en échec n'arrête pas les autres. → Task 3, TC-553-02 et -03.

---

### Task 1: Serveur — la marque `passageBanque`

**Files:**
- Modify: `functions/src/storeTransactions/banque.js` (helper pur)
- Modify: `functions/src/storeTransactions/storeTransactionCommand.js:1705-1865` (`addBankOperation`, `trashBankOperation`)
- Test: `tests/unit/tc-550-passage-banque-pur.test.js` (nouveau), `tests/functions/tc-550-banque-passage.test.js` (nouveau, modèle `tc-542-banque-commandes.test.js`)

**Interfaces:**
- Produces: `marquePassage(operation: 'depot'|'retrait', instant: Date) → { jour: 'AAAA-MM-JJ', mois: 'AAAA-MM', depot: 1|0 }` (exportée de `banque.js`, avec `cleJour` / `cleMois` de `../clients/statsClient.js`). Champ de ligne `passageBanque` de cette forme, lu par Task 2/3.

- [ ] **Step 1: Write the failing tests**

`tests/unit/tc-550-passage-banque-pur.test.js` :
```js
it('[TC-550-01] la marque d’un passage', () => {
  const instant = new Date('2026-12-19T23:30:00Z') // Ouagadougou = UTC
  expect(marquePassage('depot', instant)).toEqual({ jour: '2026-12-19', mois: '2026-12', depot: 1 })
  expect(marquePassage('retrait', instant)).toEqual({ jour: '2026-12-19', mois: '2026-12', depot: 0 })
})
```
`tests/functions/tc-550-banque-passage.test.js` (même amorce que TC-542, soldes 300 000 / 1 250 000, `jour = cleJour(new Date())`) :
- `[TC-550-02]` dépôt « Non Terminées » 500 000 → `drafts/{id}.passageBanque` = `{ jour, mois: jour.slice(0,7), depot: 1 }`.
- `[TC-550-03]` encaissé 200 000 puis 300 000 → le brouillon garde la marque après la 1re tranche ; `history/{id}.passageBanque` égale celle du brouillon après la 2de.
- `[TC-550-04]` retrait 200 000 « Validée » → `history/{id}.passageBanque.depot === 0`.
- `[TC-550-05]` `updateBankOperation` (montant 300 000) → la marque est inchangée.
- `[TC-550-06]` annulation d'un brouillon → la ligne de corbeille (`history/{historyId}`) n'a pas `passageBanque` ; annulation d'une ligne d'historique → `passageBanque` absent (`expect(data).not.toHaveProperty('passageBanque')`).
- `[TC-550-07]` saisie « Validée » sous `commandeId: 'op-p'` (`ageMs: 20_000`), annulée (`historyId: 'op-p'`, `commandeId: 'banque-annulation-op-p'`), puis la saisie rejouée → `idempotent: true` et `history/op-p` sans `passageBanque`.
- `[TC-550-08]` saisie hors connexion `ageMs: 30 * 3_600_000` → `passageBanque.jour === cleJour(new Date(Date.now() - 30 * 3_600_000))`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/tc-550-passage-banque-pur.test.js` puis la commande functions sur `tests/functions/tc-550-banque-passage.test.js`.
Expected: FAIL (`marquePassage` absent ; `passageBanque` undefined).

- [ ] **Step 3: Implement**

- `marquePassage` dans `banque.js`.
- `addBankOperation` : `passageBanque: marquePassage(operation.operation, faitLe ?? now)` dans le document écrit.
- `trashBankOperation` brouillon : la copie en corbeille sans `passageBanque` (`const { passageBanque: _p, ...reste } = old`).
- `trashBankOperation` historique : `passageBanque: FieldValue.delete()` dans le `t.update`, seulement si la ligne la porte (même parti que `statsMesure` ligne 1074).

- [ ] **Step 4: Run to verify they pass**

Run: les deux commandes du Step 2, puis la commande functions sur `tests/functions/tc-542-banque-commandes.test.js tests/functions/tc-543-banque-gardes.test.js`.
Expected: PASS (TC-542 et TC-543 inchangés).

- [ ] **Step 5: Commit**

```bash
git add functions/src/storeTransactions/banque.js functions/src/storeTransactions/storeTransactionCommand.js tests/unit/tc-550-passage-banque-pur.test.js tests/functions/tc-550-banque-passage.test.js
git commit -m "feat(reseau): chaque opération en banque porte sa marque de passage (TC-550)"
```

### Task 2: Les chiffres, en pur — requêtes, combinaison, réseau, classement, badge

**Files:**
- Create: `src/utils/tableauReseau.js`
- Modify: `src/utils/badgeRemboursement.js`
- Test: `tests/unit/tc-552-tableau-reseau-pur.test.js` (nouveau) ; `tests/unit/tc-537-badge-et-durees.test.js` (ajout TC-537-04)

**Interfaces:**
- Consumes: forme `passageBanque` (Task 1) ; `statsMesure` `{ type, ms, jour, mois }` (chantier 1).
- Produces :
  - `BORNES_BADGE_MS = [1_800_000, 3_600_000, 7_200_000, 14_400_000]`, `badgeDeMoyenne(ms: number|null) → 'tresBon'|…|'tresMauvais'|null` (borne comprise, comme `trancheDe` du serveur).
  - `requetesBoutique(storeId, periode: {type:'jour'|'mois', cle}, { banque: boolean }) → Array<{ cle: 'paiements'|'banqueHistorique'|'banqueEnAttente', chemin: string, filtres: Array<[champ, '==', valeur]>, somme: string }>` — `paiements` : `clients/{s}/history`, `[['statsMesure.type','==','retrait'], ['statsMesure.<jour|mois>','==',cle]]`, somme `statsMesure.ms` ; `banqueHistorique` / `banqueEnAttente` : `history` / `drafts`, `[['passageBanque.<jour|mois>','==',cle]]`, somme `passageBanque.depot` ; sans banque, seulement `paiements`.
  - `combinerBoutique(resultats: Map<cle, {ok:true, nombre, somme}|{ok:false}>, { banque }) → { ok: true, paiement: { nombre, sommeMs, moyenneMs: number|null, badge: string|null }, banque: { passages, depots, retraits } | null } | { ok: false }`.
  - `resumerReseau(chiffres: Array<objet de combinerBoutique | null>, { banque }) → { complet: boolean, paiement: { moyenneMs, badge } | null, banque: { passages, depots, retraits } | null }` — `null` dans le tableau = boutique pas encore lue.
  - `classerBoutiques(lignes: Array<{ id, nom, chiffres }>, tri: 'nom'|'paiement'|'banque') → nouvelle liste`.
  - `detailPassages(depots, retraits) → string`.

- [ ] **Step 1: Write the failing tests** (`tc-552`)

```js
const ok = (nombre, somme) => ({ ok: true, nombre, somme })
it('[TC-552-01] trois requêtes par boutique, une sans la banque', () => {
  const r = requetesBoutique('s1', { type: 'mois', cle: '2026-12' }, { banque: true })
  expect(r.map((q) => [q.cle, q.chemin, q.filtres, q.somme])).toEqual([
    ['paiements', 'clients/s1/history', [['statsMesure.type', '==', 'retrait'], ['statsMesure.mois', '==', '2026-12']], 'statsMesure.ms'],
    ['banqueHistorique', 'clients/s1/history', [['passageBanque.mois', '==', '2026-12']], 'passageBanque.depot'],
    ['banqueEnAttente', 'clients/s1/drafts', [['passageBanque.mois', '==', '2026-12']], 'passageBanque.depot'],
  ])
  expect(requetesBoutique('s1', { type: 'jour', cle: '2026-12-19' }, { banque: false }).map((q) => q.cle)).toEqual(['paiements'])
})
it('[TC-552-02] combiner : moyenne, badge, passages', () => {
  const m = new Map([['paiements', ok(2, 7_200_000)], ['banqueHistorique', ok(2, 1)], ['banqueEnAttente', ok(1, 1)]])
  expect(combinerBoutique(m, { banque: true })).toEqual({ ok: true, paiement: { nombre: 2, sommeMs: 7_200_000, moyenneMs: 3_600_000, badge: 'bon' }, banque: { passages: 3, depots: 2, retraits: 1 } })
  m.set('paiements', ok(0, 0))
  expect(combinerBoutique(m, { banque: true }).paiement).toEqual({ nombre: 0, sommeMs: 0, moyenneMs: null, badge: null })
  m.set('banqueEnAttente', { ok: false })
  expect(combinerBoutique(m, { banque: true })).toEqual({ ok: false })
})
it('[TC-552-03] le réseau pondère par le nombre de retraits, et n’est complet qu’entier', () => {
  const a = { ok: true, paiement: { nombre: 1, sommeMs: 1_800_000, moyenneMs: 1_800_000, badge: 'tresBon' }, banque: { passages: 2, depots: 1, retraits: 1 } }
  const b = { ok: true, paiement: { nombre: 3, sommeMs: 18_000_000, moyenneMs: 6_000_000, badge: 'mauvais' }, banque: { passages: 0, depots: 0, retraits: 0 } }
  expect(resumerReseau([a, b], { banque: true })).toEqual({ complet: true, paiement: { moyenneMs: 4_950_000, badge: 'moyen' }, banque: { passages: 2, depots: 1, retraits: 1 } })
  expect(resumerReseau([a, null], { banque: true }).complet).toBe(false)
  expect(resumerReseau([a, { ok: false }], { banque: true })).toEqual({ complet: false, paiement: null, banque: null })
})
it('[TC-552-04] classer : nom, paiement (« — » et non lues à la fin), banque (égalité par nom)', () => {
  const c = (moyenneMs, passages) => ({ ok: true, paiement: { nombre: moyenneMs ? 1 : 0, sommeMs: moyenneMs ?? 0, moyenneMs, badge: null }, banque: { passages, depots: passages, retraits: 0 } })
  const lignes = [
    { id: 'z', nom: 'ZORGHO', chiffres: c(5_700_000, 2) },
    { id: 'k', nom: 'KAYA', chiffres: c(null, 1) },
    { id: 'b', nom: 'BOBO', chiffres: c(2_700_000, 2) },
    { id: 'n', nom: 'NIAOGHO', chiffres: null },
  ]
  const ids = (tri) => classerBoutiques(lignes, tri).map((l) => l.id)
  expect(ids('nom')).toEqual(['b', 'k', 'n', 'z'])
  expect(ids('paiement')).toEqual(['z', 'b', 'k', 'n'])
  expect(ids('banque')).toEqual(['b', 'z', 'k', 'n'])
  expect(lignes.map((l) => l.id)).toEqual(['z', 'k', 'b', 'n']) // l'entrée n'est pas modifiée
})
it('[TC-552-05] le détail des passages', () => {
  expect(detailPassages(2, 1)).toBe('2 dépôts · 1 retrait')
  expect(detailPassages(1, 0)).toBe('1 dépôt')
  expect(detailPassages(0, 3)).toBe('3 retraits')
  expect(detailPassages(0, 0)).toBe('')
})
```
`tc-537` : `[TC-537-04] les bornes du badge côté écran sont celles du serveur` — `expect(BORNES_BADGE_MS).toEqual(BORNES_MS)` (import de `functions/src/clients/statsClient.js`) ; `badgeDeMoyenne(1_800_000) === 'tresBon'`, `badgeDeMoyenne(1_800_001) === 'bon'`, `badgeDeMoyenne(14_400_001) === 'tresMauvais'`, `badgeDeMoyenne(null) === null`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/tc-552-tableau-reseau-pur.test.js tests/unit/tc-537-badge-et-durees.test.js`
Expected: FAIL (module et exports absents).

- [ ] **Step 3: Implement** `src/utils/tableauReseau.js` et les ajouts de `badgeRemboursement.js` (en-tête : dire pourquoi la copie des bornes existe, et que TC-537-04 la garde).

- [ ] **Step 4: Run to verify they pass** — même commande. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/tableauReseau.js src/utils/badgeRemboursement.js tests/unit/tc-552-tableau-reseau-pur.test.js tests/unit/tc-537-badge-et-durees.test.js
git commit -m "feat(reseau): les chiffres d'une boutique et du réseau, en pur (TC-552)"
```

### Task 3: Le service, les index, et l'émulateur

**Files:**
- Create: `src/services/tableauReseauService.js`
- Modify: `firestore.indexes.json` (deux index `queryScope: "COLLECTION"` sur `history` : `statsMesure.type` + `statsMesure.jour`, `statsMesure.type` + `statsMesure.mois`)
- Test: `tests/functions/tc-551-tableau-reseau-emulateur.test.js` (nouveau, modèle TC-485), `tests/unit/tc-553-tableau-reseau-service.test.js` (nouveau, Firestore simulé comme TC-484)

**Interfaces:**
- Consumes: `requetesBoutique`, `combinerBoutique` (Task 2).
- Produces:
  - `chiffresBoutique(storeId, periode, { banque }) → Promise<objet de combinerBoutique>` — chaque requête : `getAggregateFromServer(query(collection(db, chemin), ...where), { nombre: count(), somme: sum(champ) })` ; une exception ou un nombre non fini → `{ ok: false }` pour cette requête (jamais d'exception vers l'appelant).
  - `chiffresReseau(storeIds: string[], periode, { banque, simultanees = 8, surBoutique: (storeId, chiffres) => void }) → Promise<void>` — au plus `simultanees` boutiques en vol ; `surBoutique` appelé dès qu'une boutique est lue.

- [ ] **Step 1: Write the failing tests**

TC-551 (émulateur, Admin SDK : chaque `requetesBoutique` exécutée par `db.collection(chemin).where(...).aggregate({ nombre: AggregateField.count(), somme: AggregateField.sum(somme) })`, puis `combinerBoutique`) — boutiques `tr-a`, `tr-b`, jour fixe `2024-02-29` (comme TC-485, aucun autre test ne l'utilise) :
- `[TC-551-01]` `tr-a` : deux retraits payés (`statsMesure: { type: 'retrait', ms: 1_800_000, jour: '2024-02-29', mois: '2024-02' }` et `ms: 5_400_000`), un dépôt mesuré (`type: 'depot'`), un retrait d'un autre jour → `paiement` `{ nombre: 2, moyenneMs: 3_600_000, badge: 'bon' }`.
- `[TC-551-02]` `tr-b` : un dépôt en attente (`drafts`, `passageBanque: { jour: '2024-02-29', mois: '2024-02', depot: 1 }`), un retrait validé (`history`, `depot: 0`), une ligne annulée sans marque → `banque` `{ passages: 2, depots: 1, retraits: 1 }`.
- `[TC-551-03]` période `{ type: 'mois', cle: '2024-02' }` compte aussi un passage du `2024-02-10` ; `'2024-03'` ne compte rien.
- `[TC-551-04]` `resumerReseau` des deux → moyenne 3 600 000, 2 passages.

TC-553 (unitaire, `vi.mock('firebase/firestore')` et `../../src/firebase` comme TC-484) :
- `[TC-553-01]` `chiffresBoutique` pose les trois requêtes de `requetesBoutique` (chemins, filtres, `sum` du bon champ).
- `[TC-553-02]` `chiffresReseau` sur 20 boutiques, chaque agrégation en attente d'une promesse contrôlée : jamais plus de 8 boutiques en vol (compteur dans le simulacre), et toutes finissent par `surBoutique`.
- `[TC-553-03]` une agrégation qui rejette → `surBoutique('s3', { ok: false })`, les autres boutiques arrivent normalement.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/tc-553-tableau-reseau-service.test.js` et la commande functions sur `tests/functions/tc-551-tableau-reseau-emulateur.test.js`.
Expected: FAIL (service absent ; TC-551 peut déjà passer une fois Task 2 faite — il vérifie les requêtes contre l'émulateur : s'il passe d'emblée, le noter au registre, c'est une preuve, pas un test du service).

- [ ] **Step 3: Implement** le service ; ajouter les deux index.

- [ ] **Step 4: Run to verify they pass** — mêmes commandes, plus `npx vitest run tests/unit/tc-257-index-historique-client.test.js tests/unit/tc-272-chiffre-affaires.test.js` (gardiens des index). Expected: PASS (si un gardien compte les index exactement, l'ajuster et le noter au registre).

- [ ] **Step 5: Commit**

```bash
git add src/services/tableauReseauService.js firestore.indexes.json tests/functions/tc-551-tableau-reseau-emulateur.test.js tests/unit/tc-553-tableau-reseau-service.test.js
git commit -m "feat(reseau): lire les chiffres boutique par boutique, 8 à la fois (TC-551, TC-553)"
```

### Task 4: La mémoire du téléphone

**Files:**
- Create: `src/utils/memoireTableauReseau.js`
- Test: `tests/unit/tc-555-memoire-tableau-reseau.test.js` (nouveau, première ligne `// @vitest-environment jsdom`)

**Interfaces:**
- Produces: `lireMemoire(periodeCle) → { luLe: number, chiffres: Record<storeId, objet de combinerBoutique> } | null` ; `ecrireMemoire(periodeCle, { luLe, chiffres }, aujourdhui: 'AAAA-MM-JJ')` — clé `getStorageKey('tableau_reseau_v1')` ; à l'écriture, purge les jours ≠ `aujourdhui` et garde les six mois les plus récents ; tout accès dans un try/catch (stockage absent ou plein → `null` / rien, jamais d'exception). Seuls les `chiffres` `ok: true` sont gardés.

- [ ] **Step 1: Write the failing tests**
- `[TC-555-01]` écrire puis lire une période rend la même chose ; une autre période → `null`.
- `[TC-555-02]` écrire le `2026-12-20` purge `2026-12-19`, garde `2026-12` ; un septième mois chasse le plus ancien.
- `[TC-555-03]` `localStorage.getItem` / `setItem` qui lancent → `lireMemoire` rend `null`, `ecrireMemoire` ne lance pas.
- `[TC-555-04]` une boutique `{ ok: false }` n'est pas mémorisée.

- [ ] **Step 2: Run to verify they fail** — `npx vitest run tests/unit/tc-555-memoire-tableau-reseau.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add src/utils/memoireTableauReseau.js tests/unit/tc-555-memoire-tableau-reseau.test.js
git commit -m "feat(reseau): les chiffres de chaque période gardés sur le téléphone (TC-555)"
```

### Task 5: L'écran — la période partagée et la carte « Boutiques »

**Files:**
- Create: `src/hooks/usePeriodeReseau.js`, `src/components/patron/BoutiquesReseau.jsx`
- Modify: `src/components/patron/TotauxReseau.jsx` (période reçue en props), `src/pages/admin/PatronTableauDeBord.jsx` (la carte remplace la liste ; la recherche reste au-dessus)
- Test: `tests/components/tc-554-boutiques-reseau.test.jsx` (nouveau) ; `tests/components/tc-486-tableau-gerant.test.jsx` (ajouter `vi.mock('../../src/services/tableauReseauService.js', …)` ; TG-01 à TG-05 doivent rester verts)

**Interfaces:**
- Consumes: Tasks 2, 3, 4 ; `BadgeRemboursement` (`badge` = clé) ; `dureeLisible` ; `BANQUE_ACTIVE` (`src/utils/banque.js`) ; `businessDateKey`, `millisecondsUntilNextBusinessDay`, `derniersMois`.
- Produces:
  - `usePeriodeReseau() → [periode, setPeriode]` — état `{ type: 'jour', cle: businessDateKey() }` et le passage de minuit, sortis tels quels de `TotauxReseau` (lignes 26 et 41-48).
  - `TotauxReseau({ periode, onPeriode })` — contrôlé ; sans props, il garde son propre `usePeriodeReseau()` (ses tests ne changent pas).
  - `BoutiquesReseau({ boutiques: Array<{id, nom}>, filtre: string, periode, libellePeriode: string })` — boutons de tri `data-testid="classer-nom|classer-paiement|classer-banque"` ; pour chaque période : mémoire d'abord (`lireMemoire`), sinon `chiffresReseau` sur les boutiques absentes de la mémoire ; écrit la mémoire quand toutes les boutiques sont lues ; « Actualiser » relit toute la période ; hors connexion sans mémoire → la phrase hors connexion ; ignore les réponses d'une période qui n'est plus affichée.

- [ ] **Step 1: Write the failing tests** (`tc-554`, services simulés : `chiffresReseau` contrôlé, `lireMemoire`/`ecrireMemoire` réels sur `localStorage` vidé, `BANQUE_ACTIVE` piloté par un getter comme TC-547)

- `[TC-554-01]` en-têtes « Moyenne des paiements de retrait » et « Banque » ; « Tout le réseau » ; une boutique `{ moyenneMs: 2_700_000, badge: 'bon' }`, `banque { passages: 4, depots: 3, retraits: 1 }` → « 45 min », badge « Bon », « 4 », « 3 dépôts · 1 retrait » ; chaque ligne est un lien vers `/admin/tableau-de-bord/<id>`.
- `[TC-554-02]` aucun retrait mesuré → « — » sans badge ; aucun passage → « 0 » sans détail.
- `[TC-554-03]` en vol → « … » dans les colonnes, jamais « 0 » ni « — » ; « Tout le réseau » attend.
- `[TC-554-04]` une boutique `{ ok: false }` → « Indisponible » ; « Tout le réseau » → « Incomplet ».
- `[TC-554-05]` « Classer » : « Paiement » met la plus longue moyenne en tête et « — » à la fin ; « Banque » le plus de passages en tête ; « Nom » revient à l'alphabet ; le bouton actif a `aria-pressed="true"`.
- `[TC-554-06]` le filtre cache des boutiques, jamais « Tout le réseau ».
- `[TC-554-07]` `BANQUE_ACTIVE` faux → ni en-tête, ni bouton « Banque », et `chiffresReseau` appelé avec `{ banque: false }`.
- `[TC-554-08]` revenir sur une période déjà lue → aucun nouvel appel à `chiffresReseau` ; « Actualiser » → un appel ; l'en-tête dit « Aujourd'hui · à H h MM » (heure de lecture).
- `[TC-554-09]` hors connexion sans mémoire → « Hors connexion : les chiffres reviendront avec le réseau. », aucun appel ; avec mémoire → les chiffres et leur heure.
- `[TC-554-10]` (Review Focus 1) mémoire pour `a` seulement, boutiques `a` et `b` → `chiffresReseau` appelé pour `['b']` seulement ; `b` montre « … » puis ses chiffres.
- `[TC-554-11]` (Review Focus 2) période jour en vol, passage à un mois, puis la réponse du jour arrive → les lignes du mois ne la montrent pas.
- `[TC-554-12]` (Review Focus 3) `usePeriodeReseau` avec de faux minuteurs : à minuit + 25 ms, la clé du jour change ; un mois choisi ne bouge pas.
- `[TC-554-13]` page entière (`PatronTableauDeBord`) : changer de mois dans la carte des totaux change aussi la période passée à `chiffresReseau`.

- [ ] **Step 2: Run to verify they fail** — `npx vitest run tests/components/tc-554-boutiques-reseau.test.jsx`. Expected: FAIL (composant absent).
- [ ] **Step 3: Implement** le hook, `TotauxReseau` contrôlé, `BoutiquesReseau` (classes de la maquette : carte `rounded-xl border border-line bg-surface`, bouton actif `border-brand-500 bg-brand-500 text-white`, en-tête des colonnes `bg-brand-100`, ligne « Tout le réseau » `bg-brand-50` en capitales, deux colonnes `grid-cols-[minmax(0,1fr)_9rem]`, chiffres `tabular-nums`), la page.
- [ ] **Step 4: Run to verify they pass** — `npx vitest run tests/components/tc-554-boutiques-reseau.test.jsx tests/components/tc-486-tableau-gerant.test.jsx tests/unit/tc-028-app-integration.test.jsx`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add src/hooks/usePeriodeReseau.js src/components/patron/BoutiquesReseau.jsx src/components/patron/TotauxReseau.jsx src/pages/admin/PatronTableauDeBord.jsx tests/components/tc-554-boutiques-reseau.test.jsx tests/components/tc-486-tableau-gerant.test.jsx
git commit -m "feat(reseau): la carte Boutiques du patron — paiement des retraits et banque (TC-554)"
```

### Task 6: Le banc, les captures, la doc

**Files:**
- Create: `src/preview-doubles/tableauReseauService.js` (même API ; les huit boutiques de la maquette après 300 ms ; `?reseau=lecture` reste en vol, `?reseau=indisponible` une boutique `{ ok: false }`)
- Modify: `src/preview-doubles/boutiquesActives.js` (les huit boutiques de la maquette, si elle n'en a pas déjà autant), `scripts/lib/banc.mjs` (alias `services/tableauReseauService`), `docs/rester-dans-le-quota-gratuit.md` (§A9), `docs/deployer-les-functions.md` (§27)

**Interfaces:**
- Consumes: l'API de `tableauReseauService.js` (Task 3).

- [ ] **Step 1: Captures à 390 px**, depuis ce dossier :
  `node scripts/capture-ecran.mjs <scratchpad>/reseau-390-nom.png '#preview' 390 'espace=gerant'`, puis la même avec `'--clic=[data-testid="classer-paiement"]'`, puis `'espace=gerant&reseau=lecture'`, puis `'espace=gerant&reseau=indisponible'`, et une à 1 440 px. Comparer à la maquette : rien ne déborde, la ligne d'une boutique tient sur deux lignes, le détail de la banque sur une.
  Expected: conformes ; tout écart corrigé dans `BoutiquesReseau.jsx` avant la doc.
- [ ] **Step 2: Doc** — §A9 : 3 agrégations par boutique (1 sans banque), ≈ 250 lectures par lecture du tableau, aucune écriture, mémoire par période, deux index de collection. §27 : déployer les deux index (attendre « Activé »), `storeTransactionCommand` (déjà au §26, la même version porte la marque), puis le front ; rappeler que les mois passés montrent « — » tant que le rattrapage du §25 n'a pas tourné.
- [ ] **Step 3: Run** — `npx eslint src scripts tests/unit/tc-55*.js tests/components/tc-554-boutiques-reseau.test.jsx` puis `npm run build`. Expected: 0 erreur, build OK.
- [ ] **Step 4: Commit**

```bash
git add src/preview-doubles/tableauReseauService.js src/preview-doubles/boutiquesActives.js scripts/lib/banc.mjs docs/rester-dans-le-quota-gratuit.md docs/deployer-les-functions.md
git commit -m "docs(reseau): le banc du tableau réseau, son coût et son déploiement"
```

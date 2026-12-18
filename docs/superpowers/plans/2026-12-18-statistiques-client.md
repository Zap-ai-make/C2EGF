# Statistiques du client et badges de remboursement — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** des statistiques vraies sur chaque client (durées de remboursement et de retrait payé, répartition, modes, rythme, boutiques) et un badge de remboursement, sur la fiche et dans le formulaire, sans sortir du quota gratuit.

**Architecture :** au règlement complet d'un dépôt ou d'un retrait non terminé, le serveur ajoute la mesure à `statsClients/{fiche}` (compartiments par jour et par mois) et la pose sur la ligne (`statsMesure`), dans la même transaction. `listClientHistory` lit ces fiches pour l'écran ; son mode `credits`, déjà appelé par la caisse, rend le badge. Un script rattrape l'historique déjà réglé.

**Tech Stack :** Cloud Functions Node 22 + firebase-admin (transactions, `count()`), React 19, Vitest (projets `calcul` et `ecrans`, config functions sur émulateur).

**Spec :** `docs/superpowers/specs/2026-12-18-statistiques-client-design.md` (validée le 2026-12-18). Une précision du plan, reportée dans la spec à la tâche 2 : la fiche de statistiques d'une mesure est nommée par `statsMesure.fiche`, et `reunirFiches.mjs` n'est pas modifié (§8.4).

## Global Constraints

- Worktree `C:\Users\X1 Carbon\Desktop\c2egf-stats-clients`, branche `feat/stats-clients`. Commits locaux seulement : ni `git push`, ni déploiement, ni Firestore de production (`AGENTS.md`).
- Badges, bornes hautes incluses : ≤ 30 min `tresBon` « Très bon » ; ≤ 1 h `bon` « Bon » ; ≤ 2 h `moyen` « Moyen » ; ≤ 4 h `mauvais` « Mauvais » ; au-delà `tresMauvais` « Très mauvais ». Badge = moyenne des remboursements des 30 derniers jours, sans minimum ; aucun remboursement sur 30 jours → `null`.
- Collection `statsClients` ; marque sur la ligne `statsMesure` ; périodes `'7j'`, `'30j'`, `'12m'` ; 31 jours et 13 mois gardés ; fuseau `Africa/Ouagadougou` (`STORE_TIME_ZONE`).
- Ne jamais écrire dans `globalClients`. Aucune function nouvelle. Aucune règle Firestore modifiée (la règle finale `/{document=**}` ferme déjà `statsClients`).
- Aucun solde, statut ni montant ne change : une commande de règlement écrit `statsMesure` et la fiche de statistiques, rien d'autre.
- Textes : « Remboursement : <libellé> » dans le formulaire ; `Cash` s'affiche « Espèces » ; « Orange Money » ; badge toujours en texte, jamais une couleur seule.
- Tests : émulateur `demo-akayis-test` seulement. Pendant le travail, `npx vitest related <fichiers> --run` ou le fichier visé ; jamais deux suites complètes en même temps sur le PC.
- Commande d'un test functions (Bash) : `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js <fichiers>"`.
- Numéros de tests TC-530 à TC-539 ; vérifier qu'aucune autre fenêtre ne les a pris avant la fusion.
- Le code suit le style du dépôt : français, blocs `⚠` qui disent le pourquoi, densité de commentaires des fichiers voisins.

## Review Focus

1. **Un règlement rejoué hors connexion** (même `commandeId`, même clé d'idempotence) compte une seule fois. → TC-532-03 et TC-533-02.
2. **La correction d'une ligne réglée avant la mise en service** (`reopenedFromHistoryId`, pas de `statsMesure`) ne compte pas, même revalidée des jours plus tard. → TC-532-05.
3. **Deux boutiques qui règlent le même client au même instant** comptent toutes deux (contention de transaction). → TC-532-06.
4. **Un agent qui n'a que des retraits** n'a pas de badge (jamais « Très bon » par défaut). → TC-530-14.
5. **Les bords de période** : un règlement à 23:59 et un à 00:01 (heure de Ouagadougou), le 7ᵉ et le 8ᵉ jour, un jour vieux de 31 jours, puis de 32. → TC-530-09 et TC-530-13.

---

### Task 1 : le module pur des statistiques

**Files :**
- Create : `functions/src/clients/statsClient.js`
- Test : `tests/unit/tc-530-stats-client-pur.test.js`

**Interfaces :**
- Consumes : `plierType`, `enMillisecondes` de `functions/src/clients/historiqueClient.js` ; `STORE_TIME_ZONE` de `functions/src/config/storeProfile.js`.
- Produces :
  - `COLLECTION_STATS = 'statsClients'`, `JOURS_GARDES = 31`, `MOIS_GARDES = 13`
  - `TRANCHES = ['tresBon','bon','moyen','mauvais','tresMauvais']`, `BORNES_MS = [1_800_000, 3_600_000, 7_200_000, 14_400_000]`
  - `trancheDe(ms: number) → string` ; `badgeDe(moyenneMs: number|null) → string|null`
  - `cleJour(date: Date) → 'AAAA-MM-JJ'` ; `cleMois(date: Date) → 'AAAA-MM'`
  - `Mesure = { fiche: string, type: 'depot'|'retrait', ms: number, jour: string, mois: string, modes?: { Cash?: number, 'Orange Money'?: number, nonPrecise?: number } }`
  - `Compartiment = { n, sommeMs, minMs, maxMs, tranches: { tresBon, bon, moyen, mauvais, tresMauvais }, modes? }`
  - `Stats = { jours: { [jour]: { depot?: Compartiment, retrait?: Compartiment } }, mois: { [mois]: { depot?, retrait? } } }`
  - `mesureDeLigne(ligne: object, fin: Date) → Mesure|null`
  - `effetReglement(ligne: object, fin: Date) → { ajout: Mesure|null, retrait: Mesure|null, mesureLigne: Mesure|null }`
  - `ajouterMesure(stats: Stats|null, mesure: Mesure, maintenant: Date) → Stats`
  - `retirerMesure(stats: Stats|null, mesure: Mesure, maintenant: Date) → { stats: Stats, aRecalculer: Array<{ portee: 'jours'|'mois', cle: string, type: 'depot'|'retrait' }> }`
  - `compartimentDe(mesures: Mesure[]) → Compartiment|null`
  - `poserCompartiment(stats: Stats, cible: { portee, cle, type }, compartiment: Compartiment|null) → Stats`
  - `additionnerStats(liste: Array<Stats|null>) → Stats`
  - `resumerStats(stats: Stats|null, maintenant: Date) → { badge: string|null, periodes: { '7j'|'30j'|'12m': { depot: Resume, retrait: Resume } } }`, avec `Resume = { n, moyenneMs: number|null, minMs: number|null, maxMs: number|null, tranches, modes? }`

Règles que le code doit tenir (spec §7, §8, §9) :
- `mesureDeLigne` : `plierType(ligne.type)` vaut `depot` ou `retrait` ; `ligne.clientId` est une chaîne non vide sans `/` ; `ms = fin − enMillisecondes(ligne.createdAt) > 0`. `fiche = ligne.clientId`. Modes (dépôts seulement) : `reglements` non vide → somme des `montant` par `mode` (`Cash`, `Orange Money`, sinon `nonPrecise`) ; sinon `paymentMethod` dans ces deux → `{ [paymentMethod]: paidAmount ?? settlementAmount ?? montant }` ; sinon `{ nonPrecise: montant }`. Clés à zéro omises.
- `effetReglement` : `ligne.statsMesure` présent et même type → `{ ajout: null, retrait: null, mesureLigne: ligne.statsMesure }` ; présent et type changé → `{ ajout: null, retrait: ligne.statsMesure, mesureLigne: null }` ; absent avec `reopenedFromHistoryId` → tout `null` ; sinon `m = mesureDeLigne` → `{ ajout: m, retrait: null, mesureLigne: m }`.
- Jours gardés : clés ≥ `cleJour(maintenant − 30 j)` ; mois gardés : ≥ le mois de `maintenant` moins 12. `ajouterMesure` et `retirerMesure` purgent le reste. Une mesure plus vieille que la fenêtre des jours ne touche que son mois.
- Un compartiment à `n = 0` disparaît ; un jour ou un mois vide aussi.
- `retirerMesure` met dans `aRecalculer` le jour et le mois où la durée retirée était `minMs` ou `maxMs` d'un compartiment qui garde `n > 0`.
- Fenêtres de `resumerStats` : `'7j'` = jours ≥ `cleJour(maintenant − 6 j)`, `'30j'` = jours ≥ `cleJour(maintenant − 29 j)`, `'12m'` = mois ≥ mois de `maintenant` − 11. `moyenneMs = Math.round(sommeMs / n)`. `badge = badgeDe(periodes['30j'].depot.moyenneMs)`.
- Tout est pur : `fin` et `maintenant` sont des paramètres.

- [ ] **Step 1 : écrire les tests qui échouent**

`tests/unit/tc-530-stats-client-pur.test.js`, horloge fixe `MAINTENANT = new Date('2026-12-18T12:00:00Z')`, `ts = (iso) => ({ toMillis: () => Date.parse(iso) })` :

```js
it('[TC-530-01] tranches aux bornes', () => {
  expect(trancheDe(1_800_000)).toBe('tresBon'); expect(trancheDe(1_800_001)).toBe('bon')
  expect(trancheDe(3_600_000)).toBe('bon');     expect(trancheDe(3_600_001)).toBe('moyen')
  expect(trancheDe(7_200_000)).toBe('moyen');   expect(trancheDe(14_400_000)).toBe('mauvais')
  expect(trancheDe(14_400_001)).toBe('tresMauvais'); expect(badgeDe(null)).toBeNull()
})
it('[TC-530-02] mesure d’un dépôt encaissé en espèces', () => {
  const m = mesureDeLigne({ type: 'Dépôt', clientId: 'f1', createdAt: ts('2026-12-18T10:00:00Z'), paymentMethod: 'Cash', paidAmount: 5000, montant: 5000 }, new Date('2026-12-18T10:42:00Z'))
  expect(m).toEqual({ fiche: 'f1', type: 'depot', ms: 2_520_000, jour: '2026-12-18', mois: '2026-12', modes: { Cash: 5000 } })
})
it('[TC-530-03] un retrait n’a pas de modes', ...)            // type 'Retrait' → pas de clé modes
it('[TC-530-04] tranches mêlées', ...)                         // reglements Cash 3000 + Orange Money 2000 → modes { Cash: 3000, 'Orange Money': 2000 }
it('[TC-530-05] « Valider » sans mode', ...)                   // pas de paymentMethod, montant 7000 → modes { nonPrecise: 7000 }
it('[TC-530-06] pas de mesure', ...)                           // 'Remb. siège', 'Transfert argent', sans clientId, clientId 'a/b', fin = createdAt → null
it('[TC-530-07] effet : ajout, garder, type changé, rouverte sans marque', ...) // les quatre cas de effetReglement
it('[TC-530-08] deux mesures le même jour', ...)               // n 2, sommeMs, minMs, maxMs, tranches { tresBon: 1, moyen: 1, ... }
it('[TC-530-09] purge : 31 jours gardés, pas 32 ; 13 mois', () => {
  // un jour '2026-11-18' (30 j avant) reste, '2026-11-17' part ; mois '2025-12' reste, '2025-11' part
})
it('[TC-530-10] une mesure trop vieille pour les jours ne touche que son mois', ...)
it('[TC-530-11] retirer : sans recalcul, avec recalcul du plus long, jusqu’à vider', ...)
it('[TC-530-12] additionner deux fiches', ...)                 // n, sommeMs additionnés ; min des min ; max des max ; tranches et modes additionnés
it('[TC-530-13] fenêtres 7 j / 30 j / 12 mois', () => {
  // mesures le '2026-12-12' (dans 7 j), le '2026-12-11' (hors 7 j, dans 30 j), le '2026-11-19' (dans 30 j), le '2026-11-18' (hors 30 j)
  // '12m' compte le mois '2026-01' et pas '2025-12'
  // une mesure à 23:59 le 2026-12-11 et une à 00:01 le 2026-12-12 tombent dans deux jours différents
})
it('[TC-530-14] badge : moyenne 30 j des dépôts ; retraits seuls → null', ...)
```

- [ ] **Step 2 : lancer, vérifier l'échec**

Run : `npx vitest run tests/unit/tc-530-stats-client-pur.test.js`
Expected : FAIL (module introuvable).

- [ ] **Step 3 : écrire `functions/src/clients/statsClient.js`** avec les exports et les règles ci-dessus. `cleJour`/`cleMois` par `Intl.DateTimeFormat('en-CA', { timeZone: STORE_TIME_ZONE })`. Les fonctions rendent de nouveaux objets, sans muter l'entrée.

- [ ] **Step 4 : relancer, vérifier le succès**

Run : `npx vitest run tests/unit/tc-530-stats-client-pur.test.js`
Expected : PASS, 14 tests.

- [ ] **Step 5 : commit** — `feat(stats): le module pur des statistiques du client (TC-530)`

---

### Task 2 : lire et écrire la fiche de statistiques dans une transaction

**Files :**
- Create : `functions/src/clients/statsClientTransaction.js`
- Modify : `firestore.indexes.json` (deux index de groupe `history`)
- Modify : `docs/superpowers/specs/2026-12-18-statistiques-client-design.md` §8.4
- Test : `tests/functions/tc-531-stats-client-transaction.test.js`, `tests/firestore/statsClients.rules.test.js`

**Interfaces :**
- Consumes : tâche 1 (`COLLECTION_STATS`, `effetReglement`, `ajouterMesure`, `retirerMesure`, `compartimentDe`, `poserCompartiment`).
- Produces :
  - `refStats(db, fiche: string) → DocumentReference`
  - `avecMesure(doc: object, mesure: Mesure|null) → object` — `doc` avec `statsMesure`, ou sans la clé si `mesure` est `null`.
  - `preparerReglement(t, db, ligne: object, fin: Date) → Promise<{ mesureLigne: Mesure|null, ecrire: (t) => void }>` — lit `statsClients/{fiche}` seulement si l'effet a un `ajout` ou un `retrait` (fiche = `mesure.fiche`). À appeler pendant la phase de lecture ; `ecrire(t)` pendant la phase d'écriture.
  - `preparerRetrait(t, db, ligne: object, { chemin: string, maintenant: Date }) → Promise<{ ecrire: (t) => void }>` — sans `ligne.statsMesure`, `ecrire` ne fait rien et rien n'est lu. Sinon lit la fiche de statistiques, retire la mesure et, pour chaque entrée de `aRecalculer`, lit par `t.get` la requête `collectionGroup('history')` `statsMesure.fiche == fiche`, `statsMesure.type == type`, `statsMesure.jour` (ou `.mois`) `== cle`, écarte le document `chemin`, et pose `compartimentDe` des mesures restantes.
  - `ecrire` remplace le document entier (`t.set(ref, { jours, mois, majLe: fin|maintenant })`, sans fusion, pour que la purge retire les clés) ; un document sans jour ni mois est supprimé (`t.delete`).

Index à ajouter (`queryScope: COLLECTION_GROUP`, `collectionGroup: history`) : `statsMesure.fiche ASC, statsMesure.type ASC, statsMesure.jour ASC` et la même avec `statsMesure.mois`.

Spec §8.4 à remplacer par : la mesure porte le nom de sa fiche de statistiques (`statsMesure.fiche`, le `clientId` de la ligne au règlement ; la fiche gardée pour le rattrapage) ; la page du client additionne les statistiques de la fiche et de ses `anciennesFiches` ; le formulaire ne lit que celles de la fiche choisie ; `reunirFiches.mjs` n'est pas modifié (une réunion future laisse l'historique d'avant hors du badge du formulaire, pas hors de la fiche).

- [ ] **Step 1 : écrire les tests qui échouent** (émulateur, `beforeEach` qui vide la base comme TC-405) :

```js
it('[TC-531-01] un règlement crée la fiche et rend la mesure', async () => {
  const fin = new Date('2026-12-18T10:42:00Z')
  const ligne = { type: 'Dépôt', clientId: 'f1', createdAt: Timestamp.fromDate(new Date('2026-12-18T10:00:00Z')), paymentMethod: 'Cash', paidAmount: 5000, montant: 5000 }
  const { mesureLigne } = await db.runTransaction(async (t) => { const p = await preparerReglement(t, db, ligne, fin); p.ecrire(t); return p })
  expect(mesureLigne.ms).toBe(2_520_000)
  expect((await db.doc('statsClients/f1').get()).data().jours['2026-12-18'].depot).toMatchObject({ n: 1, sommeMs: 2_520_000, minMs: 2_520_000, maxMs: 2_520_000 })
})
it('[TC-531-02] une ligne qui porte déjà sa mesure ne lit ni n’écrit rien', ...)   // statsClients/f1 absent après
it('[TC-531-03] un type changé retire l’ancienne mesure', ...)                   // fiche préparée par ajouterMesure, puis n retombe à 0 → document supprimé
it('[TC-531-04] retirer le plus long recalcule sur les lignes restantes, sauf celle retirée', ...) // deux lignes history avec statsMesure (20 min et 3 h) ; retirer celle de 3 h → maxMs 1_200_000
it('[TC-531-05] une ligne sans marque : rien n’est lu, rien n’est écrit', ...)
it('[TC-531-06] avecMesure pose ou retire la clé', ...)                        // pas de clé statsMesure quand null
```

Et `tests/firestore/statsClients.rules.test.js`, sur le modèle de `jetonsPosition.rules.test.js` (gérants `store-a` et `store-b`, un `system_manager`, `statsClients/f1` semé) : `[TC-531-R1]` lecture refusée aux deux boutiques, au patron et à l'anonyme ; `[TC-531-R2]` écriture et suppression refusées aux mêmes. Ce test passe dès maintenant (la règle finale ferme tout) : il garde la porte fermée si quelqu'un ouvre un jour la collection.

- [ ] **Step 2 : lancer, vérifier l'échec**

Run : `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-531-stats-client-transaction.test.js"`
Expected : FAIL (module introuvable). Puis `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.firestore.config.js tests/firestore/statsClients.rules.test.js"` : PASS.

- [ ] **Step 3 : écrire `statsClientTransaction.js`**, ajouter les deux index, mettre à jour la spec §8.4.

- [ ] **Step 4 : relancer, vérifier le succès** — même commande, PASS, 6 tests.

- [ ] **Step 5 : commit** — `feat(stats): la fiche de statistiques dans une transaction (TC-531)`

---

### Task 3 : `storeTransactionCommand` — valider, rouvrir, corriger

**Files :**
- Modify : `functions/src/storeTransactions/storeTransactionCommand.js` (`validateDraft` ~l. 931, `brouillonDeLigneRouverte` ~l. 411, `correctHistory` ~l. 1117)
- Test : `tests/functions/tc-532-stats-reglement-commande.test.js`

**Interfaces :**
- Consumes : tâche 2 (`preparerReglement`, `avecMesure`).
- Produces : les lignes réglées par ces chemins portent `statsMesure` ; `brouillonDeLigneRouverte` recopie `statsMesure` quand la ligne en a une.

Où brancher :
- `validateDraft` : après `validationDuBrouillon` et avant `t.set(historyRef, …)`, `const stats = await preparerReglement(t, db, history, faitLe ?? new Date())` ; écrire `avecMesure(history, stats.mesureLigne)` puis `stats.ecrire(t)`. `fin` n'est jamais `now` : c'est une sentinelle `serverTimestamp()`, pas une date.
- `brouillonDeLigneRouverte` : ajouter `...(history.statsMesure ? { statsMesure: history.statsMesure } : {})` à la liste blanche.
- `correctHistory` : même branchement que `validateDraft` sur la ligne `ligne` rendue par `validationDuBrouillon`, avant `t.set(nouvelleRef, …)`.
- Caractérisation : les suites existantes TC-210, TC-222, TC-351, TC-357, TC-358, TC-359 figent soldes, statuts et lignes. Elles passent avant la modification et après. Si l'une compare un document d'historique entier, elle ignore `statsMesure` et rien d'autre.

- [ ] **Step 1 : lancer la caractérisation, avant toute modification**

Run : `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-210-store-transaction-command.test.js tests/functions/tc-222-corbeille-et-reouverture.test.js tests/functions/tc-351-commande-idempotente.test.js tests/functions/tc-357-gestes-renvoyes.test.js tests/functions/tc-358-correction-d-une-validee.test.js tests/functions/tc-359-date-de-l-operation.test.js"`
Expected : PASS. Noter le nombre de tests.

- [ ] **Step 2 : écrire les tests qui échouent** (deux boutiques A et B, comme TC-405 ; un dépôt mis en non terminée par `add` avec `ageMs` pour dater `createdAt`) :

```js
it('[TC-532-01] encaisser par validateDraft compte un remboursement', ...)   // statsClients/c1 jours[jour].depot.n === 1 ; la ligne d'historique porte statsMesure ; soldes identiques à ceux d'avant la tâche
it('[TC-532-02] un retrait payé compte un retrait', ...)                     // .retrait.n === 1, pas de modes
it('[TC-532-03] validateDraft rejoué avec le même commandeId compte une fois', ...)
it('[TC-532-04] rouvrir puis revalider ne change rien', ...)                 // n reste 1, mesure identique ; correctHistory aussi
it('[TC-532-05] une ligne corrigée réglée avant la mise en service ne compte pas', ...) // ligne history écrite à la main sans statsMesure, puis correctHistory → statsClients absent
it('[TC-532-06] deux boutiques règlent le même client en même temps', ...)   // Promise.all de deux validateDraft (A et B) → n === 2
it('[TC-532-07] une validation d’un geste ne compte pas', ...)               // add avec statut 'Validée' → statsClients absent
it('[TC-532-08] une correction qui change le type retire la mesure', ...)
```

- [ ] **Step 3 : lancer, vérifier l'échec**

Run : `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-532-stats-reglement-commande.test.js"`
Expected : FAIL sur 01, 02, 03, 04, 06, 08.

- [ ] **Step 4 : brancher les trois endroits.**

- [ ] **Step 5 : relancer TC-532 puis la caractérisation du step 1** — PASS les deux, même nombre de tests qu'au step 1 pour la seconde.

- [ ] **Step 6 : commit** — `feat(stats): valider, rouvrir et corriger tiennent les statistiques (TC-532)`

---

### Task 4 : la tranche qui solde la ligne

**Files :**
- Modify : `functions/src/settlements/tranche.js` (`ecrireTranche`)
- Modify : `functions/src/settlements/addTransactionPayment.js` (dans la transaction, ~l. 148-172)
- Modify : `functions/src/storeTransactions/storeTransactionCommand.js` (`accepterRemboursement`, ~l. 539-580)
- Test : `tests/functions/tc-533-stats-reglement-tranche.test.js`

**Interfaces :**
- Consumes : tâche 2.
- Produces : `ecrireTranche(t, { …, statsMesure })` — paramètre facultatif ; quand la ligne part (`fullySettled`) et que `statsMesure !== undefined`, le document d'historique passe par `avecMesure(doc, statsMesure)`. Sans le paramètre, comportement inchangé.

Où brancher, dans les deux appelants : seulement si `calcul.fullySettled`, après la lecture `historyRefDe(...)` et avant toute écriture :
`const stats = await preparerReglement(t, db, { ...draft, reglements: calcul.reglements, paymentMethod, paidAmount: calcul.paidAmount }, faitLe ?? new Date())` (pour `accepterRemboursement` : `paymentMethod: demande.mode`, `fin = new Date()`), puis `ecrireTranche(t, { …, statsMesure: stats.mesureLigne })` et `stats.ecrire(t)`. Une tranche partielle ne lit rien de plus.

- [ ] **Step 1 : caractérisation avant modification**

Run : `firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-235-code-agent-reglement.test.js tests/functions/tc-421-remboursement-acceptation.test.js tests/functions/tc-461-rejeu-apres-depart.test.js"` puis `npx vitest run tests/unit/tc-060-settlement-handlers.test.js tests/unit/tc-081-financial-parity.test.js`
Expected : PASS. Si TC-060 simule `t.get`, sa doublure devra rendre « absent » pour `statsClients/*` après la tâche, sans changer ses assertions.

- [ ] **Step 2 : écrire les tests qui échouent**

```js
it('[TC-533-01] deux tranches Cash 3 000 puis Orange Money 2 000 : un remboursement, modes partagés', ...) // n 1 ; modes { Cash: 3000, 'Orange Money': 2000 } ; la tranche partielle n'a pas créé statsClients
it('[TC-533-02] la tranche finale rejouée avec la même clé compte une fois', ...)
it('[TC-533-03] le remboursement demandé depuis l’app compte', ...)          // acceptAgentRequest, nature remboursement, comme TC-421
it('[TC-533-04] un brouillon rouvert soldé par tranche garde sa mesure', ...) // statsMesure du brouillon recopiée, n inchangé
```

- [ ] **Step 3 : lancer, vérifier l'échec** — `… tests/functions/tc-533-stats-reglement-tranche.test.js`, FAIL sur 01, 02, 03.

- [ ] **Step 4 : brancher `ecrireTranche` et ses deux appelants.**

- [ ] **Step 5 : relancer TC-533 et la caractérisation du step 1** — PASS.

- [ ] **Step 6 : commit** — `feat(stats): la tranche qui solde tient les statistiques (TC-533)`

---

### Task 5 : supprimer, annuler, effacer une non terminée rouverte

**Files :**
- Modify : `functions/src/storeTransactions/storeTransactionCommand.js` (`cancelHistory` ~l. 962, `trashHistory` ~l. 992, `trashDraft` ~l. 1021, `deleteDraft` ~l. 915)
- Test : `tests/functions/tc-534-stats-retrait.test.js`

**Interfaces :**
- Consumes : tâche 2 (`preparerRetrait`, `avecMesure`).
- Produces : une ligne retirée perd sa marque — `statsMesure: FieldValue.delete()` dans le `t.update` de `cancelHistory` et `trashHistory` ; `avecMesure(…, null)` sur le document de corbeille de `trashDraft`. Un second retrait ne retrouve donc rien à retirer.

Où brancher : dans chacune des quatre actions, après la lecture de la ligne et les refus existants, avant la première écriture : `const stats = await preparerRetrait(t, db, ligne, { chemin: ref.path, maintenant: faitLe ?? new Date() })`, puis `stats.ecrire(t)` avec les autres écritures. Les retours idempotents existants sortent avant.

- [ ] **Step 1 : caractérisation** — TC-222, TC-357, TC-381, TC-406 (même commande qu'en tâche 3), PASS.

- [ ] **Step 2 : écrire les tests qui échouent**

```js
it('[TC-534-01] mettre à la corbeille un remboursement compté le retire', ...)  // n 0 → statsClients supprimé ; la ligne n'a plus statsMesure
it('[TC-534-02] annuler retire aussi', ...)
it('[TC-534-03] supprimer le plus long recalcule le plus long', ...)            // trois remboursements 10 min, 40 min, 5 h ; corbeille sur 5 h → maxMs 2_400_000, n 2
it('[TC-534-04] corbeille rejouée : retiré une fois', ...)
it('[TC-534-05] effacer une non terminée rouverte retire sa mesure', ...)      // trashDraft, puis deleteDraft dans un second cas
it('[TC-534-06] une ligne sans marque : statistiques intactes', ...)
```

- [ ] **Step 3 : lancer, vérifier l'échec** — `… tests/functions/tc-534-stats-retrait.test.js`, FAIL sur 01 à 05.

- [ ] **Step 4 : brancher les quatre actions.**

- [ ] **Step 5 : relancer TC-534 et la caractérisation** — PASS.

- [ ] **Step 6 : commit** — `feat(stats): une opération retirée sort des statistiques (TC-534)`

---

### Task 6 : `listClientHistory` rend les statistiques, le mode `credits` rend le badge

**Files :**
- Modify : `functions/src/clients/listClientHistory.js`
- Modify : `firestore.indexes.json` (index de groupe `history` : `clientId ASC, statut ASC, createdAt DESC`)
- Test : `tests/functions/tc-535-statistiques-historique.test.js`

**Interfaces :**
- Consumes : tâche 1 (`additionnerStats`, `resumerStats`, `COLLECTION_STATS`).
- Produces :
  - réponse de la première page : `statistiques: { badge, periodes, rythme: { '7j'|'30j'|'12m': { operations: number, parSemaine: number } } } | null` ;
  - mode `credits` : clé d'entrée facultative `sansBadge` (booléen) ; réponse `{ success, credits, total, badge? }` — `badge` (`string|null`) présent seulement quand la demande porte un `clientId` et pas `sansBadge: true`.

Règles :
- Statistiques = `resumerStats(additionnerStats(fiches lues par db.getAll pour ids), new Date())`, `ids` étant ceux de `fichesDeLHistorique` (déjà calculés).
- Rythme, par période : `operations = count(duClient, createdAt ≥ début) − count(duClient, statut in ['Supprimée','Annulée'], createdAt ≥ début)`. Début = `max(maintenant − 7 j | 30 j | 365 j, createdAt de la fiche)` quand la fiche porte un `createdAt` lisible. `semaines = max(1, jours couverts / 7)` ; `parSemaine = Math.round(operations / semaines * 10) / 10`.
- Les lectures des statistiques ont leur propre `try/catch` : un échec rend `statistiques: null`, sans toucher `lignes`, `enCours` ni `totaux`.
- La liste blanche du mode `credits` devient `['mode', 'clientId', 'codes', 'sansBadge']`. Badge = `resumerStats(fiche statsClients/{clientId}, new Date()).badge`.

- [ ] **Step 1 : écrire les tests qui échouent** (setup comme TC-478 et TC-495 : boutiques, profil `system_manager`, fiches `globalClients`, lignes `history`, documents `statsClients` posés par `ajouterMesure`) :

```js
it('[TC-535-01] la première page rend les statistiques', ...)        // periodes['30j'].depot.n, badge 'bon' pour une moyenne de 45 min
it('[TC-535-02] la page suivante n’en rend pas', ...)                // statistiques absent avec un curseur
it('[TC-535-03] une fiche réunie additionne ses anciennes fiches', ...)
it('[TC-535-04] rythme : 14 opérations en 30 j, une supprimée → 13 et 3 par semaine', ...)
it('[TC-535-05] une fiche créée il y a 10 jours n’est pas divisée par 52', ...)
it('[TC-535-06] statistiques illisibles : la réponse garde ses lignes', ...) // statsClients/f1 = { jours: 'cassé' } → statistiques null, lignes présentes
it('[TC-535-07] le mode credits rend le badge', ...)                // badge 'tresMauvais' pour une moyenne de 5 h
it('[TC-535-08] sansBadge : pas de lecture, pas de clé badge', ...)
it('[TC-535-09] codes seuls : pas de clé badge', ...)
```

- [ ] **Step 2 : lancer, vérifier l'échec** — `… tests/functions/tc-535-statistiques-historique.test.js`, FAIL.

- [ ] **Step 3 : implémenter dans `listClientHistory.js`** (un helper local `lireStatistiques(db, { ids, duClient, fiche })` pour la page, une lecture de plus dans la branche `credits`), ajouter l'index.

- [ ] **Step 4 : relancer TC-535, puis TC-478 et TC-495** — PASS.

- [ ] **Step 5 : commit** — `feat(stats): l'historique rend les statistiques, la caisse reçoit le badge (TC-535)`

---

### Task 7 : le script de rattrapage

**Files :**
- Create : `scripts/lib/rattrapageStats.mjs`
- Create : `scripts/rattraperStatsClients.mjs`
- Test : `tests/functions/tc-536-rattrapage-stats-script.test.js`

**Interfaces :**
- Consumes : tâche 1 (`mesureDeLigne`, `ajouterMesure`, `plierType` via `historiqueClient.js`).
- Produces (lib, pur) :
  - `ligneARattraper(donnees: object, { depuis: Date }) → boolean` — type `depot`/`retrait`, `clientId`, `validatedAt` ≥ `depuis`, pas de `statsMesure`, pas de `reopenedFromHistoryId`, statut ni `Supprimée` ni `Annulée`.
  - `mesureRattrapee(donnees: object, ficheGardee: Map<string,string>) → Mesure|null` — `mesureDeLigne(donnees, validatedAt en Date)` dont `fiche` devient `ficheGardee.get(clientId) ?? clientId`.
  - `grouperParFiche(mesures: Array<{ chemin, mesure }>) → Map<fiche, Array<{ chemin, mesure }>>`

Le script, sur le modèle de `scripts/supprimerRavitaillements.mjs` (mêmes quatre verrous, variable `AKAYIS_ALLOW_RATTRAPAGE_STATS`, même refus d'un projet ni production ni `demo-*`, même refus de `FIRESTORE_EMULATOR_HOST` avec la production) :
- Options : `--boutique=<id>` ou `--toutes` (obligatoire, l'un ou l'autre) ; `--plafond=<n>` lignes lues par passage (défaut 5 000) ; `--execute --allow-production` pour écrire.
- `depuis` = 13 mois avant maintenant. Lit `clients/{storeId}/history` `where('validatedAt', '>=', depuis)` `orderBy('validatedAt')` par pages de 300, jusqu'au plafond.
- `ficheGardee` : une requête `globalClients where('anciennesFiches', '!=', null)` ; chaque ancienne → la gardée.
- Sans `--execute` : affiche, par boutique, lignes lues, lignes à rattraper, fiches touchées, écritures prévues. Aucune écriture.
- Avec : une transaction par fiche et par lot de 400 lignes au plus : relit chaque ligne (sautée si elle a pris `statsMesure` entre-temps), relit la fiche de statistiques, `ajouterMesure` pour chaque mesure, écrit la fiche (document entier), `update` de chaque ligne `{ statsMesure }` sans toucher `updatedAt`.
- Affiche la commande pour reprendre (la boutique suivante, ou la même si le plafond a coupé).

- [ ] **Step 1 : écrire les tests qui échouent**, sur le modèle de TC-477 (`spawnSync` du script, `GCLOUD_PROJECT=demo-akayis-test`, émulateur) :

```js
it('[TC-536-01] le rapport n’écrit rien et compte juste', ...)        // 3 lignes à rattraper sur 5 (une validée d'un geste, une Remb. siège) ; statsClients vide après
it('[TC-536-02] l’exécution rattrape et marque', ...)                 // statsClients/f1 n === 2 ; chaque ligne porte statsMesure ; updatedAt inchangé
it('[TC-536-03] relancé, il ne compte rien deux fois', ...)
it('[TC-536-04] une ligne déjà marquée par le serveur est sautée', ...)
it('[TC-536-05] l’ancienne fiche d’une réunion va à la gardée', ...)  // statsMesure.fiche === gardée
it('[TC-536-06] le plafond coupe et dit comment reprendre', ...)
it('[TC-536-07] refus sans --boutique ni --toutes', ...)
```

Et dans `tests/unit/tc-530-stats-client-pur.test.js`, un bloc pour la lib : `ligneARattraper` sur chaque exclusion, `mesureRattrapee` avec et sans ancienne fiche.

- [ ] **Step 2 : lancer, vérifier l'échec** — `… tests/functions/tc-536-rattrapage-stats-script.test.js` et `npx vitest run tests/unit/tc-530-stats-client-pur.test.js`, FAIL.

- [ ] **Step 3 : écrire la lib et le script** (en-tête du script : pourquoi, les verrous, l'usage, l'ordre « après le déploiement des functions », comme les scripts voisins).

- [ ] **Step 4 : relancer** — PASS.

- [ ] **Step 5 : commit** — `feat(stats): le script de rattrapage de l'historique réglé (TC-536)`

---

### Task 8 : le bloc des statistiques, sur la page patron et dans le panneau boutique

**Files :**
- Create : `src/utils/badgeRemboursement.js`, `src/utils/dureeLisible.js`
- Create : `src/components/clients/BadgeRemboursement.jsx`, `src/components/clients/StatistiquesClient.jsx`
- Modify : `src/hooks/useHistoriqueClient.js` (état `statistiques`, comme `totaux`)
- Modify : `src/pages/admin/PatronHistoriqueClient.jsx` (le bloc `delai-moyen` est remplacé)
- Modify : `src/components/clients/HistoriqueClientPanel.jsx` (le bloc au-dessus de `totaux`)
- Test : `tests/unit/tc-537-badge-et-durees.test.js`, `tests/components/tc-538-statistiques-client.test.jsx`
- Modify (tests existants) : `tests/unit/tc-258-hook-historique-client.test.jsx`, `tests/components/tc-269-page-historique-patron.test.jsx`, `tests/components/tc-261-panneau-historique.test.jsx`

**Interfaces :**
- Consumes : la réponse de la tâche 6 (`statistiques`, `totaux.parBoutique`).
- Produces :
  - `ORDRE_BADGES` (identique à `TRANCHES`), `LIBELLES_BADGE = { tresBon: 'Très bon', bon: 'Bon', moyen: 'Moyen', mauvais: 'Mauvais', tresMauvais: 'Très mauvais' }`, `LIBELLES_MODE = { Cash: 'Espèces', 'Orange Money': 'Orange Money' }`
  - `dureeLisible(ms: number) → string`
  - `<BadgeRemboursement badge={string|null} prefixe={boolean} />` — rien si `badge` est `null` ; texte « Bon » ou « Remboursement : Bon ». Tons : `tresBon` `bg-success text-white`, `bon` `bg-success-soft text-success`, `moyen` `bg-warn-soft text-warn`, `mauvais` `bg-danger-soft text-danger`, `tresMauvais` `bg-danger text-white`.
  - `<StatistiquesClient statistiques={object|null} parBoutique={Array} />`
  - `useHistoriqueClient` rend aussi `statistiques` (`null` tant qu'aucune première page n'a répondu, remis à `null` à chaque changement de client).

Le bloc (esquisse de la spec §10.1) : un titre « Remboursements » avec le badge des 30 jours, trois boutons de période `7 j` · `30 j` · `12 mois` (`aria-pressed`, 30 j par défaut, cibles de 44 px), puis pour la période : « Moyenne 42 min · sur 18 remboursements », « Plus court … · Plus long … », la répartition « Très bon 9 · Bon 5 · … », « Espèces 70 % · Orange Money 30 % » (pourcentages des montants `Cash` + `Orange Money` ; « non précisé » dit à part s'il y en a). Même chose sous « Retraits payés par les boutiques », sans modes. Puis « Activité » : « 12 opérations par semaine » et « Travaille avec 3 boutiques » suivi de la liste de `parBoutique`. Sans mesure dans la période : « Aucun remboursement mesuré sur 30 jours. » `statistiques` à `null` : le bloc ne s'affiche pas. Sur la page patron, la condition d'affichage reste `etat === 'pret' || etat === 'chargementPage'`.

`dureeLisible` : `< 60 000` → « moins d'1 min » ; `< 1 h` → « 42 min » (minutes arrondies vers le bas) ; `< 24 h` → « 1 h 05 », « 2 h » ; sinon « 3 j 4 h », « 3 j ».

- [ ] **Step 1 : écrire les tests qui échouent**

```js
// tc-537 (calcul)
it('[TC-537-01] l’ordre des badges est celui du serveur', () => { expect(ORDRE_BADGES).toEqual(TRANCHES) }) // TRANCHES importé de functions/src/clients/statsClient.js
it('[TC-537-02] dureeLisible', () => {
  expect(dureeLisible(59_999)).toBe("moins d'1 min"); expect(dureeLisible(2_520_000)).toBe('42 min')
  expect(dureeLisible(3_900_000)).toBe('1 h 05'); expect(dureeLisible(7_200_000)).toBe('2 h')
  expect(dureeLisible(273_600_000)).toBe('3 j 4 h'); expect(dureeLisible(259_200_000)).toBe('3 j')
})
// tc-538 (écrans), avec un objet `statistiques` écrit à la main
it('[TC-538-01] 30 jours par défaut, badge du titre', ...)                 // bouton '30 j' aria-pressed, texte 'Bon'
it('[TC-538-02] changer de période change les chiffres, pas le badge', ...)
it('[TC-538-03] modes en pourcentages, Espèces', ...)                     // 'Espèces 70 %' et 'Orange Money 30 %'
it('[TC-538-04] période sans mesure', ...)                                 // 'Aucun remboursement mesuré sur 7 jours.'
it('[TC-538-05] boutiques et rythme', ...)                                 // 'Travaille avec 3 boutiques', '12 opérations par semaine'
it('[TC-538-06] statistiques null : rien', ...)
```

Dans les tests existants : TC-258 vérifie que `statistiques` suit la réponse et repart à `null` au changement de client ; TC-269 remplace ses attentes sur `delai-moyen`, `delai-titre`, `delai-detail` par la présence du bloc ; TC-261 vérifie la présence du bloc dans le panneau.

- [ ] **Step 2 : lancer, vérifier l'échec** — `npx vitest run tests/unit/tc-537-badge-et-durees.test.js tests/components/tc-538-statistiques-client.test.jsx`, FAIL.

- [ ] **Step 3 : écrire les utilitaires et les deux composants, brancher le hook, la page et le panneau** (`DESIGN.md` : jetons existants, tous les états, contraste ; `tabular-nums` sur les chiffres, comme les blocs voisins).

- [ ] **Step 4 : relancer** — `npx vitest related src/hooks/useHistoriqueClient.js src/pages/admin/PatronHistoriqueClient.jsx src/components/clients/HistoriqueClientPanel.jsx src/components/clients/StatistiquesClient.jsx --run`, PASS.

- [ ] **Step 5 : regarder le rendu** — `npm run dev` sur les émulateurs (`scripts/emulateursDev.mjs`), une fiche avec des statistiques posées à la main ; captures à 390 px et 1440 px de la page patron et du panneau.

- [ ] **Step 6 : commit** — `feat(stats): le bloc des statistiques du client (TC-537, TC-538)`

---

### Task 9 : le message WhatsApp, et la fin de la moyenne calculée sur la page

**Files :**
- Modify : `src/utils/ficheWhatsApp.js`, `src/pages/admin/PatronHistoriqueClient.jsx` (appel de `texteFiche`)
- Delete : `src/utils/delaiMoyen.js`, `src/utils/phraseDelai.js`, `tests/unit/tc-268-delai-moyen.test.js`
- Modify : `tests/unit/tc-270-fiche-whatsapp.test.js`

**Interfaces :**
- Consumes : `statistiques` (tâche 6), `LIBELLES_BADGE`, `dureeLisible` (tâche 8).
- Produces : `texteFiche({ client, lignes, statistiques }) → string`.

La ligne du délai devient : `Remboursement (30 j) : Bon — moyenne 42 min sur 18 remboursements.` ; sans badge : `Remboursement (30 j) : aucun remboursement mesuré.` ; `statistiques` à `null` : la ligne est omise. La dernière ligne « Délai calculé sur les opérations déjà chargées… » disparaît. Le lien « Envoyer » garde sa condition (`peutEnvoyerFiche`).

- [ ] **Step 1 : réécrire les attentes de TC-270** pour les trois cas ci-dessus, et vérifier que la réserve « opérations déjà chargées » n'apparaît plus.

- [ ] **Step 2 : lancer** — `npx vitest run tests/unit/tc-270-fiche-whatsapp.test.js`, FAIL.

- [ ] **Step 3 : modifier `texteFiche` et son appel.**

- [ ] **Step 4 : la suppression, selon `AGENTS.md`** — `git grep -n "delaiMoyen\|phraseDelai"` hors `docs/` ne rend que les deux fichiers et TC-268 ; aucun `import(` dynamique ; aucune mention dans `scripts/`, `vite.config.js`, `vitest*.config.js`. Supprimer les trois fichiers.

- [ ] **Step 5 : relancer** — `npx vitest related src/utils/ficheWhatsApp.js src/pages/admin/PatronHistoriqueClient.jsx --run`, PASS.

- [ ] **Step 6 : commit** — `feat(stats): la fiche WhatsApp dit le badge et la moyenne sur 30 jours`

---

### Task 10 : le badge dans le formulaire de transaction

**Files :**
- Modify : `src/services/creditsReseauService.js`, `src/hooks/useCreditsReseau.js`
- Modify : `src/components/transactions/ClientInfoDisplay.jsx`, `src/components/transactions/TransactionForm.jsx` (~l. 153 et 418)
- Test : `tests/components/tc-539-badge-formulaire.test.jsx`
- Modify (tests existants) : `tests/unit/tc-498-credits-reseau-service.test.js`

**Interfaces :**
- Consumes : mode `credits` de la tâche 6 ; `<BadgeRemboursement>` de la tâche 8 ; `businessDateKey` de `src/utils/businessDate.js`.
- Produces :
  - `chargerCreditsReseau({ clientId, codes, sansBadge }) → Promise<{ credits, total, badge?: string|null }>` — `sansBadge: true` envoyé seulement quand il est vrai (l'appel reste `{ mode, clientId, codes }` sinon, comme aujourd'hui) ; `badge` recopié seulement s'il est dans la réponse.
  - `useCreditsReseau(demande)` rend aussi `badge: string|null`.
  - `<ClientInfoDisplay client badge />`.

Règles du hook : une mémoire du poste `clientId → { badge, jour }` (`jour = businessDateKey()`), distincte de la mémoire d'une minute des crédits et jamais vidée par `oublierCreditsReseau`. Badge connu aujourd'hui → l'appel part avec `sansBadge: true` et le hook rend le badge gardé, hors connexion compris. Réponse avec `badge` → gardée. Aucune attente : le badge apparaît quand il arrive.

- [ ] **Step 1 : écrire les tests qui échouent** (sur le modèle de TC-497 : `chargerCreditsReseau` simulé)

```js
it('[TC-539-01] le badge arrive à côté du client', ...)                        // réponse { credits: [], total: 0, badge: 'bon' } → texte 'Remboursement : Bon'
it('[TC-539-02] le même client redésigné le même jour : sansBadge, badge gardé', ...) // 2ᵉ appel reçu avec sansBadge: true, texte toujours là
it('[TC-539-03] hors connexion : le badge du jour reste, aucun appel', ...)
it('[TC-539-04] badge null : rien n’est affiché', ...)
it('[TC-539-05] le formulaire reste utilisable pendant l’attente', ...)       // réponse jamais résolue, bouton de validation actif
```

Dans TC-498 : `sansBadge: true` part quand il est demandé, pas sinon ; `badge` recopié.

- [ ] **Step 2 : lancer, vérifier l'échec** — `npx vitest run tests/components/tc-539-badge-formulaire.test.jsx tests/unit/tc-498-credits-reseau-service.test.js`, FAIL.

- [ ] **Step 3 : modifier le service, le hook, `ClientInfoDisplay` et le passage du badge dans `TransactionForm`.**

- [ ] **Step 4 : relancer** — `npx vitest related src/services/creditsReseauService.js src/hooks/useCreditsReseau.js src/components/transactions/ClientInfoDisplay.jsx src/components/transactions/TransactionForm.jsx --run`, PASS (TC-496, TC-497 compris).

- [ ] **Step 5 : regarder le rendu** — formulaire avec un client désigné, capture à 390 px.

- [ ] **Step 6 : commit** — `feat(stats): le badge de remboursement dans le formulaire (TC-539)`

---

### Task 11 : vérification complète et mode d'emploi du déploiement

**Files :**
- Modify : `docs/deployer-les-functions.md` (une section : l'ordre du §14 de la spec, la commande du script, ses nuits)
- Modify : `docs/rester-dans-le-quota-gratuit.md` (un poste « A7. Les statistiques du client » : les coûts du §12, à remesurer)

- [ ] **Step 1 : suites complètes, une à la fois** — `npm run test:unit`, puis `npm run test:components`, puis `npm run test:functions`, puis `npm run lint` et `npm run build`. Expected : tout PASS ; noter les nombres. Un échec se corrige dans la tâche qui l'a causé, avant d'aller plus loin.

- [ ] **Step 2 : écrire les deux sections de docs.**

- [ ] **Step 3 : relire le diff complet** — `git diff feat/espace-patron...feat/stats-clients --stat`, puis chaque fichier : aucune écriture dans `globalClients`, aucune modification de solde, aucun `console.log` oublié.

- [ ] **Step 4 : commit** — `docs(stats): déployer les statistiques du client, et ce qu'elles coûtent`

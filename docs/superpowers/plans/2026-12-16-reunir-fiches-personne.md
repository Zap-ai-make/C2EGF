# Réunir sur une fiche les SIM d'une même personne — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un script d'administration qui repère les fiches d'une même personne (même identité, ou un numéro personnel en commun), en fait un rapport à valider, réunit les groupes validés et sait les défaire ; et l'historique d'une fiche gardée qui lit ses anciennes fiches.

**Architecture:** la logique pure dans `scripts/lib/reunionFiches.mjs` (clés, groupes, analyse, réunion, rapport), testée sans base. Le script `scripts/reunirFiches.mjs` lit l'annuaire, écrit le rapport, puis fusionne ou annule, une transaction par groupe, avec les quatre verrous et une copie relue. Les gestes sur les SIM passent par `appliquerGeste` (`functions/src/clients/simsFiche.js`), et le journal par la forme d'un `deplacer` de `commandeSim`. `listClientHistory` cherche `clientId in [fiche, ...anciennesFiches]`.

**Tech Stack:** Node ESM, firebase-admin, vitest ; émulateur Firestore `demo-akayis-test` (config `firebase.tests.json` du scratchpad, port 8180).

**Spec:** `docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md`

## Global Constraints

- Jamais d'écriture en production, jamais d'identifiants de production, jamais de déploiement : l'utilisateur lance le script et déploie.
- Tests sur émulateur, projet `demo-akayis-test`, config `firebase.tests.json` du scratchpad (port 8180) ; jamais l'émulateur 8080 de l'utilisateur ; jamais le `.env` (il vise la production) : les tests front passent par `front.sh` du scratchpad.
- Rapport par défaut, aucune écriture en base. Écrire exige `--execute`, `--allow-production`, `AKAYIS_ALLOW_REUNION='true'` et le projectId tapé dans un vrai terminal (comme `scripts/effacerCodesTransfert.mjs`). Refus de la production si `FIRESTORE_EMULATOR_HOST` est défini. Projet ni production ni `demo-*` : refusé.
- Sorties dans `backups/reunion-<AAAAMMJJ-HHMMSS>/` (ignoré par git) : noms, identités et téléphones n'entrent jamais dans le dépôt.
- Seuils : remplissage = 5 fiches ou plus **et** 3 noms ou plus ; 10 SIM au plus (`MAX_SIMS`) ; 3 numéros personnels au plus.
- Aucune opération (`history`, `drafts`) n'est écrite.
- Commandes préfixées `rtk` (sauf `npx firebase emulators:exec`) ; un commit par tâche ; pas de push.

## Review Focus

1. Un groupe enchaîné par un numéro juste sous le seuil (4 fiches, 3 noms) : il se forme, et porte le signal « noms différents » (Task 2, TC-476-09).
2. Une fiche du groupe modifiée entre le rapport et la fusion (une SIM ajoutée par une caissière) : le groupe est sauté, rien n'est écrit (Task 6, TC-477-07).
3. Une fusion relancée après un arrêt au milieu : les groupes faits sont reconnus « déjà faits », sans second journal (Task 6, TC-477-10).
4. Une fiche gardée d'avant les SIM, sans code ni numéro : la première SIM réunie prend sa place, aucune SIM vide ne reste (Task 3, TC-476-17).
5. Un champ « 70 11 22 33 / 76 00 00 01 » dont le second numéro est celui d'une autre fiche : les deux sont groupées (Task 1, TC-476-03).

---

### Task 1: Les clés d'une personne et les groupes

**Files:**
- Create: `scripts/lib/reunionFiches.mjs`
- Test: `tests/unit/tc-476-reunion-fiches.test.js`

**Interfaces:**
- Consumes: `cleNumeroIdentite`, `clesNumerosPersonnels` (`src/utils/agentFields.js`) ; `numerosPersonnelsDe` (`src/utils/simsFiche.js`) ; `nomComplet` (`scripts/lib/doublonsClients.mjs`).
- Produces:
  - `clesPersonne(fiche) -> string[]` : `id:<CLE>` pour l'identité, `tel:<8 chiffres>` pour chaque numéro personnel, sans doublon.
  - `clesDeRemplissage(fiches) -> { exclues: Set<string>, ecartees: Array<{ cle: string, fiches: number, nomsDistincts: number }> }` ; une clé est exclue à 5 fiches et 3 noms (`nomComplet`) ou plus.
  - `grouperPersonnes(fiches, { exclues }) -> Array<{ id: string, fiches: object[] }>` : composantes connexes (union-find) par clé non exclue, de 2 fiches ou plus ; `fiches` triées par `id` ; `id = 'g-' + 8 premiers hexa du sha1 des ids triés joints par ','`. Groupes triés par `id`.
  - Une fiche est `{ id, ...champs }` (l'entrée d'annuaire ou la fiche, plus son id).

- [ ] **Step 1: Write the failing tests**

```js
// TC-476-01 identité et numéros, normalisés
expect(clesPersonne({ numeroIdentite: 'b 1234-5678', numeroPersonnel: '+226 70 11 22 33', autresNumerosPersonnels: ['76000001'] }))
  .toEqual(['id:B12345678', 'tel:70112233', 'tel:76000001'])
// TC-476-02 identité de remplissage ou trop courte : pas de clé
expect(clesPersonne({ numeroIdentite: 'NEANT' })).toEqual([])
expect(clesPersonne({ numeroIdentite: 'B12' })).toEqual([])
// TC-476-03 deux numéros dans une case : chacun est une clé (Review Focus 5)
expect(grouperPersonnes([fiche('a', { numeroPersonnel: '70 11 22 33 / 76 00 00 01' }), fiche('b', { numeroPersonnel: '76000001' })], { exclues: new Set() }).map((g) => g.fiches.map((f) => f.id))).toEqual([['a', 'b']])
// TC-476-04 de proche en proche : a~b par numéro, b~c par identité → un groupe
// TC-476-05 une clé à 5 fiches sous 3 noms est écartée, et nommée ; à 5 fiches sous 2 noms, non
expect(clesDeRemplissage(cinqFichesTroisNoms).ecartees).toEqual([{ cle: 'tel:70000000', fiches: 5, nomsDistincts: 3 }])
// TC-476-06 une fiche seule ne forme pas de groupe ; l'id d'un groupe ne dépend pas de l'ordre des fiches
```

- [ ] **Step 2: Run, expect FAIL** — `rtk npx vitest run --config vitest.config.js tests/unit/tc-476-reunion-fiches.test.js` (par `front.sh`). Expected: FAIL, module introuvable.
- [ ] **Step 3: Implement** les trois fonctions dans `scripts/lib/reunionFiches.mjs` (en-tête de fichier : pourquoi, règle A, renvoi à la spec).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(clients): repérer les fiches d'une même personne (identité, numéro personnel)`

### Task 2: Analyser un groupe — la gardée, les signaux, les blocages, l'empreinte

**Files:**
- Modify: `scripts/lib/reunionFiches.mjs`
- Test: `tests/unit/tc-476-reunion-fiches.test.js`

**Interfaces:**
- Consumes: `simsDe`, `MAX_SIMS` (`functions/src/clients/simsFiche.js`) ; `annotationsDansLeNom`, `nomComplet` (`doublonsClients.mjs`) ; `cleNumeroIdentite`.
- Produces:
  - `choisirGardee(fiches, operations: Map<string, number>) -> string` : le plus d'opérations ; à égalité, le plus petit `createdAt` (ms ; `Timestamp`, `{ _seconds }` ou absent = +∞), puis le plus petit `id`.
  - `analyserGroupe(groupe, { operations, nonTerminees, liaisons }) -> { gardeeId, signaux: string[], blocages: string[] }` ; `nonTerminees: Map<id, number>`, `liaisons: Map<id, Set<compteOxygen>>`.
  - `empreinteFiche(fiche) -> string` : sha1 hexa de `{ nom, prenom, identite: cleNumeroIdentite, numeros: numerosPersonnelsDe triés, sims: simsDe → [id, codeAgent, numeroAgent, registeredStoreId] }`.
- Textes exacts (le rapport les montre) :
  - signaux : `Noms différents`, `Identités différentes : sans doute deux personnes` (placé en tête), `Consigne dans le nom : <nom> (<racines>)`, `Plus de 3 numéros personnels : <en trop>`, `Non terminées sur une fiche à supprimer : <n>` ;
  - blocages : `Plus de 10 SIM (<n>)`, `Une même SIM sur deux fiches : <identifiant>`, `Liaisons Oxygen de comptes différents`.

- [ ] **Step 1: Write the failing tests** — TC-476-07 (la gardée : opérations, puis ancienneté, puis id), TC-476-08 (identités différentes en tête des signaux), TC-476-09 (Review Focus 1 : 4 fiches, 3 noms sur un numéro → groupe formé, signal `Noms différents`), TC-476-10 (consigne `INTERDIT` nommée), TC-476-11 (11 SIM → blocage ; un même code sur deux fiches → blocage), TC-476-12 (deux comptes Oxygen → blocage ; un seul compte sur deux fiches → aucun), TC-476-13 (l'empreinte change avec une SIM ajoutée, pas avec `updatedAt`).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(clients): la fiche gardée, les signaux et les blocages d'un groupe`

### Task 3: Réunir un groupe, en mémoire

**Files:**
- Modify: `scripts/lib/reunionFiches.mjs`
- Test: `tests/unit/tc-476-reunion-fiches.test.js`

**Interfaces:**
- Consumes: `appliquerGeste`, `simsDe`, `identifiantsAgentDe` (`functions/src/clients/simsFiche.js`) ; `numerosPersonnelsDe`, `cleNumeroPersonnel`.
- Produces: `reunirGroupe(fiches, gardeeId, { nouvelId: () => string }) -> { gardee: object, supprimees: string[], deplacements: Array<{ sourceId, sourceSimId, simId, avant, apres, derniere: boolean }>, sansSim: string[], numerosEnTrop: string[] }`
  - `fiches` : données avec `id` ; `gardee` : les données de la fiche gardée, sans `id`.
  - Pour chaque fiche à supprimer (ordre : `createdAt` croissant, puis id), chaque SIM qui a un code ou un numéro, ordre `dateAjout` (jj/mm/aaaa) croissant : `appliquerGeste(source, { action: 'retirer', simId })`, puis `appliquerGeste(gardee, { action: 'ajouter', simId: nouvelId(), sim: { codeAgent, numeroAgent, localite, agentCommercial }, dateAjout: sim.dateAjout }, { boutique: { storeId: sim.registeredStoreId, storeName: sim.registeredStoreName } })`.
  - `derniere` : vrai sur le déplacement qui vide sa fiche. Une fiche sans SIM utile va dans `sansSim`.
  - Personne : champs de la gardée gardés ; `nom`, `prenom`, `numeroIdentite` vides complétés par la plus ancienne autre fiche qui les a ; numéros personnels réunis par clé, l'écriture d'origine gardée, la gardée d'abord : le premier en `numeroPersonnel`, deux au plus en `autresNumerosPersonnels`, le reste dans `numerosEnTrop`.
  - `anciennesFiches` : celles de la gardée, plus les supprimées et leurs propres `anciennesFiches`, sans doublon.
  - Lève l'erreur de `appliquerGeste` telle quelle (`TROP_DE_SIM`…).

- [ ] **Step 1: Write the failing tests** — TC-476-14 (chaque SIM garde sa boutique, sa date, sa localité, son commercial ; la principale de la gardée reste première), TC-476-15 (`deplacements` : `derniere` sur le bon, `avant` = la SIM d'origine), TC-476-16 (numéros réunis : 4 distincts → 3 gardés, 1 en trop ; un même numéro écrit autrement n'est compté qu'une fois), TC-476-17 (Review Focus 4 : gardée sans code ni numéro → la première SIM la remplit, `simsDe(gardee)` n'a aucune SIM vide), TC-476-18 (identité vide complétée ; nom de la gardée jamais remplacé), TC-476-19 (`anciennesFiches` cumulées), TC-476-20 (une fiche sans SIM : dans `sansSim` et `supprimees`, aucun déplacement).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(clients): réunir en mémoire les SIM et la personne d'un groupe`

### Task 4: Le rapport et ses validations

**Files:**
- Modify: `scripts/lib/reunionFiches.mjs`
- Test: `tests/unit/tc-476-reunion-fiches.test.js`

**Interfaces:**
- Produces:
  - `COLONNES_RAPPORT = ['groupe', 'fiche', 'gardee', 'nom', 'prenom', 'identite', 'numerosPersonnels', 'sims', 'boutique', 'operations', 'nonTerminees', 'liaisons', 'signaux', 'valider']`
  - `rapportCsv(groupesAnalyses) -> string` : BOM UTF-8, `;`, une ligne par fiche, la gardée d'abord ; `gardee` = `oui`/vide ; `signaux` = signaux puis `BLOQUÉ : <blocage>`, joints par ` | ` ; `valider` vide. Champ contenant `;`, `"` ou un saut de ligne : entre guillemets, `"` doublé. Une valeur qui commence par `=`, `+`, `-`, `@` est préfixée d'une apostrophe (Excel).
  - `ecartesCsv(ecartees) -> string` : `cle;fiches;nomsDistincts`.
  - `groupesValides(csv) -> Set<string>` : les `groupe` dont la ligne `gardee = oui` a `valider` égal à `oui` (casse et espaces ignorés).
  - `groupesAnalyses` : `Array<{ id, fiches, gardeeId, signaux, blocages, operations, nonTerminees, liaisons }>`.

- [ ] **Step 1: Write the failing tests** — TC-476-21 (en-tête exact, BOM, la gardée d'abord), TC-476-22 (un nom avec `;` et `"` relu intact ; `=SOMME(1)` préfixé), TC-476-23 (`groupesValides` : `OUI ` validé, `oui` sur une ligne non gardée ignoré, vide ignoré), TC-476-24 (un groupe bloqué montre `BLOQUÉ : …`).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** (lecture CSV : découpage qui respecte les guillemets ; pas de dépendance nouvelle).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(clients): le rapport de réunion et ses validations`

### Task 5: Le script — le rapport, sur l'émulateur

**Files:**
- Create: `scripts/reunirFiches.mjs`
- Test: `tests/functions/tc-477-reunir-fiches-script.test.js`

**Interfaces:**
- Consumes: Tasks 1-4 ; `COLLECTION_ANNUAIRE`, `DOC_ETAT`, `construireTranches` (`functions/src/clients/annuaireClients.js`) ; le bloc d'identifiants et de verrous de `scripts/effacerCodesTransfert.mjs` (`resolveResetProject` avec `operation: 'Réunion des fiches'`, `variable: 'AKAYIS_ALLOW_REUNION'`).
- Produces: la commande `node scripts/reunirFiches.mjs [--sortie=<dossier>]` ; dossier par défaut `backups/reunion-<AAAAMMJJ-HHMMSS>` ; fichiers `groupes.csv`, `ecartes.csv`, `groupes.json` = `Array<{ id, gardeeId, bloque: boolean, fiches: Array<{ id, empreinte }> }>` ; le chemin du dossier imprimé sur une ligne `Dossier : <chemin>`.
- Lectures : `annuaireClients` (refus si `DOC_ETAT` absent ou incomplet : « Annuaire incomplet : le reconstruire d'abord ») ; pour les fiches des groupes seulement : `collectionGroup('history')` et `collectionGroup('drafts')` `where('clientId','==',id).count()` — `operations` = les deux, `nonTerminees` = les drafts ; `liaisonsOxygen` `where('clientId','in', paquet de 30)`, actives = `finLe == null` filtré en mémoire.
- Résumé au terminal : `Groupes : <n> (dont <b> bloqués) · fiches à supprimer : <s> · clés écartées : <e>`, puis une ligne par raison de blocage avec son compte.

- [ ] **Step 1: Write the failing tests** (émulateur ; annuaire semé par `construireTranches` ; script lancé par `spawnSync` comme TC-466-E, `--sortie` dans un dossier temporaire) — TC-477-01 (rapport : deux groupes attendus, une fiche seule absente ; `groupes.json` a les empreintes ; aucune écriture en base : `globalClients` et `journalSims` inchangés), TC-477-02 (le numéro de remplissage est dans `ecartes.csv`, et ses fiches ne sont pas groupées par lui), TC-477-03 (la gardée est celle qui a le plus d'opérations), TC-477-04 (annuaire sans `_etat` : sortie 1, message nommé).
- [ ] **Step 2: Run, expect FAIL** — `npx firebase emulators:exec --config <scratchpad>/firebase.tests.json --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-477-reunir-fiches-script.test.js"`.
- [ ] **Step 3: Implement** le mode rapport (en-tête de fichier : aperçu par défaut, les quatre verrous, usage).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(clients): le script de réunion — le rapport`

### Task 6: Le script — la fusion

**Files:**
- Modify: `scripts/reunirFiches.mjs`
- Test: `tests/functions/tc-477-reunir-fiches-script.test.js`

**Interfaces:**
- Consumes: Tasks 1-5 ; `NdjsonWriter`, `readNdjson`, `serializeValue` (`scripts/lib/firestoreBackup.mjs`) ; `COLLECTION_JOURNAL_SIMS` ; `identifiantsAgentDe`.
- Produces: `node scripts/reunirFiches.mjs --execute --rapport=<dossier>` ; dans le dossier : `copie.ndjson` (une ligne par groupe : `{ groupe, fiches: [{ id, donnees }] }`, avant toute écriture, relue et comparée) et `fusion.ndjson` (une ligne par groupe fusionné : `{ groupe, gardeeId, empreinte, supprimees, journal: string[] }`).
- Journal : id `reunion-<lot>-<groupe>-<n>` (`lot` = nom du dossier, `n` = rang du déplacement) ; champs `commandeId` (= id), `action: 'deplacer'`, `clientId` (gardée), `sourceId`, `simId`, `sourceSimId`, `avant`, `apres`, `identifiants`, `ficheSupprimee` (sur `derniere`), `storeId`/`storeName` (ceux de la SIM), `uid: 'script'`, `role: 'script'`, `heure`, `resultat: { success: true, clientId, simId, sourceId, sourceSupprimee }`, `motif: 'reunion'`, `lot`. Une fiche `sansSim` : `reunion-<lot>-<groupe>-s<k>`, `action: 'reunir'`, `ficheSupprimee`.
- Ordre, par groupe validé et non bloqué : relire les fiches et comparer les empreintes (sinon « sauté : <fiche> a changé depuis le rapport ») ; demandes `en_attente` (une requête par boutique sur `clients/{storeId}/demandesAgent`, filtrées par `clientId` des fiches à supprimer) ; aucune sous-collection (`listCollections`) ; puis, une fois pour tous les groupes retenus, écrire `copie.ndjson`, la relire, comparer (écart → abandon de tout) ; puis une transaction par groupe : relire, `reunirGroupe`, contrôle de doublon hors groupe (`codeAgent`, `numeroAgent`, `orange` `==` et `identifiantsAgent array-contains`, comme `refuserDoublons`), supprimer, écrire la gardée (`updatedAt`), écrire le journal ; après le commit, ajouter la ligne de `fusion.ndjson`. Groupe déjà fait (journal `-0` présent) : « déjà fait », rien d'écrit. À la fin : `Fusionnés : <f> · sautés : <s> · abandonnés : <a> · déjà faits : <d>`, puis une ligne par groupe non fusionné avec sa raison.

- [ ] **Step 1: Write the failing tests** — TC-477-05 (fusion d'un groupe validé : une fiche reste, ses SIM portent leurs boutiques et dates, `anciennesFiches`, les autres supprimées, journal `deplacer` lu par `departsDuJournal` pour chaque fiche supprimée), TC-477-06 (un groupe non validé ou bloqué : intact), TC-477-07 (Review Focus 2 : une SIM ajoutée à une fiche du groupe après le rapport → sauté, rien d'écrit), TC-477-08 (une demande `en_attente` sur une fiche à supprimer → sauté), TC-477-09 (une SIM du groupe aussi portée par une fiche hors groupe → groupe abandonné, rien d'écrit), TC-477-10 (Review Focus 3 : relancé → « déjà fait », journal inchangé), TC-477-11 (`copie.ndjson` contient chaque fiche du groupe, telle qu'avant), TC-477-12 (production + `--execute` sans la variable : sortie 1, message nommant `AKAYIS_ALLOW_REUNION`, rien lu ; production avec `FIRESTORE_EMULATOR_HOST` : refus).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS** (TC-477 entier).
- [ ] **Step 5: Commit** — `feat(clients): le script de réunion — la fusion, groupe par groupe`

### Task 7: Le script — l'annulation, et sa documentation

**Files:**
- Modify: `scripts/reunirFiches.mjs`, `docs/purifier-les-clients.md` (une section « Réunir les fiches d'une même personne » : pourquoi, la règle, les commandes, les verrous, l'annulation, ce que le rapport signale)
- Test: `tests/functions/tc-477-reunir-fiches-script.test.js`

**Interfaces:**
- Produces: `node scripts/reunirFiches.mjs --annuler=<dossier> [--execute --allow-production]` ; aperçu sans `--execute` (ce qui serait défait, ce qui serait sauté) ; journal `annulation-<lot>-<groupe>-<n>`, `action: 'deplacer'` de la gardée vers la fiche recréée, `motif: 'annulation'`.
- Par groupe de `fusion.ndjson` : transaction ; la gardée doit avoir l'empreinte notée, et aucune supprimée ne doit exister ; sinon « sauté : <raison> ». Puis la gardée reprend ses données de `copie.ndjson` (revivifiées), les supprimées sont recréées.

- [ ] **Step 1: Write the failing tests** — TC-477-13 (annulée : les fiches d'avant, à l'identique des données de la copie hors `updatedAt`), TC-477-14 (la gardée modifiée depuis la fusion → sautée, rien d'écrit), TC-477-15 (aperçu : rien d'écrit), TC-477-16 (journal `annulation-…` lu par `departsDuJournal` de la gardée).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**, puis la section de `docs/purifier-les-clients.md`.
- [ ] **Step 4: Run, expect PASS** (TC-477 entier, TC-476).
- [ ] **Step 5: Commit** — `feat(clients): défaire une réunion de fiches`

### Task 8: L'historique de la fiche gardée lit ses anciennes fiches

**Files:**
- Modify: `functions/src/clients/listClientHistory.js` ; `firestore.indexes.json` si l'émulateur ou la doc l'exigent ; `docs/deployer-les-functions.md` (§23 : `listClientHistory` à déployer AVANT la première fusion ; l'ordre de la spec ; le script)
- Test: `tests/functions/tc-478-historique-anciennes-fiches.test.js`

**Interfaces:**
- Produces: `listClientHistoryHandler` inchangé en signature. Il lit `globalClients/{clientId}` ; `ids = [clientId, ...anciennesFiches]` (30 au plus, chaînes non vides) ; une seule fiche → les requêtes d'aujourd'hui (`==`), à l'identique ; sinon `where('clientId', 'in', ids)` dans les cinq requêtes (page, non terminées, deux totaux, compte par boutique). Fiche absente → comme aujourd'hui.

- [ ] **Step 1: Write the failing tests** — TC-478-01 (fiche gardée : les opérations des anciennes fiches dans la page et les totaux), TC-478-02 (pagination par curseur à travers les deux fiches : chaque opération une fois, dans l'ordre), TC-478-03 (non terminées d'une ancienne fiche : comptées), TC-478-04 (fiche sans `anciennesFiches` : réponse identique à avant — TC-256 reste vert).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**, puis le §23.
- [ ] **Step 4: Run, expect PASS** — TC-478, TC-256, TC-464.
- [ ] **Step 5: Commit** — `feat(clients): l'historique d'une fiche réunie lit ses anciennes fiches`

---

## Fin

- Suites : functions sur l'émulateur, unit et composants par `front.sh` (`--maxWorkers=2`), lint, `check:audit`, `check:secrets`.
- Relecture indépendante de toute la branche (Opus), puis une passe de correction.
- Rien n'est poussé sans le « oui » de l'utilisateur ; `listClientHistory` se déploie par lui ; le rapport, la fusion et l'annulation se lancent par lui.

---

## Revue

### Décisions prises en route

- **Task 6 — une copie par lancement** (`copie-<horodatage>.ndjson`) au lieu d'un seul `copie.ndjson` : `NdjsonWriter` refuse d'écraser, et une relance ne doit jamais effacer la copie d'avant une première fusion.
- **Task 6 — une marque par groupe** (`journalSims/reunion-<lot>-<groupe>`, action `reunir`) au lieu de tester `-0` : un groupe dont les autres fiches n'ont aucune SIM n'aurait pas de `-0`. `departsDuJournal` l'ignore.
- **Task 7 — l'annulation compare le document entier de la gardée** (hors `updatedAt`), pas seulement l'empreinte du rapport : une localité corrigée après la fusion serait sinon effacée sans un mot.
- **Revue de sécurité automatique** — les liaisons Oxygen sont relues à la fusion (avant la copie, puis dans la transaction) : une liaison d'un autre compte créée depuis le rapport aurait passé (7bbf056, TC-477-17).
- **Le guide de déploiement** : §24, les §22 et §23 étant pris sur `feat/espace-patron` (tableau de bord, crédit dans le réseau).

### Relecture indépendante (Opus, 16 décembre)

Verdict : avec corrections. Aucun critique ; quatre importants et dix mineurs, **tous corrigés**.

| Constat | Correction | Commit | Test |
|---|---|---|---|
| I1 — un arrêt après le commit (ou une réponse perdue rejouée) rendait un groupe impossible à défaire | La marque porte la copie, le document écrit, les supprimées, le journal ; l'annulation lit les marques du lot en base | d05986a | TC-477-18 |
| I2 — « NEANT », le remplissage ou « 76112233 (mari) » repris dans les numéros personnels | D'une autre fiche, seuls les numéros à clé non écartée et à la forme des règles ; `groupes.json` porte les clés écartées | e1508d5 | TC-476-26 |
| I3 — une identité « NEANT » sur la gardée n'était jamais complétée | Vide au sens de `cleNumeroIdentite` ; complétée par une vraie, jamais par une écartée | e1508d5 | TC-476-27 |
| I4 — un code « 70-12-34-56 » faisait échouer le groupe à la fusion | Chiffres seuls, comme `deplacerSim` ; le rapport essaie la réunion et bloque « Fusion impossible : … » | e1508d5 | TC-476-28, 29 |
| M1 — une modification entre la copie et la transaction n'aurait pas été défaite | Empreinte du document de chaque fiche comparée dans la transaction | d05986a | — (lecture) |
| M2 — l'heure du poste | `FieldValue.serverTimestamp()` | d05986a | TC-477 |
| M3 — l'annulation ne disait pas ce qui avait changé | Les champs changés, sans leurs valeurs | d05986a | TC-476-34, TC-477-14 |
| M4 — la colonne « gardee » déplacée dans le tableur était ignorée | `lireValidations` ; le groupe est sauté en le disant | e1508d5, d05986a | TC-476-33, TC-477-19 |
| M5 — un `clientId` avec « / » faisait planter `listClientHistory` | Refus net `INVALID_CLIENT_ID` | 6881730 | TC-478-05 |
| M6 — plus de 30 fiches dépassaient le `in` | Bloqué au rapport ; abandonné si la gardée a déjà trop d'anciennes | e1508d5, d05986a | TC-476-30 |
| M7 — un numéro de SIM au terminal | Message sans la SIM | d05986a | TC-477-09 |
| M8 — un groupe annulé disait « déjà fait » | « annulé depuis : refaire un rapport » | d05986a | TC-477-20 |
| M9 — une identité écartée faisait « Identités différentes » | Clés écartées ignorées | e1508d5 | TC-476-31 |
| M10 — aucune alerte pour une liaison active sur une fiche à supprimer | Signal « Liaison Oxygen active sur une fiche à supprimer » | e1508d5 | TC-476-32 |
| Tests de bout en bout manquants | Cas complet (gardée sans code, fiche à plusieurs SIM, fiche sans SIM, code à tirets, un même compte Oxygen sur deux fiches), sous-collection, supprimée recréée | d05986a | TC-477-21 à 23 |

**Vérifié à la lecture (la spec le demandait au constructeur)** : une opération d'une fiche supprimée reste modifiable et encaissable. Le formulaire reprend la copie du client gardée sur l'opération (`editingTransaction.client`) ; le serveur ne relit la fiche que pour accepter une demande d'agent, et la fusion saute justement ces groupes. TC-447-09 couvre déjà le remboursement d'un ancien crédit d'une fiche supprimée.

**Non tranché par la relecture, et maintenu** : liaisons des fiches supprimées actives (plan 6) ; aucun signal à Oxygen (spec) ; demandes en attente non relues dans la transaction (la fusion se lance caisses fermées) ; codes Moov/Telecel/Coris/Sank non repris (C2EGF n'a qu'Orange ; ils restent dans la copie et le journal) ; « 70112233 76000001 » sans séparateur = une clé (comme l'écran) ; un doublon hors groupe écrit avec espaces et sans `identifiantsAgent` échappe au `==` (comme `refuserDoublons`) ; pas de `fsync` de la copie.

**Réponses de l'utilisateur (16 décembre)** aux deux questions de la relecture :
1. La gardée reste la fiche qui a le plus d'opérations, même quand la liaison Oxygen active est sur une autre fiche : aucun changement (le signal M10 reste).
2. Un groupe qui cumule « Identités différentes » et une liaison Oxygen active se **signale**, sans bloquer : un signal dédié, en tête du groupe, où que soit la liaison (TC-476-35, 36).

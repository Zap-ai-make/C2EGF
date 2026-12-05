# Fiche à plusieurs SIM, plan 4 — la part CRM des contrats Oxygen v6 et v11 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le point d'entrée Oxygen et la caisse parlent liaison v6 (§10) et demande v11 (§12) : une liaison par fiche avec toutes ses SIM, la SIM de chaque demande, et qui la fait.

**Architecture:** Un module pur `functions/src/oxygen/simsOxygen.js` décide (codes d'une fiche, clés du verrou, SIM d'un code ou d'une ligne, même nom). `pointEntreeOxygen.js` l'applique à `relier`, `rechercher`, `lireActivite` et aux trois demandes ; `storeTransactionCommand.js` recopie la SIM et le demandeur à l'acceptation ; la caisse affiche une étiquette à côté du nom de l'agent. Tout s'appuie sur le modèle du plan 1 (`sims`, `identifiantsAgent`, `simsDe`).

**Tech Stack:** Node 22 (Cloud Functions v2, Admin SDK), React 19, Vitest (jsdom ; émulateur Firestore `demo-akayis-test`).

**Spec:** `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md`, section « La part CRM du contrat liaison-agent v6 ». Contrats : `C:\dev\oxygen\docs\contrats\liaison-agent.md` §10, `demande-operation.md` §12 (commit f2680b7), avec les corrections A à D envoyées le 2026-12-05.

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer les commandes par `rtk` (les tests : `rtk proxy npx vitest …`).
- `FN <fichier>` désigne un seul fichier de tests des functions sur l'émulateur : `rtk proxy npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js <fichier>"` (`npm run test:functions -- <fichier>` ne transmet pas le fichier à vitest).
- Tests sur émulateur `demo-*` seulement ; jamais d'identifiants ni d'écriture de production ; aucun déploiement, aucun `git push`.
- Les fichiers de `functions/` n'importent rien de `src/`.
- Un refus métier part en 200 `{ ok: false, raison }` ; une forme fausse en 400 (`invalide(...)`). Un champ d'entrée inconnu reste refusé (`validerCles`).
- Identifiants comparés en chiffres seuls (`chiffres` de `liaison.js`).
- Raisons nouvelles, exactement : `autre_nom`, `fiche_double`, `liaison_remplacee`, `code_inconnu`.
- `codes` en entrée : 1 à 20, chacun `FORMAT_IDENTIFIANT`. `pointDeVente` : texte de 1 à 40 caractères après nettoyage des espaces. `demandeur` : clés exactement `compte`, `personne`, `nom`, `titre` ; `compte`/`personne` au `FORMAT_COMPTE` ; `nom` de 1 à 80 caractères après nettoyage ; `titre` ∈ `['Gérante', 'Gérant', 'Patron']`.
- Même nom : nom avec nom, prénom avec prénom ; espaces rognés et compactés, casse ignorée (`toLocaleUpperCase('fr-FR')`) ; les accents COMPTENT.
- `demandeur` et `pointDeVente` ne vont dans aucun journal (`auditLogs`, `journalLiaisonsOxygen`, journaux d'erreur).
- À la caisse : « Patron », ou « {nom} · {titre} ». Jamais le point de vente.
- Messages courts pour la caissière (mémoire « Caissières : local d'abord, messages courts »).

## Review Focus

1. **Une page suivante d'un premier remplissage parti avec `depuis`** ne doit pas redescendre sous `depuis` : le curseur `creation` emporte la borne (`debutMs`). Test en Task 3 (TC-435-05).
2. **Une fiche ancienne, sans `sims`, tout dans `orange`** : `codes` vaut `[{ code: '7654321' }]`, une demande sans `code` marche comme aujourd'hui, et une demande avec ce code aussi. Tests en Task 1 (TC-433-02) et Task 4 (TC-436-03).
3. **Le compte a une liaison active sur une fiche supprimée depuis** : `relier` passe, sans `autre_nom`. Test en Task 2 (TC-434-07).
4. **Une Non terminée née d'une demande, rouverte ou validée ensuite**, garde `demandeur` et `pointDeVente`. Test en Task 5 (TC-437-05).
5. **Un `demandeur` mal formé** (titre hors liste, nom de 81 caractères, clé en plus) est une panne d'appelant, 400, et rien n'est écrit. Test en Task 4 (TC-436-06).

---

### Task 1: Le module pur `simsOxygen.js`

**Files:**
- Create: `functions/src/oxygen/simsOxygen.js`
- Test: `tests/unit/tc-433-sims-oxygen.test.js`

**Interfaces:**
- Consumes: `simsDe`, `ID_SIM_PRINCIPALE` (`functions/src/clients/simsFiche.js`) ; `chiffres` (`functions/src/oxygen/liaison.js`).
- Produces :
  - `codesDeFiche(fiche) → Array<{ code?: string, numero?: string }>` — toutes les SIM, principale en premier, chiffres seuls, une SIM sans aucun des deux omise.
  - `clesVerrouDe(clientId: string, fiche) → string[]` — `[clientId, ...identifiants en chiffres seuls, sans doublon]`.
  - `simDeCode(fiche, code: string) → sim | null` — la SIM dont `codeAgent` ou `numeroAgent` vaut `code` en chiffres seuls.
  - `simDeLigne(fiche, codeLigne: string) → sim | null` — `simDeCode`, à défaut la principale (`simsDe(fiche)[0] ?? null`).
  - `codeDeSim(sim) → string` — `codeAgent || numeroAgent`, tel que la fiche le porte (c'est ce que porte `orange`, donc le `code` d'une opération).
  - `memeNom(a, b) → boolean` — `a`, `b` : fiches (`nom`, `prenom`).
  - `refusDeNom(fiche, autresFiches: object[]) → 'autre_nom' | 'fiche_double' | null` — `autre_nom` si l'une est à un autre nom, sinon `fiche_double` s'il y en a, sinon `null`.

- [ ] **Step 1: Write the failing tests** (`tests/unit/tc-433-sims-oxygen.test.js`)

```js
const MULTI = { nom: 'OUEDRAOGO', prenom: 'Awa', sims: [
  { id: 'principale', codeAgent: '1234567', numeroAgent: '70112233' },
  { id: 's2', codeAgent: '', numeroAgent: '76445566' },
  { id: 's3', codeAgent: '4082311', numeroAgent: '' },
] }
it('[TC-433-01] codesDeFiche : toutes les SIM, principale en premier, code ou numéro', () => {
  expect(codesDeFiche(MULTI)).toEqual([{ code: '1234567', numero: '70112233' }, { numero: '76445566' }, { code: '4082311' }])
})
it('[TC-433-02] une fiche ancienne, tout dans orange : un code, ou un numéro à 8 chiffres', () => {
  expect(codesDeFiche({ orange: '7654321' })).toEqual([{ code: '7654321' }])
  expect(codesDeFiche({ orange: '70 11 22 33' })).toEqual([{ numero: '70112233' }])
  expect(codesDeFiche({ codeAgent: '', numeroAgent: '' })).toEqual([])
})
it('[TC-433-03] clesVerrouDe : la fiche, puis chaque identifiant une fois', () => {
  expect(clesVerrouDe('f1', MULTI)).toEqual(['f1', '1234567', '70112233', '76445566', '4082311'])
  expect(clesVerrouDe('f2', { codeAgent: '123 4567', numeroAgent: '1234567' })).toEqual(['f2', '1234567'])
})
it('[TC-433-04] simDeCode : par code ou par numéro, en chiffres seuls ; sinon null', () => {
  expect(simDeCode(MULTI, '76445566').id).toBe('s2')
  expect(simDeCode(MULTI, '408 2311').id).toBe('s3')
  expect(simDeCode(MULTI, '9999999')).toBeNull()
  expect(simDeCode(MULTI, '')).toBeNull()
})
it('[TC-433-05] simDeLigne : un code qui n’est à aucune SIM compte à la principale', () => {
  expect(simDeLigne(MULTI, '4082311').id).toBe('s3')
  expect(simDeLigne(MULTI, '5550000').id).toBe('principale')
  expect(simDeLigne(MULTI, '').id).toBe('principale')
  expect(simDeLigne(null, '1')).toBeNull()
})
it('[TC-433-06] codeDeSim : le code agent, à défaut le numéro', () => {
  expect(codeDeSim(MULTI.sims[0])).toBe('1234567')
  expect(codeDeSim(MULTI.sims[1])).toBe('76445566')
})
it('[TC-433-07] memeNom : casse et espaces ignorés, accents comptés, nom avec nom', () => {
  expect(memeNom({ nom: 'Ouedraogo ', prenom: 'awa' }, { nom: 'OUEDRAOGO', prenom: ' Awa' })).toBe(true)
  expect(memeNom({ nom: 'KABORE  Issa', prenom: 'Ali' }, { nom: 'kabore issa', prenom: 'ALI' })).toBe(true)
  expect(memeNom({ nom: 'TRAORÉ', prenom: 'Moussa' }, { nom: 'TRAORE', prenom: 'Moussa' })).toBe(false)
  expect(memeNom({ nom: 'Moussa', prenom: 'TRAORE' }, { nom: 'TRAORE', prenom: 'Moussa' })).toBe(false)
})
it('[TC-433-08] refusDeNom : autre_nom l’emporte sur fiche_double ; aucune autre fiche, null', () => {
  const awa = { nom: 'OUEDRAOGO', prenom: 'Awa' }
  expect(refusDeNom(awa, [])).toBeNull()
  expect(refusDeNom(awa, [{ nom: 'ouedraogo', prenom: 'AWA' }])).toBe('fiche_double')
  expect(refusDeNom(awa, [{ nom: 'OUEDRAOGO', prenom: 'Awa' }, { nom: 'KABORE', prenom: 'Issa' }])).toBe('autre_nom')
})
```

- [ ] **Step 2: Run, verify they fail** — `rtk proxy npx vitest run --config vitest.config.js tests/unit/tc-433-sims-oxygen.test.js` → FAIL, module introuvable.
- [ ] **Step 3: Implement `functions/src/oxygen/simsOxygen.js`** — en-tête comme `liaison.js` (PUR, contrat v6 §10 / v11 §12, « ne peut rien importer de `src/` »). `memeNom` compare `nomPropre(x).toLocaleUpperCase('fr-FR')` champ par champ, sans `normalize('NFD')`.
- [ ] **Step 4: Run, verify they pass** — même commande → 8/8.
- [ ] **Step 5: Commit** — `rtk git add functions/src/oxygen/simsOxygen.js tests/unit/tc-433-sims-oxygen.test.js` ; `rtk git commit -m "feat(oxygen): les SIM d'une fiche vues par la liaison v6 (module pur)"`.

---

### Task 2: `relier` et `rechercher` en v6

**Files:**
- Modify: `functions/src/oxygen/pointEntreeOxygen.js` (`fichesPortant` l.172, `rechercher` l.221, `relier` l.242, en-tête « version 5 » → « versions 5 et 6 »)
- Modify: `firestore.indexes.json` (index composite `liaisonsOxygen` : `clesVerrou` CONTAINS + `finLe` ASCENDING, portée COLLECTION)
- Modify: `tests/unit/tc-379-index-liaison-oxygen.test.js` (TC-379-05 : le composite `clesVerrou` ; TC-379-04 gagne `['globalClients', 'identifiantsAgent']` dans sa liste sans override)
- Modify: `tests/functions/tc-377-liaison-oxygen.test.js` (réponses exactes de `relier` : `codes` en plus)
- Test: `tests/functions/tc-434-relier-v6.test.js`

**Interfaces:**
- Consumes: Task 1 (`codesDeFiche`, `clesVerrouDe`, `refusDeNom`).
- Produces: une liaison neuve porte `clesVerrou: string[]` EN PLUS de `cleVerrou` ; `relier` rend `codes`, rejeu compris (dans `resultat`).

- [ ] **Step 1: Write the failing tests** (`tc-434`, fixtures de TC-377 : `generer`, `relier`, `actives`, `journal` ; fiche multi-SIM `f-multi` : `nom 'OUEDRAOGO', prenom 'Awa', codeAgent '1234567', numeroAgent '70112233', orange '1234567', sims [principale 1234567/70112233, s2 ''/76445566], identifiantsAgent ['1234567','70112233','76445566']`)
  - `[TC-434-01]` `rechercher` trouve `f-multi` par `76445566` (SIM non principale) et ne rend que `{ trouve: true, distributeurId, nom }`.
  - `[TC-434-02]` `relier('76445566', code)` relie à `f-multi` ; la réponse vaut `{ ok, liaison, nom: 'C2EGF', prenomAgent: 'Awa', nomAgent: 'OUEDRAOGO', codes: [{ code: '1234567', numero: '70112233' }, { numero: '76445566' }] }` ; la liaison porte `clesVerrou: ['f-multi','1234567','70112233','76445566']` et `cleVerrou: '1234567'`.
  - `[TC-434-03]` le rejeu (même code, même compte) rend la même réponse, `codes` compris.
  - `[TC-434-04]` verrou : une liaison active d'un autre compte qui porte `clesVerrou` contenant `'76445566'` sur une AUTRE fiche est fermée (`fermeePar` = la nouvelle), `ancienCompte` rendu.
  - `[TC-434-05]` `autre_nom` : `cpt-1` relié à `f-ancien` (KABORE) tente `f-multi` → `{ ok: false, raison: 'autre_nom' }` ; le code de `f-multi` n'est PAS consommé (`utiliseLe` absent, `echecs` inchangé) et se relie ensuite par un autre compte.
  - `[TC-434-06]` `fiche_double` : `cpt-1` relié à `f-awa` (OUEDRAOGO Awa) tente `f-multi` (même nom) → `fiche_double`, code non consommé.
  - `[TC-434-07]` la liaison active de `cpt-1` vise une fiche supprimée depuis → `relier` passe (Review Focus 3).
  - `[TC-434-08]` un mauvais code reste `code_incorrect` (un échec compté), jamais `autre_nom` : le nom ne se juge qu'une fois le code bon.
  - `[TC-379-05]` `firestore.indexes.json` déclare `liaisonsOxygen` : `[{ fieldPath: 'clesVerrou', arrayConfig: 'CONTAINS' }, { fieldPath: 'finLe', order: 'ASCENDING' }]`, `queryScope: 'COLLECTION'`.
- [ ] **Step 2: Run, verify they fail** — `FN tests/functions/tc-434-relier-v6.test.js` puis `rtk proxy npx vitest run --config vitest.config.js tests/unit/tc-379-index-liaison-oxygen.test.js` → FAIL (codes absents, raisons absentes, index absent).
- [ ] **Step 3: Implement**
  - `fichesPortant` et `rechercher` : une quatrième requête `where('identifiantsAgent', 'array-contains', identifiant)` (dans `rechercher`, après les trois champs, `limit(1)`).
  - `relier`, après `retenue` acceptée et avant toute écriture : lire les liaisons actives du compte (`compteOxygen ==`, `finLe == null`), garder celles d'une autre fiche, lire ces fiches (`t.getAll`), ignorer celles qui n'existent plus ; `refusDeNom(fiche.data(), autres)` non nul → `return { ok: false, raison }` sans écrire.
  - Verrou : aux deux requêtes d'aujourd'hui s'ajoute `where('clesVerrou', 'array-contains-any', cles).where('finLe', '==', null)`, `cles = clesVerrouDe(fiche.id, fiche.data())`. La nouvelle liaison porte `clesVerrou: cles`.
  - `resultat` gagne `codes: codesDeFiche(fiche.data())`.
- [ ] **Step 4: Run, verify they pass** — TC-434, TC-379, puis TC-377 en entier ; les cas de TC-377 qui comparent la réponse exacte de `relier` gagnent `codes` ; un cas où un même compte relie deux fiches de noms différents attend désormais `autre_nom` (le noter au registre).
- [ ] **Step 5: Commit** — `feat(oxygen): relier v6 — codes de la fiche, autre_nom et fiche_double, verrou par fiche`.

---

### Task 3: `lireActivite` en v6, et `liaison_remplacee` partout

**Files:**
- Modify: `functions/src/oxygen/pointEntreeOxygen.js` (`validerCurseurActivite`, `lirePage`, `traceDuReglement`, `rembSiegeRendu`, `lireActivite`, `listerBoutiques`, `demander`, `contexteDuRemboursement`, `etatDemande`, `annuler`, `lireDemandes`)
- Test: `tests/functions/tc-435-activite-v6.test.js`

**Interfaces:**
- Consumes: Task 1 (`codesDeFiche`, `simDeCode`, `simDeLigne`).
- Produces: `async function remplacementDe(lecteur, db, liaison, compteOxygen) → { ok: false, raison: 'liaison_remplacee', remplaceePar } | null` (`lecteur` : la transaction ou `db`) — Task 4 l'utilise aussi.

- [ ] **Step 1: Write the failing tests** (fixtures de TC-377 ; `f-multi` comme en Task 2 ; lignes `history` et `drafts` de `store-a` aux codes `1234567`, `76445566`, `5550000` (code corrigé depuis) et sans code)
  - `[TC-435-01]` première page d'une liaison active : `codes` rendu (même valeur que `relier`) ; liaison fermée : pas de `codes`.
  - `[TC-435-02]` `codes: ['76445566']` : seules les lignes et non terminées de `s2` ; `codes: ['70112233']` (numéro de la principale) : lignes `1234567`, `5550000` et sans code.
  - `[TC-435-03]` un code qui n'est pas sur la fiche ne rend aucune ligne, `ok: true`.
  - `[TC-435-04]` `codes: []`, 21 codes, ou un code `'12a'` → 400.
  - `[TC-435-05]` `depuis` : le premier remplissage ne rend que les lignes `createdAt ≥ depuis` ; avec `PAGE_ACTIVITE + 1` lignes après `depuis` et d'autres avant, la page suivante (curseur rendu, sans `depuis`) ne rend aucune ligne d'avant `depuis` (Review Focus 1).
  - `[TC-435-06]` `depuis` avec un curseur → 400.
  - `[TC-435-07]` une ligne qui porte `pointDeVente` et `demandeur` les rend ; une tranche de `reglements` qui porte `demandeur` le rend ; une ligne saisie à la caisse n'a ni l'un ni l'autre.
  - `[TC-435-08]` liaison `L-old` fermée avec `remplaceePar: 'L-new'`, `L-new` au même compte : `lireActivite`, `listerBoutiques`, `demander`, `etatDemande`, `annuler`, `lireDemandes` répondent `{ ok: false, raison: 'liaison_remplacee', remplaceePar: 'L-new' }` en 200.
  - `[TC-435-09]` `L-new` à un AUTRE compte : comportement d'aujourd'hui (`lireActivite` relit son passé ; `demander` → `liaison_fermee`).
- [ ] **Step 2: Run, verify they fail** — `FN tests/functions/tc-435-activite-v6.test.js`.
- [ ] **Step 3: Implement**
  - `lireActivite` : `validerCles` gagne `codes`, `depuis`. `codes` → `Set` de SIM visées (`simDeCode` sur la fiche lue) ; `depuis` → 400 si `curseur` est fourni. La fiche se lit quand `avecNom || codes`.
  - Borne basse du premier remplissage : `Math.max(debutMin, depuis ?? 0)` ; le curseur `creation` gagne `debutMs` (validé `estInstant`, dans `validerCles` du curseur) et la page suivante l'applique. Le curseur se renvoie tel quel côté Oxygen (contrat §5.2) : le champ est libre.
  - Filtre : une ligne (non terminée ou historique) est gardée si `simDeLigne(fiche, ligne.code)` est l'une des SIM visées.
  - `traceDeLaDemande(donnees) → { pointDeVente?, demandeur? }` ajouté dans `enLigne` et `rembSiegeRendu` ; `traceDuReglement` rend `demandeur` sur une tranche qui le porte.
  - `remplacementDe` : seulement pour une liaison fermée qui porte `remplaceePar` ; lit la cible ; même compte → le refus. Appelé juste après le contrôle de propriété dans chaque action listée en TC-435-08, AVANT `liaison_fermee`.
- [ ] **Step 4: Run, verify they pass** — TC-435, puis TC-377, TC-393, TC-420 en entier.
- [ ] **Step 5: Commit** — `feat(oxygen): lireActivite v6 — codes, depuis, trace de la demande ; liaison_remplacee`.

---

### Task 4: Les trois demandes en v11

**Files:**
- Modify: `functions/src/oxygen/pointEntreeOxygen.js` (`demander`, `nouvelleDemande`, `validerRemboursement`, `rembourser`, `rembourserSiege`)
- Modify: `functions/src/oxygen/demande.js` (`demandeRendue`, en-tête : contrat version 11)
- Test: `tests/functions/tc-436-demandes-v11.test.js`

**Interfaces:**
- Consumes: Task 1 (`simDeCode`, `simDeLigne`, `codeDeSim`), Task 3 (`remplacementDe`).
- Produces: le document de demande gagne `code?` (tel qu'arrivé), `pointDeVente?`, `demandeur?` ; `agent.code` vaut `codeDeSim(sim)` de la SIM désignée. `demandeRendue` rend `code?`, `pointDeVente?`, `demandeur?` quand ils existent.

- [ ] **Step 1: Write the failing tests** (fixtures de TC-393 ; `c1` à une SIM `orange: '70123456'` ; `c3` multi-SIM : principale `1234567`, `s2` numéro `76445566`, liaison `L3` de `ox-3`)
  - `[TC-436-01]` `demander` sur `c3` avec `code: '76445566'`, `pointDeVente: 'Tanghin 2'`, `demandeur: { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' }` : la demande garde `agent.code: '76445566'` et les trois champs ; la réponse les rend.
  - `[TC-436-02]` `c3` sans `code` → `code_inconnu` ; `code: '9999999'` → `code_inconnu` ; rien n'est écrit.
  - `[TC-436-03]` `c1` (une SIM) sans `code` : comme aujourd'hui (`agent.code: '70123456'`, réponse sans `code`) ; avec `code: '70123456'` : accepté ; avec un autre code : `code_inconnu` (Review Focus 2).
  - `[TC-436-04]` `rembourser` : `code` de la ligne visée → accepté ; code d'une autre SIM de la fiche → `code_inconnu` ; ligne au code corrigé (`5550000`) et `code` de la principale → accepté.
  - `[TC-436-05]` `rembourserSiege` sur `c3` : `code` obligatoire, recopié comme pour `demander`.
  - `[TC-436-06]` forme fausse → 400 et rien d'écrit : `titre: 'Chef'`, `nom` de 81 caractères, `demandeur` avec une clé en plus, `pointDeVente: ''`, `pointDeVente` de 41 caractères, `code: '12a'` (Review Focus 5).
  - `[TC-436-07]` le rejeu d'une demande v11 rend la demande d'origine avec ses trois champs.
- [ ] **Step 2: Run, verify they fail** — `FN tests/functions/tc-436-demandes-v11.test.js`.
- [ ] **Step 3: Implement**
  - `validerV11(corps) → { code?, pointDeVente?, demandeur? }` (forme ; 400 sinon), appelé par les trois actions ; `validerCles` des trois gagne `code`, `pointDeVente`, `demandeur`.
  - `simDeLaDemande(fiche, code) → sim | refus` : fiche à plusieurs SIM sans `code` → `code_inconnu` ; `code` fourni et `simDeCode` nul → `code_inconnu` ; sinon la SIM (la principale par défaut). Le code de réseau devient `codeDeSim(sim)` sur Orange (`STORE_NETWORKS = ['Orange']`), `codeReseauDeFiche` sinon.
  - `rembourser` : la SIM de la ligne (`simDeLigne(fiche, ligne.code)`) doit être `simDeCode(fiche, code)`, sinon `code_inconnu`.
  - `nouvelleDemande` recopie `code`, `pointDeVente`, `demandeur` quand ils sont fournis.
- [ ] **Step 4: Run, verify they pass** — TC-436, puis TC-393, TC-420 et TC-435 en entier.
- [ ] **Step 5: Commit** — `feat(oxygen): demandes v11 — la SIM, le point de vente et qui demande`.

---

### Task 5: L'acceptation recopie la SIM et le demandeur

**Files:**
- Modify: `functions/src/oxygen/demande.js` (`clientDeFiche(clientId, fiche, sim = null)`)
- Modify: `functions/src/settlements/tranche.js` (`calculerTranche` : paramètre `demandeur = null`, recopié sur l'entrée de `reglements`)
- Modify: `functions/src/storeTransactions/storeTransactionCommand.js` (acceptation d'une opération l.1537-1590, `accepterRemboursement`, `accepterRembSiege`, `brouillonDeLigneRouverte` l.355)
- Test: `tests/functions/tc-437-acceptation-v11.test.js`

**Interfaces:**
- Consumes: Task 1 (`simDeCode`, `codeDeSim`), Task 4 (champs de la demande).
- Produces: une opération née d'une demande porte `code` = `codeDeSim(sim)`, `client` de cette SIM (`codeAgent`, `numeroAgent`, `orange` de la SIM, `simId` si la fiche a plusieurs SIM), `pointDeVente?`, `demandeur?`.

- [ ] **Step 1: Write the failing tests** (fixtures de TC-394 ; fiche multi-SIM ; demandes avec `code`, `pointDeVente`, `demandeur`)
  - `[TC-437-01]` accepter une demande d'opération sur `s2` (Validée) : l'opération porte `code: '76445566'`, `client.numeroAgent: '76445566'`, `client.simId: 's2'`, `pointDeVente`, `demandeur`.
  - `[TC-437-02]` la SIM a été retirée de la fiche entre-temps → refus `STORE_TRANSACTION_INVALID` « Cette SIM n’est plus sur la fiche : rejetez la demande. » ; la demande reste en attente ; Rejeter marche.
  - `[TC-437-03]` accepter un remboursement : l'entrée ajoutée à `reglements` porte `demandeur`.
  - `[TC-437-04]` accepter un remboursement siège : la ligne porte `code` de la SIM, `pointDeVente`, `demandeur`.
  - `[TC-437-05]` une Non terminée née d'une demande, rouverte puis validée, garde `demandeur` et `pointDeVente` (Review Focus 4).
  - `[TC-437-06]` aucun `auditLogs` écrit par ces gestes ne contient `demandeur` ni `pointDeVente`.
  - `[TC-437-07]` une demande sans `code` (d'avant v11) s'accepte comme aujourd'hui (code de la principale).
- [ ] **Step 2: Run, verify they fail** — `FN tests/functions/tc-437-acceptation-v11.test.js`.
- [ ] **Step 3: Implement** — la SIM se cherche par `simDeCode(fiche, demande.code)` quand la demande porte `code`, la principale sinon ; message exact du refus en TC-437-02. `brouillonDeLigneRouverte` recopie `demandeur` et `pointDeVente` comme `demandeId`. Vérifier que la validation d'une Non terminée (passage en `history`) garde ces champs ; sinon les ajouter à la même liste.
- [ ] **Step 4: Run, verify they pass** — TC-437, puis TC-394, TC-421 et TC-357 (`FN <fichier>`), et `rtk proxy npx vitest run --config vitest.config.js tests/unit/tc-417-tranche-reglement.test.js`.
- [ ] **Step 5: Commit** — `feat(caisse): l'acceptation d'une demande prend sa SIM et garde qui l'a faite`.

---

### Task 6: L'étiquette du demandeur à la caisse

**Files:**
- Modify: `src/utils/demandesAgent.js` (`ligneDeDemande` : `demandeur: { nom, titre }` quand la demande en porte un valable)
- Modify: `src/components/transactions/LigneDemandeAgent.jsx` (étiquette à côté du nom ; `BandeauRemboursement` gagne `demandeur`)
- Modify: `src/components/transactions/TransactionTable.jsx` l.882 (passer `demandeur` au bandeau)
- Test: `tests/components/tc-438-etiquette-demandeur.test.jsx`

**Interfaces:**
- Consumes: le document de demande (Task 4) : `demandeur.nom`, `demandeur.titre`.
- Produces: `etiquetteDemandeur(demandeur) → string | null` exportée de `src/utils/demandesAgent.js` : `'Patron'` si `titre === 'Patron'` ; `` `${nom} · ${titre}` `` pour 'Gérante' et 'Gérant' ; `null` sinon.

- [ ] **Step 1: Write the failing tests**
  - `[TC-438-01]` `etiquetteDemandeur` : `{ nom: 'Awa Ouédraogo', titre: 'Gérante' }` → `'Awa Ouédraogo · Gérante'` ; `{ nom: 'Issa Sanou', titre: 'Patron' }` → `'Patron'` ; `undefined`, `{ titre: 'Chef' }`, `{ titre: 'Gérant' }` sans nom → `null`.
  - `[TC-438-02]` `ligneDeDemande` rend `demandeur: { nom, titre }` sans `compte` ni `personne`, et `code` = `agent.code` (la SIM).
  - `[TC-438-03]` la ligne d'une demande de gérante affiche « Awa Ouédraogo · Gérante » à côté du nom de l'agent, et jamais `pointDeVente` (« Tanghin 2 » absent de l'écran).
  - `[TC-438-04]` la ligne d'une demande du patron affiche « Patron » ; une demande sans demandeur s'affiche comme aujourd'hui (aucune étiquette).
  - `[TC-438-05]` le bandeau d'un remboursement porte la même étiquette.
- [ ] **Step 2: Run, verify they fail** — `rtk proxy npx vitest run --config vitest.config.js tests/components/tc-438-etiquette-demandeur.test.jsx`.
- [ ] **Step 3: Implement** — l'étiquette est une pastille courte dans la cellule du nom, dans le style de `MarqueAgent` (`text-xs font-bold text-agent`) ; le nom tel qu'Oxygen l'envoie.
- [ ] **Step 4: Run, verify they pass** — TC-438, puis TC-396, TC-397, TC-422, TC-423.
- [ ] **Step 5: Commit** — `feat(caisse): qui a fait la demande, à côté du nom de l'agent`.

---

### Task 7: Vérification complète et mise en service

**Files:**
- Modify: `docs/deployer-les-functions.md` (§10 « Contrats Oxygen v6 et v11 »)
- Modify: `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md` (statut)

- [ ] **Step 1: Écrire le §10** : prérequis — le §9 (plan 1) déployé et les postes rechargés ; puis, un soir : `npx firebase deploy --only firestore:indexes --project production` (attendre l'index `clesVerrou` construit dans la console) ; `$env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"` puis `npx firebase deploy --only "functions:pointEntreeOxygen,functions:storeTransactionCommand" --project production` ; sonde sans jeton sur `pointEntreeOxygen` → 403 ; le front ; recharger les postes ; prévenir Oxygen, qui publie sur le « publie » de l'utilisateur.
- [ ] **Step 2: Suites, l'une après l'autre** : `rtk proxy npx eslint .` ; `rtk proxy npx vitest run --config vitest.config.js tests/unit tests/components` ; `rtk npm run build` ; `rtk npm run test:functions` ; `rtk npm run test:firestore`. Tout vert ; un dépassement de délai se relance seul et se note au registre.
- [ ] **Step 3: Statut de la spec** (plan 4 construit, non déployé) et commit — `docs: mise en service des contrats Oxygen v6 et v11`.

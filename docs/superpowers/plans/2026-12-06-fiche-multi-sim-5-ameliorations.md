# Fiche à plusieurs SIM, plan 5 — ajouter en fenêtre, déplacer une SIM, nettoyage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** « + Ajouter une SIM » ouvre une petite fenêtre ; une SIM déjà portée par une autre fiche se déplace d'un clic (action `deplacer` de `commandeSim`, animée) ; « Modifier » quitte le tableau des clients et le code de liaison quitte l'historique.

**Architecture:** Le module pur `simsFiche.js` (ses deux copies, navigateur et serveur) gagne `deplacerSim(source, cible, geste)`, qui compose les gestes `retirer` et `ajouter` existants. `commandeSim` l'applique dans une transaction sur les deux fiches et le journalise ; la caisse l'essaie sur l'appareil, le met en file (`SIM`) et l'affiche tout de suite (`appliquerSimsEnAttente`). Un composant `DeplacerSim` (alerte + bouton + animation) sert à la fenêtre `AjouterSimDialog` et aux SIM ajoutées de `ModifierFiche`.

**Tech Stack:** React 19, Tailwind v4, Vitest (jsdom), Cloud Functions v2 (Node 22, Admin SDK), émulateur Firestore `demo-akayis-test`.

**Spec:** `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md` (suite de `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md`).

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer les commandes par `rtk` (les tests : `rtk proxy npx vitest …`).
- `UN <fichiers>` : `rtk proxy npx vitest run --config vitest.config.js <fichiers>`.
- `FN <fichier>` : `rtk proxy npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js <fichier>"`. Si le port 8080 est tenu (l'émulateur de démo de l'utilisateur, `npm run emulateurs`), ajouter `--config <copie de firebase.json aux ports 8180/9250/4410/4510, hors du dépôt>` — ne jamais arrêter l'émulateur de l'utilisateur.
- Tests sur émulateur `demo-*` seulement ; jamais d'identifiants ni d'écriture de production ; aucun déploiement, aucun `git push`.
- Les fichiers de `functions/` n'importent rien de `src/`. Toute modification de `simsFiche.js` se fait dans les DEUX copies (`src/utils/`, `functions/src/clients/`), et TC-424 « jumelles » les compare.
- Qui déplace : toute caissière (`store_admin`, `member`), quelle que soit la boutique qui a enregistré la SIM ou créé la fiche. Pas le patron (`system_manager` : `ROLE_FORBIDDEN`, il n'a pas l'écran).
- Ce qui part : la SIM entière — `codeAgent` et `numeroAgent` de la source, toujours. `localite` et `agentCommercial` : ceux que la caissière a remplis (non vides après `trim`), sinon ceux de la source. Boutique : celle de la caissière ; date : `dateAjout` du jour.
- La dernière SIM de la source part aussi : la fiche source est supprimée.
- La SIM reçoit sur la cible un identifiant neuf (`nouvelIdSim()`), tiré sur l'appareil : `principale` existe déjà sur la cible.
- Textes exacts :
  - alerte (inchangée, déjà testée) : « Cette SIM est déjà sur la fiche de {NOM Prénom}. »
  - sous l'alerte, si c'est la dernière SIM de la source : « La fiche de {NOM Prénom} sera supprimée. »
  - bouton : « Déplacer vers cette fiche »
  - après le clic : « SIM {code ou numéro} déplacée depuis la fiche de {NOM Prénom}. »
  - fenêtre : titre « Ajouter une SIM », description `{NOM Prénom}`, boutons « Annuler » et « Ajouter »
  - liste des envois : « SIM {code} déplacée — {NOM Prénom de la cible} »
  - refus serveur : cible = source → `INVALID_COMMANDE` « Une SIM ne se déplace pas vers sa propre fiche. » ; source absente ou SIM plus sur la source → `SIM_INCONNUE` « Cette SIM n’est plus sur la fiche. » ; cible absente → `CLIENT_NOT_FOUND` « Fiche introuvable. » ; cible pleine → `TROP_DE_SIM` (message existant).
- Animation : classe `motion-safe:animate-migration-sim`, keyframe de 400 ms (glisse de 24 px vers la droite, opacité 0 → 1). Rien ne doit attendre la fin de l'animation : la fenêtre se ferme par un minuteur de 600 ms, mouvement ou pas.
- Messages courts pour la caissière (mémoire « Caissières : local d'abord, messages courts »).

## Review Focus

1. **Deux caisses déplacent la même SIM l'une après l'autre** (vers deux fiches différentes) : la seconde est refusée `SIM_INCONNUE`, la SIM reste sur la première cible. Test en Task 2 (TC-440-05).
2. **La file renvoie un `deplacer` dont la réponse s'est perdue** : même résultat, rien de réécrit, aucune fiche supprimée deux fois. Test en Task 2 (TC-440-06).
3. **Une fiche d'avant la séparation (tout dans `orange`, 8 chiffres) cède sa seule SIM** : elle est supprimée, la cible reçoit `numeroAgent` = ces 8 chiffres. Test en Task 1 (TC-439-03).
4. **Un `deplacer` en file dont la source a disparu de l'appareil** (une autre caisse l'a déjà déplacée) : la liste locale ne casse pas, le geste est laissé au serveur. Test en Task 3 (TC-441-03).
5. **Le code tapé est sur une autre SIM de la fiche ouverte elle-même** : l'alerte reste, sans bouton « Déplacer ». Test en Task 4 (TC-442-04).

---

### Task 1: `deplacerSim` dans le module pur (deux copies)

**Files:**
- Modify: `src/utils/simsFiche.js`, `functions/src/clients/simsFiche.js` (après `appliquerGeste`)
- Modify: `src/utils/simsFiche.js` seul : `porteurAilleurs`
- Test: `tests/unit/tc-439-deplacer-sim.test.js` ; `tests/unit/tc-424-sims-fiche.test.js` (cas jumeaux)

**Interfaces:**
- Produces (les deux copies) : `deplacerSim(source, cible, { simId, sourceSimId, sim = {}, dateAjout }, { boutique } = {}) → { source: object|null, cible: object, avant: object, apres: object }`. Compose `appliquerGeste(source, { action: 'retirer', simId: sourceSimId })` puis `appliquerGeste(cible, { action: 'ajouter', simId, sim: champs, dateAjout }, { boutique })`, où `champs` suit la règle « Ce qui part » des Global Constraints. Les refus sont ceux de `appliquerGeste` (`SIM_INCONNUE`, `TROP_DE_SIM`, `SIM_INVALIDE`…).
- Produces (navigateur seul) : `porteurAilleurs(fiches, valeurs, ficheId) → { fiche, sim, derniere: boolean } | null` — le `porteurDe` du code, puis du numéro de `valeurs` (`exclu = null`) ; `null` si aucun porteur ou si le porteur est la fiche `ficheId` ; `derniere` = la fiche porteuse n'a qu'une SIM.

- [ ] **Step 1: Write the failing tests** (`tc-439`, fiches de TC-424 : `UNE_SIM`, `troisSim()`, `BOUTIQUE`)

```js
it('[TC-439-01] la SIM 2 d’une fiche à trois SIM passe sur une fiche simple : la source en garde deux, la cible en a deux, la SIM d’origine d’abord', () => {
  const r = deplacerSim(troisSim(), UNE_SIM, { simId: 'n1', sourceSimId: 's2', sim: {}, dateAjout: '06/12/2026' }, { boutique: BOUTIQUE })
  expect(simsDe(r.source)).toHaveLength(2)
  expect(simsDe(r.cible).map((s) => s.id)).toEqual(['principale', 'n1'])
  expect(r.apres).toMatchObject({ codeAgent: r.avant.codeAgent, numeroAgent: r.avant.numeroAgent, localite: r.avant.localite, registeredStoreId: 'store-b', dateAjout: '06/12/2026' })
})
it('[TC-439-02] la localité et le commercial tapés remplacent ceux de la source ; le code et le numéro, jamais', () => {})
it('[TC-439-03] une fiche d’avant la séparation (orange 8 chiffres) cède sa seule SIM : source null, la cible reçoit numeroAgent', () => {})
it('[TC-439-04] la principale qui part : la suivante devient principale, les miroirs suivent', () => {})
it('[TC-439-05] cible pleine : TROP_DE_SIM ; SIM absente de la source : SIM_INCONNUE', () => {})
it('[TC-439-06] porteurAilleurs : le porteur d’une autre fiche, derniere selon son nombre de SIM ; null pour une SIM sœur de la fiche ouverte', () => {})
```
Et dans `CAS_COMMUNS` de TC-424, un `describe` voisin qui fait tourner `deplacerSim` des deux modules sur TC-439-01, 03 et 05 et compare (`toEqual`, ou `{ code }` du refus).

- [ ] **Step 2: Run to verify they fail** — `UN tests/unit/tc-439-deplacer-sim.test.js tests/unit/tc-424-sims-fiche.test.js` → FAIL (`deplacerSim` n'existe pas).
- [ ] **Step 3: Implement** `deplacerSim` dans les deux copies, `porteurAilleurs` dans `src/utils/simsFiche.js`.
- [ ] **Step 4: Run to verify they pass** — même commande → PASS.
- [ ] **Step 5: Commit** — `feat(clients): deplacerSim — une SIM passe d'une fiche à l'autre, dans le module pur`

---

### Task 2: L'action `deplacer` de `commandeSim`

**Files:**
- Modify: `functions/src/clients/commandeSim.js`
- Test: `tests/functions/tc-440-deplacer-sim.test.js` (fixtures et `appel` de TC-425)

**Interfaces:**
- Consumes: `deplacerSim` (Task 1, copie serveur).
- Produces: la commande `{ commandeId, action: 'deplacer', clientId: <cible>, simId: <id neuf sur la cible>, sourceId, sourceSimId, sim: { localite?, agentCommercial?, codeAgent?, numeroAgent? }, dateAjout }`. `CLES` gagne `sourceId` et `sourceSimId` ; `sourceId` passe par `validerClientId` et le refus de `/` ; `sourceSimId` par `identifiantSimple`. `sim` peut être `{}`.
- Produces: le résultat `{ success: true, clientId, simId, sourceId, sourceSupprimee: boolean }`, et `journalSims/{commandeId}` : `{ commandeId, action: 'deplacer', clientId, sourceId, simId, sourceSimId, avant, apres, identifiants, storeId, storeName, uid, role, heure, resultat }`.
- `refuserDoublons` gagne un dernier paramètre `ignores = []` (identifiants de fiches à ne pas compter) ; `deplacer` y passe `[sourceId]`.

- [ ] **Step 1: Write the failing tests**

```js
it('[TC-440-01] une caissière d’une autre boutique déplace la SIM 2 de Moussa vers Ali : deux fiches écrites, une entrée de journal', async () => {})
it('[TC-440-02] la dernière SIM d’une fiche créée par une autre boutique : déplacée, la fiche source supprimée, sourceSupprimee true', async () => {})
it('[TC-440-03] la SIM arrive avec la boutique de la caissière, la date du jour, et la localité tapée', async () => {})
it('[TC-440-04] refus : cible = source (INVALID_COMMANDE), cible absente (CLIENT_NOT_FOUND), cible à dix SIM (TROP_DE_SIM), le patron (ROLE_FORBIDDEN) — et rien d’écrit', async () => {})
it('[TC-440-05] la même SIM déplacée deux fois vers deux fiches : la seconde est refusée SIM_INCONNUE', async () => {})
it('[TC-440-06] le même commandeId renvoyé rend le même résultat, sans rien réécrire', async () => {})
it('[TC-440-07] le code est aussi sur une troisième fiche : SIM_DEJA_PRISE avec son nom, rien d’écrit', async () => {})
```

- [ ] **Step 2: Run to verify they fail** — `FN tests/functions/tc-440-deplacer-sim.test.js` → FAIL (`Geste inconnu.`).
- [ ] **Step 3: Implement.** Toutes les lectures (journal, cible, source, requêtes de doublon) avant la première écriture. Pas de contrôle `RETRAIT_INTERDIT` pour `deplacer`. Source null → `t.delete`, sinon `t.set({ ...source, updatedAt })` ; cible `t.set({ ...cible, updatedAt })`.
- [ ] **Step 4: Run to verify they pass** — `FN tests/functions/tc-440-deplacer-sim.test.js`, puis `FN tests/functions/tc-425-commande-sim.test.js` → PASS.
- [ ] **Step 5: Commit** — `feat(functions): commandeSim déplace une SIM d'une fiche à l'autre, journalisé`

---

### Task 3: Le chemin de la caisse (contexte, file, envois)

**Files:**
- Modify: `src/context/ClientsContext.jsx` (`commandeSim`), `src/utils/envoisEnAttente.js` (`appliquerSimsEnAttente`), `src/components/EnvoisListe.jsx` (`GESTES_SIM`)
- Test: `tests/unit/tc-441-deplacer-caisse.test.jsx` (même montage que `tc-427-gestes-sim-caisse.test.jsx`)

**Interfaces:**
- Consumes: `deplacerSim`, `nouvelIdSim`, `porteurDe` (Task 1) ; la commande de Task 2.
- Produces: `commandeSim({ action: 'deplacer', clientId, sourceId, sourceSimId, sim })` → `{ simId }`. Tire `simId`, pose `dateAjout` du jour, essaie `deplacerSim` sur les fiches de `clientsAffiches` (source absente → `SIM_INCONNUE` « Cette SIM n’est plus sur la fiche. »), puis contrôle les doublons des valeurs de la SIM avec `porteurDe(clientsAffiches, valeur, { ficheId: sourceId, simId: sourceSimId })`. Charge de file : `{ commande, boutique, nomClient: <cible>, code: <code ou numéro de la SIM> }`.
- Produces: `appliquerSimsEnAttente` applique un `deplacer` aux deux fiches (source retirée de la liste si `null`) ; si la source ou la cible manque, le geste est sauté.
- `GESTES_SIM.deplacer = 'déplacée'`.

- [ ] **Step 1: Write the failing tests**

```js
it('[TC-441-01] déplacer met en file une commande deplacer avec un simId neuf, et les deux fiches changent tout de suite', async () => {})
it('[TC-441-02] la SIM n’est plus sur la source : refus avant la file, rien en file', async () => {})
it('[TC-441-03] appliquerSimsEnAttente : un deplacer dont la source manque est sauté, la liste reste entière', () => {})
it('[TC-441-04] la liste des envois dit « SIM 76445566 déplacée — OUEDRAOGO Issa »', () => {})
```

- [ ] **Step 2: Run to verify they fail** — `UN tests/unit/tc-441-deplacer-caisse.test.jsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass** — `UN tests/unit/tc-441-deplacer-caisse.test.jsx tests/unit/tc-427-gestes-sim-caisse.test.jsx tests/unit/tc-427-doublon-identifiants.test.js` → PASS.
- [ ] **Step 5: Commit** — `feat(caisse): déplacer une SIM part par la file et se voit tout de suite`

---

### Task 4: `DeplacerSim` et la fenêtre « Ajouter une SIM »

**Files:**
- Create: `src/components/clients/DeplacerSim.jsx`, `src/components/clients/AjouterSimDialog.jsx`
- Modify: `src/components/clients/DetailsFichePanel.jsx` (prop `onAjouterSim`), `src/components/ClientsTable.jsx` (ouvre la fenêtre), la feuille de styles où vit `animate-arrivee-demande` (keyframe `migration-sim`)
- Test: `tests/components/tc-442-ajouter-deplacer-sim.test.jsx`

**Interfaces:**
- Consumes: `porteurAilleurs`, `MAX_SIMS` (Task 1) ; `commandeSim` (Task 3) ; `Dialog`.
- Produces: `DeplacerSim({ porteur: { fiche, sim, derniere }, ficheId, sim, onDeplacee })` — l'alerte, la ligne « sera supprimée » si `derniere`, le bouton ; au clic, `commandeSim({ action: 'deplacer', clientId: ficheId, sourceId: porteur.fiche.id, sourceSimId: porteur.sim.id, sim })`, puis la ligne « SIM … déplacée depuis la fiche de … » avec `motion-safe:animate-migration-sim`, puis `onDeplacee()`. Un refus s'affiche sous le bouton (`role="alert"`), sans fermer.
- Produces: `AjouterSimDialog({ fiche, onFermer })` — quatre champs, validation et alerte de doublon comme `ModifierFiche` (`appliquerGeste` d'essai, `porteurDe`), « Ajouter » → `commandeSim({ action: 'ajouter', clientId: fiche.id, sim })` puis `onFermer()` ; si `porteurAilleurs` trouve un porteur, `DeplacerSim` à la place du blocage seul, et `onDeplacee` ferme la fenêtre après 600 ms.
- `DetailsFichePanel` : « + Ajouter une SIM » appelle `onAjouterSim()` (plus `onModifier('nouvelle')`) ; grisé quand la fiche a `MAX_SIMS` SIM.

- [ ] **Step 1: Write the failing tests**

```js
it('[TC-442-01] Détails › + Ajouter une SIM ouvre la fenêtre « Ajouter une SIM », pas le formulaire', async () => {})
it('[TC-442-02] Ajouter envoie ajouter avec les quatre champs, puis ferme', async () => {})
it('[TC-442-03] un code d’une autre fiche : alerte, « Déplacer vers cette fiche », « La fiche de KONÉ Ali sera supprimée. » si c’est sa dernière SIM ; Ajouter bloqué', async () => {})
it('[TC-442-04] un code d’une autre SIM de la fiche ouverte : alerte sans bouton Déplacer', async () => {})
it('[TC-442-05] Déplacer envoie deplacer avec la localité tapée, montre « SIM 76445566 déplacée depuis la fiche de KONÉ Ali. » animée, et ferme après 600 ms', async () => {})
it('[TC-442-06] un refus du déplacement s’affiche, la fenêtre reste ouverte', async () => {})
```

- [ ] **Step 2: Run to verify they fail** — `UN tests/components/tc-442-ajouter-deplacer-sim.test.jsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass** — `UN tests/components/tc-442-ajouter-deplacer-sim.test.jsx tests/components/tc-430-details-fiche.test.jsx` → PASS (TC-430 mis à jour là où il attendait `onModifier('nouvelle')`).
- [ ] **Step 5: Commit** — `feat(clients): Ajouter une SIM en fenêtre, et Déplacer vers cette fiche`

---

### Task 5: Déplacer depuis « Modifier la fiche »

**Files:**
- Modify: `src/components/clients/ModifierFiche.jsx`
- Test: `tests/components/tc-443-modifier-deplacer.test.jsx`

**Interfaces:**
- Consumes: `DeplacerSim`, `porteurAilleurs` (Task 4, Task 1).
- Produces: sur un groupe de SIM **ajoutée** (`nouvelles`) dont `porteurAilleurs(clients, valeurs, fiche.id)` trouve un porteur, `DeplacerSim` sous l'alerte. Après le déplacement, le groupe est retiré de `nouvelles` et remplacé par la ligne « SIM … déplacée depuis la fiche de … » ; le formulaire reste ouvert et « Enregistrer » n'est plus bloqué par lui. Un groupe de SIM **existante** modifiée garde l'alerte seule (ruling du plan : y déplacer remplacerait une SIM par une autre, ce que personne n'a demandé).

- [ ] **Step 1: Write the failing tests**

```js
it('[TC-443-01] une SIM ajoutée au code d’une autre fiche propose Déplacer ; le clic envoie deplacer, le groupe devient « SIM … déplacée … », Enregistrer se débloque', async () => {})
it('[TC-443-02] une SIM existante modifiée vers un code pris garde l’alerte, sans bouton', async () => {})
```

- [ ] **Step 2: Run to verify they fail** — `UN tests/components/tc-443-modifier-deplacer.test.jsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass** — `UN tests/components/tc-443-modifier-deplacer.test.jsx tests/components/tc-431-modifier-fiche.test.jsx` → PASS.
- [ ] **Step 5: Commit** — `feat(clients): Modifier la fiche propose aussi de déplacer une SIM ajoutée`

---

### Task 6: Nettoyage — « Modifier » hors du tableau, code de liaison hors de l'historique

**Files:**
- Modify: `src/components/ClientsTable.jsx` (ne passe plus `onEdit` à `TableRow` ; le garde pour Détails), `src/components/clients/HistoriqueClientPanel.jsx` (retire `CodeLiaisonOxygen` et ses imports)
- Test: `tests/components/tc-444-nettoyage-fiche.test.jsx` ; mettre à jour `tests/components/tc-429-liste-par-sim.test.jsx` et `tests/components/tc-380-code-liaison-oxygen.test.jsx` (TC-380-10/11 : la section est dans Détails, plus dans l'historique)

- [ ] **Step 1: Write the failing tests**

```js
it('[TC-444-01] le tableau des clients de la caisse : Détails et Supprimer, pas Modifier ; Détails › Modifier la fiche ouvre toujours le formulaire', async () => {})
it('[TC-444-02] l’historique d’un agent ne porte plus le code de liaison ; Détails le porte', () => {})
```

- [ ] **Step 2: Run to verify they fail** — `UN tests/components/tc-444-nettoyage-fiche.test.jsx` → FAIL.
- [ ] **Step 3: Implement**, puis mettre à jour TC-429 et TC-380.
- [ ] **Step 4: Run to verify they pass** — `UN tests/components/tc-444-nettoyage-fiche.test.jsx tests/components/tc-429-liste-par-sim.test.jsx tests/components/tc-380-code-liaison-oxygen.test.jsx` → PASS.
- [ ] **Step 5: Commit** — `refactor(clients): Modifier passe par Détails, le code de liaison n'est plus dans l'historique`

---

### Task 7: Mise en service et vérification d'ensemble

**Files:**
- Modify: `docs/deployer-les-functions.md` (nouveau §11 : `commandeSim` seule, découverte à 120 s, sonde OPTIONS 204, puis front et postes rechargés ; rien d'autre), statut de la spec du 2026-12-06.

- [ ] **Step 1: Écrire le §11 et le statut.**
- [ ] **Step 2: Suites complètes, l'une après l'autre** — `rtk lint` → 0 erreur ; `UN tests/unit tests/components` → tout vert ; `rtk npm run build` → OK ; les functions (`FN` sans fichier : toute la suite) → tout vert.
- [ ] **Step 3: Commit** — `docs: mise en service du déplacement d'une SIM (§11)`

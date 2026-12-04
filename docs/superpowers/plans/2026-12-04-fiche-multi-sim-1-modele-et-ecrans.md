# Fiche à plusieurs SIM — plan 1 : le modèle, les gestes et les écrans

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une fiche client peut porter plusieurs SIM, chacune avec sa localité, son commercial et sa boutique ; la liste montre une ligne par SIM, la saisie choisit la SIM par son code, et les gestes sur les SIM passent par une Cloud Function journalisée.

**Architecture:** Un module pur côté navigateur (`src/utils/simsFiche.js`) et sa copie côté serveur (`functions/src/clients/simsFiche.js`) disent ce qu'est une SIM et comment un geste transforme une fiche ; un test les fait tourner sur les mêmes cas. Les gestes (ajouter, modifier, retirer) partent par la file d'envoi vers la callable `commandeSim`, qui vérifie l'anti-doublon dans une transaction et écrit `journalSims/{commandeId}`. Les règles Firestore interdisent au navigateur de toucher à la liste des SIM.

**Tech Stack:** React 19, Vite, Tailwind v4, Firebase (Firestore, Functions v2 Node 22, Admin SDK), Vitest, émulateur Firestore (`demo-akayis-test`).

**Spec:** `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md` (maquette validée : https://claude.ai/artifact/NXixrB11ChCbxt3ZveDZxz)

**Les autres plans du chantier, dans cet ordre :** 2. les historiques (de la SIM, et de la personne avec son filtre par SIM, mesure des écritures du code d'abord) ; 3. la fusion (rapport, puis script) ; 4. la part CRM du contrat v6, quand Oxygen l'aura écrit. Ce plan-ci ne les entame pas.

## Global Constraints

- `AGENTS.md` s'applique. Aucun déploiement, aucune écriture en production, aucun `git push`. Tests sur émulateur, projet `demo-akayis-test` seulement.
- Toute commande shell commence par `rtk`.
- Branche de travail : `feat/fiche-multi-sim`, tirée de `feat/espace-patron`, fusionnée en local à la fin. Chaque commit finit par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Code, noms et commentaires en français, au style des fichiers voisins (en-têtes `⚠` qui disent pourquoi).
- Tests numérotés à partir de **TC-424**.
- **Une fiche à une seule SIM ne change pas en base** : pas de `sims`, champs d'aujourd'hui. Elle se lit comme une SIM, `id` = `'principale'`.
- **Une fiche qui reçoit une deuxième SIM garde `sims` pour toujours**, même revenue à une SIM (choix du plan : aucune information de boutique perdue).
- **Dix SIM au plus par fiche** (`MAX_SIMS = 10`). **Trois numéros personnels au plus** : `numeroPersonnel` + `autresNumerosPersonnels` (2 au plus), chacun au format `^[0-9+\-\s()/]{8,120}$`.
- Sur une fiche à plusieurs SIM, les champs du haut `codeAgent`, `numeroAgent`, `orange`, `localite`, `agentCommercial` valent ceux de la SIM principale (la première), et `orange = codeAgent || numeroAgent` (comme `normaliserChampsAgent`).
- **Aucune opération n'est réécrite.** Une opération porte le code de la SIM choisie (`code`) et l'identifiant de la fiche (`clientId`).
- Pas de bouton « Déplacer ». Retirer : la boutique qui a enregistré la SIM, ou le patron de C2EGF (`system_manager`). Ajouter, modifier : toute boutique (`store_admin`, `member`).
- Messages aux caissières courts. La caisse n'attend jamais le réseau : un geste sur une SIM s'affiche tout de suite, par la file d'envoi.

## Review Focus

1. **Un poste resté sur l'ancienne version modifie une fiche à plusieurs SIM.** Changer le code y est refusé par les règles ; corriger le nom passe. → Task 3, `TC-426`.
2. **Une réponse perdue fait renvoyer un geste.** Le même `commandeId` ne crée pas une deuxième SIM et rend le même résultat. → Task 2, `TC-425`.
3. **Deux boutiques mettent le même code sur deux fiches, hors ligne.** Le second envoi est refusé (`SIM_DEJA_PRISE`) et le message nomme le porteur. → Task 2, `TC-425`.
4. **La caissière tape le code d'une SIM qui n'est pas la principale.** L'opération porte ce code-là, `clientId` = la fiche, et le `client` recopié ne contient pas la liste des SIM. → Task 5, `TC-428`.
5. **Les deux copies de `appliquerGeste` divergent.** L'écran annoncerait ce que le serveur ne fait pas. → Task 1, `TC-424` (mêmes cas, deux modules, résultats égaux).

---

### Task 1: Le modèle d'une fiche à plusieurs SIM (module pur, deux copies)

**Files:**
- Create: `src/utils/simsFiche.js`
- Create: `functions/src/clients/simsFiche.js`
- Modify: `src/utils/agentFields.js:135-145` (`trouverFicheAgent` délègue à `porteurDe`)
- Test: `tests/unit/tc-424-sims-fiche.test.js`

**Interfaces:**
- Produces (navigateur, `src/utils/simsFiche.js`) :
  - `MAX_SIMS = 10`, `MAX_NUMEROS_PERSONNELS = 3`, `ID_SIM_PRINCIPALE = 'principale'`
  - `type Sim = { id, codeAgent, numeroAgent, localite, agentCommercial, registeredStoreId, registeredStoreName, dateAjout }` (chaînes, `''` si absent)
  - `simsDe(fiche) → Sim[]` : `fiche.sims` s'il existe (tableau), sinon une SIM tirée des champs du haut (`champsAgent` pour le code et le numéro), `id = 'principale'`
  - `estMultiSim(fiche) → boolean` : `Array.isArray(fiche?.sims)`
  - `identifiantsAgentDe(sims) → string[]` : codes et numéros en chiffres seuls, sans vides ni doublons, dans l'ordre des SIM
  - `miroirsDe(sims) → { codeAgent, numeroAgent, orange, localite, agentCommercial, identifiantsAgent }`
  - `appliquerGeste(fiche, geste, { boutique }) → { fiche: object|null, avant: Sim|null, apres: Sim|null }` ; `fiche: null` = la fiche est à supprimer. Lève une `Error` portant `.code` ∈ `SIM_INCONNUE`, `TROP_DE_SIM`, `SIM_SANS_IDENTIFIANT`, `SIM_INVALIDE`.
  - `type Geste = { action: 'ajouter', simId, sim: {codeAgent, numeroAgent, localite, agentCommercial}, dateAjout } | { action: 'modifier', simId, sim: {…champs changés} } | { action: 'retirer', simId }` ; `boutique = { storeId, storeName }`
  - `numerosPersonnelsDe(fiche) → string[]` : `numeroPersonnel` puis `autresNumerosPersonnels`, sans vides
  - `lignesSim(fiches) → LigneSim[]` : une ligne par SIM. `LigneSim` = les champs de la fiche **sans** `sims` ni `identifiantsAgent`, recouverts par ceux de la SIM (`codeAgent`, `numeroAgent`, `orange = codeAgent || numeroAgent`, `localite`, `agentCommercial`, `registeredStoreId`, `registeredStoreName`, `dateAjout`), plus `simId`, `nbSims`, `cle = '<id fiche>:<simId>'`. `id` reste l'identifiant de la fiche. Exception : une fiche sans `sims` donne une ligne qui garde son `orange` d'origine (fiche d'avant la séparation).
  - `porteurDe(fiches, valeur, exclu = null) → { fiche, sim } | null` ; `exclu = { ficheId, simId }` écarte cette SIM-là, pas sa fiche. Correspond si la valeur nettoyée (`trim`) égale le `codeAgent`/`numeroAgent` d'une SIM ou l'`orange` du haut, **ou** si ses chiffres seuls sont dans `identifiantsAgent` — exactement les quatre requêtes du serveur (Task 2) et de `_refuserDoublonAgent` (Task 4).
  - `nouvelIdSim() → string` : `globalThis.crypto.randomUUID()`
- Produces (serveur, `functions/src/clients/simsFiche.js`) : `MAX_SIMS`, `ID_SIM_PRINCIPALE`, `simsDe`, `identifiantsAgentDe`, `miroirsDe`, `appliquerGeste` — mêmes signatures, même comportement. Le code et le numéro d'une fiche sans `sims` se lisent par `champsAgentFiche`, importé de `functions/src/oxygen/liaison.js` (la règle 7/8 chiffres déjà en service).

Règles de `appliquerGeste` :
- **ajouter** : refuse au-delà de `MAX_SIMS` ; une fiche sans `sims` reçoit `sims = [SIM implicite (id 'principale'), nouvelle]` ; la nouvelle prend `boutique` et `dateAjout` du geste.
- **modifier** : SIM introuvable → `SIM_INCONNUE` ; sur une fiche sans `sims`, écrit les champs du haut (`codeAgent`, `numeroAgent`, `orange`, `localite`, `agentCommercial`) sans créer `sims`.
- **retirer** : la dernière SIM rend `fiche: null` ; sinon la SIM sort de `sims`, et la suivante devient principale si c'était la première.
- **après tout geste sur une fiche à `sims`**, les miroirs sont recalculés.
- **validation** (choix du plan) : `codeAgent` et `numeroAgent` vides tous deux → `SIM_SANS_IDENTIFIANT`. Code ou numéro de plus de 20 caractères, ou hors `[0-9\s]`, → `SIM_INVALIDE`. Même refus pour une localité de plus de 100 caractères ou un commercial de plus de 60.

- [ ] **Step 1: Write the failing tests**

```js
// tests/unit/tc-424-sims-fiche.test.js
import * as nav from '../../src/utils/simsFiche.js'
import * as serveur from '../../functions/src/clients/simsFiche.js'

const BOUTIQUE = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }
const UNE_SIM = { nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026' }

it('une fiche sans sims se lit comme une SIM principale', () => {
  expect(nav.simsDe(UNE_SIM)).toEqual([{ id: 'principale', codeAgent: '4082157', numeroAgent: '07123456',
    localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul', registeredStoreId: 'store-a',
    registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026' }])
})
it('une fiche d\'avant la séparation (orange seul, 8 chiffres) donne un numéro agent', () => {
  expect(nav.simsDe({ orange: '07123456' })[0]).toMatchObject({ codeAgent: '', numeroAgent: '07123456' })
})
it('ajouter une deuxième SIM écrit sims, la principale d\'abord, et les miroirs', () => {
  const { fiche, avant, apres } = nav.appliquerGeste(UNE_SIM,
    { action: 'ajouter', simId: 's2', sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' }, dateAjout: '02/06/2026' },
    { boutique: BOUTIQUE })
  expect(avant).toBeNull()
  expect(apres).toMatchObject({ id: 's2', registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR' })
  expect(fiche.sims.map((s) => s.id)).toEqual(['principale', 's2'])
  expect(fiche.codeAgent).toBe('4082157')
  expect(fiche.identifiantsAgent).toEqual(['4082157', '07123456', '4082311'])
  expect(fiche.registeredStoreId).toBe('store-a')
})
it('une onzième SIM est refusée', () => { /* fiche à 10 sims → .code === 'TROP_DE_SIM' */ })
it('retirer la principale fait de la suivante la principale', () => { /* miroirs = ceux de s2 */ })
it('retirer la dernière SIM rend fiche null', () => { /* UNE_SIM, retirer 'principale' → fiche === null */ })
it('modifier une SIM inconnue lève SIM_INCONNUE', () => {})
it('modifier une fiche sans sims écrit les champs du haut, sans créer sims', () => {})
it('une SIM sans code ni numéro lève SIM_SANS_IDENTIFIANT', () => {})
it('lignesSim donne une ligne par SIM, id = la fiche, sans sims ni identifiantsAgent', () => {
  const [l1, l2] = nav.lignesSim([{ id: 'f1', ...nav.appliquerGeste(UNE_SIM, /* ajouter s2 */).fiche }])
  expect(l2).toMatchObject({ id: 'f1', simId: 's2', nbSims: 2, cle: 'f1:s2', codeAgent: '4082311', orange: '4082311', localite: 'Tanghin' })
  expect(l2).not.toHaveProperty('sims')
  expect(l2).not.toHaveProperty('identifiantsAgent')
})
it('porteurDe trouve une SIM non principale, et l\'écarte quand elle est exclue', () => {})
it('porteurDe compare aussi en chiffres seuls via identifiantsAgent', () => { /* '0712 3456' trouve la fiche */ })
it('numerosPersonnelsDe réunit les trois numéros', () => {})
it.each(CAS_COMMUNS)('le serveur et le navigateur rendent la même chose : %s', (_nom, fiche, geste) => {
  const essai = (m) => { try { return m.appliquerGeste(fiche, geste, { boutique: BOUTIQUE }) } catch (e) { return { code: e.code } } }
  expect(essai(serveur)).toEqual(essai(nav))
})
```

`CAS_COMMUNS` couvre au moins : ajouter sur fiche simple, ajouter la onzième, modifier la principale, modifier une SIM inconnue, retirer la principale, retirer la dernière, SIM sans identifiant.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk vitest run --config vitest.config.js tests/unit/tc-424-sims-fiche.test.js`
Expected: FAIL, « Failed to resolve import ../../src/utils/simsFiche.js ».

- [ ] **Step 3: Implement `src/utils/simsFiche.js`, then `functions/src/clients/simsFiche.js`, with the interfaces above**

La copie serveur n'importe rien de `src/` (les functions sont un paquet à part). Son en-tête dit qu'elle est la jumelle du module navigateur, et que TC-424 les compare.

- [ ] **Step 4: Make `trouverFicheAgent(clients, valeur, idExclu)` return `porteurDe(clients.filter((c) => c?.id !== idExclu), valeur)?.fiche ?? null`**

Son contrat ne change pas (le formulaire de création l'utilise). Il voit désormais les SIM non principales. Ajouter à TC-424 : `trouverFicheAgent` trouve une fiche par le code de sa deuxième SIM.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `rtk vitest run --config vitest.config.js tests/unit/tc-424-sims-fiche.test.js tests/unit`
Expected: PASS, tous les tests unitaires existants verts.

- [ ] **Step 6: Commit**

```bash
rtk git add src/utils/simsFiche.js functions/src/clients/simsFiche.js src/utils/agentFields.js tests/unit/tc-424-sims-fiche.test.js
rtk git commit -m "feat(clients): le modèle d'une fiche à plusieurs SIM, navigateur et serveur"
```

---

### Task 2: La callable `commandeSim` (gestes, anti-doublon, journal, droits)

**Files:**
- Create: `functions/src/clients/commandeSim.js`
- Modify: `functions/src/index.js` (export de la callable, à côté de `genererCodeLiaison`)
- Modify: `docs/deployer-les-functions.md` (ajouter `commandeSim` là où la liste des functions et la commande de déploiement apparaissent)
- Test: `tests/functions/tc-425-commande-sim.test.js`

**Interfaces:**
- Consumes: `appliquerGeste`, `simsDe`, `identifiantsAgentDe` de `functions/src/clients/simsFiche.js` (Task 1) ; `readValidatedProfile`, `validateAuthUid`, `validateInputPayload` de `functions/src/dealerRequests/shared.js` ; `validerClientId` de `functions/src/clients/listClientHistory.js` ; `DealerRequestError` de `functions/src/errors.js`.
- Produces:
  - `COLLECTION_JOURNAL_SIMS = 'journalSims'`
  - `commandeSimHandler(request, { db, Timestamp, maintenant = Date.now }) → Promise<{ success: true, clientId, simId, supprimee: boolean }>`
  - `request.data = { commandeId: string, action: 'ajouter'|'modifier'|'retirer', clientId: string, simId: string, sim?: object, dateAjout?: string, ageMs?: number }` (clés admises, toute autre refusée par `validateInputPayload`)
  - Codes de refus : `INVALID_COMMANDE`, `CLIENT_NOT_FOUND`, `SIM_INCONNUE`, `SIM_DEJA_PRISE`, `TROP_DE_SIM`, `SIM_SANS_IDENTIFIANT`, `SIM_INVALIDE`, `RETRAIT_INTERDIT`, plus ceux du profil (`PROFILE_INACTIVE`, `ROLE_FORBIDDEN`)
  - Journal `journalSims/{commandeId}` : `{ commandeId, action, clientId, simId, avant, apres, identifiants: string[] /* chiffres de avant et apres */, storeId, storeName, uid, role, heure: Timestamp, resultat }`
  - Export dans `functions/src/index.js` : `export const commandeSim = onCall({ ...CALLABLE, region: 'us-central1', maxInstances: 1, cpu: 'gcf_gen1' }, wrapCallable(commandeSimHandler, { db, Timestamp }))`, comme `genererCodeLiaison` (quota CPU, `docs/deployer-les-functions.md` §5)

Comportement, dans une seule transaction :
1. **Rejeu** : si `journalSims/{commandeId}` existe, rendre son `resultat` sans rien écrire.
2. **Rôles** : `ajouter` et `modifier` pour `store_admin` et `member` ; `retirer` pour ces deux-là si `sim.registeredStoreId === profile.storeId`, et toujours pour `system_manager`. Sinon `RETRAIT_INTERDIT`. La boutique d'une SIM ajoutée vient du profil, jamais de la charge.
3. **Anti-doublon**, pour chaque valeur nouvelle de `apres.codeAgent`/`apres.numeroAgent` (différente de `avant`) : `globalClients` où `codeAgent ==`, `numeroAgent ==`, `orange ==` la valeur nettoyée, et `identifiantsAgent array-contains` ses chiffres (limite 3 chacune). Une autre fiche → `SIM_DEJA_PRISE`, message « Ce code/numéro agent est déjà celui de « NOM Prénom », enregistré par BOUTIQUE. ». La même fiche → refus seulement si une **autre** SIM de cette fiche porte la valeur (« … déjà sur une autre SIM de cette fiche. »).
4. `fiche: null` → supprimer la fiche ; sinon `set` des données rendues par `appliquerGeste`, plus `updatedAt`.
5. Écrire le journal (doc `commandeId`), `resultat` compris.

- [ ] **Step 1: Write the failing tests** (harnais de `tc-377-liaison-oxygen.test.js` : émulateur, `users/{uid}` semés avec `{ role, active: true, storeId, storeName }`, horloge injectée)

```js
it('ajoute une SIM : sims, miroirs, boutique du profil, journal', async () => {
  // fiche f1 à une SIM (store-a) ; uid-b (member, store-b) ajoute 4082311
  const r = await appel('uid-b', { commandeId: 'c1', action: 'ajouter', clientId: 'f1', simId: 's2',
    sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'P' }, dateAjout: '02/06/2026' })
  expect(r).toEqual({ success: true, clientId: 'f1', simId: 's2', supprimee: false })
  const f = (await db.doc('globalClients/f1').get()).data()
  expect(f.sims.map((s) => s.id)).toEqual(['principale', 's2'])
  expect(f.sims[1].registeredStoreId).toBe('store-b')
  expect(f.identifiantsAgent).toContain('4082311')
  expect((await db.doc('journalSims/c1').get()).data()).toMatchObject({ action: 'ajouter', clientId: 'f1', simId: 's2', storeId: 'store-b', identifiants: ['4082311'] })
})
it('le même commandeId rejoué ne crée pas une deuxième SIM et rend le même résultat', async () => {})
it('refuse une SIM déjà portée par une autre fiche, en nommant le porteur (SIM_DEJA_PRISE)', async () => {
  // f2 porte 4082311 dans `orange` seulement (fiche d'avant la séparation)
  await expect(appel('uid-b', { /* ajouter 4082311 sur f1 */ })).rejects.toMatchObject({ code: 'SIM_DEJA_PRISE' })
})
it('refuse une valeur déjà sur une autre SIM de la même fiche', async () => {})
it('trouve un doublon écrit autrement grâce à identifiantsAgent (07 12 34 56 / 07123456)', async () => {})
it('modifier la principale sans changer son code passe (la fiche ne se refuse pas à elle-même)', async () => {})
it('retirer : refusé à une autre boutique (RETRAIT_INTERDIT), permis à la boutique de la SIM et au system_manager', async () => {})
it('retirer la dernière SIM supprime la fiche et le journalise (supprimee: true)', async () => {})
it('refuse la onzième SIM (TROP_DE_SIM)', async () => {})
it('refuse une clé inconnue dans la charge, et un dealer', async () => {})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-425-commande-sim.test.js"`
Expected: FAIL, module `commandeSim.js` introuvable.

- [ ] **Step 3: Implement `commandeSimHandler` in `functions/src/clients/commandeSim.js`, then the export in `functions/src/index.js`**

Les requêtes d'anti-doublon passent par `t.get(requete)`, dans la transaction : deux envois simultanés du même code ne peuvent pas passer tous les deux. Les erreurs `.code` de `appliquerGeste` deviennent des `DealerRequestError` de même code, avec un message court en français.

- [ ] **Step 4: Run the tests to verify they pass, plus the whole functions suite**

Run: `rtk npm run test:functions`
Expected: PASS, aucune régression (TC-377, TC-393, TC-420…).

- [ ] **Step 5: Add `commandeSim` to `docs/deployer-les-functions.md`, then commit**

```bash
rtk git add functions/src/clients/commandeSim.js functions/src/index.js docs/deployer-les-functions.md tests/functions/tc-425-commande-sim.test.js
rtk git commit -m "feat(functions): commandeSim — ajouter, modifier, retirer une SIM, journalisé"
```

---

### Task 3: Les règles Firestore et l'annuaire

**Files:**
- Modify: `firestore.rules:102-111` (`validClient`) et `:355-386` (`match /globalClients`)
- Modify: `functions/src/clients/annuaireClients.js:41-48` (`CHAMPS_ANNUAIRE`)
- Test: `tests/firestore/globalClients.sims.rules.test.js` (TC-426) ; `tests/unit/tc-340-annuaire-clients-pur.test.js` (les trois champs gardés)

**Interfaces:**
- Produces: les règles ci-dessous ; `CHAMPS_ANNUAIRE` gagne `'sims'`, `'identifiantsAgent'`, `'autresNumerosPersonnels'`.

Règles (fonctions nommées à ajouter près de `validClient`) :
- `champsSimsServeur()` = `['sims', 'identifiantsAgent', 'anciennesFiches']` ; `champsMiroirs()` = `['codeAgent', 'numeroAgent', 'orange', 'localite', 'agentCommercial']`.
- `validClient` exige en plus que `autresNumerosPersonnels`, s'il est présent, soit une liste de 2 éléments au plus, chacun une chaîne au format de `numeroPersonnel`.
- `create` : `!request.resource.data.keys().hasAny(champsSimsServeur())`.
- `update` : `!request.resource.data.diff(resource.data).affectedKeys().hasAny(champsSimsServeur())` **et**, si `'sims' in resource.data`, ni les `champsMiroirs()`.
- `delete` : en plus de la boutique d'origine, `!('sims' in resource.data)` (une fiche à plusieurs SIM ne se supprime que par `commandeSim`).

- [ ] **Step 1: Write the failing tests** (même installation que `tests/firestore/globalClients.rules.test.js`)

```js
it('refuse de créer une fiche avec sims ou identifiantsAgent', async () => {})
it('refuse à toute boutique de modifier sims, identifiantsAgent, anciennesFiches', async () => {})
it('fiche à plusieurs SIM : changer codeAgent est refusé (ancien poste)', async () => {
  await assertFails(updateDoc(ref(ctxB, 'f1'), { codeAgent: '9999999' }))
})
it('fiche à plusieurs SIM : corriger le nom en réécrivant les mêmes miroirs passe', async () => {
  await assertSucceeds(updateDoc(ref(ctxB, 'f1'), { nom: 'TRAORE', codeAgent: '4082157', localite: 'Sankaryaré' }))
})
it('fiche à une SIM : changer le code reste permis, comme aujourd\'hui', async () => {})
it('autresNumerosPersonnels : deux numéros valides passent ; trois, ou un mal formé, sont refusés', async () => {})
it('une fiche à plusieurs SIM ne se supprime pas directement, même par sa boutique', async () => {})
```

Et dans le test de l'annuaire : `entreeAnnuaire` garde `sims`, `identifiantsAgent` et `autresNumerosPersonnels`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.firestore.config.js tests/firestore/globalClients.sims.rules.test.js"`
Expected: FAIL sur les refus attendus (les règles actuelles acceptent).

- [ ] **Step 3: Implement the rules and the three annuaire fields**

- [ ] **Step 4: Run the rules suite and the functions suite**

Run: `rtk npm run test:firestore`, `rtk vitest run --config vitest.config.js tests/unit/tc-340-annuaire-clients-pur.test.js`, puis `rtk npm run test:functions`
Expected: PASS ; `globalClients.rules.test.js` (TC-007) et TC-341 restent verts.

- [ ] **Step 5: Commit**

```bash
rtk git add firestore.rules functions/src/clients/annuaireClients.js tests/firestore/globalClients.sims.rules.test.js tests/unit/tc-340-annuaire-clients-pur.test.js
rtk git commit -m "feat(regles): la liste des SIM n'est écrite que par le serveur ; l'annuaire la transporte"
```

---

### Task 4: Le chemin d'un geste depuis la caisse (service, file d'envoi, contexte)

**Files:**
- Create: `src/services/simService.js`
- Modify: `src/services/fileEnvoi.js:35-49` (type `SIM`)
- Modify: `src/services/envois.js:48-76` (route `SIM`)
- Modify: `src/utils/envoisEnAttente.js` (gestes en attente appliqués aux fiches)
- Modify: `src/context/ClientsContext.jsx` (`lignes`, `commandeSim`)
- Modify: `src/services/firestore.js:919-944` (`_refuserDoublonAgent` : quatrième requête)
- Test: `tests/unit/tc-427-gestes-sim-caisse.test.js`

**Interfaces:**
- Consumes: `appliquerGeste`, `lignesSim`, `porteurDe`, `nouvelIdSim` (Task 1) ; la callable `commandeSim` (Task 2).
- Produces:
  - `src/services/simService.js` : `executerCommandeSim(payload) → Promise<{ success, clientId, simId, supprimee }>`, par `httpsCallable(functions, 'commandeSim')`, erreurs passées comme `callableError` de `storeTransactionCommandService.js` (`.code` = `details.code`)
  - `fileEnvoi.js` : `export const SIM = 'sim'`
  - `envois.js` : `type === SIM` → `executerCommandeSim({ ...charge.commande, commandeId: id, ageMs })`
  - `envoisEnAttente.js` : `appliquerSimsEnAttente(fiches, operations) → fiches` — applique, dans l'ordre, chaque opération `SIM` non refusée (`charge = { commande, boutique }`) avec `appliquerGeste` ; un geste qui lève est ignoré (le serveur tranchera) ; `fiche: null` retire la fiche de la liste
  - `ClientsContext` ajoute à sa valeur :
    - `lignes: LigneSim[]` = `lignesSim(clients affichés, gestes en attente compris)`, mémoïsé
    - `commandeSim({ action, clientId, simId?, sim?, dateAjout? }) → Promise<{ simId }>` : pour `ajouter`, `simId = nouvelIdSim()` et `dateAjout` du jour (`fr-FR`) ; pour `ajouter`/`modifier`, contrôle local `porteurDe(clients, valeur, { ficheId: clientId, simId })` qui lève `SIM_DEJA_PRISE` avec `messageDoublonAgent` ; puis `envois.soumettre(SIM, { commande, boutique: { storeId, storeName } })`, ou `executerCommandeSim` en direct si la file n'est pas disponible
  - `clients` reste la liste des **fiches** (gestes en attente appliqués)
  - `_refuserDoublonAgent` : en plus des trois champs, `identifiantsAgent array-contains` les chiffres de la valeur

- [ ] **Step 1: Write the failing tests**

```js
it('executerEnvoi route une opération SIM vers commandeSim avec commandeId et âge', async () => {
  // vi.mock('../../src/services/simService.js') ; executerEnvoi({ id: 'op1', type: SIM, charge: { commande: { action: 'retirer', clientId: 'f1', simId: 's2' } }, creeLe: 1000 }, 4000)
  expect(executerCommandeSim).toHaveBeenCalledWith({ action: 'retirer', clientId: 'f1', simId: 's2', commandeId: 'op1', ageMs: 3000 })
})
it('appliquerSimsEnAttente montre la SIM ajoutée avant l\'envoi', () => {})
it('appliquerSimsEnAttente ignore une opération refusée et un geste impossible', () => {})
it('appliquerSimsEnAttente retire la fiche dont la dernière SIM est retirée', () => {})
it('_refuserDoublonAgent interroge aussi identifiantsAgent en chiffres seuls', async () => {})
```

Et un test de rendu de `ClientsProvider` (mêmes mocks que les tests existants du contexte) : `commandeSim` d'ajout sur un code porté par une autre fiche lève `SIM_DEJA_PRISE` sans rien soumettre ; un ajout valide soumet `SIM` avec `{ commande, boutique }`, et la nouvelle ligne apparaît dans `lignes`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk vitest run --config vitest.config.js tests/unit/tc-427-gestes-sim-caisse.test.js`
Expected: FAIL, `SIM` n'est pas exporté par `fileEnvoi.js`.

- [ ] **Step 3: Implement the service, the route, the overlay, the context and the fourth query**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `rtk vitest run --config vitest.config.js tests/unit tests/components`
Expected: PASS, aucune régression de la file d'envoi (lots G3-G4).

- [ ] **Step 5: Commit**

```bash
rtk git add src/services/simService.js src/services/fileEnvoi.js src/services/envois.js src/utils/envoisEnAttente.js src/context/ClientsContext.jsx src/services/firestore.js tests/unit/tc-427-gestes-sim-caisse.test.js
rtk git commit -m "feat(caisse): les gestes sur une SIM partent par la file d'envoi et s'affichent tout de suite"
```

---

### Task 5: La recherche et la saisie choisissent une SIM

**Files:**
- Modify: `src/utils/rechercheClients.js:60-64` (`identifiantsDe` lit aussi `autresNumerosPersonnels`)
- Modify: `src/components/transactions/ClientSearch.jsx` (clé `cle`, localité affichée)
- Modify: `src/pages/Transactions.jsx:60,288` (passe `lignes` à `TransactionForm`)
- Modify: `src/components/assistant/PanneauAssistant.jsx:312` (prend `lignes`)
- Modify: `src/utils/preparationTransaction.js:91` (message des ambigus)
- Test: `tests/components/tc-428-saisie-par-sim.test.jsx`

**Interfaces:**
- Consumes: `lignes` de `ClientsContext` (Task 4) ; `LigneSim` (Task 1).
- Produces: `TransactionForm` et `ClientSearch` reçoivent des `LigneSim` sous leur prop `clients`, inchangée. `preparerTransaction` ne change pas : `client.orange` d'une ligne est le code de sa SIM, `client.id` la fiche. Dans le menu, une entrée s'affiche `NOM Prénom | Code X · N° Y · Localité`, avec la clé React `client.cle ?? client.id`. Message des ambigus : « Plusieurs SIM portent ce numéro (N) : choisissez la bonne dans la liste. »

- [ ] **Step 1: Write the failing tests**

```js
it('taper le code d\'une SIM non principale la reconnaît seule, et l\'opération porte ce code', () => {
  const lignes = lignesSim([FICHE_TROIS_SIM])
  const r = reconnaitreClient(lignes, '4090012')
  expect(r.client).toMatchObject({ id: 'f1', simId: 's3' })
  const p = preparerTransaction({ client: r.client, reseau: 'Orange', montant: '150000', type: 'Dépôt', statut: 'Validée' })
  expect(p.transactionData).toMatchObject({ clientId: 'f1', code: '4090012' })
  expect(p.transactionData.client).not.toHaveProperty('sims')
})
it('taper le nom montre une entrée par SIM, avec sa localité', async () => { /* rendu ClientSearch, 3 entrées */ })
it('le numéro personnel commun aux trois SIM les rend ambiguës avec le message des SIM', () => {})
it('un deuxième ou troisième numéro personnel trouve la fiche', () => {})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk vitest run --config vitest.config.js tests/components/tc-428-saisie-par-sim.test.jsx`
Expected: FAIL (localité absente du menu, ancien message).

- [ ] **Step 3: Implement the changes listed in Files**

- [ ] **Step 4: Run the tests to verify they pass, with the existing search and form tests**

Run: `rtk vitest run --config vitest.config.js tests/components tests/unit`
Expected: PASS. Les tests qui citaient l'ancien message des ambigus (par ex. `tc-234-recherche-client`) sont mis à jour sur le nouveau texte, et seulement sur lui.

- [ ] **Step 5: Commit**

```bash
rtk git add src/utils/rechercheClients.js src/components/transactions/ClientSearch.jsx src/pages/Transactions.jsx src/components/assistant/PanneauAssistant.jsx src/utils/preparationTransaction.js tests
rtk git commit -m "feat(saisie): taper un code choisit la SIM ; une entrée par SIM dans la recherche"
```

---

### Task 6: La liste des clients, une ligne par SIM (caisse et patron)

**Files:**
- Modify: `src/constants/index.js:39-56` (`TABLE_HEADERS` sans `numeroIdentite` ni `numeroPersonnel`, « Actions » reste hors tableau d'en-têtes comme aujourd'hui)
- Modify: `src/components/TableRow.jsx` (ligne `LigneSim`, repère « N SIM », actions)
- Modify: `src/components/ClientsTable.jsx` (lignes, Détails, Supprimer avec confirmation)
- Modify: `src/pages/Clients.jsx` (supprime le commentaire « pas de suppression », branche `commandeSim`)
- Modify: `src/pages/admin/PatronClients.jsx` (lignes ; Détails et Supprimer pour le patron)
- Test: `tests/components/tc-429-liste-par-sim.test.jsx`

**Interfaces:**
- Consumes: `lignes`, `commandeSim` (Task 4) ; `lignesSim` (Task 1) pour l'écran patron, qui a sa propre écoute (`subscribeToAllClients`).
- Produces: `TableRow({ client: LigneSim, index, onEdit?, onHistorique?, onDetails?, onRetirer?, peutRetirer = false, nomFige })`. La cellule d'actions s'affiche si `onEdit || onDetails || onRetirer`. Elle contient Détails (si `onDetails`), Modifier (si `onEdit`) et Supprimer (si `onRetirer`, actif seulement si `peutRetirer`, sinon grisé avec le titre « Seule la boutique qui a enregistré cette SIM peut la supprimer »). Côté caisse, `peutRetirer = ligne.registeredStoreId === storeId courant` ; côté patron, toujours vrai.
- Confirmation de Supprimer (`Dialog` existant) : « Supprimer la SIM {code ou numéro} de {NOM Prénom} ? ». Sur la dernière SIM, la ligne de plus : « La fiche sera supprimée. » Validation → `commandeSim({ action: 'retirer', clientId, simId })` (patron : `executerCommandeSim` en direct, avec un `commandeId` tiré par `nouvelIdSim()`).
- Repère : quand `nbSims > 1`, une pastille « {nbSims} SIM » à côté du prénom.

- [ ] **Step 1: Write the failing tests**

```js
it('une fiche à trois SIM donne trois lignes, chacune avec sa localité et sa boutique', () => {})
it('les colonnes Numéro d\'identité et Numéro personnel ont disparu', () => {})
it('la pastille « 3 SIM » apparaît sur les trois lignes, pas sur une fiche à une SIM', () => {})
it('Supprimer est actif sur la SIM de la boutique courante, grisé sur les autres', () => {})
it('confirmer Supprimer envoie retirer pour CETTE SIM ; sur la dernière, le dialogue annonce la suppression de la fiche', async () => {})
it('chercher un code n\'affiche que la ligne de cette SIM', () => {})
it('écran patron : Détails et Supprimer présents, sans Modifier ; autant de cellules que d\'en-têtes', () => {})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `rtk vitest run --config vitest.config.js tests/components/tc-429-liste-par-sim.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

`ClientsTable` filtre, pagine et exporte des lignes, plus des fiches ; `useClientsFilter` reste tel quel, puisqu'une ligne a les champs d'une fiche. La clé React de chaque ligne est `cle`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `rtk vitest run --config vitest.config.js tests/components`
Expected: PASS. Les tests existants de la colonne Historique (TC-262) et de l'écran patron restent verts, une fois leurs colonnes attendues mises à jour.

- [ ] **Step 5: Commit**

```bash
rtk git add src/constants/index.js src/components/TableRow.jsx src/components/ClientsTable.jsx src/pages/Clients.jsx src/pages/admin/PatronClients.jsx tests/components
rtk git commit -m "feat(clients): une ligne par SIM, Détails, et Supprimer qui retire cette SIM"
```

---

### Task 7: Détails — la personne et toutes ses SIM

**Files:**
- Create: `src/components/clients/DetailsFichePanel.jsx`
- Modify: `src/components/ClientsTable.jsx`, `src/pages/admin/PatronClients.jsx` (ouvrent le panneau)
- Test: `tests/components/tc-430-details-fiche.test.jsx`

**Interfaces:**
- Consumes: `simsDe`, `numerosPersonnelsDe` (Task 1) ; `CodeLiaisonOxygen` et `LIAISON_OXYGEN_ACTIVE` (comme `HistoriqueClientPanel.jsx:77-83`) ; `Dialog` (`cote`, comme l'historique).
- Produces: `DetailsFichePanel({ fiche, onClose, onModifier?, onRetirer?, peutRetirer: (sim) => boolean })`. `fiche` est la **fiche** (prise dans `clients` par `ligne.id`), pas la ligne. Contenu :
  - en-tête « NOM Prénom » et « N SIM » ;
  - « La personne » : nom, prénom, numéro d'identité, numéros personnels (3 au plus) ;
  - le code de liaison Oxygen, avec, si plusieurs SIM, « Ce code ouvre les N SIM de cette fiche. » ;
  - « Ses SIM (N) » : une carte par SIM (code, numéro, pastille « principale » sur la première, localité, agent commercial, « Enregistrée par », « Le ») ;
  - sur chaque carte, Modifier (`onModifier(sim.id)`) et Retirer (`onRetirer(sim)`, grisé si `!peutRetirer(sim)`) ;
  - « + Ajouter une SIM » (`onModifier('nouvelle')`), et « Modifier la fiche » (`onModifier(null)`).
  - Pas de bouton « Historique de la SIM » ni de ligne « Avant le …, chez … » : ils viennent avec le plan 2.

- [ ] **Step 1: Write the failing tests**

```js
it('montre la personne, ses trois numéros et ses trois SIM avec leurs informations propres', () => {})
it('la première SIM porte « principale »', () => {})
it('une fiche à une SIM (sans sims) s\'affiche avec une seule carte', () => {})
it('« Ce code ouvre les 3 SIM de cette fiche. » seulement s\'il y a plusieurs SIM', () => {})
it('Retirer est grisé pour une SIM d\'une autre boutique', () => {})
it('Ajouter une SIM appelle onModifier("nouvelle")', () => {})
```

- [ ] **Step 2: Run to verify they fail** — `rtk vitest run --config vitest.config.js tests/components/tc-430-details-fiche.test.jsx` → FAIL (module absent).

- [ ] **Step 3: Implement `DetailsFichePanel` and open it from both lists**

- [ ] **Step 4: Run to verify they pass** — `rtk vitest run --config vitest.config.js tests/components` → PASS.

- [ ] **Step 5: Commit**

```bash
rtk git add src/components/clients/DetailsFichePanel.jsx src/components/ClientsTable.jsx src/pages/admin/PatronClients.jsx tests/components/tc-430-details-fiche.test.jsx
rtk git commit -m "feat(clients): Détails montre la personne et toutes ses SIM"
```

---

### Task 8: Modifier la fiche, et les trois numéros personnels

**Files:**
- Create: `src/components/clients/ModifierFiche.jsx`
- Modify: `src/pages/Clients.jsx` (l'édition ouvre `ModifierFiche` au lieu de `ClientForm` en modification)
- Modify: `src/components/ClientForm.jsx` (création : 2e et 3e numéros personnels ; plus de mode modification utilisé)
- Test: `tests/components/tc-431-modifier-fiche.test.jsx`

**Interfaces:**
- Consumes: `editClient(id, champs)` et `commandeSim` (Task 4) ; `simsDe`, `porteurDe`, `MAX_SIMS` (Task 1).
- Produces: `ModifierFiche({ fiche, focus: string|null /* simId, 'nouvelle' ou null */, onFermer })`.
  - **La personne** : nom, prénom, numéro d'identité, trois cases de numéros (la 3e facultative). Enregistrée par `editClient(fiche.id, { nom, prenom, numeroIdentite, numeroPersonnel, autresNumerosPersonnels })` (écriture directe, comme aujourd'hui), seulement si elle a changé. Aucun champ de SIM dans cette écriture.
  - **Ses SIM** : un groupe de champs par SIM (code, numéro, localité, commercial). Chaque SIM changée part en `commandeSim({ action: 'modifier', clientId, simId, sim: champsChangés })`.
  - **« + Ajouter une SIM »** ajoute un groupe vide, envoyé en `ajouter`. Le bouton est grisé à `MAX_SIMS`.
  - **Doublon** : pendant la saisie, `porteurDe(clients, valeur, { ficheId, simId })` affiche sous le groupe « Cette SIM est déjà sur la fiche de NOM Prénom. ». Enregistrer reste bloqué tant qu'un doublon est affiché.
  - **Validation de la personne** : les règles actuelles de `ClientForm` (nom et prénom de 2 à 50 caractères). Un numéro mal formé est signalé sous sa case.
  - **`focus`** fait défiler jusqu'au groupe visé, et `'nouvelle'` ouvre directement un groupe vide.
- `ClientForm` (création) : les champs `autresNumerosPersonnels[0]` et `[1]` sont envoyés comme `autresNumerosPersonnels: [..non vides]` (clé absente si vide). Le test de l'annuaire (TC-340) le voit, `CHAMPS_ANNUAIRE` l'ayant déjà (Task 3).

- [ ] **Step 1: Write the failing tests**

```js
it('enregistrer un nom changé écrit la personne seule, sans champ de SIM', async () => {
  expect(editClient).toHaveBeenCalledWith('f1', expect.not.objectContaining({ codeAgent: expect.anything() }))
})
it('changer la localité de la SIM 2 envoie modifier pour s2 avec ce seul champ', async () => {})
it('un groupe ajouté part en ajouter ; le bouton est grisé à dix SIM', async () => {})
it('un code déjà porté ailleurs affiche « Cette SIM est déjà sur la fiche de KONÉ Ali. » et bloque Enregistrer', async () => {})
it('trois numéros personnels sont acceptés, un quatrième n\'a pas de case', () => {})
it('focus="nouvelle" ouvre un groupe vide', () => {})
it('création : le 2e numéro part dans autresNumerosPersonnels', async () => {})
```

- [ ] **Step 2: Run to verify they fail** — `rtk vitest run --config vitest.config.js tests/components/tc-431-modifier-fiche.test.jsx` → FAIL.

- [ ] **Step 3: Implement `ModifierFiche`, wire it in `Clients.jsx` (from Modifier and from Détails), extend `ClientForm` creation**

- [ ] **Step 4: Run to verify they pass** — `rtk vitest run --config vitest.config.js tests/components tests/unit` → PASS. Les tests existants du formulaire en modification (TC-253 et voisins) sont reportés sur `ModifierFiche` quand ils visaient la modification, et gardés sur `ClientForm` pour la création.

- [ ] **Step 5: Commit**

```bash
rtk git add src/components/clients/ModifierFiche.jsx src/pages/Clients.jsx src/components/ClientForm.jsx tests/components
rtk git commit -m "feat(clients): Modifier ouvre la fiche entière ; trois numéros personnels"
```

---

### Task 9: Les chiffres et l'export comptent en SIM

**Files:**
- Modify: `src/utils/reseauStats.js:87-130` (`calculerCouverture`) et `:261-319` (`calculerCommerciaux`)
- Modify: `src/hooks/useReseauStats.js:41`, `src/components/dashboard/Commerciaux.jsx:36` (passent `lignesSim(clients)` à ces deux calculs)
- Modify: `src/utils/excelUtils.js:447-461` (numéros personnels réunis)
- Test: `tests/unit/tc-432-chiffres-par-sim.test.js`

**Interfaces:**
- Consumes: `lignesSim`, `numerosPersonnelsDe` (Task 1) ; `chiffresSeuls` (`rechercheClients.js`).
- Produces:
  - `ligneDeOperation(tx, lignesParFiche: Map<ficheId, LigneSim[]>) → LigneSim | null`, exportée de `reseauStats.js` :
    1. les lignes de la fiche `cleAgent(tx)` ;
    2. parmi elles, celle dont le code ou le numéro, en chiffres seuls, égale `chiffresSeuls(tx.code)` ;
    3. à défaut, la première ligne (la principale) ;
    4. si la fiche est inconnue, `null`.
  - `calculerCouverture(lignes, …)` et `calculerCommerciaux(lignes, …)` comptent le portefeuille par `ligne.cle`, et chaque opération pour la ligne que donne `ligneDeOperation`. Les noms des champs rendus ne changent pas.
  - `calculerDecrochages` et `calculerConcentration` restent par fiche et reçoivent toujours les fiches.
  - Export : la colonne « Numéro personnel » vaut `numerosPersonnelsDe(ligne).join(' / ')`. Une ligne par SIM, puisque `ClientsTable` exporte les lignes (Task 6).

- [ ] **Step 1: Write the failing tests**

```js
it('une fiche à deux SIM de deux commerciaux compte une SIM dans chaque portefeuille', () => {})
it('une opération sur la SIM 2 compte pour le commercial de la SIM 2 (code comparé en chiffres seuls)', () => {})
it('une opération dont le code n\'est sur aucune SIM revient à la principale', () => {})
it('une fiche à une SIM donne les mêmes chiffres qu\'avant', () => { /* calcul avant/après sur la fixture actuelle */ })
it('l\'export réunit les numéros personnels par « / » et donne une ligne par SIM', async () => {})
```

- [ ] **Step 2: Run to verify they fail** — `rtk vitest run --config vitest.config.js tests/unit/tc-432-chiffres-par-sim.test.js` → FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run to verify they pass** — `rtk vitest run --config vitest.config.js tests/unit tests/components` → PASS, y compris les tests existants de `reseauStats` et de l'export (TC-024).

- [ ] **Step 5: Commit**

```bash
rtk git add src/utils/reseauStats.js src/hooks/useReseauStats.js src/components/dashboard/Commerciaux.jsx src/utils/excelUtils.js tests/unit/tc-432-chiffres-par-sim.test.js
rtk git commit -m "feat(chiffres): le portefeuille des commerciaux se compte en SIM ; export par SIM"
```

---

### Task 10: Vérification d'ensemble et remise

**Files:**
- Modify: `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md` (statut : « plan 1 construit », et la ligne de l'espace patron alignée sur Task 6)

- [ ] **Step 1: Run every suite**

Run, l'un après l'autre :
`rtk npm run lint` · `rtk vitest run --config vitest.config.js tests/unit tests/components` · `rtk npm run test:firestore` · `rtk npm run test:functions` · `rtk npm run build`
Expected: tout vert, build sans erreur. Toute rouge, même étrangère au chantier, est nommée dans le compte rendu.

- [ ] **Step 2: Walk the screens on the emulator**

`rtk npm run dev` sur l'émulateur (`demo-akayis-test`), jamais sur la production. Parcourir, avec une fiche à une SIM puis trois :
- la liste ;
- la recherche par code de la SIM 3 ;
- une saisie sur la SIM 3, puis vérifier le `code` de l'opération ;
- Détails ;
- Modifier : localité de la SIM 2, ajout d'une SIM, doublon refusé ;
- Supprimer depuis une autre boutique (grisé), puis depuis la sienne.

- [ ] **Step 3: Write the deployment list for the user** (dans le compte rendu, pas exécutée)

Il déploie lui-même, dans cet ordre :
1. les règles Firestore ;
2. les functions `commandeSim` et `majAnnuaireClients`, avec `docs/deployer-les-functions.md` (virgules entre guillemets en PowerShell) ;
3. le front, par push de `feat/espace-patron`.

Il recharge ensuite tous les postes caisse. Aucune reconstruction de l'annuaire n'est nécessaire : aucune fiche n'a encore `sims`.

- [ ] **Step 4: Update the spec status line, then commit, then merge `feat/fiche-multi-sim` into `feat/espace-patron` locally (no push)**

```bash
rtk git add docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md
rtk git commit -m "docs(spec): plan 1 de la fiche à plusieurs SIM construit"
```

---

## Ce que ce plan laisse aux suivants, sciemment

- **Historique de la SIM**, filtre par SIM et chiffres par SIM dans l'historique de la personne, ligne « Avant le …, chez … » dans Détails : plan 2. Le journal `journalSims` qu'il lira existe dès ce plan.
- **Oxygen** : jusqu'au v6 (plan 4), `rechercher` et la liaison ne connaissent que la SIM principale d'une fiche. Une demande d'agent part sur le code principal. L'activité, elle, se lit déjà par fiche et couvre donc toutes les SIM.
- **Fusion, `anciennesFiches`** : plan 3. Les règles de ce plan-ci interdisent déjà au navigateur d'écrire `anciennesFiches`.

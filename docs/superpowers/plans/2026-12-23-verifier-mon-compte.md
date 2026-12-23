# Vérifier mon compte (Oxygen) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** le CRM reçoit la lecture de CNIB et les positions envoyées par
Oxygen, calcule le statut « Vérifié / Non vérifié » d'une fiche, le rend à
Oxygen et le montre aux boutiques.

**Architecture :**
- Un module pur, écrit en deux copies (écran et serveur), calcule le statut ; un
  test fait tourner les deux copies sur les mêmes cas.
- Le serveur range les données d'Oxygen dans le champ `oxygen` de la fiche, que
  les règles interdisent aux boutiques. Il cherche « numéro déjà sur une autre
  fiche » dans le répertoire `identitesClients`, que le trigger des fiches
  entretient.
- L'écran calcule le badge sur l'annuaire déjà en mémoire, sans aucune lecture.

**Tech Stack :** React 19, Vite, Tailwind v4, lucide-react, Firebase (Firestore,
Cloud Functions Node 22, firebase-admin), Vitest et les émulateurs.

**Spec :** `docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md`.
Contrats Oxygen : `C:\dev\oxygen\docs\contrats\liaison-agent.md` §11 et
`demande-operation.md` §15, commit 5af2477. Les contrats font foi pour tout ce
qui passe entre Oxygen et le CRM.

## Global Constraints

- Travail dans un worktree : `../c2egf-verifier-compte`, branche
  `feat/verifier-compte` créée depuis `feat/espace-patron`
  (superpowers:using-git-worktrees). Faire `npm install` à la racine et dans
  `functions/`.
- **Jamais** de déploiement, de `git push`, ni d'écriture dans le projet
  `c2egf-b0b5a`. Les tests tournent sur les émulateurs, projet
  `demo-akayis-test`.
- Pendant le travail, lancer `npx vitest related <fichiers> --run` ; ne jamais
  lancer deux suites complètes en même temps.
- Préfixer les commandes shell par `rtk` (CLAUDE.md de l'utilisateur).
- Commits en français, style `feat(oxygen): …`, terminés par
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- L'ordre des raisons est exactement : `aucuneLecture`, `controleFaux`,
  `pieceExpiree`, `numeroSurAutreFiche`, `aucunNumeroSurFiche`,
  `numeroDifferent`, `nomDifferent`, `positionManquante`.
- `verification` vaut `{ statut: 'verifie' | 'nonVerifie', raison?, base: 'pieceEtFiche', calculeLe }`.
  `raison` n'est présente que pour `nonVerifie`.
- Refus métier en HTTP 200 : `fiche_absente`, `code_inconnu` (avec `code`),
  plus les refus de liaison existants. Une forme mauvaise donne une 400.
- Libellés : « Vérifié » et « Non vérifié ». Les phrases des raisons sont celles
  du tableau de la spec §6.7, mot pour mot.
- Aucun emoji ; les icônes viennent de lucide-react, avec `aria-hidden`, et un
  texte est lu à leur place.
- Les journaux ne gardent ni nom, ni titre, ni donnée d'identité.
- Une fiche jamais scannée affiche « Non vérifié » partout (décision 13).
- Seuil de remplissage : une valeur portée par 3 fiches ou plus n'est pas une
  personne.

## Review Focus

1. **Le bloc `oxygen` recopié sur une opération.** `lignesSim` étale la fiche
   dans chaque ligne, et la ligne choisie devient le `client` de l'opération.
   Sans garde, la CNIB et la date de naissance partiraient dans l'historique et
   chez Oxygen par `lireActivite`. Test dans la tâche 9.
2. **La modification d'une fiche qui porte `oxygen`.** Le formulaire ou la file
   hors ligne ne doivent jamais renvoyer `oxygen`. Sinon la règle refuse
   l'envoi, et il reste bloqué dans la file. Test dans la tâche 9.
3. **Une fiche d'avant la séparation** (seulement `orange`, sans `sims`) reçoit
   une position : `simDeCode` doit la ranger sous `principale`, et
   `positionManquante` doit s'effacer. Test dans la tâche 5.
4. **Un numéro de remplissage porté par des centaines de fiches**
   (« PAS DE CNIB ») : il donne `aucunNumeroSurFiche`, jamais
   `numeroSurAutreFiche`, et la table de l'écran ne fait pas une recherche par
   ligne. Tests dans les tâches 1 et 9.
5. **Le rejeu d'une demande du patron** rend le badge figé, sans le recalculer.
   Test dans la tâche 6.

---

### Tâche 1 : le calcul du statut, en deux copies (TC-564)

**Files :**
- Create : `src/utils/verificationCompte.js`
- Create : `functions/src/clients/verificationCompte.js` (le jumeau ; même
  code, sans import de `src/`)
- Test : `tests/unit/tc-564-verification-compte.test.js`

**Interfaces :**
- Consomme : `simsDe(fiche)` (`src/utils/simsFiche.js` et son jumeau
  `functions/src/clients/simsFiche.js`) ; côté écran, `cleNumeroIdentite`
  (`src/utils/agentFields.js`).
- Produit, dans chacune des deux copies :
  - `RAISONS_VERIFICATION` : le tableau gelé des 8 raisons, dans l'ordre ;
  - `SEUIL_REMPLISSAGE_IDENTITE = 3` ;
  - `cleNumeroIdentite(valeur) → string` : exportée par le jumeau serveur, copie
    de celle de `agentFields.js` ; l'écran la réexporte ;
  - `motsDuNom(texte) → string[]` ;
  - `nomConcorde({ nom, prenoms, lignePleine }, fiche) → boolean` ;
  - `jourUTC(ms) → 'AAAA-MM-JJ'` ;
  - `statutVerification({ fiche, porteursLu, porteursFiche, aujourdhui }) → { statut, raison?, base: 'pieceEtFiche' }`,
    où `porteursLu` et `porteursFiche` sont des tableaux d'identifiants de
    fiche, et `porteursFiche` peut valoir `null`.

- [ ] **Étape 1 : écrire le test qui échoue.**
  `describe.each([['écran', ecran], ['serveur', serveur]])`, une fiche de base
  qui concorde :

  ```js
  const LECTURE = { nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', expiration: '2030-01-01',
    controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1 }
  const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1 }
  const fiche = (o = {}) => ({ id: 'f1', nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'b 1234-5678',
    codeAgent: '1234567', numeroAgent: '', oxygen: { lecture: LECTURE, positions: { principale: POS } }, ...o })
  const calc = (m, f, { lu = ['f1'], pf = null, jour = '2026-12-23' } = {}) =>
    m.statutVerification({ fiche: f, porteursLu: lu, porteursFiche: pf, aujourdhui: jour })
  ```

  Cas, avec ce qu'on attend :
  - `[TC-564-01]` fiche de base → `{ statut: 'verifie', base: 'pieceEtFiche' }`, sans clé `raison`.
  - `[TC-564-02]` `oxygen` absent → `aucuneLecture`.
  - `[TC-564-03]` `controlesJustes: false` → `controleFaux`, même si la pièce est aussi expirée (ordre).
  - `[TC-564-04]` `jour: '2030-01-01'` → `verifie` ; `jour: '2030-01-02'` → `pieceExpiree`.
  - `[TC-564-05]` `lu: ['f1', 'f2']` → `numeroSurAutreFiche` ; `lu: ['f2']` avec une fiche sans numéro → `numeroSurAutreFiche`.
  - `[TC-564-06]` `lu: ['f1', 'f2', 'f3']` → `aucunNumeroSurFiche` (remplissage, et pas autre fiche).
  - `[TC-564-07]` `numeroIdentite` vaut `''`, `'NEANT'`, `'0000000'` ou `'B12'` → `aucunNumeroSurFiche`.
  - `[TC-564-08]` les exemples de numéro du contrat : `'12345678'` → `numeroDifferent` ; `'B1234567O'` lu `'B12345670'` → `numeroDifferent`.
  - `[TC-564-09]` fiche `'B99999999'`, `pf: ['f1', 'f4', 'f5']` → `aucunNumeroSurFiche` ; `pf: ['f1']` → `numeroDifferent`.
  - `[TC-564-10]` les exemples de nom du §11.3, un par un :
    - TRAORE/AWA, AWA/TRAORE, TRAORÉ/Mariam et TRAORE/AWA PAS DE DEPOT → `verifie` ;
    - TRAORE/ISSA et SAWADOGO/AWA → `nomDifferent` ;
    - avec N = KABORE ZONGO, la fiche KABORE/AWA → `nomDifferent`.
  - `[TC-564-11]` `prenoms: ''` avec la fiche TRAORE/ISSA → `verifie` (seul N compte) ; `nom: 'A'` → `nomDifferent`.
  - `[TC-564-12]` `lignePleine: true`, prénoms lus `'AWA MARIA'`, fiche TRAORE/MARIAM → `verifie` ; avec `lignePleine: false`, les prénoms lus `'MARIA'` seuls et la fiche TRAORE/MARIAM → `nomDifferent`.
  - `[TC-564-13]` positions :
    - `principale` absente → `positionManquante` ;
    - `{ position: null, envoyeLe: 2, recuLe: 2 }` → `positionManquante` ;
    - une fiche `sims: [{ id: 'principale', … }, { id: 's2', … }]` dont seule `principale` a une position → `positionManquante` ;
    - une position gardée pour une SIM qui n'est plus sur la fiche ne compte pas.
  - `[TC-564-14]` `jourUTC(Date.UTC(2026, 11, 23, 23, 59))` → `'2026-12-23'`.
  - `[TC-564-15]` `RAISONS_VERIFICATION` égale la liste des contraintes globales.

- [ ] **Étape 2 : vérifier l'échec.**
  `rtk npx vitest run --config vitest.config.js tests/unit/tc-564-verification-compte.test.js`.
  Attendu : FAIL, module introuvable.

- [ ] **Étape 3 : écrire les deux modules.**
  - Les mots : passage en NFD, accents retirés, majuscules, tout ce qui n'est pas
    `A-Z` devient une espace, découpage, puis on retire les mots d'une lettre.
  - Le nom concorde si tous les mots de N sont dans F et qu'au moins un mot de P
    est dans F (P vide : N seul ; N vide : faux). Avec `lignePleine`, le dernier
    mot lu, de P ou de N si P est vide, compte s'il est le début d'un mot de F.
  - Le numéro : `cle = cleNumeroIdentite`. Le seuil de remplissage se lit sur
    `porteursLu` quand la clé de la fiche égale la clé lue, sinon sur
    `porteursFiche`.
  - En-tête de chaque fichier : « ⚠ CE MODULE A UNE JUMELLE », comme dans
    `simsFiche.js`.

- [ ] **Étape 4 : vérifier le succès.** Même commande. Attendu : PASS sur les
  deux copies.

- [ ] **Étape 5 : commit.**
  `feat(verification): le statut d'une fiche, en deux jumeaux (TC-564)`.

### Tâche 2 : la forme de ce qu'Oxygen envoie (pur)

**Files :**
- Create : `functions/src/oxygen/verificationOxygen.js`
- Test : `tests/unit/tc-565-verification-oxygen-formes.test.js`

**Interfaces :**
- Produit (chaque fonction rend `{ ok: true, … }` ou `{ ok: false, message }`,
  comme `positionSaisie`) :
  - `lectureRecue(corps) → { ok, lecture, declare }`. `corps` porte `lecture`
    et `declare`. `declare` absent donne `{}`. Les noms sont rendus tels quels.
  - `positionsRecues(corps) → { ok, envoyeLe, positions: [{ code, position: {lat,lng,precisionM?,accordLe}|null }] }`.
    `lat` et `lng` sont arrondis à 6 décimales.
  - `verificationGerantRecue(valeur) → { ok, verification: { statut, base: 'pieceSeule' } }`.
  - `memePositionSim(a, b) → boolean`, sur `lat`, `lng`, `precisionM`,
    `accordLe`, ou `null` des deux côtés.

- [ ] **Étape 1 : écrire le test qui échoue.**
  - `[TC-565-01]` une lecture conforme → `ok: true`. Chacune de ces formes donne
    `ok: false` :
    - une clé en plus dans `lecture`, puis dans `declare` ;
    - `nom` à `''` ou à 81 caractères, ou `nom: 'TRAORÉ'` (accent) ;
    - `prenoms` à 81 caractères ;
    - `numero` à `'B1234'` (5 caractères : passe), à `'B123'` (4) ou à `'b12345678'` (minuscule) ;
    - `expiration` à `'2030-02-30'` ou `'30/01/2030'` ;
    - `naissance` à `'1990-13-01'` ;
    - `controlesJustes` à `'oui'` ;
    - `luLe` à `0` ou `1.5` ;
    - `quartier` à `''` ou à 61 caractères ;
    - `whatsapp` à `'7011223'` (7 caractères), à `'+226701122334455'` (16) ou à
      `'70 11 22 33'` ; mais `'70112233'` (8) et `'+22670112233445'` (15) passent.
  - `[TC-565-02]` positions :
    - `positions: []` et 11 entrées → `ok: false` ; un code en double → `ok: false` ;
    - `{ lat: 0, lng: 0 }`, `lat: 91`, `lat: '12.3'` → `ok: false` ;
    - `precisionM: 0` et `precisionM: 10001` → `ok: false` ; `precisionM: 12.5` → `ok: false` ;
    - `lat: 12.12345678` → rendu `12.123457` ;
    - `position: null` → `ok: true` ;
    - `envoyeLe` manquant → `ok: false`.
  - `[TC-565-03]` `verificationGerantRecue({ statut: 'verifie', base: 'pieceSeule' })` → `ok: true`. Échouent :
    - `base: 'pieceEtFiche'` ;
    - `statut: 'oui'` ;
    - une clé `raison` en plus.

- [ ] **Étape 2 : vérifier l'échec.** `rtk npx vitest run --config vitest.config.js tests/unit/tc-565-verification-oxygen-formes.test.js`. Attendu : FAIL.

- [ ] **Étape 3 : écrire le module.** Les formats viennent de la liaison §11.2
  et §11.4, avec les corrections C1 à C12 :
  - `nom` : `/^[A-Z ]{1,80}$/`, `prenoms` : `/^[A-Z ]{0,80}$/` ;
  - `numero` : `/^[A-Z0-9]{5,20}$/` ;
  - dates `AAAA-MM-JJ`, qui doivent être réelles (un aller-retour par `Date.UTC`) ;
  - numéros : `/^(?=.{8,15}$)\+?[0-9]+$/`, soit 8 à 15 caractères en tout,
    avec un `+` permis en tête ;
  - `precisionM` : un entier de 1 à 10 000 ;
  - pour `lat` et `lng`, réutiliser les bornes et le refus de (0, 0) de
    `functions/src/boutiques/position.js`.

- [ ] **Étape 4 : vérifier le succès.** Attendu : PASS.

- [ ] **Étape 5 : commit.** `feat(oxygen): la forme d'une lecture et des positions (TC-565)`.

### Tâche 3 : le répertoire des numéros, l'annuaire, le statut côté serveur (TC-570, TC-340)

**Files :**
- Create : `functions/src/clients/identitesClients.js`
- Modify : `functions/src/clients/annuaireClients.js`, ajouter `'oxygen'` à
  `CHAMPS_ANNUAIRE` et entretenir le répertoire dans
  `majAnnuaireClientsHandler`
- Modify : `tests/unit/tc-340-annuaire-clients-pur.test.js`
- Test : `tests/functions/tc-570-repertoire-identites.test.js`

**Interfaces :**
- Consomme : `cleNumeroIdentite`, `statutVerification` et `jourUTC` (tâche 1,
  jumeau serveur).
- Produit :
  - `COLLECTION_IDENTITES = 'identitesClients'` ;
  - `COLLECTION_JOURNAL_VERIFICATION = 'journalVerification'`. Elle est rangée
    ici pour que `commandeSim` (tâche 7) ne dépende pas du point d'entrée
    Oxygen ;
  - `async porteursDe(lecteur, db, cle) → string[]`, qui vaut `[]` pour une clé
    vide ou un document absent. `lecteur` est `db` ou une transaction.
  - `async verificationDeFiche(lecteur, db, { clientId, fiche, maintenantMs }) → { statut, raison?, base: 'pieceEtFiche', calculeLe }`.
    Il lit en un seul `getAll` la clé lue, plus la clé de la fiche si elle
    diffère et n'est pas vide. Il fait donc 0 à 2 lectures.
  - `majIdentites(db, FieldValue, { clientId, cleAvant, cleCourante })`.

- [ ] **Étape 1 : écrire les tests qui échouent.** Dans TC-340, `entreeAnnuaire`
  garde `oxygen`, maps imbriquées comprises. Dans TC-570, sur l'émulateur, on
  appelle `majAnnuaireClientsHandler` avec un faux événement
  `{ params: { clientId }, data: { before, after } }`, comme le fait TC-341 :
  - `[TC-570-01]` création avec `numeroIdentite: 'b 1234-5678'` → `identitesClients/B12345678.fiches` vaut `['f1']`.
  - `[TC-570-02]` passage de « B12345678 » à « B87654321 » → retirée de l'ancienne clé, ajoutée à la nouvelle.
  - `[TC-570-03]` suppression de la fiche → retirée.
  - `[TC-570-04]` deux événements traités dans le désordre (A→B, puis B→C, livrés C d'abord) → seule la clé C porte la fiche.
  - `[TC-570-05]` le même événement deux fois → un seul identifiant.
  - `[TC-570-06]` une fiche sans numéro ou à « NEANT » → aucun document écrit.
  - `[TC-570-07]` `verificationDeFiche` sur une fiche qui concorde → `verifie`, avec un `calculeLe` égal à `maintenantMs`. Une seconde fiche portant le même numéro → `numeroSurAutreFiche`.

- [ ] **Étape 2 : vérifier l'échec.**
  `rtk npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.functions.config.js tests/functions/tc-570-repertoire-identites.test.js"`.
  Puis `rtk npx vitest run --config vitest.config.js tests/unit/tc-340-annuaire-clients-pur.test.js`.
  Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.**
  - Dans le handler, après la tranche :
    - `cleCourante` vient de la fiche relue (`''` si elle est absente) ;
    - `cleAvant` vient de `event.data?.before?.data()?.numeroIdentite` ;
    - on fait `arrayUnion` sur la clé courante (si non vide) et `arrayRemove` sur
      la clé d'avant (si non vide et différente) ;
    - on n'écrit pas si `cleAvant === cleCourante` et que la clé d'après
      l'événement est la même.
  - Le commentaire d'en-tête explique pourquoi la clé courante vient de la fiche
    relue (le désordre des événements).

- [ ] **Étape 4 : vérifier le succès.** Mêmes commandes. Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(verification): le répertoire des numéros d'identité, et oxygen dans l'annuaire (TC-570)`.

### Tâche 4 : `deposerLecture` et `verification` dans `lireActivite` (TC-565, TC-567)

**Files :**
- Modify : `functions/src/oxygen/pointEntreeOxygen.js` : l'action
  `deposerLecture` dans `ACTIONS`, et `verification` dans `lireActivite` (la
  réponse, vers la ligne 684)
- Test : `tests/functions/tc-565-deposer-lecture.test.js`

**Interfaces :**
- Consomme : `lectureRecue` (tâche 2), `verificationDeFiche` (tâche 3), et les
  aides privées du fichier : `validerCommun`, `liaisonDuCompte`,
  `remplacementDe`, `repondre`, `refus`, `invalide`.
- Consomme aussi `COLLECTION_JOURNAL_VERIFICATION` (tâche 3).
- Produit : l'action `deposerLecture`.

- [ ] **Étape 1 : écrire les tests qui échouent.** La liaison se met en place
  comme dans TC-377 (`generer`, puis `relier`, qui rend `liaison`) ; l'horloge
  est injectée.
  - `[TC-565-10]` un dépôt conforme → statut 200 et `{ ok: true, verification }`. La fiche porte `oxygen.lecture` (avec `recuLe`) et `oxygen.declare`. Le journal a une entrée `{ type: 'lecture', retenue: true, statut, raison? }`, sans nom ni numéro.
  - `[TC-565-11]` une forme mauvaise → 400 ; une clé inconnue au premier niveau → 400.
  - `[TC-565-12]` liaison inconnue, puis fermée → `liaison_inconnue`, puis `liaison_fermee`, en 200.
  - `[TC-565-13]` fiche supprimée → `{ ok: false, raison: 'fiche_absente' }`.
  - `[TC-565-14]` le même `luLe` et le même `numero` déposés deux fois → aucune nouvelle entrée de journal, la fiche n'est pas réécrite (même `updatedAt`), et `verification.calculeLe` vaut l'heure du second appel.
  - `[TC-565-15]` un `luLe` plus ancien que la lecture gardée → la lecture gardée ne change pas, et le journal a `retenue: false`.
  - `[TC-565-16]` un second dépôt sans `declare.quartier` → `oxygen.declare.quartier` est absent. `oxygen.positions` n'est pas touché.
  - `[TC-567-01]` `lireActivite` première page d'une liaison active → `verification` présent (`aucuneLecture` avant tout dépôt). Page suivante (`curseur`) → absent. Liaison fermée → absent. Fiche supprimée → absent.

- [ ] **Étape 2 : vérifier l'échec** (émulateur, même forme de commande qu'à la tâche 3). Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.** Tout se passe dans une transaction :
  1. lire la liaison, vérifier le remplacement et la fermeture, puis lire la fiche ;
  2. choisir entre rejeu, lecture plus ancienne et lecture retenue ;
  3. écrire avec `t.update(fiche, { 'oxygen.lecture': …, 'oxygen.declare': …, updatedAt })`
     pour ne pas toucher `oxygen.positions` ;
  4. écrire le journal.

  Le statut se calcule après la transaction, sur la fiche relue. Dans
  `lireActivite`, il se calcule seulement quand `avecNom && ficheLue`.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner TC-377, qui ne doit
  pas bouger. Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(oxygen): deposerLecture, et le statut dans lireActivite (liaison v8 §11.2, §11.5)`.

### Tâche 5 : `poserPositions` (TC-566)

**Files :**
- Modify : `functions/src/oxygen/pointEntreeOxygen.js` (l'action
  `poserPositions`)
- Test : `tests/functions/tc-566-poser-positions.test.js`

**Interfaces :**
- Consomme : `positionsRecues` et `memePositionSim` (tâche 2),
  `verificationDeFiche` (tâche 3), `simDeCode` (`oxygen/simsOxygen.js`),
  `COLLECTION_JOURNAL_VERIFICATION` (tâche 3).
- Produit : l'action `poserPositions`, qui écrit
  `oxygen.positions.<simId> = { position, envoyeLe, recuLe }`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-566-01]` deux SIM d'une fiche multi-SIM → les deux positions sont rangées par `simId`, avec deux entrées de journal `{ type: 'position', cause: 'oxygen', appliquee: true, envoyePar: { compte, personne } }`, sans nom ni titre.
  - `[TC-566-02]` un code inconnu parmi deux → `{ ok: false, raison: 'code_inconnu', code }`, et rien n'est écrit (ni fiche ni journal).
  - `[TC-566-03]` un `envoyeLe` plus ancien que celui de la position gardée → la position ne change pas, et le journal a `appliquee: false`.
  - `[TC-566-04]` une position identique renvoyée → aucune écriture.
  - `[TC-566-05]` `position: null` → gardée avec son `envoyeLe`, et le statut rendu est `positionManquante` si le reste concorde.
  - `[TC-566-06]` (Review Focus 3) une fiche d'avant la séparation (`orange: '7654321'` seul) : le code `'7654321'` range la position sous `principale`, et `positionManquante` disparaît du statut.
  - `[TC-566-07]` `envoyePar` avec une clé `verification` → 400.
  - `[TC-566-08]` fiche supprimée → `fiche_absente`.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.**
  - `envoyePar` passe par la validation stricte de `demandeur` d'avant la v14 :
    exactement les 4 clés (tâche 6 : la clé `verification` n'est permise que dans
    une demande).
  - Tous les codes se résolvent avant toute écriture, puis on décide SIM par SIM.

- [ ] **Étape 4 : vérifier le succès.** Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(oxygen): poserPositions, une position par SIM (liaison v8 §11.4)`.

### Tâche 6 : le badge de qui demande (TC-568)

**Files :**
- Modify : `functions/src/oxygen/pointEntreeOxygen.js` (`validerDemandeur`,
  `demander`, `rembourser`, `rembourserSiege`)
- Modify : `functions/src/oxygen/demande.js` (`demandeurRendu`)
- Test : `tests/functions/tc-568-demandeur-verification.test.js`

**Interfaces :**
- Consomme : `verificationGerantRecue` (tâche 2), `verificationDeFiche`
  (tâche 3).
- Produit :
  - `demandeurRendu(d) → { compte, personne, nom, titre, verification? }`, où
    `verification` est rendu seulement s'il a la forme
    `{ statut, base: 'pieceSeule'|'pieceEtFiche' }` ;
  - `validerDemandeur(d, { avecVerification })`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-568-01]` une gérante avec `verification: { statut: 'verifie', base: 'pieceSeule' }` → la demande la garde telle quelle. Avec `base: 'pieceEtFiche'` → 400.
  - `[TC-568-02]` un patron qui envoie `verification: 'nimporte'` → pas de 400, la valeur est ignorée. La demande porte `{ statut, base: 'pieceEtFiche' }`, calculé d'après la fiche, sans `raison` ni `calculeLe`.
  - `[TC-568-03]` une demande sans `demandeur` → pas de `verification` sur la demande.
  - `[TC-568-04]` (Review Focus 5) le patron, rejeu de la même clé après une correction de fiche qui change le statut → le badge rendu est toujours le premier.
  - `[TC-568-05]` la demande acceptée (`acceptAgentRequest`) → l'opération et sa tranche de règlement portent `demandeur.verification`. `lireActivite` le rend, et `sansTraceDeLaDemande` le retire des journaux.
  - `[TC-568-06]` fiche absente (« secours ») et titre `Patron` → pas de `verification`.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.**
  - Ajouter `verification` aux clés permises seulement pour une demande. Pour le
    gérant, la forme passe par `verificationGerantRecue` ; pour le patron, la clé
    est retirée.
  - Dans chacune des trois actions, avant `nouvelleDemande`, et seulement si
    `v11.demandeur?.titre === 'Patron'` et que la fiche existe, poser
    `v11.demandeur.verification = { statut, base: 'pieceEtFiche' }` à partir de
    `verificationDeFiche(t, …)`. Toutes les lectures se font avant `t.set`.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner les tests des
  demandes existants (`npx vitest related functions/src/oxygen/demande.js --run`).
  Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(oxygen): le badge de qui demande, figé (demandes v14 §15)`.

### Tâche 7 : une SIM déplacée ou retirée perd sa position (TC-569)

**Files :**
- Modify : `functions/src/clients/commandeSim.js`
  (`deplacerDansLaTransaction` à la ligne 174, `gesteDansLaTransaction` à la
  ligne 259)
- Test : `tests/functions/tc-569-commande-sim-positions.test.js`

**Interfaces :**
- Consomme : `COLLECTION_JOURNAL_VERIFICATION` (tâche 3,
  `clients/identitesClients.js`).

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-569-01]` déplacer la SIM `s2`, qui a une position, vers une autre fiche → la fiche de départ n'a plus `oxygen.positions.s2`, la fiche d'arrivée n'a pas de position pour cette SIM, et le journal a `{ type: 'position', cause: 'deplacement', position: null }`.
  - `[TC-569-02]` retirer une SIM qui a une position → même chose, avec `cause: 'retrait'`.
  - `[TC-569-03]` une SIM sans position → aucune entrée de journal de vérification.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.**
  - La fiche réécrite (`source` ou `nouvelle`) perd l'entrée
    `oxygen.positions[simId]` (on la retire de l'objet avant `t.set`).
  - Le journal s'écrit dans la même transaction.
  - Une fiche supprimée emporte son bloc.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner TC-425. Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(sims): une SIM qui change de fiche perd sa position (TC-569)`.

### Tâche 8 : les règles Firestore (TC-571)

**Files :**
- Modify : `firestore.rules` (`champsSimsServeur` vers la ligne 139, et les
  blocs `identitesClients` et `journalVerification` près de
  `journalLiaisonsOxygen`, ligne 483)
- Test : `tests/firestore/verificationOxygen.rules.test.js`

- [ ] **Étape 1 : écrire le test qui échoue** (deux boutiques, A et B, comme
  `liaisonsOxygen.rules.test.js`) :
  - `[TC-571-01]` A crée une fiche avec `oxygen` → refusé.
  - `[TC-571-02]` B modifie `oxygen.lecture`, puis `oxygen.positions.principale`, sur une fiche de A → refusé, et la suppression du champ aussi.
  - `[TC-571-03]` B corrige `numeroIdentite` d'une fiche qui porte `oxygen`, sans y toucher → permis.
  - `[TC-571-04]` `identitesClients` : lecture et écriture refusées à A et au siège.
  - `[TC-571-05]` `journalVerification` : lecture permise au siège seul, écriture refusée à tous.

- [ ] **Étape 2 : vérifier l'échec.**
  `rtk npx firebase emulators:exec --only firestore --project demo-akayis-test "npx vitest run --config vitest.firestore.config.js tests/firestore/verificationOxygen.rules.test.js"`.
  Attendu : FAIL.

- [ ] **Étape 3 : écrire les règles.** `oxygen` rejoint `champsSimsServeur()`.
  Le commentaire dit pourquoi : « Vérifié » ne doit pas pouvoir se poser depuis
  un poste.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner
  `tests/unit/tc-004-firestore-rules-constraints.test.js` et TC-084 (génération
  des règles). Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(regles): le bloc oxygen, écrit par le serveur seul (TC-571)`.

### Tâche 9 : le badge dans la liste et le formulaire de transaction (TC-572)

**Files :**
- Create : `src/components/clients/BadgeVerification.jsx`
- Modify : `src/utils/simsFiche.js` (`lignesSim` retire `oxygen`)
- Modify : `src/context/ClientsContext.jsx` (`verificationDe` dans `value`)
- Modify : `src/pages/Clients.jsx` et `src/components/TableRow.jsx` (une prop
  `verification`)
- Modify : `src/components/transactions/ClientSearch.jsx` et `ClientInfoDisplay.jsx`
- Test : `tests/components/tc-572-badge-verification.test.jsx`, et une
  assertion dans `tests/unit/tc-424-sims-fiche.test.js`

**Interfaces :**
- Consomme : `statutVerification`, `jourUTC` et `cleNumeroIdentite` (tâche 1,
  copie écran).
- Produit :
  - `verificationDe(ficheId) → { statut, raison?, base }`, exposé par
    `ClientsContext`. Il s'appuie sur une table `Map<cle, string[]>` construite
    une fois par version de `clientsAffiches` (`useMemo`), et sur une
    `Map<id, fiche>` ;
  - `<BadgeVerification verification={…} />`, qui rend l'icône `BadgeCheck`
    (vérifié, ton succès) ou `ShieldQuestion` (non vérifié, ton neutre), plus le
    texte.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-424-xx]` (Review Focus 1) `lignesSim([{ …fiche, oxygen: {…} }])` → aucune ligne n'a la clé `oxygen`.
  - `[TC-572-01]` `BadgeVerification` : vérifié → le texte « Vérifié » ; non vérifié → « Non vérifié » ; l'icône est `aria-hidden`.
  - `[TC-572-02]` la liste : une fiche jamais scannée → « Non vérifié » sur chacune de ses lignes de SIM ; une fiche qui concorde → « Vérifié ».
  - `[TC-572-03]` `ClientSearch` : le badge figure dans chaque proposition ; `ClientInfoDisplay` le montre pour le client choisi.
  - `[TC-572-04]` (Review Focus 2) modifier la personne d'une fiche qui porte `oxygen` (`ModifierFiche`) → l'appel à `editClient` ne contient pas la clé `oxygen`.
  - `[TC-572-05]` (Review Focus 4) 300 fiches au même numéro de remplissage, plus une fiche juste → `verificationDe` rend `aucunNumeroSurFiche` pour les 300, et la table n'est construite qu'une fois (on espionne `cleNumeroIdentite` : 301 appels, pas 301 × 301).

- [ ] **Étape 2 : vérifier l'échec.**
  `rtk npx vitest run --config vitest.config.js tests/components/tc-572-badge-verification.test.jsx tests/unit/tc-424-sims-fiche.test.js`.
  Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.**
  - `lignesSim` retire `oxygen`, comme il retire déjà `sims` et
    `identifiantsAgent`, avec un commentaire ⚠ qui dit pourquoi (la CNIB
    partirait sur l'opération).
  - `TableRow` reçoit `verification` de `Clients.jsx`.
  - `ClientSearch` lit `verificationDe` dans `useContext(ClientsContext)`.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner les tests liés :
  `rtk npx vitest related src/utils/simsFiche.js src/context/ClientsContext.jsx --run`.
  Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(clients): le badge Vérifié dans la liste et la saisie (TC-572)`.

### Tâche 10 : le bloc Oxygen dans la fiche et la position des SIM (TC-572)

**Files :**
- Create : `src/components/clients/BlocOxygen.jsx`
- Create : `src/utils/phrasesVerification.js` (`PHRASES_RAISON`, les phrases de
  la spec §6.7)
- Modify : `src/components/clients/DetailsFichePanel.jsx` (le badge en tête, le
  bloc entre « La personne » et « Code Oxygen », la position dans chaque carte
  de SIM)
- Test : `tests/components/tc-572-bloc-oxygen.test.jsx`

**Interfaces :**
- Consomme : `BadgeVerification` et `verificationDe` (tâche 9).
- Produit :
  - `phraseRaison(raison, { autreFiche, codeSim }) → string`. `autreFiche` est
    le nom de la fiche porteuse, que l'écran trouve dans la table de la tâche 9 ;
  - `<BlocOxygen fiche verification />`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-572-10]` fiche jamais scannée → le bloc montre « Non vérifié » et « L'agent n'a pas encore scanné sa CNIB dans Oxygen. », sans autre valeur.
  - `[TC-572-11]` une fiche lue → nom, prénoms, numéro, né(e) le, expire le, lue le, quartier, numéro personnel et WhatsApp, chacun avec la pastille « Oxygen ». Si le numéro de la fiche diffère, la ligne « Fiche : <valeur> » s'affiche ; s'il est absent, « Fiche : — ».
  - `[TC-572-12]` chaque raison → sa phrase, mot pour mot. `numeroSurAutreFiche` nomme la fiche porteuse ; `positionManquante` nomme la SIM.
  - `[TC-572-13]` une carte de SIM avec position → « Position du point de vente : le 23/12/2026 », avec un lien `https://www.google.com/maps?q=<lat>,<lng>` qui a `target="_blank"` et `rel="noopener noreferrer"`. Sans position → « Position : aucune ».
  - `[TC-572-14]` l'ordre des sections : « La personne », puis « Oxygen », puis le code Oxygen, puis les SIM.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.** Une phrase courte par raison. La mise en
  page se fait d'abord à 390 px, avec les jetons de DESIGN.md.

- [ ] **Étape 4 : vérifier le succès, puis faire des captures à 390 et 1440 px**
  (skill `run`, avec une fiche d'essai sur les émulateurs). Attendu : PASS, et
  les captures regardées.

- [ ] **Étape 5 : commit.** `feat(clients): le bloc Oxygen de la fiche (TC-572)`.

### Tâche 11 : la pastille « Faite par » (TC-438, TC-572)

**Files :**
- Modify : `src/utils/demandesAgent.js` (`ligneDeDemande` garde
  `verification`)
- Modify : `src/components/transactions/LigneDemandeAgent.jsx`
  (`EtiquetteDemandeur`)
- Test : `tests/components/tc-438-etiquette-demandeur.test.jsx` (ajouts)

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-438-xx]` `ligneDeDemande` garde `{ nom, titre, verification }` quand `verification` a la bonne forme, et la laisse tomber sinon.
  - `[TC-438-xx]` la pastille « Patron » avec `verifie` → l'icône pleine et le texte lu « vérifié » ; avec `nonVerifie` → l'icône en contour et le texte lu « non vérifié » ; sans `verification` → aucune icône. Même chose sur le bandeau.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.** L'icône se place dans la pastille
  existante. Le texte reste « Patron » ou « Nom · Gérante ».

- [ ] **Étape 4 : vérifier le succès.** Attendu : PASS.

- [ ] **Étape 5 : commit.** `feat(caisse): la pastille de qui demande dit s'il est vérifié (TC-438)`.

### Tâche 12 : le remplissage du répertoire et la réunion des fiches (TC-573, TC-476)

**Files :**
- Create : `scripts/lib/identitesClients.mjs`
  (`repertoireDepuisTranches(tranches) → Map<cle, string[]>`)
- Create : `scripts/remplirIdentitesClients.mjs` (le rapport par défaut,
  `--execute` pour écrire ; même garde de projet que `supprimerRavitaillements.mjs`)
- Modify : `scripts/lib/reunionFiches.mjs` et `scripts/reunirFiches.mjs` (un
  groupe dont une fiche porte `oxygen` est écarté avec la raison
  `BLOC_OXYGEN`, et le rapport le dit)
- Test : `tests/unit/tc-573-remplir-identites.test.js`, et des ajouts dans
  `tests/unit/tc-476-reunion-fiches.test.js`

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `[TC-573-01]` `repertoireDepuisTranches` avec deux tranches → les clés normalisées et leurs fiches ; une valeur « NEANT » n'est pas gardée.
  - `[TC-573-02]` le rapport compte les numéros distincts, les écritures prévues, et les valeurs portées par 3 fiches ou plus.
  - `[TC-573-03]` l'écriture ne passe que par `arrayUnion` (une fausse `db` enregistre les appels) et par lots de 400 au plus.
  - `[TC-476-xx]` un groupe dont une fiche porte `oxygen` → écarté, avec `BLOC_OXYGEN`.

- [ ] **Étape 2 : vérifier l'échec.** Attendu : FAIL.

- [ ] **Étape 3 : écrire le code.** Le script lit les 64 tranches de
  `annuaireClients` et vérifie `_etat` (« complet ») avant de faire quoi que ce
  soit.

- [ ] **Étape 4 : vérifier le succès.** Faire aussi tourner TC-477. Attendu : PASS.

- [ ] **Étape 5 : commit.**
  `feat(scripts): remplir le répertoire des numéros ; la réunion épargne les fiches Oxygen (TC-573)`.

### Tâche 13 : la mise en service et la vérification finale

**Files :**
- Modify : `docs/deployer-les-functions.md`, nouvelle section « 29. Vérifier
  mon compte », avec l'ordre de la spec §6.10 :
  1. les règles ;
  2. `majAnnuaireClients`, `pointEntreeOxygen`, `commandeSim`,
     `storeTransactionCommand` (`--only` entre guillemets, §1 du même
     document) ;
  3. `node scripts/remplirIdentitesClients.mjs`, puis `--execute` quand
     personne ne saisit ;
  4. le front ;
  5. prévenir Oxygen, **pas avant l'étape 3**.

- [ ] **Étape 1 : écrire la section.**
- [ ] **Étape 2 : faire tourner les suites, une à la fois :**
  - `rtk npm run test:unit`, puis `rtk npm run test:components` ;
  - puis `rtk npm run test:functions`, puis `rtk npm run test:firestore` ;
  - puis `rtk npm run build` et `rtk npm run lint`.

  Attendu : tout passe. Noter toute panne avec sa sortie.
- [ ] **Étape 3 : commit.** `docs(deploiement): vérifier mon compte, l'ordre de mise en service (§29)`.

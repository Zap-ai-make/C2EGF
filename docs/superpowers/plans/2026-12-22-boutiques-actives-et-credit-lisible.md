# Boutiques actives, crédit lisible, chiffre d'affaires — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remettre en service le chiffre d'affaires du réseau et la carte paiement/banque, ne compter que les boutiques qui ont travaillé ces dernières 24 h, et rendre les fenêtres « Crédit » / « Retraits non payés » lisibles d'un coup d'œil.

**Architecture:** Des index Firestore qui contiennent le champ sommé, gardés par un test qui confronte les formes de requête au fichier d'index. Le signal d'activité est `networkBalances/current.updatedAt`, déjà lu par `listNetworkCaisses`. Un module pur décide qui est actif et calcule le bilan des actives. Le reste est de l'écran.

**Tech Stack:** React 19, Vite, Tailwind v4 (jetons de `src/index.css`), Firestore web SDK, Vitest (`calcul`, `ecrans`), lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-22-boutiques-actives-et-credit-lisible-design.md`

## Global Constraints

- Jamais de push ni de déploiement sans demande ; jamais d'identifiants de production. Émulateurs : `demo-akayis-test`.
- Seul `firestore.indexes.json` change côté serveur. Les règles et les functions ne changent pas. L'utilisateur déploie les index (§28 du guide).
- `ACTIVITE_MS = 24 * 3_600_000`. Une boutique est active si `derniereActivite` est postérieure ou égale à `maintenant − ACTIVITE_MS`. Sans date, elle est inactive.
- Une boutique inactive ne compte pour rien dans le bilan : stock, espèces, crédit, retraits non payés.
- Le dealer ne change pas : `listNetworkCaisses` gagne un champ, rien de plus.
- Seuils de retard : crédit `24 * 3_600_000`, retraits non payés `BORNES_BADGE_MS[2]` (2 h).
- Mots exacts :
  - pastille « 80/87 boutiques » ;
  - « Comptées : les boutiques qui ont travaillé ces dernières 24 h » ;
  - rubrique « Sans mouvement depuis 24 h (N) » ;
  - « Rien depuis 1 jour », « Rien depuis N jours », « Aucun mouvement » ;
  - « N agents doivent à la boutique » / « 1 agent doit à la boutique » ;
  - « La boutique doit payer N agents » / « La boutique doit payer 1 agent » ;
  - « N en retard » ;
  - « N récents » / « 1 récent » ;
  - « En retard · plus d'un jour », « En retard · plus de 2 h » ;
  - « Récents · moins d'un jour », « Récents · moins de 2 h » ;
  - ancienneté « 40 min », « 5 h », « 1 jour », « 2 jours ».
- Couleurs :
  - Crédit : `brand-400` / `brand-500` ;
  - Retraits : `outflow` (#8a3324) et un brun foncé en dégradé ;
  - retard : `danger` / `danger-soft` ;
  - inactif : `warn` / `warn-soft`.
- Une seule suite complète à la fois.

## Review Focus

1. Une boutique sans document de soldes, ou au `updatedAt` absent ou illisible, est inactive. Elle ne casse ni le bilan, ni le tri, ni la pastille. → TC-561-03.
2. Le crédit d'une boutique inactive n'entre pas dans le bilan, même quand la callable le compte dans ses totaux. → TC-561-04.
3. Le seuil d'activité est inclus (exactement 24 h = active) ; l'heure de référence est celle de la lecture. → TC-561-02, TC-563-04.
4. Chaque agrégation `sum()` posée par l'app a son index avec le champ sommé ; un index retiré fait échouer TC-562. → TC-562-01..03.
5. Dans la fenêtre, un agent exactement au seuil est « En retard » (≥). Les deux sens ont leur propre seuil. → TC-558-12.

---

### Task 1: Les index des sommes, et leur garde

**Files:**
- Modify: `firestore.indexes.json`
- Create: `tests/unit/tc-562-index-des-sommes.test.js`
- Modify: `docs/deployer-les-functions.md` (nouveau §28)

**Interfaces:** Consumes `requetesTotaux()` and `GROUPES` (`src/utils/totauxReseau.js`), and `requetesBoutique(storeId, periode, { banque })` (`src/utils/tableauReseau.js`).

- [ ] **Step 1: Write the failing tests** — TC-562 lit `firestore.indexes.json` (`readFileSync`). Une forme est couverte s'il existe un index de même `collectionGroup` et de même `queryScope` dont les champs commencent par les champs d'égalité (dans n'importe quel ordre), suivis du champ d'intervalle s'il y en a un, puis du champ sommé.
  - `[TC-562-01]` chaque requête de `requetesTotaux()` est couverte. Portée `COLLECTION_GROUP`. Égalité : `type` et `statut` si présents. Intervalle : `createdAt`. Somme : `montant`.
  - `[TC-562-02]` chaque requête de `requetesBoutique('s1', { type: 'jour', cle: '2026-12-22' }, { banque: true })` est couverte. Portée `COLLECTION`, groupe = dernier segment du chemin. Égalité : ses filtres. Somme : son `somme`.
  - `[TC-562-03]` le contrôle refuse un index sans le champ sommé : un fichier d'index factice, sans `montant`, rend la forme non couverte.
- [ ] **Step 2: Run** `npx vitest run tests/unit/tc-562-index-des-sommes.test.js`. Expected: FAIL sur 01 et 02.
- [ ] **Step 3: Implement** — ajouter les 11 index de la spec, sans toucher aux autres. Écrire le §28 du guide sur le modèle du §27 :
  - `npx firebase deploy --only firestore:indexes --project production` ;
  - répondre NON à toute proposition de suppression ;
  - attendre « Activé » ;
  - essai : le tableau de bord montre le chiffre d'affaires, et la carte paiement/banque d'une boutique se remplit ;
  - sinon, lire `[totauxReseau] agrégat indisponible` dans la console.
- [ ] **Step 4: Run** la même commande. Expected: 3 passed.
- [ ] **Step 5: Commit** `fix(index): les sommes du réseau et d'une boutique ont leur index avec le champ sommé (TC-562)`.

### Task 2: Qui a travaillé ces dernières 24 h

**Files:**
- Create: `src/utils/activiteBoutiques.js`
- Modify: `src/services/dealerService.js` (`listNetworkCaisses` : `derniereActivite`)
- Test: `tests/unit/tc-561-activite-boutiques.test.js`
- Test: `tests/unit/tc-030-dealer-service.test.js` (un cas `[CAI-..]`)

**Interfaces — Produces:**
- `ACTIVITE_MS` ;
- `aTravaille(caisse, maintenant: number) → boolean` ;
- `bilanDesActives(caisses: object[], dehors: object|null, maintenant: number) → { comptees, total, sommeStock, sommeLiquidite, illisibles, depots: number|null, retraits: number|null }` ;
- `rienDepuis(derniereActivite: Date|null, maintenant: number) → string`.

`bilanDesActives` :
- `total` vaut `caisses.length` ;
- `comptees` est le nombre d'actives ;
- les sommes et `illisibles` portent sur les actives seulement ;
- `depots` et `retraits` sont la somme de `dehors.parBoutique` dont `storeId` est actif, ou `null` quand `dehors` est `null`.

`rienDepuis` :
- jours pleins (`Math.floor`), au moins 1 ;
- « Rien depuis 1 jour » / « Rien depuis N jours » ;
- « Aucun mouvement » sans date.

`listNetworkCaisses` :
- `derniereActivite: Date|null` vient de `data().updatedAt?.toDate?.()` du document de soldes ;
- `null` sans document ou sans date lisible ;
- rien d'autre ne change.

- [ ] **Step 1: Write the failing tests.**
  - `[TC-561-01]` actives et inactives triées sur un jeu de 4 caisses.
  - `[TC-561-02]` le seuil : exactement 24 h compte comme actif ; 24 h + 1 ms, non.
  - `[TC-561-03]` sans date, ou avec une date invalide : inactive ; `aTravaille` ne lève pas.
  - `[TC-561-04]` `bilanDesActives` :
    - sommes et `illisibles` sur les seules actives ;
    - le crédit d'une boutique inactive n'est pas compté ;
    - `depots` et `retraits` valent `null` sans `dehors` ;
    - « 2/4 » : `comptees` 2, `total` 4.
  - `[TC-561-05]` `rienDepuis` : 25 h → « Rien depuis 1 jour » ; 3,5 jours → « Rien depuis 3 jours » ; `null` → « Aucun mouvement ».
  - `[CAI-..]` dans TC-030 :
    - un document de soldes avec `updatedAt: { toDate: () => d }` donne `derniereActivite: d` ;
    - sans `updatedAt`, ou sans document, donne `null`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/tc-561-activite-boutiques.test.js tests/unit/tc-030-dealer-service.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** la même commande. Expected: pass.
- [ ] **Step 5: Commit** `feat(patron): qui a travaillé ces dernières 24 h, sans lecture de plus (TC-561)`.

### Task 3: L'onglet Boutiques ne compte que les boutiques actives

**Files:**
- Modify: `src/components/patron/BilanReseau.jsx`
- Modify: `src/pages/admin/PatronBoutiques.jsx`
- Test: `tests/components/tc-556-bilan-reseau.test.jsx` (mise à jour)
- Test: `tests/components/tc-563-boutiques-actives.test.jsx`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `BilanReseau` reçoit `bilan` (le retour de `bilanDesActives`) à la place de `caisses` ;
  - il garde `dehorsEnVol`, `dehorsEnEchec`, et `dehors` (pour `illisibles` et `horsReseau`).

`PatronBoutiques` :
- prend `luA = Date.now()` dans `charger()`, quand les caisses arrivent ;
- calcule `bilanDesActives(caisses.caisses, dehors, luA)`.

La liste :
- les actives d'abord ;
- puis `<h3>` « Sans mouvement depuis 24 h (N) » (`text-warn`, majuscules comme la maquette) et les inactives ;
- chaque groupe trié par nom, avec le même filtre de recherche ;
- une carte inactive a une bordure pointillée, un fond `canvas`, son nom et ses montants en `text-ink-muted`, et une pastille `rienDepuis(...)` (`bg-warn-soft text-warn`) à côté du nom.

`BilanReseau` :
- la pastille `bg-success-soft text-success` « {comptees}/{total} boutiques » (`data-testid="bilan-comptees"`) remplace « N boutiques » ;
- la ligne « Comptées : … » est dessous ;
- les quatre montants viennent de `bilan` ;
- les états « … », « Indisponible », « Inconnu » et « incomplet » restent ;
- « Inconnu » quand toutes les actives sont illisibles ;
- avec 0 active : la pastille « 0/N » et des montants à 0.

- [ ] **Step 1: Write the failing tests.** Ajouter des dates aux doublures de TC-556 : les caisses actives par défaut, avec `derniereActivite` = maintenant − 1 h.
  - TC-563 :
    - `[TC-563-01]` 3 actives, 1 inactive : pastille « 3/4 boutiques », sommes des 3, crédit de l'inactive exclu du bilan ;
    - `[TC-563-02]` la rubrique « Sans mouvement depuis 24 h (1) » est après la dernière carte active, et la carte inactive porte « Rien depuis 3 jours » ;
    - `[TC-563-03]` la recherche filtre les deux groupes ; sans inactive filtrée, la rubrique disparaît ;
    - `[TC-563-04]` l'heure de référence est celle de la lecture : avec `vi.useFakeTimers`, avancer de 2 h sans relire ne change pas les groupes ;
    - `[TC-563-05]` « Comptées : les boutiques qui ont travaillé ces dernières 24 h » est présent ; aucun texte « ne sont pas comptées ».
  - TC-556-01 attend `bilan-comptees` = « 3/3 boutiques » au lieu de « 3 boutiques ».
- [ ] **Step 2: Run** `npx vitest run tests/components/tc-563-boutiques-actives.test.jsx tests/components/tc-556-bilan-reseau.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** la même commande, plus `tests/components/tc-271-boutiques-patron.test.jsx` et `tests/components/tc-559-fenetre-credit.test.jsx`. Adapter leurs doublures (`derniereActivite`) seulement si un test l'exige, et dire pourquoi dans le registre. Expected: pass.
- [ ] **Step 5: Commit** `feat(patron): le bilan et la liste ne comptent que les boutiques qui ont travaillé ces dernières 24 h (TC-563)`.

### Task 4: La pastille « 80/87 boutiques » du tableau de bord

**Files:**
- Modify: `src/components/patron/TotauxReseau.jsx`
- Test: `tests/components/tc-486-tableau-gerant.test.jsx`

`TotauxReseau` :
- lit `listNetworkCaisses()` à l'ouverture, en parallèle des totaux, avec un drapeau `vivant` ;
- compte les actives avec `aTravaille(c, Date.now())` à la réponse ;
- affiche :
  - pendant la lecture, une pastille « … » ;
  - prêt : « {actives}/{total} boutiques » (`data-testid="totaux-comptees"`), mêmes classes que le bilan ;
  - en échec : le texte « tout le réseau » ;
- ne relit pas les caisses sur Réessayer : le bouton porte sur les totaux.

- [ ] **Step 1: Write the failing tests.** Doubler `dealerService.js` (`listNetworkCaisses`) dans TC-486.
  - `[TG-12]` : 2 actives sur 3 → « 2/3 boutiques » ; plus de texte « tout le réseau ».
  - `[TG-13]` : en échec → « tout le réseau », et le chiffre d'affaires s'affiche quand même.
  - TG-01 adapté : il ne cherche plus « tout le réseau ».
- [ ] **Step 2: Run** `npx vitest run tests/components/tc-486-tableau-gerant.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** la même commande. Expected: pass.
- [ ] **Step 5: Commit** `feat(patron): le tableau de bord dit combien de boutiques ont travaillé (TC-486)`.

### Task 5: Les fenêtres lisibles d'un coup d'œil

**Files:**
- Modify: `src/utils/enAttenteBoutique.js`
  - ajouter `SEUILS_RETARD_MS = { depot: 24 * 3_600_000, retrait: BORNES_BADGE_MS[2] }` et `ageCourt(ms) → string` ;
  - retirer `depuisEnClair` et `ANCIEN_MS` s'ils n'ont plus d'importeur (preuve `grep`).
- Modify: `src/components/patron/FenetreEnAttente.jsx`
- Test: `tests/unit/tc-558-en-attente-boutique.test.js`
- Test: `tests/components/tc-559-fenetre-credit.test.jsx`

`ageCourt` :

| Âge | Texte |
|---|---|
| sous 1 h | « N min », plancher 1 |
| sous 24 h | « N h » |
| sinon | « 1 jour » / « N jours » |
| `null` | `''` |

La fenêtre suit la maquette (Main.dc.html, Retraits.dc.html) et la spec §1 :
- l'en-tête de `Dialog` garde « Fermer » en toutes lettres ;
- le titre reste « Crédit » / « Retraits non payés » ;
- la description devient le nom de la boutique seul ;
- la tuile d'icône (`ArrowDownLeft` / `ArrowUpRight` de lucide) est en tête du corps, ou dans l'en-tête si `Dialog` le permet sans changer les autres fenêtres. C'est au constructeur de choisir, et son choix va au registre.

Les états non-liste (lecture, échec, hors connexion, vide) ne changent pas. Le bandeau, les pastilles et les groupes ne s'affichent qu'avec une liste. La phrase des montants illisibles reste sous la liste.

- [ ] **Step 1: Write the failing tests.**
  - TC-558 :
    - `[TC-558-09]` réécrit pour `ageCourt` ;
    - `[TC-558-12]` `SEUILS_RETARD_MS` : `depot` 24 h, `retrait` = `BORNES_BADGE_MS[2]`.
  - TC-559 :
    - `[TC-559-02]` réécrit :
      - le bandeau porte « 2 agents doivent à la boutique » et le total ;
      - les pastilles « 1 en retard » et « 1 récent » ;
      - « En retard · plus d'un jour » contient KABORE avec la pastille « 2 jours » en `text-danger` ;
      - « Récents · moins d'un jour » contient OUEDRAOGO avec « 5 h » ;
    - `[TC-559-03]` réécrit :
      - « La boutique doit payer 1 agent » ;
      - un retrait de 3 h est en retard (seuil 2 h), sous « En retard · plus de 2 h » ;
    - `[TC-559-15]` un groupe vide ne s'affiche pas, ni sa pastille.

  Les autres TC-559 gardent leurs attentes (« Lecture en cours… », « Fermer », la course). Ajuster seulement les textes qui changent par décision de la spec : « N agents » devient la phrase du bandeau, et la description « · dépôts non terminés » devient le nom seul.
- [ ] **Step 2: Run** `npx vitest run tests/unit/tc-558-en-attente-boutique.test.js tests/components/tc-559-fenetre-credit.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** la même commande. Expected: pass.
- [ ] **Step 5: Commit** `feat(patron): les fenêtres du crédit et des retraits lisibles d'un coup d'œil (TC-558, TC-559)`.

### Task 6: Banc, captures, suites, documents

**Files:**
- Modify: `src/preview-doubles/dealerService.js` (`derniereActivite` : quelques boutiques inactives, dont NIAOGHO depuis 3 jours)
- Modify: `docs/rester-dans-le-quota-gratuit.md` (§A10 : la pastille du tableau de bord ≈ 90 lectures)

- [ ] **Step 1:** Doublure : `derniereActivite` = maintenant − 1 h pour la plupart des boutiques ; − 3 jours pour 3 d'entre elles ; `null` pour une.
- [ ] **Step 2: Run** `npm run lint`, `npm run test:unit`, `npm run test:components`, `npm run build`, une à la fois. Expected: 0 erreur, tout vert.
- [ ] **Step 3: Capture** à 390 et 320 px (`MSYS_NO_PATHCONV=1`) :
  - la fenêtre Crédit ;
  - la fenêtre Retraits ;
  - le bilan ;
  - une carte inactive ;
  - la carte « Aujourd'hui ».

  Les lire, et corriger ce qui déborde.
- [ ] **Step 4: Commit** `chore(patron): banc et quota pour les boutiques actives`.

# La disposition de l'espace patron — plan d'exécution

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre l'espace patron intuitif pour un patron âgé sur téléphone : ouverture sur Boutiques, onglets lisibles, carte « Bilan du réseau », recherche et « Nouvelle boutique » sur une ligne, cartes de boutiques sans tri ni date, journée sans classements.

**Architecture:** Front seul, aucune lecture ni écriture Firestore de plus : le bilan réutilise les deux sommes que `PatronBoutiques` lit déjà. Un composant `BilanReseau` ; `TableauJournee` gagne une prop `classements` (vraie par défaut, la caissière ne change pas).

**Tech Stack:** React 19, Vite, Tailwind v4 (jetons de `src/index.css`), Vitest (projets `calcul` et `ecrans`), banc d'essai `preview.jsx` + `scripts/capture-ecran.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-21-disposition-patron-design.md` (maquette : https://claude.ai/artifact/65NJW7zBaNHYxaJ4ETxpQd).

## Global Constraints

- Textes exacts : « Bilan du réseau », « N boutiques », « Stock Orange », « Espèces », « Crédit », « Retraits non payés », « Chercher », « Nouvelle boutique », « Nouveau numéro », « Flotte 70 11 22 33 · Dealer 76 44 55 66 » (jamais « Dealer Orange », jamais de date), « Numéros non saisis », « Indisponible », « … », « Inconnu ».
- Tailles : aucun texte de l'espace patron touché par ce chantier sous 13 px ; montants du bilan 18 px, des cases 16 px ; boutons et onglets ≥ 48 px de haut.
- L'onglet Clients ne change pas. Le tableau de bord de la caissière garde ses classements.
- Aucune lecture Firestore de plus ; jamais « 0 » pour une valeur inconnue (en-tête de `PatronBoutiques.jsx`).
- Aucun déploiement, aucun push sans demande. Jamais deux suites complètes en même temps.

## Review Focus

1. **Noms longs et montants à 9 chiffres à 390 px** (« C2EGF BOBO-DIOULASSO », « 132 750 000 FCFA ») : rien ne déborde, le montant du bilan tient sur une ligne. → Task 4, captures.
2. **Hors connexion à l'ouverture** : « Nouvelle boutique » grisé avec « Connexion requise » sans casser la ligne de recherche. → Task 2, TC-556-09.
3. **Un patron qui arrive par `/` ou un ancien favori `/admin`** : `/` le mène sur Boutiques, `/admin` reste Clients. → Task 1, TC-027 et TC-043.
4. **La limite des 7 jours de « Nouveau numéro »** : 6 j 23 h → l'étiquette, 7 j 1 h → rien. → Task 2, TC-556-06.
5. **Un bilan incomplet** (caisses ou opérations illisibles) : la réserve est dite sous le bilan, les montants ne passent pas pour complets. → Task 2, TC-556-08.

---

### Task 1: La coquille — ordre des onglets, tailles, arrivée sur Boutiques

**Files:**
- Modify: `src/constants/navigation.js:90-94` (ordre), `src/layouts/AdminLayout.jsx:57-97` (tailles), `src/utils/roleRouting.js:21`
- Test: `tests/components/tc-266-shell-patron.test.jsx`, `tests/unit/tc-027-role-routing-layouts.test.jsx:209`, `tests/unit/tc-043-signin-role-navigation.test.jsx:218-226`

**Interfaces:**
- Produces: `ADMIN_NAV_ITEMS` = Boutiques `/admin/boutiques`, Tableau de bord `/admin/tableau-de-bord`, Clients `/admin` ; `getDefaultRouteForRole(SYSTEM_MANAGER) === '/admin/boutiques'`.

- [ ] **Step 1: Tests d'abord**
  - TC-266-01 devient `expect(ADMIN_NAV_ITEMS.map(i => i.path)).toEqual(['/admin/boutiques', '/admin/tableau-de-bord', '/admin'])` (titre : « Boutiques, Tableau de bord et Clients »).
  - `[TC-266-11] onglets lisibles` : chaque lien de la barre a `text-sm`, pas `uppercase`, `min-h-14` ; « Se déconnecter » a `text-sm` et `min-h-12`.
  - TC-027 l.209 : `'/admin/boutiques'` ; TC-043 (N-1) : arrivée `'/admin/boutiques'` (titre ajusté).
- [ ] **Step 2: RED** — `npx vitest run tests/components/tc-266-shell-patron.test.jsx tests/unit/tc-027-role-routing-layouts.test.jsx tests/unit/tc-043-signin-role-navigation.test.jsx`. Expected: les quatre assertions ci-dessus échouent.
- [ ] **Step 3: Implémenter** — l'ordre, `text-sm font-semibold` (actif `font-extrabold text-brand-500`), icônes `h-6 w-6`, « Se déconnecter » `text-sm min-h-12` ; `roleRouting` → `'/admin/boutiques'`. `end={item.path === '/admin'}` reste.
- [ ] **Step 4: GREEN** — même commande, plus `tests/unit/tc-028-app-integration.test.jsx`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(patron): l'espace s'ouvre sur Boutiques, onglets plus lisibles (TC-266, TC-027, TC-043)`.

### Task 2: L'onglet Boutiques — bilan, ligne de recherche, cartes

**Files:**
- Create: `src/components/patron/BilanReseau.jsx`
- Modify: `src/pages/admin/PatronBoutiques.jsx`, `src/components/patron/NouvelleBoutique.jsx:140-151` (style du bouton seulement)
- Test: `tests/components/tc-556-bilan-reseau.test.jsx` (nouveau), `tests/components/tc-271-boutiques-patron.test.jsx` (mis à jour), `tests/components/tc-368-nouvelle-boutique.test.jsx` (doit rester vert)

**Interfaces:**
- Produces: `BilanReseau({ caisses, dehors, dehorsEnVol, dehorsEnEchec })` — `caisses` = réponse de `listNetworkCaisses` ou `null` (en lecture) ; `data-testid` `bilan-reseau`, `bilan-stock`, `bilan-especes`, `bilan-credit`, `bilan-retraits` (sur le montant), `bilan-reserves` (les phrases, absent sans réserve). Cartes : `numeros-${storeId}` (texte), `numero-nouveau-${storeId}` (étiquette), `credit-${storeId}`, `retrait-${storeId}` gardés.

- [ ] **Step 1: TC-556 d'abord** (même amorce que TC-271 : `listNetworkCaisses`, `listArgentDehors` simulés)
  - `[TC-556-01]` titre « Bilan du réseau », « 3 boutiques » (`caisses.total`), `bilan-stock` = `formatCurrency(sommeStock)`, `bilan-especes` = `formatCurrency(sommeLiquidite)`, `bilan-credit` = `formatCurrency(dehors.depots)`, `bilan-retraits` = `formatCurrency(dehors.retraits)`, avec les libellés exacts « Stock Orange », « Espèces », « Crédit », « Retraits non payés ».
  - `[TC-556-02]` taper dans « Chercher » réduit les cartes, jamais les montants du bilan.
  - `[TC-556-03]` caisses en lecture → `bilan-stock` et `bilan-especes` = « … » ; argent dehors en lecture → `bilan-credit` = « … » ; en échec → « Indisponible » (et « — » dans `credit-${id}`) ; caisses en échec → `ErrorState` et aucun `bilan-reseau`.
  - `[TC-556-04]` plus de `combobox` « Trier les boutiques » ; les cartes sont dans l'ordre des noms.
  - `[TC-556-05]` le champ « Filtrer les boutiques » et le bouton « Nouvelle boutique » sont dans le même `data-testid="ligne-recherche"`.
  - `[TC-556-06]` numéros `{ flotte: '70112233', dealer: '76445566', modifiesLe }` → `numeros-${id}` = « Flotte 70 11 22 33 · Dealer 76 44 55 66 », sans « Orange » ni « changés » ; `modifiesLe` à −6 j 23 h → `numero-nouveau-${id}` « Nouveau numéro » ; à −7 j 1 h ou absent → pas d'étiquette.
  - `[TC-556-07]` les cases d'une carte : « Stock Orange », « Espèces », « Crédit », « Retraits non payés ».
  - `[TC-556-08]` `caisses.illisibles = 1` et `dehors.illisibles = 2` → `bilan-reserves` contient « 1 caisse illisible » et « 2 opérations n’ont pas pu être lues ».
  - `[TC-556-09]` `navigator.onLine` faux → « Nouvelle boutique » grisé, « Connexion requise » visible, toujours dans `ligne-recherche`.
- [ ] **Step 2: RED** — `npx vitest run tests/components/tc-556-bilan-reseau.test.jsx`. Expected: FAIL (composant absent, tri présent, date présente).
- [ ] **Step 3: Implémenter** — `BilanReseau` (une ligne par chiffre : libellé 15 px avec pastille `bg-net-orange` / `bg-inflow` / `bg-brand-400` / `bg-outflow`, montant 18 px `font-extrabold whitespace-nowrap tabular-nums`) ; dans `PatronBoutiques` : bilan en haut, puis `ligne-recherche` (champ avec loupe `Search` de lucide, placeholder « Chercher », `aria-label` « Filtrer les boutiques » gardé, puis `<NouvelleBoutique onCreee={charger} />`), puis les cartes ; supprimer le `select` et `TRIS` de la page (tri fixe `TRI_DEFAUT`) ; `NumerosBoutique` sans date, « Dealer » sans `DEALER_NETWORK`, étiquette « Nouveau numéro » (`bg-warn-soft text-warn`) quand `Date.now() - modifiesLe < 7 j` ; cases : libellé `text-[13px]` en minuscules avec pastille, montant `text-base font-extrabold`. Bouton de `NouvelleBoutique` : plein `bg-brand-500 text-white`, `min-h-13 text-base`. Les deux lignes grises `somme-caisses` / `somme-dehors` disparaissent (le bilan les remplace).
- [ ] **Step 4: Mettre TC-271 à jour** — chaque assertion qui lit l'ancien dessin passe au nouveau, sans perdre ce qu'elle protège : libellés (« argent dehors » → « Crédit », « clients non payés » → « Retraits non payés »), `somme-caisses` / `somme-dehors` → `bilan-*` / `bilan-reserves`, TC-271-07 (« tri par défaut A → Z ») → « toujours par nom, sans tri » ; chaque changement noté au registre.
- [ ] **Step 5: GREEN** — `npx vitest run tests/components/tc-556-bilan-reseau.test.jsx tests/components/tc-271-boutiques-patron.test.jsx tests/components/tc-368-nouvelle-boutique.test.jsx`. Expected: PASS.
- [ ] **Step 6: Commit** — `feat(patron): l'onglet Boutiques — bilan du réseau, recherche et nouvelle boutique sur une ligne (TC-556)`.

### Task 3: La journée sans classements côté patron, et deux textes plus grands

**Files:**
- Modify: `src/components/tableauDeBord/TableauJournee.jsx:30-46`, `src/pages/admin/PatronJourneeBoutique.jsx`, `src/components/patron/BoutiquesReseau.jsx` (en-tête des colonnes et « Classer » en `text-sm`)
- Test: `tests/components/tc-557-journee-patron.test.jsx` (nouveau), `tests/components/tc-482-tableau-journee.test.jsx` (doit rester vert), `tests/components/tc-554-boutiques-reseau.test.jsx`, `tests/components/tc-486-tableau-gerant.test.jsx`

**Interfaces:**
- Produces: `TableauJournee({ …, classements = true })`.

- [ ] **Step 1: TC-557 d'abord** — `[TC-557-01]` `PatronJourneeBoutique` (services simulés comme TC-486) n'affiche aucun des titres de `Classements` (les relever dans `Classements.jsx`) ; `[TC-557-02]` `TableauJournee` sans prop les affiche toujours (la caissière) ; `[TC-557-03]` dans `BoutiquesReseau`, `classer-nom` et l'en-tête des colonnes portent `text-sm`.
- [ ] **Step 2: RED** — `npx vitest run tests/components/tc-557-journee-patron.test.jsx`. Expected: FAIL sur 01 et 03.
- [ ] **Step 3: Implémenter** — la prop, `classements={false}` dans la page du patron, les deux `text-sm`.
- [ ] **Step 4: GREEN** — `npx vitest run tests/components/tc-557-journee-patron.test.jsx tests/components/tc-482-tableau-journee.test.jsx tests/components/tc-554-boutiques-reseau.test.jsx tests/components/tc-486-tableau-gerant.test.jsx`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(patron): la journée d'une boutique sans classements côté patron (TC-557)`.

### Task 4: Le banc et les captures à 390 px

**Files:**
- Modify: `src/preview.jsx` (`PosteGerant` : route `/admin/boutiques` → `PatronBoutiques`), `src/preview-doubles/dealerService.js` (des `numeros` sur les caisses : flotte et dealer pour la plupart, `modifiesLe` d'il y a 2 jours pour une, aucun pour une autre)

- [ ] **Step 1: Captures** — `node scripts/capture-ecran.mjs <scratchpad>/patron-390-boutiques.png '#preview' 390 'espace=gerant&chemin=/admin/boutiques'`, la même avec `&caisses=erreur`… si le double le propose (sinon seulement l'écran garni), puis `'espace=gerant&chemin=/admin/tableau-de-bord/<id>'` pour la journée, et une à 1 440 px. Expected: conforme à la maquette, rien ne déborde (Review Focus 1), plus de classements dans la journée.
- [ ] **Step 2: Lint et build** — `npx eslint src tests/components/tc-556-bilan-reseau.test.jsx tests/components/tc-557-journee-patron.test.jsx` puis `npm run build`. Expected: 0 erreur, build OK.
- [ ] **Step 3: Commit** — `test(patron): le banc montre l'onglet Boutiques, captures à 390 px`.

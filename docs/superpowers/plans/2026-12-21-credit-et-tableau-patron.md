# Le crédit d'une boutique, et un tableau de bord épuré — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sur téléphone, le patron voit chez qui est le crédit d'une boutique, appelle la boutique d'un geste, lit un tableau de bord réduit au total du jour, et trouve paiement et banque dans la page de chaque boutique.

**Architecture:** Front seul. Une fenêtre par le bas (variante de `Dialog`) lit les opérations non terminées de la boutique touchée, avec les règles de `listOutstandingDrafts` portées dans un module pur. `TotauxReseau` perd sa période et sa barre. La carte des boutiques du chantier 3 devient une simple liste de liens. Une carte de la boutique réutilise `chiffresBoutique`. Le code devenu mort part en dernier.

**Tech Stack:** React 19, Vite, Tailwind v4 (jetons de `src/index.css`), Firestore web SDK, Vitest (projets `calcul` et `ecrans`), Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-21-credit-et-tableau-patron-design.md`

## Global Constraints

- Rien à déployer : aucune function, règle ni index ne change.
- Jamais de push, de déploiement, ni d'identifiants de production. Émulateurs seulement, projet `demo-akayis-test`.
- Aucun état de lecture ne ressemble à un zéro : lecture, échec et hors connexion se disent.
- Mots exacts de l'écran (spec) :
  - fenêtre : « Crédit », « Retraits non payés », « <NOM> · dépôts non terminés », « <NOM> · retraits à payer », « Fermer », « N agents » / « 1 agent », « Code <code> », « · N opérations » (≥ 2), « depuis N min », « depuis N h », « depuis 1 jour », « depuis N jours », « Rien en attente », « La liste n'a pas pu être lue », « Hors connexion : liste gardée sur cet appareil. », « Hors connexion : la liste n'a pas pu être lue. », « 1 opération sans montant lisible n'est pas comptée » / « N opérations sans montant lisible ne sont pas comptées » ;
  - lien d'appel : « Appeler la flotte 70 44 55 66 » ;
  - tableau de bord : « Aujourd'hui », « tout le réseau », « Chiffre d'affaires », « Dépôts », « Retraits », « N dépôts » / « 1 dépôt » / « 0 dépôt », « N retraits » / « 1 retrait » / « 0 retrait » ;
  - carte de la boutique : « Paiement des retraits et banque » (« Paiement des retraits » sans la banque), « Moyenne des paiements de retrait », « Passages à la banque », « Indisponible », « Hors connexion ».
- Cibles tactiles d'au moins 44 px ; « Fermer » 48 px (`min-h-12`) ; lignes de la liste 56 px (`min-h-14`).
- Une seule suite complète à la fois.
- Une suppression de fichier se prouve : `grep` sans importeur, puis suites vertes.

## Review Focus

1. Une lecture de la fenêtre qui répond après sa fermeture, ou après sa réouverture sur une autre boutique, ne doit rien écrire : la fenêtre montre toujours la boutique qu'on vient de toucher. Test TC-559-09.
2. Le total de la fenêtre égale celui de la case pour les mêmes opérations. Mêmes exclusions, même montant, même normalisation du type que `aggregateOutstandingDrafts`. Test TC-558-11, qui confronte les deux fonctions.
3. Un nom d'agent très long, à 320 px ou en grand texte, passe à la ligne. Le montant ne se coupe jamais (`whitespace-nowrap`). À vérifier sur les captures de la tâche 5.
4. Toucher « Crédit » pendant que la callable est en vol (« … ») ou en échec (« — ») ouvre quand même la fenêtre, qui lit de son côté. Test TC-559-10.
5. À minuit, le tableau de bord passe au jour suivant sans recharger. TC-554-12, gardé.

---

### Task 1: Les règles de la fenêtre, et sa lecture

**Files:**
- Create: `src/utils/enAttenteBoutique.js`
- Create: `src/services/enAttenteBoutiqueService.js`
- Test: `tests/unit/tc-558-en-attente-boutique.test.js`

**Interfaces:**
- Produces:
  - `regrouperEnAttente(lignes: object[], sens: 'depot'|'retrait', maintenant: number) → { agents: Array<{ cle: string, nom: string, code: string|null, reste: number, operations: number, depuisMs: number|null }>, total: number, illisibles: number }` ;
  - `depuisEnClair(ms: number|null) → string` ;
  - `ANCIEN_MS = 24 * 3_600_000` ;
  - `lireEnAttenteBoutique(storeId: string) → Promise<{ lignes: object[], depuisServeur: boolean }>`.

Les règles, copiées de `functions/src/dealerMetrics/listOutstandingDrafts.js` :

- écartées : `estRembSiege`, `estTransfertArgent` et `estBanque` (`src/utils/rembSiege.js`, `transfertArgent.js`, `banque.js`) ;
- sens : le type normalisé (`String(type ?? '').trim().normalize('NFD')`, accents retirés, minuscules) doit égaler `sens` ;
- montant : `remainingAmount` s'il est un nombre fini, sinon `montant` s'il l'est ; sinon la ligne du sens compte dans `illisibles`, pas dans le total ;
- une ligne à 0 ajoute 0 et ne crée pas d'agent ;
- les lignes d'un autre type sont ignorées.

Le regroupement :

- clé : `clientId`, sinon `code`, sinon `nomDeLigne(ligne)` (`src/utils/helpers.js`), sinon `id` ;
- `reste` : la somme des montants ;
- `operations` : le nombre de lignes ;
- `depuisMs` : `maintenant − ` le plus ancien `instantDeDepart(ligne)` (`src/utils/attente.js`), ou `null` si aucun n'est lisible ;
- `code` : le premier `code` non vide ;
- tri : `depuisMs` décroissant (`null` à la fin), puis `nom` (`localeCompare(…, 'fr')`).

`depuisEnClair` :

| `ms` | Résultat |
|---|---|
| `null` | `''` |
| sous 1 h | « depuis N min », plancher à 1 |
| sous 24 h | « depuis N h », arrondi vers le bas |
| sinon | « depuis 1 jour » / « depuis N jours » |

`lireEnAttenteBoutique` :

- `getDocs(collection(db, 'clients/${storeId}/drafts'))` ;
- `lignes` : `{ id, ...data() }` ;
- `depuisServeur` : `snap.metadata?.fromCache !== true`, motif de `journeeBoutiqueService.js` ;
- une erreur remonte telle quelle.

- [ ] **Step 1: Write the failing tests** — `describe('TC-558 …')` :
  - `[TC-558-01]` un dépôt est compté par `remainingAmount` plutôt que `montant` : `{ type: 'Dépôt', montant: 100000, remainingAmount: 40000 }` → `total` 40000 ;
  - `[TC-558-02]` `Remb. siège`, `Transfert argent` et `Banque` en dépôt sont écartés : total 0, aucun agent, `illisibles` 0 ;
  - `[TC-558-03]` « Depot », « dépôt », « DÉPÔT » comptent en `depot` ; « Retrait » non ;
  - `[TC-558-04]` le sens `retrait` ne compte que les retraits ;
  - `[TC-558-05]` montant illisible (`montant: '12'`, aucun reste) → `illisibles` 1, total inchangé ;
  - `[TC-558-06]` deux dépôts du même `clientId` : un agent, `reste` = somme, `operations` 2, `depuisMs` = le plus ancien ;
  - `[TC-558-07]` sans `clientId`, la clé est `code` ; sans `code`, le nom ; sans nom (`client` absent), l'`id` ;
  - `[TC-558-08]` tri : la plus vieille d'abord, sans date à la fin, à égalité par nom ;
  - `[TC-558-09]` `depuisEnClair` : 30 s → « depuis 1 min », 40 min → « depuis 40 min », 5 h 59 → « depuis 5 h », 26 h → « depuis 1 jour », 50 h → « depuis 2 jours », `null` → `''` ;
  - `[TC-558-10]` le service, avec `firebase/firestore` et `config/firebase.js` simulés comme dans `tests/unit/tc-553-tableau-reseau-service.test.js` : il lit `clients/s1/drafts`, rend les lignes avec leur `id`, et `depuisServeur: false` quand `metadata.fromCache` est vrai ;
  - `[TC-558-11]` même jeu passé à `aggregateOutstandingDrafts` (`functions/src/dealerMetrics/listOutstandingDrafts.js`, `stores: [{ id: 's1', data: () => ({ name: 'S1' }) }]`, `storeId: 's1'` sur chaque ligne) : son `depots` égale `regrouperEnAttente(…, 'depot').total`, et pareil pour les retraits.
- [ ] **Step 2: Run** `npx vitest run tests/unit/tc-558-en-attente-boutique.test.js`. Expected: FAIL, modules introuvables.
- [ ] **Step 3: Implement** les deux modules, avec un en-tête qui dit d'où viennent les règles et pourquoi elles doivent rester celles de la callable.
- [ ] **Step 4: Run** la même commande. Expected: 11 passed.
- [ ] **Step 5: Commit** `feat(patron): les règles et la lecture du crédit d'une boutique (TC-558)`.

### Task 2: La fenêtre « Crédit », et l'appel de la flotte

**Files:**
- Modify: `src/components/ui/Dialog.jsx` — props `bas = false`, `fermerEnClair = false`
- Create: `src/components/patron/FenetreEnAttente.jsx`
- Modify: `src/pages/admin/PatronBoutiques.jsx` — `Case`, `NumerosBoutique`, l'état de la fenêtre
- Test: `tests/components/tc-559-fenetre-credit.test.jsx`

**Interfaces:**
- Consumes: `regrouperEnAttente`, `depuisEnClair`, `ANCIEN_MS`, `lireEnAttenteBoutique` (tâche 1).
- Produces:
  - `<FenetreEnAttente boutique={{ storeId, nom } | null} sens="depot"|"retrait" onClose={fn} />`, ouverte quand `boutique` n'est pas `null` ;
  - `Dialog` : `bas` et `fermerEnClair`.

`Dialog`, deux variantes :

- `bas` : le voile aligne en bas, sans marge (`items-end p-0`). Le panneau est `w-full max-h-[85vh] rounded-t-2xl flex flex-col overflow-hidden`, son corps `min-h-0 overflow-y-auto`.
- `fermerEnClair` : le bouton de fermeture montre le mot « Fermer » (`min-h-12 rounded-lg border border-line px-4 text-[15px] font-bold text-ink`) au lieu de la croix. Son nom accessible reste « Fermer ».
- Sans ces props, rien ne change : `tests/components/tc-123-dialog.test.jsx` et `tc-259` restent verts.

`FenetreEnAttente` :

- elle lit à chaque ouverture, et à chaque Réessayer ;
- elle ferme une lecture en vol par un drapeau `vivant`, propre à l'effet, sur `[boutique?.storeId, sens, essai]` ;
- `maintenant = Date.now()` est pris à la réponse ;
- elle porte les états et les mots du tableau de la spec ;
- ligne de total : « N agents » à gauche, `formatCurrency(total)` à droite ;
- lignes : `<ul>`, une par agent :
  - à gauche, le nom (`break-words`), puis « Code X » et « · N opérations » ;
  - à droite, le reste (`whitespace-nowrap`), puis `depuisEnClair`, en `text-warn` si `depuisMs >= ANCIEN_MS`, sinon `text-ink-muted`.

`PatronBoutiques` :

- `Case` prend `onOuvrir` et `nomOuvrir`. Le `<div>` de la case devient `relative` et reçoit un `<button type="button" className="absolute inset-0 rounded-xl" aria-label={nomOuvrir} data-testid="ouvrir-…">`. Un « › » s'affiche (`aria-hidden`) dans le `dt`. La structure `dl/dt/dd` et les testids `credit-…` et `retrait-…` restent.
- Nom des boutons : « Voir le crédit de <NOM> » et « Voir les retraits non payés de <NOM> » ; testids `ouvrir-credit-<id>`, `ouvrir-retrait-<id>`.
- Le bouton est actif même quand la case dit « … » ou « — ».
- État de la page : `fenetre = { boutique: { storeId, nom }, sens } | null`.
- `NumerosBoutique` : le `<p data-testid="numeros-…">` garde exactement son texte (« Flotte 70 11 22 33 · Dealer 76 44 55 66 »). Juste après le numéro de flotte, il insère :
  - `<a href="tel:<flotte>" aria-label="Appeler la flotte <en paires>" data-testid="appeler-<id>">` ;
  - un rond de 44 px (`h-11 w-11 rounded-full bg-success-soft text-success`) ;
  - l'icône `Phone` de lucide, en `aria-hidden` ;
  - le lien, seulement si `/^\d{8}$/` est vrai.

- [ ] **Step 1: Write the failing tests** — mêmes doublures que `tc-556-bilan-reseau.test.jsx`, plus `vi.mock('../../src/services/enAttenteBoutiqueService.js')`. Un jeu :
  - une boutique `s1` « BOUTIQUE 1 », flotte `70112233` ;
  - deux agents en dépôt, l'un depuis 50 h avec deux opérations ;
  - un retrait.

  Les tests :
  - `[TC-559-01]` rien n'est lu à l'ouverture de l'onglet : `lireEnAttenteBoutique` n'est pas appelé ;
  - `[TC-559-02]` toucher « Voir le crédit de BOUTIQUE 1 » ouvre `role=dialog` au nom « Crédit ». On y lit « BOUTIQUE 1 · dépôts non terminés », « 2 agents », le total, les deux agents dans l'ordre (le plus vieux d'abord), « depuis 2 jours » et « · 2 opérations ». La lecture se fait avec `'s1'` ;
  - `[TC-559-03]` « Voir les retraits non payés de BOUTIQUE 1 » : titre « Retraits non payés », « BOUTIQUE 1 · retraits à payer », le retrait seul ;
  - `[TC-559-04]` en vol : « Lecture en cours… », jamais « 0 FCFA » ;
  - `[TC-559-05]` en échec : « La liste n'a pas pu être lue » ; Réessayer relit et affiche la liste ;
  - `[TC-559-06]` liste vide : « Rien en attente ». Du cache : le bandeau. Du cache vide : « Hors connexion : la liste n'a pas pu être lue. » ;
  - `[TC-559-07]` une ligne illisible : « 1 opération sans montant lisible n'est pas comptée » ;
  - `[TC-559-08]` le bouton au nom « Fermer » montre le texte « Fermer » et ferme. Échap ferme aussi ;
  - `[TC-559-09]` une première lecture lente répond après la fermeture et la réouverture sur l'autre sens : la fenêtre n'affiche que la seconde ;
  - `[TC-559-10]` la callable en échec (cases « — ») : la fenêtre s'ouvre et lit quand même ;
  - `[TC-559-11]` le lien d'appel : `href` vaut `tel:70112233`, son nom « Appeler la flotte 70 11 22 33 », et `numeros-s1` garde son texte. Absent quand la flotte manque ou vaut `7011223` ;
  - `[TC-559-12]` `Dialog` avec `bas` et `fermerEnClair` : le texte « Fermer » est visible. Sans eux, la croix reste, sans texte (`queryByText('Fermer')` est nul).
- [ ] **Step 2: Run** `npx vitest run tests/components/tc-559-fenetre-credit.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `Dialog`, puis `FenetreEnAttente`, puis le branchement dans `PatronBoutiques`.
- [ ] **Step 4: Run** `npx vitest run tests/components/tc-559-fenetre-credit.test.jsx tests/components/tc-556-bilan-reseau.test.jsx tests/components/tc-271*.test.jsx tests/components/tc-123-dialog.test.jsx tests/components/tc-259-dialog-lateral.test.jsx`. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(patron): la fenêtre du crédit d'une boutique, et l'appel de la flotte (TC-559)`.

### Task 3: Le tableau de bord épuré

**Files:**
- Modify: `src/components/patron/TotauxReseau.jsx`
- Modify: `src/components/patron/BoutiquesReseau.jsx` — réécrit en liste simple
- Modify: `src/pages/admin/PatronTableauDeBord.jsx`
- Test: `tests/components/tc-486-tableau-gerant.test.jsx` (TG-01, TG-02 ; retirer la doublure de `chiffresReseau`)
- Test: `tests/components/tc-554-boutiques-reseau.test.jsx` — réécrit, garde `[TC-554-12]`

**Interfaces:**
- Produces:
  - `<TotauxReseau />`, sans props ;
  - `<BoutiquesReseau boutiques={[{ id, nom }]} filtre="" />`.

`TotauxReseau` :

- la période : `const [periode] = usePeriodeReseau()`, la journée seule ;
- l'en-tête : « Aujourd'hui » (`h3`, `text-xl font-extrabold`) et « tout le réseau » (`text-sm text-ink-muted`) ;
- les trois lignes séparées par `border-t border-line` ;
- le chiffre d'affaires en `text-[22px] font-extrabold` ;
- Dépôts et Retraits :
  - avec leur pastille (`bg-inflow`, `bg-outflow`) ;
  - le montant en `text-lg font-extrabold` ;
  - dessous `pluriel(n, 'dépôt', 'dépôts')` et `pluriel(n, 'retrait', 'retraits')` (`tableauDeBord/format.js`) ;
- montants par `formatFrancs` ;
- les quatre états, leurs textes et Réessayer : inchangés ;
- retirés :
  - `BarrePartagee`, `Moitie` ;
  - les contrôles de période ;
  - `derniersMois` ;
  - le statut « Totaux affichés : … ».

`BoutiquesReseau` :

- `<section aria-label="Boutiques du réseau">` avec un `<ul>` ;
- les boutiques sont filtrées sans accent (`sansAccent`, gardé) et triées par nom (`localeCompare(…, 'fr')`) ;
- chaque ligne : `<Link to="/admin/tableau-de-bord/<id>" className="flex min-h-14 items-center justify-between gap-3 px-4 text-base font-bold text-ink">`, avec le nom et `ChevronRight` (`h-5 w-5`) ;
- sans résultat : « « x » ne correspond à aucune boutique. » ;
- aucune lecture.

`PatronTableauDeBord` : `<TotauxReseau />`, la recherche, puis la liste. Il ne garde ni `usePeriodeReseau`, ni `derniersMois`, ni `libelleDePeriode`.

- [ ] **Step 1: Write the failing tests.**
  - `[TG-01]` :
    - « Aujourd'hui », « tout le réseau », « Chiffre d'affaires » ;
    - les trois montants, « 612 dépôts », « 431 retraits » ;
    - aucun bouton « Aujourd'hui », aucune liste « Choisir un mois » ;
    - `totauxReseau` est appelé avec `{ type: 'jour', cle: businessDateKey() }`.
  - `[TG-02]` remplacé : `depots.nombre` 1 et `retraits.nombre` 0 donnent « 1 dépôt » et « 0 retrait ».
  - TC-554, réécrit :
    - `[TC-554-01]` une ligne par boutique, triée par nom, chaque lien vers sa journée ;
    - `[TC-554-02]` la recherche sans accent (« koupéla » trouve « C2EGF KOUPELA »), et le message sans résultat ;
    - `[TC-554-03]` ni « Moyenne des paiements de retrait », ni « Tout le réseau », ni « Classer », ni « Actualiser » ;
    - `[TC-554-12]`, gardé tel quel.
- [ ] **Step 2: Run** `npx vitest run tests/components/tc-486-tableau-gerant.test.jsx tests/components/tc-554-boutiques-reseau.test.jsx`. Expected: FAIL sur TG-01, TG-02, TC-554-01 à 03.
- [ ] **Step 3: Implement** les trois fichiers.
- [ ] **Step 4: Run** la même commande, puis `tests/components/tc-557-journee-patron.test.jsx` et `tests/unit/tc-028-app-integration.test.jsx`. Expected: tout passe. TC-557 rend `BoutiquesReseau` : adapter seulement ses props si son test l'exige.
- [ ] **Step 5: Commit** `feat(patron): le tableau de bord réduit au total du jour, avec le nombre de dépôts et de retraits (TC-486, TC-554)`.

### Task 4: Paiement et banque dans la page de la boutique

**Files:**
- Create: `src/components/patron/PaiementBanqueBoutique.jsx`
- Modify: `src/components/tableauDeBord/TableauJournee.jsx` — props `filtresPeriode = true`, `apresJournee`
- Modify: `src/pages/admin/PatronJourneeBoutique.jsx`
- Test: `tests/components/tc-560-paiement-banque-boutique.test.jsx`
- Test: `tests/components/tc-557-journee-patron.test.jsx` (ajouts)

**Interfaces:**
- Consumes: `chiffresBoutique(storeId, periode, { banque })` → `{ ok: true, paiement: { moyenneMs, badge }, banque: { passages, depots, retraits } | null } | { ok: false }` (`src/services/tableauReseauService.js`) ; `detailPassages` (`src/utils/tableauReseau.js`) ; `dureeLisible` ; `BadgeRemboursement` ; `LIBELLES_BADGE`.
- Produces: `<PaiementBanqueBoutique storeId jour essai={0} banque={BANQUE_ACTIVE} />`.

`PaiementBanqueBoutique` :

- elle lit `chiffresBoutique(storeId, { type: 'jour', cle: jour }, { banque })` sur `[storeId, jour, essai, banque, horsLigne, relance]`, avec un drapeau `vivant` ;
- hors connexion (`navigator.onLine === false`, motif de `TotauxReseau`) : elle ne lit pas et dit « Hors connexion » ;
- la carte : `section` au nom de son titre, `rounded-xl border-2 border-brand-400 bg-surface p-4`, titre `h3` en `text-lg font-extrabold` ;
- deux lignes, le libellé à gauche :
  - la moyenne à droite, avec son badge en dessous ;
  - les passages en `text-xl font-extrabold`, avec `detailPassages` en dessous ;
- lecture : « … » ;
- échec : « Indisponible » et un bouton Réessayer, qui incrémente `relance` ;
- les phrases du lecteur d'écran (`sr-only`) de l'ancienne carte (TC-554-19) : « Moyenne des paiements de retrait : 45 min, Bon », « Banque : 3 passages, 2 dépôts · 1 retrait », « Aucun retrait mesuré ».

`TableauJournee` :

- `{filtresPeriode && <FiltresPeriode />}` dans `actions` ;
- `{apresJournee}` entre `<Journee>` et `<ActiviteHeures>`.

`PatronJourneeBoutique` passe :

- `filtresPeriode={false}` ;
- `apresJournee={<PaiementBanqueBoutique storeId={boutique.id} jour={jour} essai={essai} />}`.

- [ ] **Step 1: Write the failing tests.** TC-560 :
  - `[TC-560-01]` l'appel `chiffresBoutique('ouaga', { type: 'jour', cle: '2026-12-21' }, { banque: true })`, et l'affichage : titre « Paiement des retraits et banque », « 45 min », badge « Bon », « 3 », « 2 dépôts · 1 retrait » ;
  - `[TC-560-02]` aucun retrait mesuré : « — » sans badge ; aucun passage : « 0 » sans détail ;
  - `[TC-560-03]` en vol : « … » ; en échec : « Indisponible » ; Réessayer relit ;
  - `[TC-560-04]` `essai` qui change relit ;
  - `[TC-560-05]` hors connexion : « Hors connexion », sans lecture ;
  - `[TC-560-06]` `banque={false}` : titre « Paiement des retraits », pas de ligne banque, `{ banque: false }` à l'appel ;
  - `[TC-560-07]` une réponse lente d'un ancien `essai` ne remplace pas la nouvelle.

  TC-557 :
  - `[TC-557-04]` la page du patron passe `filtresPeriode` faux et un `apresJournee` ;
  - `[TC-557-05]` `TableauJournee` réel : le groupe « Période » est présent par défaut et absent avec `filtresPeriode={false}` ; `apresJournee` est rendu entre la journée et « Activité heure par heure ».
- [ ] **Step 2: Run** `npx vitest run tests/components/tc-560-paiement-banque-boutique.test.jsx tests/components/tc-557-journee-patron.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** les trois fichiers.
- [ ] **Step 4: Run** la même commande, plus `tests/components/tc-482-tableau-journee.test.jsx`, `tests/components/tc-483-tableau-caissiere.test.jsx` et `tests/components/tc-486-tableau-gerant.test.jsx`. TC-486 TG-06 à 11 rendent la vraie page : simuler `tableauReseauService.js` avec `chiffresBoutique` en vol. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(patron): paiement des retraits et banque dans la page de chaque boutique, sans rangée de période (TC-560, TC-557)`.

### Task 5: Le code mort, le banc et les captures

**Files:**
- Delete: `src/utils/memoireTableauReseau.js`, `tests/unit/tc-555-memoire-tableau-reseau.test.js`
- Modify: `src/services/tableauReseauService.js` — retirer `chiffresReseau`
- Modify: `src/utils/tableauReseau.js` — retirer `resumerReseau`, `classerBoutiques`
- Modify: `src/hooks/usePeriodeReseau.js` — retirer `libelleDePeriode`
- Delete if unimported: `src/utils/derniersMois.js` (et ses tests propres)
- Modify: `tests/unit/tc-552-tableau-reseau-pur.test.js`, `tests/unit/tc-553-tableau-reseau-service.test.js`, `tests/functions/tc-551-tableau-reseau-emulateur.test.js` — retirer les cas de ces fonctions seulement
- Modify: `src/preview-doubles/tableauReseauService.js` (retirer `chiffresReseau`)
- Create: `src/preview-doubles/enAttenteBoutiqueService.js`
- Modify: `scripts/lib/banc.mjs` (alias)

- [ ] **Step 1: Prove** — `grep -rn "<nom>" src tests scripts` pour chaque nom, avant et après. Expected: plus aucun importeur hors des fichiers retirés.
- [ ] **Step 2: Remove** le code et les cas de test listés. Doublure du banc :
  - `lireEnAttenteBoutique` rend, pour `c2egf-ouaga`, les quatre agents de la maquette, après 150 ms ;
  - `?attente=vide` rend une liste vide ;
  - `?attente=echec` lève.
- [ ] **Step 3: Run** `npm run lint`, `npm run test:unit`, puis `npm run test:components`, puis `npm run build`, puis `npm run test:functions`, une suite à la fois. Expected: 0 erreur, tout vert.
- [ ] **Step 4: Capture** à 390 px avec `scripts/capture-ecran.mjs` (`MSYS_NO_PATHCONV=1`) :
  - l'onglet Boutiques, la fenêtre « Crédit » ouverte ;
  - le tableau de bord ;
  - `/admin/tableau-de-bord/c2egf-ouaga`.

  Les lire, vérifier le passage à la ligne et l'absence de débordement, et corriger ce qui ne tient pas.
- [ ] **Step 5: Commit** `refactor(patron): retire la carte paiement/banque du réseau et sa mémoire ; banc et captures`.

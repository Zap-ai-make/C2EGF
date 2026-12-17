# Badges Crédit / Créance et groupe ouvert dans un cadre — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un badge « Crédit » / « Créance » sur les dépôts et retraits du tableau des non terminées, et un groupe ouvert dessiné comme un cadre (bandeau bleu marine + lignes encadrées) dans ce tableau et dans l'historique.

**Architecture:** Trois fonctions pures (badge, libellé, bordures du cadre) testées seules ; deux petits composants partagés (`BadgeCaisse`, `BandeauGroupe` / `EspaceGroupe`) ; les deux tableaux construisent leur liste de rangées avec des éléments `espace` / `bandeau` en plus. Le cadre est dessiné rangée par rangée (bordures de cellules), pour survivre au fenêtrage de l'historique.

**Tech Stack:** React 19, Tailwind v4 (`@theme` dans `src/index.css`), Vitest + Testing Library, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-17-badges-credit-groupes-cadre-design.md`

## Global Constraints

- Front seul : aucune function, règle, index ni lecture Firestore ajoutée.
- Textes exacts : « Crédit », « Créance », « Masquer », « Voir les N » (inchangé).
- Badge **seulement** dans le tableau des non terminées, **jamais** dans l'historique.
- Badge seulement si `natureEnAttente(t)` vaut `depot` (Crédit) ou `retrait` (Créance).
- Bandeau : `brand-500` (bleu marine), jamais `agent` (violet).
- Repères de test conservés : `groupe-<cle>`, `basculer-<cle>`, `ligne-de-groupe`, `attente-groupe-<cle>`, `aria-expanded`.
- Mouvement sous `motion-safe:` uniquement.
- Lancer les tests front avec le lanceur du scratchpad (`front.sh`, voir Task 1) : le `.env` local vise la production.

## Review Focus

1. **Clavier** : la caissière ouvre un groupe avec Entrée ; le bouton cliqué disparaît. Le focus doit arriver sur le bouton qui le remplace (« Masquer », puis « Voir les N »). → TC-500-5 (Task 2) et TC-501-4 (Task 3).
2. **Historique fenêtré (> 60 rangées)** avec un groupe ouvert en haut de la fenêtre : la hauteur de ligne doit être mesurée sur une vraie ligne, jamais sur un espace de 12 px. → `premiereLigneMesurable` testée dans Task 1, branchée dans Task 3.
3. **Groupes qui ne sont ni dépôt ni retrait** (remboursement au siège, transfert d'argent ont un `clientId`) : pas de badge, libellé « 2 opérations ». → Task 1 et TC-500-2 (Task 2).
4. **Types sans accent** (« Depot ») venus de l'historique ancien : badge Crédit quand même. → Task 1.
5. **Ligne non terminée dans l'historique** : aucun badge. → TC-501-2 (Task 3).

---

### Task 1: Les trois fonctions pures

**Files:**
- Modify: `src/utils/caisse.js` (à côté de `natureEnAttente`)
- Modify: `src/utils/regroupement.js` (à la fin)
- Create: `src/utils/cadreGroupe.js`
- Test: `tests/unit/tc-499-badges-cadre-groupe.test.js`

**Interfaces:**
- Produces:
  - `badgeCaisse(transaction) -> 'Crédit' | 'Créance' | null` (caisse.js)
  - `libelleDuGroupe(type: string, nombre: number, { nonTerminees = false } = {}) -> string` (regroupement.js)
  - `bordureCadre({ premiere = false, derniere = false, fin = false }) -> string` (cadreGroupe.js) — classes Tailwind d'une cellule encadrée
  - `premiereLigneMesurable(items: Array<object>) -> number` (cadreGroupe.js) — index du premier élément qui porte `seule`, `-1` s'il n'y en a pas

- [ ] **Step 1: Préparer le dossier de travail**

Dans `.claude/worktrees/groupes-cadre` : lier `node_modules` du dépôt principal (même `package.json`) au lieu de réinstaller :
`cmd //c mklink /J node_modules "C:\Users\X1 Carbon\Desktop\c2egf.log\node_modules"`.
⚠ Pour l'enlever plus tard : `cmd //c rmdir node_modules` (jamais `rm -rf`, qui viderait la cible).
Créer le lanceur `<scratchpad>/front.sh`, copie de celui de la session 0be10387 avec `cd` vers le worktree (variables `VITE_*` demo-c2egf-local, `npx vitest run --config vitest.config.js --maxWorkers=2 "$@"`).

- [ ] **Step 2: Écrire les tests**

```js
// badgeCaisse
expect(badgeCaisse({ type: 'Dépôt' })).toBe('Crédit')
expect(badgeCaisse({ type: 'Depot' })).toBe('Crédit')
expect(badgeCaisse({ type: 'Retrait' })).toBe('Créance')
expect(badgeCaisse({ type: 'Dépôt', settlementStatus: 'partial', remainingAmount: 5000 })).toBe('Crédit')
expect(badgeCaisse({ type: 'Ravitaillement' })).toBeNull()
expect(badgeCaisse(null)).toBeNull()
// un remboursement au siège et un transfert d'argent (construits comme les reconnaissent
// estRembSiege / estTransfertArgent) → null

// libelleDuGroupe
expect(libelleDuGroupe('Retrait', 3)).toBe('3 retraits')
expect(libelleDuGroupe('Dépôt', 2)).toBe('2 dépôts')
expect(libelleDuGroupe('Depot', 1)).toBe('1 dépôt')
expect(libelleDuGroupe('Retrait', 3, { nonTerminees: true })).toBe('3 retraits non terminés')
expect(libelleDuGroupe('Dépôt', 1, { nonTerminees: true })).toBe('1 dépôt non terminé')
expect(libelleDuGroupe('Transfert argent', 2, { nonTerminees: true })).toBe('2 opérations non terminées')
expect(libelleDuGroupe('Remb. siège', 2)).toBe('2 opérations')

// bordureCadre
expect(bordureCadre({ premiere: true })).toContain('border-l-brand-500')
expect(bordureCadre({ derniere: true })).toContain('border-r-brand-500')
expect(bordureCadre({ fin: true })).toContain('border-b-brand-500')
expect(bordureCadre({})).toBe('')

// premiereLigneMesurable
expect(premiereLigneMesurable([{ espace: 'a' }, { bandeau: {} }, { seule: {} }])).toBe(2)
expect(premiereLigneMesurable([{ entete: {} }, { seule: {} }])).toBe(1)
expect(premiereLigneMesurable([{ espace: 'a' }])).toBe(-1)
```

- [ ] **Step 3: Vérifier l'échec**

Run: `sh <scratchpad>/front.sh tests/unit/tc-499-badges-cadre-groupe.test.js`
Expected: FAIL (fonctions non exportées).

- [ ] **Step 4: Implémenter**

`badgeCaisse` s'appuie sur `natureEnAttente`. `libelleDuGroupe` réutilise `normaliser` du fichier : `depot` → dépôt(s), `retrait` → retrait(s), sinon opération(s) ; singulier si `nombre === 1` ; « non terminé(s) » au masculin, « non terminée(s) » pour opération(s). `bordureCadre` : `border-l-2 border-l-brand-500` / `border-r-2 border-r-brand-500` / `border-b-2 border-b-brand-500`, joints par une espace.

- [ ] **Step 5: Vérifier le succès** — même commande, Expected: PASS.

- [ ] **Step 6: Commit** — `feat(caisse): badge Crédit / Créance, libellé et bordures du cadre de groupe`

---

### Task 2: Le badge et le cadre dans le tableau des non terminées

**Files:**
- Create: `src/components/transactions/BadgeCaisse.jsx`
- Create: `src/components/ui/CadreGroupe.jsx`
- Modify: `src/index.css` (une animation dans `@theme`, à côté de `--animate-migration-sim`)
- Modify: `src/components/transactions/TransactionTable.jsx` (`basculerGroupe` l. 278, `lignesAffichees` l. 292, `renderEnteteGroupe` l. 608, `renderLigne` l. 672)
- Modify: `src/content/aideFiches.js:194` (une phrase)
- Test: `tests/components/tc-500-non-terminees-badges-cadre.test.jsx`

**Interfaces:**
- Consumes: Task 1 (`badgeCaisse`, `libelleDuGroupe`, `bordureCadre`).
- Produces:
  - `<BadgeCaisse transaction surFonce? />` — `null` si `badgeCaisse` rend `null` ; sinon `<span data-testid="badge-caisse">` : Crédit `border-inflow/30 bg-inflow-soft text-inflow`, Créance `border-outflow/30 bg-outflow-soft text-outflow`, `surFonce` → `border-white/55 bg-white/10 text-white` ; commun `ml-2 inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold leading-none`.
  - `<BandeauGroupe cle colSpan nom libelle total attente? badge? onMasquer />` (`total: number`, affiché en `toLocaleString('fr-FR')`) — `<tr data-testid="groupe-<cle>" data-ouvert="true">` + `<th colSpan scope="rowgroup">` `border-2 border-b-0 border-brand-500 bg-brand-500 text-white`, `motion-safe:animate-cadre-apparait` ; dans l'ordre : `attente`, chevron bas, nom (gras), libellé (`text-brand-100`), `badge`, total (`ml-auto`, gras, `tabular-nums`, suivi de « FCFA »), bouton `data-testid="basculer-<cle>"` `aria-expanded="true"` « Masquer » (fond `surface`, texte `brand-500`).
  - `<EspaceGroupe colSpan />` — `<tr aria-hidden="true"><td colSpan className="h-3 p-0" /></tr>`.
  - Rangées : `{ espace: string }`, `{ bandeau: groupe }`, `{ entete: groupe }`, `{ seule, enfant?: true, fin?: boolean }`.

- [ ] **Step 1: Écrire les tests** (monter `TransactionTable` comme TC-238 : mêmes `vi.mock`, même `tx()`, `pendingTransactions` dans le contexte)

- `[TC-500-1]` un dépôt seul porte `badge-caisse` « Crédit », un retrait seul « Créance ».
- `[TC-500-2]` l'en-tête fermé d'un groupe de deux dépôts porte « Crédit » ; aucun badge sur un remboursement au siège ni sur un transfert d'argent.
- `[TC-500-3]` ouvert : `groupe-<cle>` a `data-ouvert="true"` et contient le nom, « 2 dépôts non terminés », « Crédit » et le total ; un bouton `basculer-<cle>` « Masquer » avec `aria-expanded="true"`.
- `[TC-500-4]` ouvert : deux `ligne-de-groupe` ; la dernière a `data-cadre="fin"`, l'autre `data-cadre="milieu"` ; chacune garde « Encaisser ».
- `[TC-500-5]` focus : `basculer-<cle>.focus()`, clic → `document.activeElement` est le nouveau `basculer-<cle>` (« Masquer ») ; nouveau clic → c'est « Voir les 2 ».
- `[TC-500-6]` « Masquer » referme : plus de `ligne-de-groupe`, `groupe-<cle>` sans `data-ouvert`.

- [ ] **Step 2: Vérifier l'échec** — `sh <scratchpad>/front.sh tests/components/tc-500-non-terminees-badges-cadre.test.jsx`, Expected: FAIL.

- [ ] **Step 3: Implémenter**

- `index.css` : `--animate-cadre-apparait: cadre-apparait 200ms ease-out;` et `@keyframes cadre-apparait { from { opacity: 0.35; } }`.
- `lignesAffichees`, groupe ouvert : `{ espace: 'avant-<cle>' }`, `{ bandeau: groupe }`, ses lignes `{ seule, enfant: true, fin: index === dernier }`, `{ espace: 'apres-<cle>' }` ; fermé : `{ entete: groupe }` comme aujourd'hui.
- `renderLigne` : `espace` → `EspaceGroupe` ; `bandeau` → `BandeauGroupe` avec `colSpan={6}`, `nom={getClientName(groupe.client)}`, `libelle={libelleDuGroupe(groupe.type, n, { nonTerminees: true })}`, l'attente la plus longue (pastille inline, `data-testid="attente-groupe-<cle>"`, mêmes couleurs qu'aujourd'hui), `badge={<BadgeCaisse transaction={groupe.lignes[0]} surFonce />}`.
- Ligne `enfant` : `data-cadre={fin ? 'fin' : 'milieu'}` ; chaque `<td>` reçoit `bordureCadre({ premiere, derniere, fin })` à la place de `border-l-4 border-l-brand-200 pl-6` ; nom en `text-ink-muted`.
- Cellule Type d'une ligne et de l'en-tête fermé : `<BadgeCaisse>` après le libellé (et après « × N »).
- Focus : `basculerGroupe` retient la clé dans une ref ; un `useEffect` sur `groupesDeplies` focalise `[data-testid="basculer-<cle>"]` dans `tableauRef` avec `{ preventScroll: true }`, puis vide la ref.
- `aideFiches.js:194` : « … Le bouton « Voir les … » les ouvre dans un cadre bleu, {{Masquer}} les replie. »

- [ ] **Step 4: Vérifier le succès** — TC-500 et TC-238 : `sh <scratchpad>/front.sh tests/components/tc-500-non-terminees-badges-cadre.test.jsx tests/components/tc-238-regroupement-tableaux.test.jsx`, Expected: PASS. Puis `grep -rn "aideFiches\|Voir les" tests` et relancer les tests trouvés.

- [ ] **Step 5: Commit** — `feat(non-terminees): badges Crédit / Créance et groupe ouvert dans un cadre`

---

### Task 3: Le cadre dans l'historique

**Files:**
- Modify: `src/components/historique/HistoriqueTable.jsx` (`basculer` l. 164, `lignesAffichees` l. 184, `renderGroupe` l. 258, `renderRow` l. 318, boucle l. 545)
- Test: `tests/components/tc-501-historique-cadre.test.jsx`

**Interfaces:**
- Consumes: Task 1 (`libelleDuGroupe`, `bordureCadre`, `premiereLigneMesurable`), Task 2 (`BandeauGroupe`, `EspaceGroupe`, forme des rangées).

- [ ] **Step 1: Écrire les tests** (monter `HistoriqueTable` comme TC-238)

- `[TC-501-1]` ouvert : `groupe-<cle>` `data-ouvert="true"` avec « 2 dépôts » (sans « non terminés ») et le total ; « Masquer ».
- `[TC-501-2]` aucun `badge-caisse` dans l'historique, ouvert ou fermé, même pour des lignes `statut: 'Non Terminées'`.
- `[TC-501-3]` ouvert : deux `ligne-de-groupe` avec `data-cadre` milieu / fin ; chacune garde `modifier-historique` et `supprimer-historique`.
- `[TC-501-4]` focus : comme TC-500-5.
- `[TC-501-5]` fenêtré : 70 transactions seules plus deux dépôts d'un même client en tête ; ouvrir le groupe → le bandeau et les deux `ligne-de-groupe` sont rendus. (jsdom ne mesure aucune hauteur : le choix de la ligne mesurée est couvert par le test de `premiereLigneMesurable`, Task 1.)

- [ ] **Step 2: Vérifier l'échec** — `sh <scratchpad>/front.sh tests/components/tc-501-historique-cadre.test.jsx`, Expected: FAIL.

- [ ] **Step 3: Implémenter**

Même forme de rangées que Task 2 ; `bandeau` → `BandeauGroupe` avec `colSpan={headers.length}`, `libelleDuGroupe(groupe.type, n)`, sans `attente` ni `badge`. Lignes `enfant` : `bordureCadre` sur chaque `<td>` (à la place de `bg-brand-50/30` et `border-l-4 border-l-brand-200 pl-6`), nom en `text-ink-muted`. Boucle : `const iMesure = premiereLigneMesurable(visibleRows)` ; `ref` seulement si `isVirtualized && i === iMesure`. Même focus que Task 2 (ref de clé + effet ; le conteneur est `containerRef`).

- [ ] **Step 4: Vérifier le succès** — TC-501, TC-238, et `tests/unit` du fenêtrage (`grep -rln useWindowedRows tests`), Expected: PASS.

- [ ] **Step 5: Commit** — `feat(historique): groupe ouvert dans un cadre, sans badge`

---

### Task 4: Vérification d'ensemble

- [ ] **Step 1:** `npm run lint` → aucune erreur.
- [ ] **Step 2:** `npm run build` avec les variables du lanceur → construit.
- [ ] **Step 3:** `sh <scratchpad>/front.sh tests/unit tests/components` → tout vert (un échec isolé dû à la charge se relance seul et se signale).
- [ ] **Step 4:** Relecture indépendante de la branche ; corriger ce qu'elle relève.
- [ ] **Step 5:** Proposer à l'utilisateur la fusion dans `feat/espace-patron`. Une fois fusionnée, il la voit sur son `npm run dev` (lancé dans le dossier principal ; on ne lance pas de serveur sur la production depuis le worktree). Rien n'est poussé sans sa demande. Après la fusion : `cmd //c rmdir node_modules` dans le worktree, puis `git worktree remove`.

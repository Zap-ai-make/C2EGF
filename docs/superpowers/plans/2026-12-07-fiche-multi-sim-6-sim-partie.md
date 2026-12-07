# Fiche à plusieurs SIM, plan 6 — une SIM partie ne coupe pas l'agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le verrou de `relier` ne ferme plus la liaison d'un agent dont une SIM est partie ; `lireActivite` rend ses SIM parties et leurs anciennes lignes.

**Architecture:** Deux fonctions pures dans `functions/src/oxygen/simsOxygen.js` (`partageUneSim`, `simsPartiesDe`) ; `pointEntreeOxygen.js` les applique au verrou de `relier` et à `lireActivite`, qui lit `journalSims`.

**Tech Stack:** Cloud Functions v2 (Node 22, Admin SDK), Vitest, émulateur Firestore `demo-akayis-test`.

**Spec:** `docs/superpowers/specs/2026-12-07-sim-partie-oxygen-design.md`.

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. `UN`, `FN` : comme au plan 5 (émulateur à part si 8080 est tenu).
- Émulateur `demo-*` seulement ; aucun déploiement, aucun `git push`.
- `functions/` n'importe rien de `src/`.
- `anciennesSims: [{ code?, numero?, partieLe }]` : chiffres seuls, `partieLe` en ms, la plus récente d'abord ; première page d'une liaison active seulement, fiche existante ou non.
- Journal lu : `journalSims` `where('clientId','==',F)` (action `retirer`) et `where('sourceId','==',F)` (action `deplacer`), `limit(100)` chacune ; seulement si première page d'une liaison active, ou `codes` présent.
- Une SIM partie : partie à `heure >= debutMin` (début des périodes du compte sur la fiche) ; aucune de ses deux valeurs n'est sur la fiche actuelle.
- Verrou : fermer une liaison trouvée si `clientId === fiche reliée`, ou si sa fiche existe et partage un identifiant (chiffres) avec la fiche reliée ; sans `clientId`, fermer.

## Review Focus

1. **L'ancien titulaire avait cette SIM pour principale** : sa liaison n'est pas fermée par le `cleVerrou` hérité non plus. Test TC-446-02.
2. **La SIM est revenue sur la fiche** (partie puis rajoutée) : elle n'est pas dans `anciennesSims`, ses lignes comptent à elle. Test TC-445-03.
3. **La fiche de l'ancien titulaire n'existe plus** : `anciennesSims` est rendu, ses anciennes lignes se lisent par `codes`. Test TC-447-03.
4. **Le même compte relie une autre fiche** : rien ne change aux refus `autre_nom` / `fiche_double`. Garde : TC-434 reste vert.
5. **Une SIM partie avant le début de la liaison** : absente de `anciennesSims`. Test TC-445-04.

---

### Task 1: `partageUneSim` et `simsPartiesDe` (pur)

**Files:** Modify `functions/src/oxygen/simsOxygen.js` ; Test `tests/unit/tc-445-sims-parties.test.js`

**Interfaces — Produces:**
- `partageUneSim(ficheA, ficheB) → boolean` : un identifiant (code ou numéro d'une SIM, en chiffres) en commun.
- `simsPartiesDe(entrees, fiche, depuisMs) → [{ code?, numero?, partieLe }]` ; `entrees` : `[{ action, avant: { codeAgent, numeroAgent }, heureMs }]` (retirer et deplacer), `fiche` : la fiche actuelle ou `null`.
- `simPartieDe(parties, code) → partie | null` (chiffres).

- [ ] Tests TC-445-01 à 05 (partage ; une partie ; revenue exclue ; avant `depuisMs` exclue ; doublons gardent la plus récente, tri décroissant) → FAIL → implémenter → PASS → commit `feat(oxygen): les SIM parties d'une fiche, et le partage d'une SIM, en fonctions pures`.

### Task 2: Le verrou de `relier` épargne l'ancien titulaire

**Files:** Modify `functions/src/oxygen/pointEntreeOxygen.js` (`relier`) ; Test `tests/functions/tc-446-verrou-sim-partie.test.js`

- [ ] Tests : TC-446-01 (SIM 2 partie chez B, B se relie : la liaison de A reste active), 02 (la principale de A partie : idem malgré `cleVerrou`), 03 (fiche de A supprimée : idem), 04 (fiche encore porteuse du même identifiant : fermée, comme avant) → FAIL (01-03) → implémenter (lire les fiches des autres liaisons par `t.getAll`, avant toute écriture) → PASS, puis TC-434 et TC-377 → commit `fix(oxygen): relier ne coupe plus l'agent dont une SIM est partie`.

### Task 3: `lireActivite` rend les SIM parties

**Files:** Modify `functions/src/oxygen/pointEntreeOxygen.js` (`lireActivite`) ; Test `tests/functions/tc-447-activite-sim-partie.test.js`

- [ ] Tests : TC-447-01 (première page : `anciennesSims` et plus la SIM dans `codes`), 02 (`codes` d'une SIM partie : ses anciennes lignes ; `codes` de la principale : plus elles), 03 (fiche supprimée : `anciennesSims` et lignes par `codes`), 04 (page suivante, liaison fermée : pas d'`anciennesSims`), 05 (garde : `demander` avec le code parti → `code_inconnu` ; `rembourser` d'une ancienne ligne au code parti accepté) → FAIL → implémenter → PASS, puis TC-435 → commit `feat(oxygen): lireActivite rend les SIM parties et leurs anciennes lignes`.

### Task 4: Mise en service et vérification

- [ ] `docs/deployer-les-functions.md` §12 (`pointEntreeOxygen` seule, sonde 403, AVANT ou avec le §11 ; prévenir Oxygen) ; statut de la spec ; suites complètes l'une après l'autre ; commit `docs: mise en service des SIM parties (§12)`.

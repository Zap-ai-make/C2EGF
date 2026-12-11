# La position de la boutique, pour Oxygen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chaque boutique enregistre sa position depuis Profil → Configuration ; Oxygen la reçoit dans `listerBoutiques` pour trier les boutiques par distance.

**Architecture:** Serveur : un validateur pur `positionSaisie` (`functions/src/boutiques/position.js`), l'action `updateStorePosition` de `storeTransactionCommand` (comme `updateStoreNumbers`), et `position: { lat, lng }` ajouté par `boutiqueListee` (pointEntreeOxygen.js). Front : des fonctions pures (`src/utils/positionBoutique.js`), un service, et la carte `PositionBoutique.jsx` sous les numéros.

**Tech Stack:** Cloud Functions (Node), émulateur Firestore demo-akayis-test ; React 19, Vitest + Testing Library ; `navigator.geolocation`.

**Spec:** `docs/superpowers/specs/2026-12-11-position-boutique-design.md`.

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement, aucun push sans demande.
- Stocké sur `stores/{id}` : `position: { lat, lng, precisionM?, source: 'appareil' | 'saisie' }`, `positionLe` ; coordonnées arrondies à 6 décimales ; `lat` ∈ [-90, 90], `lng` ∈ [-180, 180], `precisionM` > 0 facultatif.
- Rendu à Oxygen : `position: { lat, lng }` seulement, absent sans position (sous réserve de l'accord d'Oxygen).
- Textes : titre « Position de la boutique » ; bouton « Trouver la position de ce PC » ; « Trouvée à environ {n} m près » ; lien « Voir sur la carte » (`https://www.google.com/maps?q={lat},{lng}`, nouvel onglet) ; bouton « Enregistrer cette position » ; libellé « ou collez un lien Google Maps ou des coordonnées » ; au-delà de 500 m : « Position peu précise : collez plutôt un lien Google Maps pris sur place. » ; lien court : « Ouvrez ce lien, puis copiez les coordonnées du point. » ; enregistrée : « Enregistrée le {JJ/MM/AAAA} ».
- Compte boutique (`store_admin`) seulement ; jamais par la file d'envoi ; journal `auditLogs` avec l'avant et l'après.

## Review Focus

1. **Lien Google Maps d'un lieu** : il porte `@centre-de-la-vue` ET `!3d…!4d…` (le point). C'est le point qu'il faut prendre, pas le centre de la vue.
2. **Navigateur sans géolocalisation, refus, délai dépassé** : un message court ; le champ à coller reste utilisable.
3. **Valeur non finie au serveur** (`NaN`, chaîne, hors bornes) : refusée, rien d'écrit.
4. **Même position renvoyée** : inchangé, aucun journal.
5. **Position collée sans précision** : `precisionM` absent, pas `null`.

---

### Task 1: Le serveur — valider, enregistrer, servir à Oxygen

**Files:** Create `functions/src/boutiques/position.js` ; Modify `functions/src/storeTransactions/storeTransactionCommand.js` (clés acceptées, action à côté de `updateStoreSettings`), `functions/src/oxygen/pointEntreeOxygen.js` (`boutiqueListee`) ; Test `tests/functions/tc-454-position-boutique.test.js`.

**Produces:** `positionSaisie(brute) → { ok: true, position: { lat, lng, precisionM?, source } } | { ok: false, message }` ; action `updateStorePosition` (`payload.position`) → `{ position }` ou `{ position, inchange: true }`.

- [ ] Tests TC-454 :
  - 01 : enregistre (fiche, `positionLe`, un journal avant/après) ;
  - 02 : même position, inchangé, aucun journal ;
  - 03 : refus de `lat` 91, `lng` 'x', `NaN`, `source` inconnue, rien d'écrit ;
  - 04 : compte qui n'est pas la boutique refusé ;
  - 05 : arrondi à 6 décimales, `precisionM` absent quand non fourni ;
  - 06 : `listerBoutiques` (`avecToutes`) rend `position: { lat, lng }` seulement, rien pour une boutique sans position.
- [ ] Les faire échouer, implémenter, les faire passer, puis lancer la suite des functions. Commit.

### Task 2: Les fonctions pures et le service

**Files:** Create `src/utils/positionBoutique.js`, `src/services/positionBoutiqueService.js` ; Test `tests/unit/tc-455-position-boutique.test.js`.

**Produces:**
- `coordonneesCollees(texte) → { lat, lng } | { erreur: 'lien_court' | 'illisible' }` : la priorité va à `!3d…!4d…`, puis `@lat,lng`, puis `q=lat,lng`, puis « lat, lng » nu. Un lien `maps.app.goo.gl` ou `goo.gl/maps` donne `lien_court`. Hors bornes, `illisible`.
- `lienCarte({ lat, lng }) → string`. `SEUIL_PRECISION_M = 500`.
- `lirePositionBoutique(storeId) → { position, positionLe } | { position: null }`. `enregistrerPositionBoutique(position)` passe par `runStoreTransactionCommand({ action: 'updateStorePosition', position })`.

- [ ] Tests TC-455 :
  - les quatre formes de saisie ;
  - un lien de lieu avec `@` et `!3d!4d`, où `!3d!4d` gagne ;
  - les liens courts ;
  - le texte illisible et les valeurs hors bornes ;
  - `lienCarte`.
- [ ] Les faire échouer, implémenter, les faire passer. Commit.

### Task 3: La carte « Position de la boutique »

**Files:** Create `src/components/profil/PositionBoutique.jsx` ; Modify `src/pages/Profil.jsx` (sous `NumerosBoutique`) ; Test `tests/components/tc-456-position-boutique-profil.test.jsx`.

**Consumes:** Task 2.

- [ ] Tests TC-456 (géolocalisation et service simulés) :
  - succès à 40 m : « Trouvée à environ 40 m près », le lien de carte, puis « Enregistrer », qui envoie `{ lat, lng, precisionM: 40, source: 'appareil' }` ;
  - 1 200 m : l'avertissement s'affiche, l'enregistrement reste possible ;
  - refus ou absence de géolocalisation : un message, et le champ à coller reste ;
  - coordonnées collées : `source: 'saisie'`, sans `precisionM` ;
  - lien court : le message dédié ;
  - position déjà enregistrée : « Enregistrée le 11/12/2026 » ;
  - la carte apparaît dans la Configuration (TC-402, compte boutique seulement).
- [ ] Les faire échouer, implémenter, les faire passer. Commit.

### Task 4: Vérification et mise en service

**Files:** `docs/deployer-les-functions.md` (§16).

- [ ] Suites complètes, lint, build. §16 : déployer `storeTransactionCommand` et `pointEntreeOxygen`, puis le front, recharger les postes, et donner le feu vert à Oxygen. Commit.

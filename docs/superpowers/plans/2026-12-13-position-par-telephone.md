# La position de la boutique mesurée par un téléphone — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un QR code sur le PC ; un téléphone le scanne, mesure sa position au GPS et la renvoie à la carte du PC, qui l'enregistre au bouton.

**Architecture:** Serveur : la callable `positionParTelephone` (`ouvrir` authentifiée, `deposer` sans compte) sur `jetonsPosition/{jeton}`, et sa règle Firestore. Front : un hook `useRechercheEnDirect` sorti de `PositionBoutique` et partagé ; un service ; le bouton et le QR code dans `PositionBoutique` ; la page publique `/position/:jeton`.

**Tech Stack:** Cloud Functions (Node), émulateur Firestore demo-akayis-test ; React 19, Vitest + Testing Library ; `qrcode` (SVG).

**Spec:** `docs/superpowers/specs/2026-12-13-position-par-telephone-design.md`.

## Global Constraints

- Lis et applique `AGENTS.md`. Préfixer par `rtk`. Aucun déploiement, aucun push sans demande.
- Jeton : 16 octets aléatoires en base64url ; valable 10 min (`DUREE_JETON_MS = 600_000`) ; un seul dépôt.
- Refus unique d'un jeton inconnu, expiré ou servi : code `JETON_INVALIDE`, « Ce QR code n'est plus valable. Recommencez depuis le PC. »
- Function : `positionParTelephone`, `region: 'us-central1'`, `maxInstances: 1`, `cpu: 'gcf_gen1'`.
- Textes PC : bouton « Mesurer avec mon téléphone » ; « Scannez ce QR code avec un téléphone, dans la boutique. Valable 10 minutes. » ; « Mesurée par le téléphone à {n} m près ». Textes téléphone : « Placez-vous dans la boutique. » ; « Mesurer ma position » ; « Envoyer cette position » ; « Position envoyée. Retournez au PC pour l'enregistrer. »

## Review Focus

1. **Jeton expiré ou déjà servi** : refusé, rien d'écrit.
2. **Téléphone sans compte** : `deposer` passe sans `auth` ; `ouvrir` refuse sans compte et pour tout rôle autre que `store_admin`.
3. **Écoute du PC** : arrêtée à la réception, à la fermeture du QR code, à l'expiration et au démontage.
4. **Règle** : seul le compte qui a ouvert le jeton le lit ; personne n'écrit depuis un navigateur.
5. **Recherche partagée** : le comportement de TC-456 ne change pas après l'extraction du hook.

---

### Task 1: Serveur et règle

**Files:** Create `functions/src/boutiques/positionParTelephone.js` ; Modify `functions/src/index.js`, `firestore.rules` ; Test `tests/functions/tc-458-position-par-telephone.test.js`, `tests/firestore/jetonsPosition.rules.test.js`.

**Produces:** `positionParTelephoneHandler(request, { db, Timestamp, maintenant, aleatoire })` → `ouvrir` : `{ jeton, expireLe }` ; `deposer` : `{ ok: true }`.

- [ ] Tests TC-458 :
  - `ouvrir` crée le jeton avec son expiration ;
  - `ouvrir` sans compte, ou avec un rôle `member`, est refusé ;
  - `deposer` sans compte réussit, et la fiche de la boutique reste intacte ;
  - un jeton expiré, déjà servi ou inconnu reçoit `JETON_INVALIDE` ;
  - une position invalide est refusée.
- [ ] Règles : le compte qui a ouvert le jeton le lit ; un autre ne le lit pas ; aucune écriture.
- [ ] Les faire échouer, implémenter, les faire passer. Commit.

### Task 2: Le hook de recherche et le service

**Files:** Create `src/hooks/useRechercheEnDirect.js`, `src/services/positionTelephoneService.js` ; Modify `src/components/profil/PositionBoutique.jsx` (utilise le hook).

**Produces:** `useRechercheEnDirect({ dureeMs }) → { recherche, mesure, erreur, trouver(), arreter() }`. Le service : `ouvrirMesureTelephone() → { jeton, expireLe }`, `ecouterMesureTelephone(jeton, rappel) → () => void`, `deposerMesureTelephone(jeton, position)`.

- [ ] TC-456 reste vert sans changement (refactorisation). Commit.

### Task 3: Le QR code sur le PC

**Files:** Modify `src/components/profil/PositionBoutique.jsx` ; Test `tests/components/tc-456-position-boutique-profil.test.jsx`.

- [ ] Tests :
  - le bouton ouvre le jeton et affiche le QR code (une image, `alt` « QR code pour mesurer avec un téléphone ») et le lien `/position/<jeton>` ;
  - le point déposé arrive sur la carte (« Mesurée par le téléphone à 8 m près »), et l'écoute s'arrête ;
  - à la fermeture du QR code et au démontage, l'écoute s'arrête aussi ;
  - à l'expiration : un message, l'écoute s'arrête.
- [ ] Les faire échouer, implémenter, les faire passer. Commit.

### Task 4: La page du téléphone

**Files:** Create `src/pages/MesurePosition.jsx` ; Modify `src/App.jsx` (route publique `/position/:jeton`) ; Test `tests/components/tc-459-mesure-telephone.test.jsx`.

- [ ] Tests :
  - mesure en direct, puis envoi qui dépose `{ lat, lng, precisionM }`, puis le message de fin ;
  - jeton invalide : le message du serveur ;
  - refus de la géolocalisation : un message ;
  - la route s'affiche sans compte.
- [ ] Les faire échouer, implémenter, les faire passer. Commit.

### Task 5: Vérification et mise en service

**Files:** `docs/deployer-les-functions.md` (§18).

- [ ] Suites complètes, lint, build. §18 : les règles, `positionParTelephone`, puis le front. Commit.

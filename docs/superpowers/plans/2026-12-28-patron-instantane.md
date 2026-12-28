# Plan — l'espace patron, instantané

Spec : `docs/superpowers/specs/2026-12-28-patron-instantane-design.md`.
Branche `feat/patron-instantane`, worktree `../c2egf-instantane`. Test d'abord,
un commit par lot, rien poussé sans accord.

## Lot 1 — Ouverture immédiate (TC-579, TC-580, TC-581)

- [ ] TC-579 : `config/firebase.js` initialise l'auth sans résolveur, avec les
      trois persistances de `getAuth`, dans le même ordre.
- [ ] TC-580 : `services/reservePatron.js` — garder, relire, oublier ; stockage
      bloqué ou illisible → `null`, jamais une exception.
- [ ] TC-581 : `AuthContext` — affichage immédiat, puis chaque ligne du tableau
      de vérification de la spec ; store_admin et dealer inchangés.
- [ ] `boutiquesActives.js` : une écoute ouverte avant la réponse de l'auth n'est
      pas fermée par cette réponse.

## Lot 2 — Boutiques en direct (TC-582, TC-583, TC-584)

- [ ] TC-582 : `utils/nonTermineesReseau.js`, égal à `aggregateOutstandingDrafts`
      sur le même jeu ; `composerCaisses` extrait de `listNetworkCaisses`.
- [ ] TC-583 : `services/reseauEnDirect.js` — réserve, confirmation du serveur,
      hors connexion, arrière-plan, erreur et reprise, déconnexion.
- [ ] TC-584 : `PatronBoutiques`, `BilanReseau`, `FenetreEnAttente` branchés.
- [ ] TC-271, 556, 559, 563 : mêmes assertions, source remplacée par un double.

## Lot 3 — Tableau de bord, journée, clients, historique (TC-585 à TC-588)

- [ ] TC-585 : totaux — 27 agrégations avec les non terminées en mémoire, égales
      aux 54 ; relecture espacée ; valeur du jour gardée.
- [ ] TC-586 : journée d'une boutique en direct, dernière journée gardée ; carte
      paiement et banque gardée.
- [ ] TC-587 : annuaire partagé, gardé 5 minutes, préparé au repos.
- [ ] TC-588 : historique d'un client gardé en mémoire.

## Lot 4 — Sensation native (TC-589)

- [ ] Onglets montés, position gardée, coquille immédiate, préchargement.
- [ ] Bords de l'écran, défilement, toucher.

## Vérification

- [ ] Suites, lint, build, contrôles des fichiers générés et des secrets.
- [ ] Émulateurs, 390 px, processeur ralenti : ouverture avant/après, changement
      d'onglet, modification visible sans recharger, hors connexion.
- [ ] Session ouverte avec l'ancienne version, relue par la nouvelle : toujours
      connecté (caissière et patron).
- [ ] Octets reçus pour 1 000 non terminées.
- [ ] Captures. Relecture du diff. §A12 du document de quota.

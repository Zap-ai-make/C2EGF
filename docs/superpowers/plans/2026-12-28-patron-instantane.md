# Plan — l'espace patron, instantané

Spec : `docs/superpowers/specs/2026-12-28-patron-instantane-design.md`.
Branche `feat/patron-instantane`, worktree `../c2egf-instantane`. Test d'abord,
un commit par lot, rien poussé sans accord.

## Lot 1 — Ouverture immédiate (TC-579, TC-580, TC-581)

- [x] TC-579 : `config/firebase.js` initialise l'auth sans résolveur, avec les
      trois persistances de `getAuth`, dans le même ordre.
- [x] TC-580 : `services/reservePatron.js` — garder, relire, oublier ; stockage
      bloqué ou illisible → `null`, jamais une exception.
- [x] TC-581 : `AuthContext` — affichage immédiat, puis chaque ligne du tableau
      de vérification de la spec ; store_admin et dealer inchangés.
- [x] `boutiquesActives.js` : une écoute ouverte avant la réponse de l'auth n'est
      pas fermée par cette réponse.

## Lot 2 — Boutiques en direct (TC-582, TC-583, TC-584)

- [x] TC-582 : `utils/nonTermineesReseau.js`, égal à `aggregateOutstandingDrafts`
      sur le même jeu ; `composerCaisses` extrait de `listNetworkCaisses`.
- [x] TC-583 : `services/reseauEnDirect.js` — réserve, confirmation du serveur,
      hors connexion, arrière-plan, erreur et reprise, déconnexion.
- [x] TC-584 : `PatronBoutiques`, `BilanReseau`, `FenetreEnAttente` branchés.
- [x] TC-271, 556, 559, 563 : mêmes assertions, source remplacée par un double.

## Lot 3 — Tableau de bord, journée, clients, historique (TC-585 à TC-588)

- [x] TC-585 : totaux — 27 agrégations avec les non terminées en mémoire, égales
      aux 54 ; relecture espacée ; valeur du jour gardée.
- [x] TC-586 : journée d'une boutique en direct, dernière journée gardée ; carte
      paiement et banque gardée.
- [x] TC-587 : annuaire partagé, gardé 5 minutes, préparé au repos.
- [x] TC-588 : historique d'un client gardé en mémoire.

## Lot 4 — Sensation native (TC-589, TC-590)

- [x] Onglets montés, position gardée, coquille immédiate, préchargement.
- [x] Bords de l'écran, défilement, toucher.
- [x] TC-590 : l'écran des boutiques chargé avant le premier affichage, sans
      passer par « / » ; les cartes hors de l'écran ne sont plus mises en page.

## Vérification

- [x] Suites, lint, build, contrôles des fichiers générés et des secrets.
- [x] Émulateurs, 390 px, processeur ralenti : ouverture avant/après, changement
      d'onglet, modification visible sans recharger, hors connexion.
- [x] Session ouverte avec l'ancienne version, relue par la nouvelle : toujours
      connecté (caissière et patron).
- [x] Octets reçus pour 1 000 non terminées.
- [x] Captures. Relecture du diff. §A12 du document de quota.

## Résultats (2026-12-28)

Émulateurs, 84 boutiques, 1 008 non terminées, 15 700 clients ; écran de Pixel 5,
processeur ralenti 4 fois, réseau à 300 ms et 1,6 Mbit/s ; médiane de 3 essais,
application déjà installée et connectée. La function de l'ancienne version était
simulée à 900 ms, sans démarrage à froid.

| | Avant | Après |
|---|---:|---:|
| Coquille affichée | 6,2 s | 2,5 s |
| Soldes affichés | 8,6 s | 2,5 s |
| Vers le tableau de bord | 6,1 s | 0,7 s |
| Retour aux boutiques | 1,9 s | 0,1 s |
| Vers les clients | 2,4 s | 0,6 s |

- Solde ou crédit changé par une boutique : visible en 0,6 à 1,8 s, sans recharger.
- Sans réseau : derniers chiffres, avec leur heure. Avec un wifi sans internet,
  « Hors connexion » s'affiche au bout de 10 s.
- Session ouverte avec l'ancienne version, patron et caissière : toujours
  connectée avec la nouvelle, et au retour à l'ancienne.
- Déconnexion : plus aucune clé du patron dans le stockage du téléphone.
- Jusqu'au direct : 1,1 Mo reçus pour 1 008 non terminées, avant compression.

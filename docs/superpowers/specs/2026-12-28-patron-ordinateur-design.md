# L'espace du patron sur ordinateur

**Date :** 2026-12-28 · **Branche :** `feat/patron-instantane`
**Maquette validée :** `maquette-patron-ordinateur-v4.html` (« je valide avec les deux
themes »), après trois versions écartées : trop d'écrans réorganisés, « difficile pour eux ».

## Objectif

Sur ordinateur, l'espace du patron étire l'écran du téléphone : une boutique par ligne sur
toute la largeur, des textes de 13 px. On l'habille, **sans rien déplacer** : mêmes écrans,
mêmes mots, mêmes places, mêmes points de couleur que sur le téléphone des patrons.

## Portée

- À partir de **1024 px de large** (`64rem`), dans l'espace du patron seulement
  (`.espace-patron`, posé sur `<html>` par `useEcranDuTelephone`).
- **Le téléphone ne change pas d'un pixel**, ni les espaces boutique et dealer, dans les
  deux thèmes : c'est vérifié par comparaison de captures.
- Front seul. Aucune lecture de plus, aucune règle métier touchée.

## Les deux thèmes

Le thème suit le réglage de l'ordinateur (`prefers-color-scheme`), comme dans la maquette :
pas de bouton. Tout passe par les jetons de `src/index.css`, redéfinis deux fois :

- **clair** : fond `#edf2f9`, cartes blanches, cases `#f1f5fb`, filets `#d9e2ee` ;
- **sombre** : fond `#161a20`, cartes `#212730`, cases `#2d3540`, encre `#e4e9f0`. Une
  surface pleine à texte blanc (bouton, bandeau, badge) garde ses couleurs du thème clair.

Écriture Barlow (400 et 600, hébergée avec l'app, chargée sur ordinateur seulement), trois
tailles : 17, 20 et 34 px. Le jaune `#ffcb1f` est réservé au bouton principal.

## Deux variantes, une par usage

- `ordi:` — une classe qui ne vaut que sur ordinateur, dans l'espace du patron. Les
  composants partagés (`Dialog`, `TableRow`, `Journee`…) la portent sans rien changer
  ailleurs.
- Les jetons redéfinis font le reste : couleurs, tailles, arrondis.

## Écran par écran

- **Coquille** : logo, les trois onglets au milieu en bas (233 px chacun).
- **Boutiques** : le bilan en quatre cases côte à côte, la recherche, puis les cartes à
  trois par ligne. L'unité « FCFA » en petit. Le rond « appeler » disparaît : on n'appelle
  pas depuis un ordinateur ; les numéros restent.
- **Fenêtres** : au milieu de l'écran, 610 px, « Fermer » écrit en toutes lettres. La liste
  du crédit ou des retraits, qu'on ne fait que lire, se ferme aussi en cliquant à côté ; les
  autres non (une saisie ne se perd pas d'un clic).
- **Tableau de bord** : les totaux en trois cases, les boutiques en tuiles ; la journée
  d'une boutique sur deux colonnes, le nombre d'opérations écrit sur chaque barre.
- **Clients** : un tableau dans une carte, qui tient sans glisser sur le côté. L'agent
  commercial et la date d'ajout sont dans Détails ; sous 1330 px, la localité aussi.
- **Historique d'un client** : les opérations à gauche, les statistiques à droite.

## Vérification

- `tc-592` : jetons des deux thèmes (portée, contrastes AA, aucun jeton oublié en sombre).
- `tc-593` : ce qui change dans le comportement (clic à côté, colonnes alignées, nombres
  sur les barres, montants inchangés pour un lecteur d'écran).
- Captures du banc (`?espace=gerant`) : téléphone et autres espaces identiques à l'octet
  avant/après ; ordinateur à 1024, 1366 et 1920 px, clair et sombre, sans débordement, et
  contrastes mesurés sur l'écran rendu.

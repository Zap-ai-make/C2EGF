# La disposition de l'espace patron, pour un patron âgé sur téléphone

**Date :** 2026-12-21 · **Branche :** `feat/disposition-patron` (partie de `feat/espace-patron` 4863e68)
**Maquette validée :** https://claude.ai/artifact/65NJW7zBaNHYxaJ4ETxpQd (« parfait xa me va »,
puis « dealer est suffisant n'ajoute pas orange »), onglet Boutiques à 390 px.

## Objectif

Le patron utilise son espace **sur téléphone uniquement** ; c'est une personne âgée, peu
familière du numérique. L'espace doit être **intuitif** : peu d'éléments, de grands textes
et de grands boutons, les mots du métier, le business d'un coup d'œil.

## Ce que l'utilisateur a décidé (2026-12-21)

- **Option B** de ma proposition, sauf l'onglet Clients : ses demandes, des textes et des
  boutons plus grands, l'ouverture sur un autre onglet. **L'onglet Clients reste tel
  qu'il est.**
- **L'app s'ouvre sur l'onglet Boutiques.**
- **Tableau de bord** : supprimer les 4 classements « les 5 meilleurs en dépôt et
  retrait » (ils sont dans la journée d'une boutique ouverte par le patron).
- **Onglet Boutiques** :
  - supprimer le tri « Nom (A → Z) » ;
  - la recherche et « Nouvelle boutique » sur la même ligne ;
  - une carte **« Bilan du réseau »** : stock, espèces, crédit, retraits non payés ;
  - sur les cartes des boutiques, plus la date de modification des numéros : « Flotte … ·
    Dealer … » seulement — **« Dealer », sans « Orange »**.
- **La maquette** fixe le reste : le bilan en haut (une ligne par chiffre, en gros), puis la
  ligne recherche + bouton plein, puis les cartes ; une pastille de couleur par chiffre,
  toujours doublée du mot ; l'étiquette « Nouveau numéro » ; les onglets Boutiques |
  Tableau de bord | Clients.

## Ce qui change, écran par écran

### La coquille (`AdminLayout`, `constants/navigation.js`, `utils/roleRouting.js`)

- Onglets dans l'ordre **Boutiques | Tableau de bord | Clients**, l'actif en bleu marine.
  Libellés en 14 px (plus de petites capitales), icônes de 24–26 px, zone tactile ≥ 48 px.
- « Se déconnecter » en 14 px, 48 px de haut.
- Le patron connecté arrive sur `/admin/boutiques` (au lieu de `/admin`, qui reste
  l'onglet Clients : aucun lien existant ne casse).

### L'onglet Boutiques (`PatronBoutiques.jsx`)

De haut en bas :

1. **« Bilan du réseau »** (titre 20 px), à droite « 84 boutiques » (le nombre de
   boutiques en service), puis quatre lignes, libellé à gauche (15 px), montant à droite
   (18 px gras, sur une ligne) :
   - **Stock Orange** — somme des stocks (pastille orange `net-orange`) ;
   - **Espèces** — somme des espèces (pastille verte) ;
   - **Crédit** — les dépôts non terminés du réseau (pastille bleue) ;
   - **Retraits non payés** — les retraits non terminés du réseau (pastille brune).
   Les deux sommes sont celles que l'écran lit déjà (`listNetworkCaisses` →
   `sommeStock`, `sommeLiquidite` ; `listArgentDehors` → `depots`, `retraits`) : **aucune
   lecture de plus**. Elles portent sur tout le réseau, jamais sur la recherche.
2. **Une ligne** : le champ de recherche (icône loupe, « Chercher ») qui prend la place
   restante, puis le bouton plein **« + Nouvelle boutique »** (52 px de haut).
3. **Les cartes des boutiques**, toujours **par nom** (le tri disparaît) :
   - le nom (17 px gras) ;
   - « Flotte 70 11 22 33 · Dealer 76 44 55 66 » (14 px), ou « Numéros non saisis » ;
   - **« Nouveau numéro »**, étiquette ambre, pendant 7 jours après un changement des
     numéros, **sans date** ;
   - quatre cases (2 × 2) : libellé en 13 px avec sa pastille, montant en 16 px gras —
     Stock Orange, Espèces, Crédit, Retraits non payés.

Les états ne changent pas de sens (en-tête de `PatronBoutiques.jsx`) : caisses en lecture
→ « … » dans le bilan et pas encore de cartes ; caisses en échec → l'écran d'erreur avec
« Réessayer » à la place du bilan et des cartes ; crédit et retraits en lecture → « … »,
en échec → « Indisponible » dans le bilan, « — » dans les cases ; une caisse illisible →
« Inconnu » ; les réserves (caisses illisibles, opérations illisibles ou hors réseau) en
phrases sous le bilan, comme aujourd'hui.

### La journée d'une boutique, côté patron (`PatronJourneeBoutique.jsx`)

Les quatre classements disparaissent. `TableauJournee` reçoit `classements={false}` ;
**le tableau de bord de la caissière garde les siens** (même composant, valeur par défaut
inchangée).

### Le tableau de bord du patron

Rien d'autre que la journée ci-dessus. La carte « Boutiques » du chantier 3 garde son
dessin ; ses deux petits textes (en-tête des colonnes, « Classer ») passent à 14 px.

### L'onglet Clients

Inchangé. Comme l'app ne s'ouvre plus sur lui, son annuaire (≈ 64 lectures) n'est lu que
si le patron y va.

## Les décisions prises par moi (à relire)

- **« Nouveau numéro » pendant 7 jours** au lieu de la date : la date servait de garde-fou
  (SEC-14, audit du 18 novembre) — un numéro dealer changé bloque les retraits Oxygen
  jusqu'à ce que le patron débloque. L'étiquette garde l'alerte sans la date.
- **« Stock Orange »** garde le nom du réseau (règle de `index.css` : la pastille orange est
  toujours doublée du nom de l'opérateur) ; seul « Dealer » perd « Orange », comme demandé.
- **Le bilan en haut**, avant la recherche : le business d'abord.
- **« Indisponible »** dans le bilan quand le crédit et les retraits n'ont pas pu être lus
  (« — » reste dans les petites cases).
- **`/admin` reste l'onglet Clients** : seule l'arrivée après connexion change.

## Laissé au constructeur

- Le nom du composant du bilan (`components/patron/BilanReseau.jsx` proposé) et ses
  `data-testid`.
- Le style exact du bouton « Nouvelle boutique » dans la ligne (le composant
  `NouvelleBoutique` garde sa fenêtre de création telle quelle).
- La doublure du banc pour capturer l'onglet Boutiques à 390 px.

## Tests

- Coquille : ordre des onglets, arrivée du patron sur `/admin/boutiques` (TC-266, TC-027,
  TC-043 mis à jour).
- Onglet Boutiques : le bilan et ses quatre lignes, ses états (lecture, échec, incomplet),
  qu'il ne suit pas la recherche ; plus de tri ; recherche et bouton sur une ligne ;
  « Flotte … · Dealer … » sans date ni « Orange » ; « Nouveau numéro » 7 jours puis
  plus rien (TC-271 mis à jour, nouveaux tests TC-556).
- Journée : sans classements côté patron, avec côté caissière (TC-557, TC-482 inchangé).
- Captures à 390 px de l'onglet Boutiques, comparées à la maquette.

# Crédit dans le réseau — l'alerte au comptoir

> Spec courte du 2026-12-15. Branche `feat/credits-reseau`, partie de `fix/audit-e4`.

## Intention

Un agent prend un crédit dans une boutique, puis va dans une autre, parfois avec une
autre SIM. La boutique qui le sert ne le sait pas. Quand la caissière désigne un
client dans le formulaire de transaction, l'écran doit l'avertir : **ce client a un
crédit dans le réseau**, avec **le nom de la boutique** et **le montant**.

- **Un crédit**, c'est un dépôt non terminé dont il reste quelque chose à payer
  (`remainingAmount`, sinon `montant`). C2EGF n'a pas de nature « Crédit ».
- **La recherche passe par la fiche**, pas par le code : toutes les SIM d'une
  personne sont sur sa fiche, donc un crédit pris avec la SIM A remonte quand elle
  se présente avec la SIM B.

## Objectifs, non-objectifs

- **Objectif** : une alerte, au moment où le client est désigné, pour toute
  opération.
- **Non-objectif** : bloquer. Rien n'est refusé ni ralenti (décision de
  l'utilisateur, « on va rien bloquer pour l'instant »).
- **Anti-objectif** : dépasser le budget de lectures (~600 par boutique et par
  jour, `docs/rester-dans-le-quota-gratuit.md`). Faire attendre la caissière.

## Contrainte qui décide de tout

Une boutique ne peut pas lire les non terminées d'une autre : `firestore.rules`
ferme `clients/{storeId}/drafts` à ses seuls membres. Seul le serveur voit tout.

## Approches

1. **Demander au serveur quand le client est désigné** — retenue. Une requête
   de groupe sur `drafts`, une seule, rend les crédits de toutes les boutiques.
   Coût : ~3 lectures par client désigné (profil, boutique active, requête), soit
   ~4 500 par jour pour ~1 500 opérations dans le réseau, environ 9 % du quota.
   Limite : demande une connexion.
2. **Une copie des crédits du réseau sur chaque appareil**, comme l'annuaire.
   Marche hors ligne, mais chaque crédit pris ou payé dans n'importe quelle
   boutique se relit sur chaque appareil connecté : ~10 000 à 15 000 lectures par
   jour, un déclencheur sur chaque non terminée, beaucoup plus de code. Écartée
   pour son coût.
3. Écartées d'emblée : ouvrir les règles des `drafts` aux autres boutiques (expose
   tout leur travail) ; écrire le crédit sur la fiche (chaque crédit réécrirait une
   tranche de l'annuaire, coût de l'approche 2).

**Choix de l'utilisateur : l'approche 1** (« la solution la moins coûteuse sans
excéder les lectures »).

## La conception

### Serveur — un mode léger de `listClientHistory`

Pas de function nouvelle : le quota CPU de la région en compte déjà trop
(`docs/deployer-les-functions.md`). `listClientHistory` sait déjà lire les
non terminées de toutes les boutiques et a déjà les bons contrôles (liste blanche
`store_admin` · `member` · `system_manager`, boutique active, dealer refusé).

- Entrée : `{ mode: 'credits', clientId?, codes? }`. Au moins l'un des deux.
  `codes` : au plus 29 chaînes, chacune de chiffres et d'espaces.
- **Une seule requête** : `collectionGroup('drafts')` avec
  `Filter.or(clientId == id, code in codes)`. Le `clientId` attrape les crédits
  de la fiche ; les `codes` attrapent ceux pris « sans client enregistré » avec
  une de ses SIM, et ceux d'une SIM déplacée depuis une autre fiche. Une
  requête vide coûte une lecture.
- Ne garde que les dépôts (`plierType`) au reste dû > 0, par `ligneDeDocument`
  (qui écarte déjà remboursements au siège et transferts d'argent).
- **Aucune lecture de `stores`** : le nom vient du champ `storeName` recopié sur
  la non terminée, à défaut l'identifiant. Lire les 84 boutiques à chaque appel
  coûterait 84 lectures.
- Sortie, regroupée par boutique, sans rien de plus que ce que l'alerte montre :
  `{ credits: [{ storeId, storeName, reste, nombre }], total }`. Ni opérateur, ni
  date, ni identifiant de document.
- Index : `drafts.code` en portée `COLLECTION_GROUP` (`fieldOverrides`, sur le
  modèle de `drafts.clientId`).

### Écran — sous la fiche du client

- **Quand** : dès qu'une fiche est désignée (choisie dans la liste, ou reconnue
  par un code tapé en entier). Pour un code tapé sans fiche, seulement quand il a
  la longueur d'un identifiant entier (7 chiffres ou plus), après une courte
  pause. Jamais à chaque lettre, jamais pour chaque ligne de la liste.
- **Quoi** : `clientId` de la fiche, et les codes de toutes ses SIM, pris dans la
  liste déjà sur l'appareil (les lignes de même `id`) — aucune lecture de plus.
- **Sans attente** : l'appel part en fond, le formulaire reste utilisable. Une
  même demande n'est pas refaite pendant une minute.
- **L'alerte** (teinte `warn`, icône, `role="status"`) :

  ```
  ⚠ Crédit en cours dans le réseau
     Tanghin ............... 25 000 F
     Gounghin (ici) ........ 10 000 F   · 2 dépôts
  ```

  La boutique de la caissière y figure aussi, marquée « ici ».
- **Hors ligne : rien** (décision de l'utilisateur du 2026-12-16 ; elle remplace
  la ligne « non vérifiés : pas de connexion » d'abord prévue). Pas d'appel, pas
  de message : l'écran reste comme avant. Seul un crédit appris il y a moins
  d'une minute reste affiché.
- **En ligne, le silence se lirait « aucun crédit »** (relecture de la
  branche) : une ligne grise, sans bouton.
  - une réponse qui tarde plus de 1,5 s : « Vérification des crédits de ce
    client… » ;
  - un échec, ou un appel coupé à 8 s : « Les crédits de ce client n'ont pas pu
    être vérifiés. »
- **Les codes** partent tels qu'écrits et, s'ils ont des espaces, aussi en
  chiffres seuls ; les codes écrits d'abord si le plafond de 29 est atteint.

### Ce qui est laissé au constructeur

- Le nom exact du hook et du composant d'alerte.
- La mise en forme des montants : reprendre l'existant (`formatCurrency`).

## Déploiement (humain)

1. Index `drafts.code` (`firebase deploy --only firestore:indexes`), attendre qu'il
   soit construit.
2. `listClientHistory` (les deux régions, comme aujourd'hui).
3. Le front. Un front sans la function neuve affiche « Les crédits de ce client
   n'ont pas pu être vérifiés. » : sans danger, dans n'importe quel ordre.

# Badges « Crédit » / « Créance » et groupe ouvert dans un cadre — design court

Date : 2026-12-17. Front seul : aucune function, aucune règle, aucun index,
aucune lecture Firestore de plus.
Maquette : https://claude.ai/artifact/RFefvdSuzsq9pmhHuGGtdi (variante A retenue).

## Pourquoi

La caissière lit le tableau des non terminées des dizaines de fois par jour.
Elle doit voir d'un coup d'œil ce que chaque ligne représente pour la caisse.
Un dépôt non terminé est un **crédit** : l'agent doit encore l'argent. Un
retrait non terminé est une **créance** : la boutique doit encore payer l'agent.

Quand un client a plusieurs opérations du même type, elles se replient sur une
ligne « Voir les 3 ». Aujourd'hui, le dépliage pose les lignes dans le flux,
avec un simple filet à gauche. On ne voit ni où le groupe commence ni où il
finit (retour de l'utilisateur, captures du 2026-12-17).

## Ce qui est décidé par l'utilisateur

- Badge « Crédit » sur les dépôts non terminés, « Créance » sur les retraits non terminés.
- Variante **A** : le groupe ouvert est un **cadre**. Un bandeau bleu marine
  porte le nom, « 3 retraits non terminés », le badge, le total et « Masquer ».
  Les opérations du groupe sont dessous, dans le cadre, avec un espace avant et
  après. Leurs boutons restent les mêmes.
- Le même cadre dans l'**historique**, qui a les mêmes groupes « Voir les … ».
- **Pas de badge dans l'historique** (2026-12-17) : les badges ne vivent que
  dans le tableau des non terminées.

## Approches considérées

- **A — cadre (retenue).** Repérable au premier coup d'œil. La caissière
  connaît déjà ce dessin : c'est le cadre des remboursements (maquette B du
  2026-11-28). Les menus « Encaisser » et « Payer par » ne bougent pas.
- **B — carte accrochée à sa ligne.** Plus compacte, mais l'en-tête et la carte
  se lisent moins comme un seul bloc, et les colonnes ne s'alignent plus sur
  le reste du tableau.
- **C — fenêtre par-dessus.** Cache le tableau. Les menus de règlement, posés en
  portail, devraient vivre dans un dialogue et se battre avec son piège à focus
  (raison déjà écrite dans `TransactionTable.jsx`).

## Mes choix (à corriger si besoin)

1. **Où est le badge.** Juste après le type, dans la colonne Type : « Dépôt
   Crédit », « Retrait × 3 Créance ». Une pastille aux couleurs du type : vert
   `inflow` sur `inflow-soft` pour Crédit, brique `outflow` sur `outflow-soft`
   pour Créance. Le mot porte le sens, la couleur ne fait que le suivre.
2. **Quelles lignes.** Seulement les dépôts et les retraits clients
   (`natureEnAttente` = `depot` ou `retrait`). Rien sur un remboursement au
   siège, un transfert d'argent, un ravitaillement ni une ligne dealer.
3. **Le bandeau** est bleu marine (`brand-500`). Le violet (`agent`) reste
   réservé aux demandes et aux remboursements venus d'Oxygen : les deux cadres
   ne doivent pas se confondre. Dans le tableau des non terminées, le bandeau
   porte le compteur d'attente le plus long, le nom, « N dépôts / retraits non
   terminés », le badge, le total, puis « Masquer ». Dans l'historique, il
   porte le nom, « N dépôts / retraits » (sans « non terminés » : un groupe y
   mêle des statuts), le total, puis « Masquer », sans badge.
4. **Le libellé du bandeau** suit le type du groupe : « 3 dépôts », « 2
   retraits », et « 2 opérations » pour les autres types groupables
   (remboursement au siège, transfert d'argent) ; au singulier ou au pluriel
   selon le nombre, accordé (« non terminés », « non terminées »).
5. **Dans le cadre**, le nom du client est grisé sur chaque ligne : il est déjà
   dans le bandeau. Les colonnes restent alignées sur le reste du tableau.
6. **Mouvement.** Le cadre apparaît en un court fondu (≈ 200 ms), sous
   `motion-safe:`. Pas de défilement automatique : le cadre s'ouvre là où la
   caissière vient de cliquer.
7. **Le groupe fermé** ne change pas : la ligne « Voir les N » reste celle
   d'aujourd'hui, avec son badge en plus dans le tableau des non terminées.

## Contraintes

- **L'historique est virtualisé** au-delà de 60 lignes (`useWindowedRows`, une
  ligne mesurée par `rowRef`). Le cadre doit survivre au fenêtrage : chaque
  rangée porte son bout de bordure (haut sur le bandeau, côtés sur les lignes,
  bas sur la dernière) au lieu d'un `<tbody>` qui envelopperait des rangées
  absentes. L'espace avant et après est une rangée à part, et seulement quand
  l'historique n'est pas fenêtré : le fenêtrage compte chaque rangée à la
  hauteur d'une ligne, et un espace de 12 px compté pour 49 ferait sauter le
  tableau au défilement. Fenêtré, le bandeau suffit à détacher le cadre. Le
  fenêtrage se décide sur les vraies rangées, espaces exclus (relecture finale
  du 2026-12-17).
- Garder les repères des tests existants : `basculer-<cle>`, `groupe-<cle>`,
  `ligne-de-groupe`, `aria-expanded`.
- Accessibilité : « Masquer » reste un vrai bouton avec `aria-expanded`. Le
  bouton cliqué disparaît (l'en-tête cède la place au bandeau, et l'inverse) :
  le focus passe au bouton qui le remplace, sans défilement, pour qu'une
  caissière au clavier ne se retrouve pas en haut de la page. Le
  badge est du texte, pas une couleur seule. Les contrastes passent 4,5:1
  (Crédit ≈ 4,8:1, Créance ≈ 7,7:1, texte blanc sur `brand-500` ≈ 12:1).
- Hors ligne : rien ne change, tout vient de ce que le poste a déjà.

## Laissé au constructeur

Les classes Tailwind exactes, le découpage en composants (un bandeau de groupe
partagé par les deux tableaux si cela reste simple), les noms des nouveaux
tests et des `data-testid`.

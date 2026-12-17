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
- La même chose dans l'**historique**, qui a les mêmes groupes « Voir les … ».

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
3. **Dans l'historique, seulement les lignes encore non terminées.** Une ligne
   validée ou annulée n'a pas de badge. L'en-tête d'un groupe porte le badge
   seulement si **toutes** ses lignes sont non terminées : un total qui mêle
   validées et non terminées n'est ni un crédit ni une créance.
4. **Le bandeau** est bleu marine (`brand-500`). Le violet (`agent`) reste
   réservé aux demandes et aux remboursements venus d'Oxygen : les deux cadres
   ne doivent pas se confondre. Dans le bandeau : le compteur d'attente le plus
   long (dans le tableau des non terminées), le nom, « N dépôts / retraits non
   terminés », le badge, le total, puis « Masquer ».
5. **Dans le cadre**, le nom du client est grisé sur chaque ligne : il est déjà
   dans le bandeau. Les colonnes restent alignées sur le reste du tableau.
6. **Mouvement.** Le cadre apparaît en un court fondu (≈ 200 ms), sous
   `motion-safe:`. Pas de défilement automatique : le cadre s'ouvre là où la
   caissière vient de cliquer.
7. **Le cadre fermé** ne change pas : la ligne « Voir les N » reste celle
   d'aujourd'hui, avec son badge en plus.

## Contraintes

- **L'historique est virtualisé** au-delà de 60 lignes (`useWindowedRows`, une
  ligne mesurée par `rowRef`). Le cadre doit survivre au fenêtrage : chaque
  rangée porte son bout de bordure (haut sur le bandeau, côtés sur les lignes,
  bas sur la dernière) au lieu d'un `<tbody>` qui envelopperait des rangées
  absentes. L'espace avant et après fait partie de la rangée du bandeau et de
  la dernière rangée.
- Garder les repères des tests existants : `basculer-<cle>`, `groupe-<cle>`,
  `ligne-de-groupe`, `aria-expanded`.
- Accessibilité : « Masquer » reste un vrai bouton avec `aria-expanded`. Le
  badge est du texte, pas une couleur seule. Les contrastes passent 4,5:1
  (Crédit ≈ 4,8:1, Créance ≈ 7,7:1, texte blanc sur `brand-500` ≈ 12:1).
- Hors ligne : rien ne change, tout vient de ce que le poste a déjà.

## Laissé au constructeur

Les classes Tailwind exactes, le découpage en composants (un `BadgeCreditCreance`
partagé par les deux tableaux, un bandeau de groupe partagé si cela reste
simple), les noms des nouveaux tests et des `data-testid`.

# La position de la boutique, pour Oxygen — design

Date : 2026-12-11. Taille : petit changement (conception courte).

## Pourquoi

Demande de l'utilisateur : chaque boutique enregistre sa position, pour que
l'app Oxygen trouve, depuis la position de l'agent, les boutiques C2EGF les
plus proches.

## Ce que l'utilisateur a décidé

- **Depuis le PC de la caisse** : les boutiques travaillent sur PC ; le plus
  simple est d'enregistrer avec le PC lui-même.
- **Option C** : le bouton « position de ce PC » d'abord, avec sa précision
  affichée ; si elle est mauvaise, coller un lien Google Maps ou des
  coordonnées.
- **Dans la Configuration seulement** : ni rappel, ni tableau chez le patron.

## Approches

1. **La position sur la fiche de la boutique, servie dans la liste
   qu'Oxygen reçoit déjà ; le téléphone calcule les distances.** Retenue :
   aucune lecture de plus, et la position de l'agent ne quitte pas son
   téléphone.
2. Oxygen nous envoie la position de l'agent et nous calculons les plus
   proches : chaque recherche relirait toutes les boutiques (quota gratuit),
   et la position de l'agent sortirait de son téléphone. Écartée.
3. Les positions dans une collection à part : n'apporte rien. Écartée.

## Le design

**Où** : Profil → carte « Configuration » (compte boutique, `store_admin`),
sous les numéros de la boutique. Même règle que les numéros : la boutique
la saisit elle-même.

**Ce que voit l'administrateur** :

```
Position de la boutique
[ Trouver la position de ce PC ]
→ Trouvée à environ 40 m près · Voir sur la carte · [Enregistrer cette position]
ou collez un lien Google Maps ou des coordonnées : [______________]
Enregistrée le 11/12/2026 · Voir sur la carte
```

- « Trouver la position de ce PC » (choix à la construction : le premier bouton
  ne fait que chercher, le second, « Enregistrer cette position », enregistre ;
  deux « Enregistrer » qui ne font pas la même chose prêteraient à confusion) :
  la géolocalisation du navigateur (haute précision demandée). Elle donne la
  précision en mètres, affichée arrondie.
- « Voir sur la carte » : ouvre Google Maps sur le point, dans un nouvel
  onglet, pour vérifier avant d'enregistrer.
- Précision au-delà de 500 m (choix) : un avertissement « Position peu
  précise : collez plutôt un lien Google Maps pris sur place ».
  L'enregistrement reste possible.
- Coller (choix) : des coordonnées « 12.3714, -1.5197 », ou un lien Google
  Maps long qui les porte (`@lat,lng`, `q=lat,lng`, `!3d…!4d…`). Un lien
  court (`maps.app.goo.gl`) ne les porte pas : message « Ouvrez ce lien, puis
  copiez les coordonnées du point ».
- Refus du navigateur, PC sans géolocalisation ou hors ligne : un message
  court, et le champ à coller reste là.

**Enregistrement** : par le serveur, comme les numéros. Nouvelle action
`updateStorePosition` de `storeTransactionCommand`, réservée au compte
boutique, jamais par la file d'envoi :

- elle valide `lat` dans [-90, 90] et `lng` dans [-180, 180], et `precisionM`,
  facultatif, positif. `source` vaut `'appareil'` ou `'saisie'` ;
- elle écrit sur `stores/{id}` : `position: { lat, lng, precisionM?, source }`
  et `positionLe`. Les coordonnées sont arrondies à 6 décimales ;
- elle journalise avec l'avant et l'après (`auditLogs`), comme les numéros.

**Pour Oxygen** (`listerBoutiques`, contrat demande-operation §8, ajout) :
chaque boutique de `servies` et de `boutiques` porte `position: { lat, lng }`
quand elle en a une. Rien d'autre ne change. L'app trie par distance sur le
téléphone. Accord d'Oxygen le 2026-12-11 : nombres JSON, ni précision ni
date. C'est le contrat des demandes v13, §14.

**Relecture du plan 12** (choix de l'assistant, sauf le premier) :

- **La géolocalisation** : l'en-tête `Permissions-Policy` (`vercel.json`)
  la fermait (`geolocation=()`). Le navigateur répondait donc « refusé » sans
  rien demander. Elle est ouverte à notre origine seulement
  (`geolocation=(self)`, jamais `*`). C'est la condition de la fonction
  approuvée, signalée à l'utilisateur.
- (0, 0) est refusé, à l'écran comme au serveur. Un lien d'itinéraire
  (`/maps/dir/`) est illisible. `q=` passe avant `ll=`. La virgule décimale
  « 12,3714 -1,5197 » est lue.
- Un point hors du Burkina Faso (latitude et longitude inversées, par
  exemple) est signalé, sans bloquer : « Ce point est hors du Burkina Faso :
  vérifiez-le sur la carte. »
- « À faire depuis le PC de la boutique : les agents d'Oxygen verront ce
  point. » Un gérant connecté chez lui y mettrait sinon son domicile.
- Une position renvoyée inchangée garde sa date. Le champ à coller attend
  pendant la recherche. Un texte illisible est signalé en quittant le champ.
  Les deux liens de carte ont chacun leur nom.

## Carte et précision en direct (2026-12-13)

Retour de l'essai : la position du PC tombait à 118 m de la boutique, sans
rien à voir. L'utilisateur veut l'expérience de WhatsApp : la précision qui
s'affine sous les yeux, et une petite carte directement dans la carte
« Position de la boutique ».

Décidé avec l'utilisateur :

- **Une petite carte** (Leaflet, fonds OpenStreetMap, sans compte ni clé)
  montre le point et un cercle de la précision. Approches écartées : Google
  Maps intégré (on ne peut pas y déplacer l'épingle) et l'API Google Maps
  (clé payante).
- **La précision en direct** : la recherche suit le navigateur
  (`watchPosition`) jusqu'à 60 s. La carte et « Précision : N m » suivent la
  meilleure mesure. On peut arrêter la recherche, qui s'arrête aussi seule à
  20 m ou moins.
- **L'épingle se déplace** : on la fait glisser sur la boutique. Le point
  devient une position saisie (`source: 'saisie'`, sans précision), que le
  serveur accepte déjà. Une position déjà enregistrée s'affiche sur la carte
  et se corrige de la même façon.
- **Sécurité** : `img-src` s'ouvre à `https://tile.openstreetmap.org`
  seulement. La bibliothèque n'est chargée qu'avec le Profil.
- **Rien côté serveur** : seul le front change.

Relecture de la carte (choix de l'assistant) :

- **Le temps écoulé sans mesure est dit** : « Position introuvable ». Le délai
  du navigateur ne court qu'après l'autorisation ; la minuterie, dès le clic.
- Saisir l'épingle arrête la recherche avant que la carte bouge sous le
  doigt. Un clic sur la carte y pose l'épingle.
- **« Annuler »** rend la carte à la position enregistrée.
- Une recherche n'efface rien avant sa première mesure. Une épingle glissée
  pendant l'envoi reste à enregistrer.
- La carte n'est jamais animée : Leaflet 1.9 lève une erreur si on la ferme
  en plein zoom. Ses liens s'ouvrent dans un nouvel onglet. Les noms sont en
  français : « Épingle de la boutique », « Zoomer », « Dézoomer ».
- La recherche en direct est un hook partagé (`useRechercheEnDirect`), que
  réutilise la page du téléphone.

La position réelle depuis un PC sans GPS : un téléphone qui la mesure et la
renvoie au PC (`2026-12-13-position-par-telephone-design.md`).

## Non-objectifs

- Un rappel ou une obligation d'enregistrer (décision de l'utilisateur).
- Une carte dans le CRM, une bibliothèque de cartes.
- La position des agents.

## Coût et mise en service

- **Lectures** : aucune de plus. Les fiches des boutiques sont déjà lues par
  `listerBoutiques`.
- **Déploiement** : `storeTransactionCommand` et `pointEntreeOxygen`, puis le
  front (Production) et le rechargement des postes. Ensuite le feu vert à
  Oxygen, qui ajoute le tri par distance dans son app.

## Laissé au constructeur

Les noms internes, la forme exacte des messages, le format d'affichage de la
précision.

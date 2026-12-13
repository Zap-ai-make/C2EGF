# La position de la boutique mesurée par un téléphone — design

Date : 2026-12-13. Suite de `2026-12-11-position-boutique-design.md`.

## Pourquoi

Un PC n'a pas de GPS : le navigateur devine sa position par le Wi-Fi, et
l'essai tombait à 118 m de la boutique. Un téléphone a un GPS (5 à 10 m,
comme le partage de position de WhatsApp). Demande de l'utilisateur : avoir
la position réelle de la boutique depuis le PC.

## Approches

1. **Un QR code sur le PC, scanné par un téléphone, qui mesure et renvoie le
   point au PC.** Retenue par l'utilisateur.
2. Faire glisser l'épingle sur la carte : déjà en place. C'est exact si le
   gérant reconnaît sa rue, ce qui n'est pas toujours le cas.
3. Envoyer ses coordonnées par WhatsApp puis les coller : marche déjà, mais
   en plusieurs gestes.

## Le parcours

```
PC (Profil → Configuration)                 Téléphone (n'importe lequel)
[ Mesurer avec mon téléphone ]
  → QR code + lien, « valable 10 min »  ──▶  scanne : /position/<jeton>
                                            « Placez-vous dans la boutique »
                                            [ Mesurer ma position ]
                                            Précision : 34 m… 8 m…
                                            [ Envoyer cette position ]
  ◀── le point arrive sur la carte du PC     « Position envoyée. Retournez au PC. »
« Mesurée par le téléphone à 8 m près »
[ Enregistrer cette position ]
```

- Le téléphone n'a **pas besoin de compte**. Le QR code porte un jeton à
  usage unique, valable 10 minutes, qui ne permet que de déposer un point
  pour cette boutique.
- **Rien ne s'enregistre sans le PC** : le point arrive sur la carte, le
  gérant le vérifie, puis clique sur « Enregistrer cette position » (règle
  du 2026-12-11).

## Le design

**Serveur** : une callable `positionParTelephone`, en us-central1 seulement,
une instance (`cpu: gcf_gen1`, comme `commandeSim` : le quota Cloud Run). Elle
a deux actions :

- `ouvrir` (compte boutique `store_admin`) : crée `jetonsPosition/{jeton}`
  `{ storeId, uid, creeLe, expireLe, etat: 'attente' }` et rend
  `{ jeton, expireLe }`. Le jeton : 16 octets aléatoires en base64url.
- `deposer` (sans compte) : `{ jeton, position: { lat, lng, precisionM? } }`.
  Dans une transaction, elle vérifie un jeton connu, en attente et non expiré,
  et une position valide (`positionSaisie`, source `appareil`). Elle écrit
  `{ etat: 'deposee', position, deposeeLe }`. Un jeton inconnu, expiré ou
  déjà servi reçoit le même refus : « Ce QR code n'est plus valable.
  Recommencez depuis le PC. ». La fiche de la boutique n'est jamais touchée.

**Règles Firestore** : `jetonsPosition/{jeton}` est lisible par le compte
qui l'a ouvert seulement (`uid`) ; aucune écriture depuis un navigateur.

**PC** : dans la carte « Position de la boutique », un bouton « Mesurer avec
mon téléphone ». Il affiche le QR code (bibliothèque `qrcode`, produit sur
place, jamais par un service extérieur), le lien en clair et le délai. Le
PC écoute le document du jeton. Quand le point est déposé, il le montre sur
la carte (« Mesurée par le téléphone à N m près ») et ferme le QR code.
L'écoute s'arrête à la réception, à la fermeture, à l'expiration et en
quittant la page.

**Téléphone** : la page publique `/position/:jeton`, hors connexion. Elle
dit « Placez-vous dans la boutique », puis montre la mesure en direct (la
même recherche que sur le PC, partagée dans un hook), « Envoyer cette
position », puis « Position envoyée. Retournez au PC pour l'enregistrer. »

## Coût, sécurité, mise en service

- **Lectures** : une écoute d'un seul document le temps de la mesure.
- **Sécurité** : le jeton fait 128 bits, sert une fois et dure 10 minutes. Un
  QR code photographié par un tiers ne permet que de proposer un point, que
  le gérant voit sur la carte avant d'enregistrer.
- **Dépendance** : `qrcode` (MIT). Aucun nouvel en-tête de sécurité : l'image
  du QR code est un `data:`, déjà permis.
- **Déploiement** : les règles Firestore, la function `positionParTelephone`,
  puis le front.

## Non-objectifs

- Enregistrer directement depuis le téléphone.
- Garder un historique des jetons : ils restent, petits, sans nettoyage
  (pas de TTL, décision de quota).

## Laissé au constructeur

Les noms internes, la mise en page du QR code, la forme des messages.

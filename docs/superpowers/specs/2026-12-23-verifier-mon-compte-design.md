# Vérifier mon compte (Oxygen) — conception côté C2EGF

```
Statut     : conception, en attente d'approbation
Date       : 2026-12-23 (conçu le même jour avec la session Oxygen)
Contrats   : Oxygen — liaison-agent v8 §11 et demande-operation v14 §15
             (dépôt Oxygen, branche securite-codes, commit 5af2477),
             acceptés par l'utilisateur côté C2EGF le 2026-12-23
Branche    : feat/verifier-compte, dans un worktree ../c2egf-verifier-compte
             (d'autres fenêtres travaillent dans c2egf.log) — choix de l'agent
```

Les contrats font foi pour tout ce qui passe entre Oxygen et le CRM. Ce document
dit comment le CRM les tient, et ce que les boutiques voient.

---

## 1. Intention

**Pourquoi** (dit par l'utilisateur) : la lutte contre l'arnaque, pour la BLCC.
Chaque transaction doit pouvoir remonter jusqu'à une personne réelle. Une
plateforme mise à la disposition de la police se branchera plus tard sur ces
données : elles doivent être fiables.

**Quoi.** Dans l'app Oxygen, l'agent (le patron, titulaire de la fiche) scanne
sa CNIB. Oxygen dépose la lecture chez C2EGF. Le CRM la compare à la fiche et
calcule un statut, « Vérifié » ou « Non vérifié », qu'il montre aux boutiques et
rend à Oxygen. Si la carte ne correspond pas, l'app envoie l'agent à une boutique
sans lui dire pourquoi. La caissière lit la raison sur la fiche, corrige la fiche
d'après la carte, et le statut se recalcule seul.

S'y ajoutent deux choses : la position déclarée de chaque point de vente, qui
arrive SIM par SIM, et un badge sur « Faite par » dans les demandes.

## 2. Décisions de l'utilisateur (2026-12-23)

Prises dans cette fenêtre ou dans la fenêtre Oxygen, puis confirmées ici.

1. **« Vérifié » est automatique.** Personne ne le pose à la main : ni Oxygen, ni
   une boutique, ni le siège. Le CRM n'a aucun bouton « Vérifier ».
2. **Le CRM calcule le statut.** Il compare la dernière lecture déposée avec la
   fiche telle qu'elle est au moment du calcul. Oxygen envoie seulement, mais il
   a besoin du résultat.
3. **Le numéro de CNIB est comparé, en plus du nom.** Deux personnes peuvent
   porter le même nom, pas le même numéro. C'est le numéro que les boutiques
   tapent déjà dans « Numéro d'identité ».
4. **Un numéro recopié dans la fiche vérifie quand même**, même s'il a été lu
   dans le bloc Oxygen.
5. **La deuxième étape se fait à la boutique, sans nouveau scan.** L'agent se
   présente avec sa CNIB et la caissière remplit la fiche normalement.
6. **Le CRM ne garde pas l'auteur des corrections de fiche.** Seule l'heure de la
   dernière modification existe (`updatedAt`). Le journal automatique proposé a
   été écarté. Un dépôt d'Oxygen (une lecture ou des positions) fait aussi
   avancer `updatedAt` : l'heure ne dit donc pas qui a modifié la fiche. Accepté
   par l'utilisateur le 27 décembre (point M-1 de la relecture) : la caisse ne
   l'affiche pas et ne s'en sert pas.
7. **Pièce expirée :** le statut redescend le lendemain de la date d'expiration,
   jusqu'à un nouveau scan.
8. **Positions :** le patron n'est vérifié que si chaque SIM actuellement sur sa
   fiche a la position de son point de vente. Une SIM qui passe sur la fiche d'un
   autre agent perd sa position.
9. **Les données d'Oxygen sont lues par toutes les boutiques**, date de naissance
   comprise.
10. **Où les voir :**
    - le bloc Oxygen dans la fiche, juste sous les informations personnelles,
      avant « Code Oxygen » et les SIM ;
    - le badge en tête de la fiche, dans la liste Clients et dans le formulaire
      de transaction ;
    - la raison dans le bloc Oxygen seulement.
11. **Badge dans « Faite par » :**
    - pour le patron, le CRM le calcule à l'arrivée de la demande ;
    - pour la gérante ou le gérant, Oxygen l'envoie (scan seul), avec le même
      libellé « Vérifié » ;
    - dans les deux cas, il est figé sur la demande, l'opération et la tranche de
      règlement.
12. **L'app ne montre jamais la raison à l'agent.**
13. **Une fiche jamais scannée affiche « Non vérifié » partout** : dans la liste,
    dans le formulaire de transaction et en tête de la fiche. Dans le bloc Oxygen,
    elle affiche la raison « n'a pas encore scanné sa CNIB ». Au départ, presque
    toutes les fiches portent donc ce badge, et c'est voulu : on voit d'un coup
    d'œil qui ne l'a pas fait.

## 3. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Les deux actions `deposerLecture` et `poserPositions`, et `verification` dans
  `lireActivite`, comme le dit la liaison v8 §11.
- `demandeur.verification`, comme le dit le contrat des demandes v14 §15.
- Un statut juste dans le temps : il suit les corrections de fiche, l'expiration
  de la pièce, les SIM ajoutées ou parties, et les fiches réunies.
- Le badge et le bloc Oxygen aux endroits décidés.

**Non-objectifs**
- Aucune lecture de CNIB dans le CRM, aucune saisie de CNIB côté Oxygen.
- Aucun journal des corrections de fiche (décision 6).
- Aucun signal vers Oxygen quand le statut change : l'app relit le statut.
- L'export Excel ne change pas. Les données Oxygen n'y entrent pas : choix de
  l'agent, à demander plus tard si besoin.
- La page « Historique client » du patron ne reçoit pas de badge : l'utilisateur
  ne l'a pas demandé. Choix de l'agent.
- La règle de nom de `relier` (§10.2, noms à l'identique) ne change pas.

**Anti-objectifs** (ce qui ferait échouer le chantier, même s'il marche)
- Un « Vérifié » approximatif.
- Une boutique capable d'écrire le bloc Oxygen ou une position, depuis n'importe
  quel poste.
- Une hausse des lectures qui sorte du quota gratuit.
- Des messages longs aux caissières.
- Une demande d'aujourd'hui refusée parce que le CRM attend un champ nouveau.

## 4. Contraintes

- **Production** (AGENTS.md) : les agents ne déploient rien. Les tests tournent
  sur les émulateurs (`demo-*`), et chaque règle se teste avec deux boutiques.
- **Quota gratuit** (`docs/rester-dans-le-quota-gratuit.md`) : chaque lecture de
  plus se justifie (§6.9).
- **Modules jumeaux** : les functions ne lisent pas `src/`. Le calcul du statut
  existe en deux copies, une pour l'écran et une pour le serveur, et un test les
  fait tourner sur les mêmes cas (le modèle est TC-424, pour `simsFiche.js`).
- **Écrans** (DESIGN.md) : aucun emoji brut, un texte accessible pour chaque
  icône, tous les états. La caisse se conçoit sur PC, l'espace patron sur
  téléphone.
- **Compatibilité** : C2EGF est mis en service d'abord. Oxygen n'appelle les
  nouvelles actions qu'ensuite (§11.9 et §15.4 des contrats).

## 5. Approches

Le seul choix technique avec un vrai compromis : comment le serveur sait qu'un
numéro de CNIB est déjà sur une autre fiche (raison `numeroSurAutreFiche`, et le
seuil de remplissage « 3 fiches ou plus »). Les numéros sont tapés librement
(« b 1234-5678 », « B12345678 »), donc une requête Firestore ne peut pas les
trouver. Ce contrôle tourne à chaque calcul côté serveur : dépôt, positions,
`lireActivite`, demande du patron.

1. **Un répertoire des numéros — RETENU par l'utilisateur.** Une collection
   écrite par le serveur seul, `identitesClients/{cle}`, liste les fiches qui
   portent chaque numéro normalisé. Le trigger des fiches l'entretient. Un calcul
   coûte 1 ou 2 lectures. Un script le remplit une fois : environ 64 lectures
   (l'annuaire) et une écriture par numéro distinct.
2. **Vérifier au dépôt seulement**, en lisant l'annuaire entier (64 lectures par
   dépôt). Rien à remplir, mais le résultat vieillit : des fiches réunies ensuite
   laissent l'agent « Non vérifié » jusqu'à un nouveau scan, et une fiche créée
   ensuite avec le même numéro passe inaperçue. Écarté : faux dans le temps.
3. **Une clé normalisée sur chaque fiche**, avec un index. Écarté : il faudrait
   réécrire 15 700 fiches. Chaque écriture fait réécrire sa tranche d'annuaire,
   ce qui dépasse le quota d'écritures du jour, et chaque tranche est renvoyée à
   tous les appareils connectés.

## 6. Conception

### 6.1 Données

**Sur la fiche `globalClients/{id}`, un champ `oxygen`**, écrit par le serveur
seul (§6.6) :

```
oxygen: {
  lecture:  { nom, prenoms, numero, naissance?, expiration,
              controlesJustes, lignePleine, luLe, recuLe },
  declare:  { quartier?, numeroPersonnel?, whatsapp? },
  positions: {
    <simId>: { position: { lat, lng, precisionM?, accordLe } | null,
               envoyeLe, recuLe, sim: { codeAgent, numeroAgent } }
  }
}
```

- `lecture` et `declare` sont la dernière lecture retenue (§6.3). Un dépôt
  remplace les deux ensemble et ne touche pas `positions`.
- Toutes les dates sont des millisecondes epoch, comme dans les contrats.
  `recuLe` est l'heure du serveur C2EGF. Choix de l'agent : des nombres
  simples, faciles à comparer, sans Timestamp à convertir côté écran.
- **`positions` est indexé par l'identifiant de la SIM, pas rangé dans `sims`.**
  Une fiche à une seule SIM n'a pas de liste `sims` : sa SIM se lit comme
  `principale` (`simsFiche.js`). Ranger la position dans `sims` changerait la
  forme de presque toute la base. Choix de l'agent.
- `position: null` est gardé avec son `envoyeLe`. C'est lui qui fait refuser un
  envoi plus ancien qui arriverait en retard.
- `sim` : les identifiants de la SIM (en chiffres) au moment où la position a
  été reçue. **Une position ne compte que si la SIM les porte encore**
  (`positionValable`). Une SIM dont une boutique corrige le code garde son
  entrée, et donc son `envoyeLe`, mais plus sa position : Oxygen la renverra
  sous le nouveau code. Ajouté pendant le code, à la suite de la revue de
  sécurité.
- Le statut n'est **jamais stocké** : il se calcule (§6.2).
- Le champ `oxygen` entre dans l'annuaire (`CHAMPS_ANNUAIRE`). La liste, le
  formulaire de transaction et la fiche calculent donc le badge sans aucune
  lecture.

**Le répertoire `identitesClients/{cle}`** : `{ fiches: [clientId, …] }`, où
`cle` = `cleNumeroIdentite(numeroIdentite)`. Il n'y a de document que pour une
clé non vide. Les règles le ferment à tous (§6.6).

**Le journal `journalVerification/{auto}`**, lisible par le siège seul, comme
`journalLiaisonsOxygen` :

- une **lecture** : `{ type: 'lecture', clientId, liaisonId, heure, luLe,
  retenue, statut, raison? }`. Aucune donnée d'identité : le contrat ne demande
  que la date, le verdict et la raison.
- une **position** : `{ type: 'position', clientId, simId, code, heure,
  position | null, envoyeLe, envoyePar: { compte, personne }, cause, appliquee }`,
  avec `cause` = `oxygen`, `deplacement` ou `retrait`. Ni nom ni titre : les
  journaux du distributeur n'en gardent pas (v11 §12.2, `sansTraceDeLaDemande`).

### 6.2 Le calcul du statut (module jumeau)

Deux copies du même code : `src/utils/verificationCompte.js` et
`functions/src/clients/verificationCompte.js`. Pur : ni React, ni Firebase.

```
statutVerification({ fiche, porteursLu, porteursFiche, aujourdhui })
  → { statut: 'verifie' | 'nonVerifie', raison?, base: 'pieceEtFiche' }
```

- `porteursLu` : les fiches qui portent le numéro lu. Côté serveur, elles
  viennent de `identitesClients` ; côté écran, d'une table construite sur
  l'annuaire.
- `porteursFiche` : celles qui portent le numéro de la fiche. Ce n'est utile que
  si ce numéro est non vide et différent du numéro lu, pour le seuil de
  remplissage.
- `aujourdhui` : `AAAA-MM-JJ` en UTC, qui est l'heure du Burkina.

Les raisons s'évaluent dans l'ordre de la liaison §11.3 ; la première qui échoue
est rendue :

1. `aucuneLecture` : pas de `oxygen.lecture`.
2. `controleFaux` : `controlesJustes` vaut faux. Depuis la v10 (§13.3, validée le
   2026-12-27), seulement pour la bande : une lecture `source: 'saisie'` (CNIB
   usée, saisie à la main dans Oxygen) passe directement à `pieceExpiree`. Une
   lecture sans `source`, ou d'une autre source, est la bande. La saisie arrive
   avec `controlesJustes` et `lignePleine` à faux et sa date de naissance, sinon
   400 ; le journal garde la source ; le bloc Oxygen dit « Saisie à la main le »
   au lieu de « Lue le » (TC-575).
3. `pieceExpiree` : `aujourdhui` est après `expiration`.
4. `numeroSurAutreFiche` : le numéro lu, normalisé, est porté par une autre fiche,
   et par moins de 3 fiches en tout. Cela vaut même si la fiche porte aussi ce
   numéro.
5. `aucunNumeroSurFiche` : la clé de la fiche est vide, ou portée par 3 fiches ou
   plus.
6. `numeroDifferent` : la clé de la fiche n'est pas la clé lue (égalité stricte).
7. `nomDifferent` : selon la règle des mots du §11.3, avec deux précisions :
   - si P (les prénoms) est vide une fois les mots d'une lettre retirés, seule la
     condition sur N s'applique ; si N est vide, c'est `nomDifferent` ;
   - quand `lignePleine` est vrai, le dernier mot lu compte s'il est le début
     d'un mot de la fiche.
   Puis, depuis la v11 (§14.4, validée le 2026-12-28), trois raisons avant la
   position (TC-576 à TC-578) :
   - `prevenirAbsent` : la fiche n'a pas de personne à prévenir
     (`personneAPrevenir: { nom, numero }`), ou `oxygen.declare` n'a pas de
     `prevenir` (une lecture d'avant la v11) ;
   - `prevenirDifferent` : un mot du nom lu manque sur la fiche, ou les 8
     derniers chiffres diffèrent. Un mot en trop sur la fiche ne compte pas ; un
     nom lu sans aucun mot ne concorde avec rien ;
   - `commercialDifferent` : le commercial donné et ceux des SIM sont remplis,
     et aucun ne concorde (les mots de l'un dans l'autre, dans un sens ou dans
     l'autre).

   La personne à prévenir est un tiers : elle ne va ni sur une opération, ni au
   journal. Elle se saisit à la création et dans « Modifier la fiche », pas dans
   la création depuis une transaction.
8. `positionManquante` : une SIM de `simsDe(fiche)` n'a pas d'entrée dans
   `oxygen.positions`, son entrée vaut `null`, ou elle a été prise pour
   d'autres identifiants que ceux de la SIM aujourd'hui.

**Fail closed** (revue de sécurité) :
- une date du jour ou d'expiration illisible donne `pieceExpiree` ;
- si le répertoire ne compte pas la fiche pour son propre numéro (pas encore
  rempli, ou en retard d'une écriture), on rend `aucunNumeroSurFiche`, jamais
  `verifie`.

**La normalisation du numéro** reprend `cleNumeroIdentite`
(`src/utils/agentFields.js`) et sa liste de valeurs de remplissage. Une copie va
dans le jumeau serveur. Le numéro lu passe par la même fonction : Oxygen l'envoie
déjà normalisé, mais rien ne coûte de le refaire.

**Les tests** reprennent tous les exemples de numéro et de nom de la liaison
§11.3, chaque raison et l'ordre entre elles. Les deux copies tournent sur les
mêmes cas.

### 6.3 `deposerLecture` (`pointEntreeOxygen.js`)

1. **Forme** (liaison §11.2), contrôlée strictement avec `validerCles` :
   - `nom` : A à Z et espaces, 1 à 80 caractères ; `prenoms` : 0 à 80 ;
   - `numero` : A à Z et 0 à 9, 5 à 20 caractères ;
   - `naissance` (facultatif) et `expiration` : `AAAA-MM-JJ`, qui doivent être
     des dates réelles ;
   - `controlesJustes` et `lignePleine` : booléens ; `luLe` : entier positif ;
   - `declare.quartier` : 1 à 60 caractères ;
   - `declare.numeroPersonnel` et `declare.whatsapp` : des chiffres, avec un `+`
     permis en tête, de 8 à 15 caractères en tout ;
   - toute autre clé : 400.
2. **Liaison** : les refus existants `liaison_inconnue`, `liaison_fermee` et
   `liaison_remplacee`. Fiche absente : `{ ok: false, raison: 'fiche_absente' }`
   en HTTP 200.
3. **Transaction** : lire la fiche et la lecture gardée.
   - Même `luLe` et même `numero` que la lecture gardée : aucune écriture (rejeu).
   - `luLe` antérieur à celui de la lecture gardée : une entrée de journal avec
     `retenue: false`, et rien d'autre.
   - Sinon : `oxygen.lecture` et `oxygen.declare` sont remplacés (un champ
     déclaré absent disparaît), et une entrée de journal est écrite avec
     `retenue: true`.
4. **Réponse** : `{ ok: true, verification }`, calculée après l'écriture, avec
   `calculeLe` = maintenant. `verification` ne porte `raison` que pour
   `nonVerifie`.

### 6.4 `poserPositions` (`pointEntreeOxygen.js`)

1. **Forme** (liaison §11.4) :
   - `envoyePar` : mêmes règles que `demandeur` d'avant la v14, c'est-à-dire
     exactement `compte`, `personne`, `nom`, `titre`. Une clé `verification`
     y donne une 400 : elle n'a de sens que dans une demande ;
   - `envoyeLe` : entier positif ;
   - `positions` : 1 à 10 entrées ; un même `code` deux fois donne une 400 ;
   - chaque `position` vaut `null`, ou `{ lat, lng, precisionM?, accordLe }` :
     `lat` et `lng` sont des nombres dans leurs bornes, (0, 0) est refusé, et le
     CRM les arrondit à 6 décimales (la forme de `positionSaisie` dans
     `boutiques/position.js`) ; `precisionM` est un entier de 1 à 10 000 ;
     `accordLe` est un entier positif.
2. **Liaison** : les mêmes refus, et `fiche_absente`.
3. **Transaction** :
   - chaque `code` se résout en SIM de la fiche par `simDeCode`. Un seul code
     inconnu donne `{ ok: false, raison: 'code_inconnu', code }` et rien n'est
     écrit (tout ou rien) ;
   - deux codes qui désignent la même SIM (son code et son numéro agent) donnent
     une 400 ;
   - pour chaque SIM : si la position gardée a un `envoyeLe` plus récent, l'envoi
     est journalisé avec `appliquee: false`. Il l'est aussi si l'`envoyeLe` est
     égal mais que les identifiants de la SIM ont changé : le même envoi rejoué
     après une correction de code ne passe pas ;
   - si la position est identique à la gardée (`lat`, `lng`, `precisionM`,
     `accordLe`, ou `null` des deux côtés) et pour les mêmes identifiants, rien
     n'est écrit. Seul `envoyeLe` avance, sans journal, quand l'envoi est plus
     récent : sinon une position en retard pourrait passer après un « plus de
     position » confirmé ;
   - sinon, la position est rangée et une entrée de journal est écrite.
4. **Réponse** : `{ ok: true, verification }`.

### 6.5 `lireActivite`, demandes et SIM déplacées

**`lireActivite`** : sur la première page (`avecNom`) d'une liaison active dont la
fiche existe, la réponse porte `verification`. Elle ne le porte pas pour une
liaison fermée ni pour une fiche absente. La fiche y est déjà lue ; il s'ajoute
1 ou 2 lectures du répertoire.

**`demander`, `rembourser`, `rembourserSiege`** (demandes v14 §15.2) :
- `validerDemandeur` accepte une clé `verification` facultative.
  - Pour `Gérante` ou `Gérant`, elle doit valoir exactement
    `{ statut: 'verifie' | 'nonVerifie', base: 'pieceSeule' }`, sinon 400.
  - Pour `Patron`, elle est retirée sans contrôle de forme.
- Pour `Patron`, le CRM calcule le statut d'après la fiche lue par la demande et
  pose `{ statut, base: 'pieceEtFiche' }`, sans raison. Si la fiche n'existe
  plus (cas « secours », sa dernière SIM est partie), il ne pose rien, comme
  `lireActivite` qui ne rend pas de statut sans fiche. Choix de l'agent.
- Sans `demandeur`, il n'y a pas de badge.
- `demandeurRendu` (`oxygen/demande.js`) rend `verification` quand il existe.
  L'opération (`storeTransactionCommand`) et la tranche de règlement
  (`tranche.js`) l'emportent donc, figé. `sansTraceDeLaDemande` continue de tout
  retirer des journaux.

**`commandeSim`**, au déplacement d'une SIM vers une autre fiche et au retrait
d'une SIM : dans la même transaction, la position de cette SIM est effacée sur la
fiche de départ (`oxygen.positions.<simId>`), et une entrée de journal est écrite
(`cause: 'deplacement'` ou `'retrait'`, position `null`). La fiche d'arrivée ne
reçoit pas de position. Une SIM simplement modifiée, même son code, garde son
entrée : le calcul ne la compte plus si ses identifiants ont changé (§6.1).

### 6.6 Annuaire, répertoire, règles

**L'annuaire** : `oxygen` entre dans `CHAMPS_ANNUAIRE`, et TC-340 est mis à jour.

**Le répertoire**, entretenu dans `majAnnuaireClientsHandler`, qui relit déjà la
fiche à chaque écriture :
- ajouter la fiche à la clé courante (`arrayUnion`) ;
- la retirer de la clé d'avant, celle de `event.data.before`, si elle diffère
  (`arrayRemove`) ;
- fiche supprimée : la retirer de la clé d'avant.

C'est juste même quand les événements arrivent en double ou dans le désordre,
car la clé courante vient de la fiche relue. Le trigger n'écrit dans le
répertoire que si une clé change (avant, après ou courante).

**Le remplissage** : `scripts/remplirIdentitesClients.mjs`, lancé par
l'utilisateur, comme les autres scripts d'administration.
- Sans option, il fait un rapport : il lit l'annuaire (64 lectures), puis compte
  les numéros distincts, les écritures prévues et les valeurs portées par 3
  fiches ou plus.
- Avec `--execute`, il écrit par lots, en `arrayUnion` seulement : il n'écrase
  jamais ce que le trigger a déjà écrit.
- Il se lance quand personne ne saisit, comme `reconstruireAnnuaireClients`.

**Les règles** (`firestore.rules`) :
- `oxygen` rejoint les champs que seul le serveur écrit (`champsSimsServeur`) :
  il est refusé à la création, et refusé à la modification dès qu'il change ;
- `identitesClients/{cle}` : lecture et écriture interdites ;
- `journalVerification/{id}` : lecture par le siège seul (`isSystemManager`),
  écriture interdite.

Tests avec deux boutiques :
- A ne peut pas créer de fiche avec `oxygen` ;
- B ne peut ni modifier ni effacer le `oxygen` d'une fiche de A, ni une seule de
  ses positions ;
- une correction ordinaire qui laisse `oxygen` tel quel passe.

**Réunir les fiches** (`scripts/reunirFiches.mjs`) : un groupe dont une fiche
porte `oxygen` est écarté, et le rapport le dit. Sans cela, la réunion pourrait
perdre une lecture ou des positions. On décidera plus tard de les fusionner si
le cas se présente. Choix de l'agent.

### 6.7 Écrans

**`BadgeVerification`** : une icône lucide et un texte, « Vérifié » ou « Non
vérifié ». Vérifié prend la couleur succès. Non vérifié reste neutre, en gris :
le statut ne limite rien, il n'y a pas d'alarme à donner. L'icône est
`aria-hidden`, le texte est lu. Choix de l'agent pour les icônes et les teintes,
dans les jetons de DESIGN.md.

**Le calcul côté écran** : `ClientsContext` construit une fois par version de
l'annuaire la table « numéro normalisé → fiches », et expose
`verificationDe(fiche)`. Il n'y a aucune lecture de plus. La liste n'est pas
recalculée ligne par ligne : la table évite une recherche sur 15 700 fiches par
ligne.

**Le panneau de la fiche** (`DetailsFichePanel`) :
- le badge en tête, à côté du nom ;
- **la section « Oxygen »**, entre « La personne » et « Code Oxygen », toujours
  présente, même pour une fiche jamais scannée (décision 13) :
  - le badge, puis, pour « Non vérifié », la raison en une phrase (tableau
    ci-dessous). Une fiche jamais scannée s'arrête là : pas de valeurs à
    montrer ;
  - les valeurs lues et déclarées : nom et prénoms lus, numéro de la carte, né(e)
    le, expire le, lue le, quartier, numéro personnel, WhatsApp ;
  - chaque valeur porte la pastille « Oxygen » ;
  - pour le numéro et le nom, quand la fiche dit autre chose ou rien, une ligne
    discrète « Fiche : <valeur> » ou « Fiche : — » ;
- **dans chaque carte de SIM** : « Position du point de vente : le JJ/MM/AAAA »,
  avec un lien « Voir sur la carte » (Google Maps, nouvel onglet), ou « Position :
  aucune ». Choix de l'agent.

**La liste Clients** : le badge à côté du nom, sur chaque ligne (une ligne par
SIM).

**Le formulaire de transaction** (`ClientSearch`) : le badge à côté du nom, dans
les propositions et sur le client choisi.

**« Faite par »** (`LigneDemandeAgent`, `etiquetteDemandeur`, `ligneDeDemande`) :
dans la pastille « Patron » ou « Awa Ouédraogo · Gérante », une petite icône,
pleine pour Vérifié et en contour pour Non vérifié, avec le texte lu « vérifié »
ou « non vérifié ». Rien sans `verification`. Même chose sur le bandeau d'un
remboursement. `ligneDeDemande` garde `verification`.

**Les raisons, telles que la caissière les lit** (messages courts) :

| Raison | Phrase |
|---|---|
| `aucuneLecture` | L'agent n'a pas encore scanné sa CNIB dans Oxygen. |
| `controleFaux` | La lecture de la carte n'est pas valable : il doit la scanner à nouveau. |
| `pieceExpiree` | Sa CNIB est expirée. |
| `numeroSurAutreFiche` | Ce numéro de CNIB est déjà sur la fiche de « X ». |
| `aucunNumeroSurFiche` | La fiche n'a pas de numéro d'identité : saisissez celui de la carte. |
| `numeroDifferent` | Le numéro de la carte ne correspond pas à la fiche. |
| `nomDifferent` | Le nom de la carte ne correspond pas à la fiche. |
| `positionManquante` | La SIM <code> n'a pas encore la position de son point de vente. |

Nommer la fiche porteuse, « X », n'apprend rien de neuf : toutes les boutiques
lisent toutes les fiches. Et cela dit où aller pour réunir les deux fiches.
C'est l'écran de saisie qui fait déjà cela (`messageNumeroIdentitePris`). Rien de
cette autre fiche ne part chez Oxygen.

### 6.8 Ce qu'Oxygen voit

Uniquement les contrats : `verification` (statut, raison, base, `calculeLe`) dans
les réponses et dans `lireActivite`, et `demandeur.verification` sur les
demandes, les opérations et les tranches. Jamais le nom ni l'identifiant de
l'autre fiche.

### 6.9 Coût

| Quand | Lectures en plus | Écritures |
|---|---|---|
| `deposerLecture` (rare : un scan) | répertoire 1 à 2 | fiche 1, journal 1 ; puis le trigger : annuaire 1, répertoire 0 |
| `poserPositions` (rare) | répertoire 1 à 2 | fiche 1, journal 1 par SIM ; annuaire 1 |
| `lireActivite`, 1re page (au plus 1 fois par minute et par liaison, règle Oxygen) | répertoire 1 à 2 | — |
| Demande du patron | répertoire 1 à 2 | — |
| Écrans du CRM | 0 (annuaire en mémoire) | — |
| Remplissage, une fois | 64 (annuaire) | 1 par numéro distinct (le rapport en donne le nombre) |

Chaque écriture de fiche fait réécrire sa tranche d'annuaire, que chaque appareil
qui l'écoute relit (1 lecture par appareil). Cela n'arrive qu'à un scan ou à un
envoi de positions, pas en continu. L'annuaire grossit d'environ 400 octets par
agent qui a scanné.

### 6.10 Mise en service (par l'utilisateur)

Une nouvelle section dans `docs/deployer-les-functions.md`, dans cet ordre :

1. Règles Firestore.
2. Functions : `majAnnuaireClients`, `pointEntreeOxygen`, `commandeSim`,
   `storeTransactionCommand`.
3. Remplissage du répertoire : le rapport d'abord, puis `--execute`, quand
   personne ne saisit.
4. Le front : push, puis Preview, puis Production.
5. Prévenir Oxygen que C2EGF est en service. **Pas avant l'étape 3** : sans le
   répertoire rempli, un numéro déjà porté par une autre fiche passerait
   inaperçu.

## 7. Tests (à partir de TC-564)

- **TC-564** — le calcul : tous les exemples des contrats, les 8 raisons et leur
  ordre, les prénoms vides, `lignePleine`, l'expiration le jour même et le
  lendemain, les SIM parties, le seuil de 3 fiches. Sur les deux copies.
- **TC-565** — `deposerLecture` (émulateur) : la forme et les 400, les refus de
  liaison, `fiche_absente`, le rejeu sans écriture, une lecture plus ancienne
  journalisée sans être retenue, le remplacement de `declare`, le journal sans
  identité.
- **TC-566** — `poserPositions` : la forme, `code_inconnu` en tout ou rien, un
  code en double, l'arrondi, `precisionM` à 0 refusé, un `envoyeLe` plus ancien,
  une position identique sans écriture, `null`.
- **TC-567** — `verification` dans `lireActivite` : première page seulement,
  liaison fermée, fiche absente.
- **TC-568** — `demandeur.verification` : la forme pour le gérant, le patron
  calculé (et ce qu'Oxygen envoie pour lui, ignoré), pas de badge sans
  `demandeur`, le badge figé sur l'opération et la tranche, absent des journaux.
- **TC-569** — `commandeSim` : un déplacement et un retrait effacent la position
  et journalisent.
- **TC-570** — le répertoire : ajout, changement, suppression, événements en
  double ou dans le désordre, puis le script (rapport, puis `--execute` sur
  l'émulateur, sans écraser).
- **TC-571** — les règles, avec deux boutiques (§6.6).
- **TC-572** — les écrans : le badge dans la liste, le formulaire et la fiche ;
  le bloc Oxygen et ses raisons ; la pastille « Faite par » ; captures à 390 et
  1440 px.
- **TC-340**, mis à jour — les champs de l'annuaire.
- `reunirFiches` — un groupe avec `oxygen` est écarté.

## 8. Laissé au constructeur

- Le découpage en lots du plan, et l'ordre des commits.
- Les noms internes des fonctions et des fichiers, quand ce document n'en donne
  pas.
- Les icônes et les teintes exactes, dans DESIGN.md, validées sur capture.
- La mise en page du bloc Oxygen à 390 et 1440 px.

## 9. Risques

- **L'écran et le serveur peuvent différer un instant** : l'écran calcule sur
  l'annuaire, qui suit la fiche avec quelques secondes de retard. Le serveur fait
  foi pour Oxygen.
- **Le répertoire peut s'écarter des fiches** : une fiche modifiée pendant le
  remplissage, une exécution perdue du déclencheur, deux corrections croisées.
  Trois parades, ajoutées après la relecture de la branche :
  - le déclencheur réécrit la clé courante à chaque écriture de la fiche, même
    sans changement de numéro, et il est réessayé après une panne : une fiche
    manquante revient ;
  - au calcul, les autres porteurs du numéro lu (deux au plus) sont relus, et
    une fiche dont le numéro a changé, ou qui n'existe plus, est écartée : une
    entrée en trop ne fait pas dire « numéro sur une autre fiche » ;
  - sans la marque `identitesClients/_etat { complet: true }`, posée par le
    script après son dernier lot, personne n'est vérifié.

  Coût d'un calcul côté serveur : la marque, la clé lue, la clé de la fiche si
  elle diffère, plus deux fiches au plus quand une autre porte le numéro lu.
- **La date de naissance est lue par toutes les boutiques** : c'est la décision
  9 de l'utilisateur, notée ici pour la plateforme police.
- **Les chiffres de contrôle** suivent une formule publique : ils prouvent une
  lecture propre, pas une carte vraie (liaison §11.1, point 8).

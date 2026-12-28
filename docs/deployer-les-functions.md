# Déployer les Cloud Functions

> **Un déploiement est une décision humaine, exécutée par un humain** (`AGENTS.md`).
> Ce document donne la commande ; il n'autorise personne d'autre à la lancer.

```powershell
$env:FUNCTIONS_DISCOVERY_TIMEOUT = 120
firebase use production
firebase deploy --only "functions:storeTransactionCommand,functions:addTransactionPayment"
```

Les deux particularités de cette commande ont chacune coûté une session entière.
Elles sont écrites ici pour que la troisième n'ait pas lieu.

---

## 1. Les guillemets autour de `--only` ne sont pas facultatifs

Sous PowerShell, un argument non quoté contenant des virgules est lu comme un
**tableau**. Les commandes npm globales passent par un shim `.ps1` qui transmet
`$args` : le tableau y est aplati **en joignant avec des espaces**. La valeur
reçue devient donc `functions:a functions:b`, d'une seule pièce.

`parseFunctionSelector` y voit des deux-points surnuméraires et lit `"a
functions"` comme un **nom de codebase**. Aucun codebase ne porte ce nom,
`targetCodebases` renvoie une liste vide, et le CLI abandonne :

```
Error: No function matches given --only filters. Aborting deployment.
```

Le message accuse les fonctions alors qu'**aucune n'a été regardée** : l'abandon
survient avant la découverte. Inutile donc d'aller vérifier les exports,
`firebase.json` ou le code — commencer par le quoting.

> Un test via `cmd.exe` ne reproduit PAS le défaut : les virgules y survivent.
> Le shell y paraît innocent à tort.

---

## 2. La découverte n'a que dix secondes, et c'est trop peu à froid

Avant de déployer, le CLI charge `functions/src/index.js` dans un processus
séparé pour en extraire la liste des endpoints. Il lui accorde **10 secondes**.

Sur cette machine, à froid, l'import prend **~8 s** — et ~1 s une fois le cache
disque de l'OS chaud. La marge est donc nulle, et le déploiement tombe sur :

```
Error: User code failed to load. Cannot determine backend specification.
Timeout after 10000.
```

**Le code du dépôt n'y est pour rien** : mesuré module par module, nos 25
fichiers pèsent **59 ms**. Le reste est le coût de `firebase-admin` (~640 ms) et
`firebase-functions` (~335 ms), multiplié par la lenteur d'un premier accès
disque sous Windows.

`FUNCTIONS_DISCOVERY_TIMEOUT` est la soupape prévue par firebase-tools. **Elle
s'exprime en SECONDES** (le CLI la multiplie par 1000) : `120` et non `120000`.

---

## 3. Le premier déploiement dans une nouvelle région échoue une fois

`majAnnuaireClients` et `reconstruireAnnuaireClients` (l'annuaire des clients,
`docs/rester-dans-le-quota-gratuit.md` §A1) sont les premières functions du
projet en `us-central1`, et `majAnnuaireClients` est son premier déclencheur
Firestore. Leur premier déploiement, en novembre 2026, a échoué deux fois, sans
rapport avec le code :

```
HTTP Error: 409, Could not create bucket gcf-v2-sources-594056712396-us-central1.
```

Chaque région a son bucket de sources. Les deux functions sont créées en
parallèle, ont voulu créer ce bucket en même temps, et l'une a perdu la course.
Au nouvel essai, le bucket existe.

```
Permission denied while using the Eventarc Service Agent. If you recently
started to use Eventarc, it may take a few minutes before all necessary
permissions are propagated to the Service Agent.
```

Le déploiement venait d'activer Eventarc et de créer son agent de service, dont
les droits mettent quelques minutes à se propager. Le CLI le dit lui-même :
« Retry the deployment in a few minutes ».

**Le remède : relancer la même commande quelques minutes plus tard.** Rien
d'autre à corriger.

Si l'erreur Eventarc revient encore au-delà d'une demi-heure, c'est que l'agent
n'a pas reçu son rôle. On le lui donne dans Cloud Shell (décision humaine) :

```bash
gcloud projects add-iam-policy-binding c2egf-b0b5a \
  --member="serviceAccount:service-594056712396@gcp-sa-eventarc.iam.gserviceaccount.com" \
  --role="roles/eventarc.serviceAgent"
```

---

## 4. Changer de région : le passage en us-central1 (lot C1)

Les callables quittent europe-west1 pour us-central1, à côté de la base
(`docs/rester-dans-le-quota-gratuit.md` §C1). Trois temps, dans cet ordre :

1. **Les deux régions.** `CALLABLE.region` vaut `['europe-west1', 'us-central1']`.
   Le bucket de sources d'us-central1 existe déjà (§3) : pas de 409 attendu.
   **Ne pas tout déployer d'un coup** (§5) : par groupes de huit au plus.
2. **Le front**, poussé seulement une fois les 26 callables en place dans les deux
   régions.
3. **Une semaine plus tard**, `CALLABLE.region` revient à `'us-central1'`. Les
   functions d'europe-west1 se suppriment sans rien démarrer :
   `firebase functions:delete <noms…> --region europe-west1 --force`.

---

## 5. Une région ne fait tourner qu'une vingtaine d'instances à la fois

```
Could not create or update Cloud Run service <nom>, Container Healthcheck failed.
Quota exceeded for total allowable CPU per project per region.
```

**Vécu le 2026-11-06 (lot C1, temps 1) :**
- `firebase deploy --only functions` : une vingtaine d'opérations réussies par
  région, toutes les autres en échec.
- Un groupe de six, juste après : 0 sur 6 en europe-west1, 1 sur 6 en us-central1.
  La région était encore pleine.
- Une sonde `curl -X OPTIONS` sur les 26 callables d'europe-west1 : les vingt
  premières répondent `204`, les six dernières `503 Rate exceeded`. Un quart d'heure
  plus tard, elles répondent de nouveau.

**Ce qu'on en déduit :** le quota compte les instances qui existent, inactives
comprises. Chacune vaut 1 vCPU et reste en vie jusqu'à ~15 min après sa dernière
requête. Le plafond de ce projet tourne autour de 20 vCPU par région ; la page des
quotas en donne la valeur, pas la consommation (elle affiche 0 %). Une mise à jour
démarre une instance par function, un appel à froid aussi. Une fois la région
pleine, toute function sans instance chaude répond `503`, production comprise.

**Ce que ça implique :**
- **Une mise à jour échouée ne casse pas la function** : l'ancienne révision continue
  de servir. Les `503` viennent de la région pleine et s'effacent en ~15 min.
- **Une sonde démarre des instances.** Ne sonder que les functions dont on a besoin,
  jamais les 26 d'un coup dans une région qui sert la production.
- **Le CLI ne saute pas les functions inchangées** ici (constaté sur le groupe de
  six) : `functions:<nom>` redéploie la function dans ses deux régions.

**Comment déployer :**
- **Le soir**, quand les boutiques ne travaillent plus.
- **Huit functions au plus par commande**, en guillemets (§1).
- **Si un groupe échoue sur ce quota**, ne rien relancer ni sonder pendant 20 min,
  puis relancer la même commande.
- **La vraie réponse : relever le quota**, gratuitement. Console Google Cloud > IAM
  et administration > Quotas et limites système, filtrer « Total CPU allocation, per
  project per region » (Cloud Run Admin API), cocher europe-west1 et us-central1,
  Modifier, demander 100. Décision et geste humains.
- **L'autre réponse : des instances plus petites** (lot C3,
  `docs/rester-dans-le-quota-gratuit.md`). À `cpu: 'gcf_gen1'`, une instance de
  256 Mio vaut 1/6 de vCPU : six fois plus d'instances dans le même quota.

---

## 6. Une callable dont la création a échoué reste fermée (403)

Vécu le 2026-11-07, sur les sept callables d'us-central1 que le quota (§5) avait fait
échouer à la création. Redéployées avec succès, elles répondaient toutes :

```
403 Forbidden — Your client does not have permission to get URL /<nom>
```

C'est le refus de Cloud Run, avant même le code : le service n'est pas ouvert au
public. Le CLI (15.13, `lib/deploy/functions/release/fabricator.js`) n'ouvre une
callable au public (`allUsers`, rôle `run.invoker`) **qu'à sa création**.
`updateV2Function` n'a pas de branche pour les callables. Si la création échoue
après que la function existe, chaque déploiement suivant est une mise à jour, et
l'accès public n'est jamais posé.

**Le remède, sans rien redéployer ni démarrer**, dans Cloud Shell (décision
humaine). Le service Cloud Run porte le nom de la function en minuscules :

```bash
gcloud run services add-iam-policy-binding <nom-en-minuscules> \
  --region=<region> --project=c2egf-b0b5a \
  --member=allUsers --role=roles/run.invoker
```

C'est exactement ce que le CLI fait à la création. L'authentification reste vérifiée
dans le code de chaque callable, comme pour toutes les autres.

---

## 7. Une callable neuve : `creerBoutique` (2026-11-10)

Le bouton « Nouvelle boutique » de l'écran Boutiques du patron l'appelle. Elle naît
en us-central1 seulement, à une instance et 1/6 de vCPU (`cpu: 'gcf_gen1'`) : elle
pèse presque rien sur le quota du §5.

1. **Un soir, seule** (§1, §5) :
   `npx firebase deploy --only "functions:creerBoutique"`.
2. **Une sonde, sur elle seule** :
   `curl.exe -X OPTIONS https://us-central1-c2egf-b0b5a.cloudfunctions.net/creerBoutique -H "Origin: https://c2egf.vercel.app" -H "Access-Control-Request-Method: POST"`.
   `204` : prête. `403` : la création a buté sur le quota, le remède est au §6,
   avec le nom `creerboutique`.
   ⚠ **`curl.exe`, pas `curl`**, dans Windows PowerShell : `curl` y est un alias
   d'`Invoke-WebRequest`, qui refuse `-H "Origin: …"` (« Impossible de lier le
   paramètre Headers »). Vécu le 2026-12-14. `curl.exe` marche aussi dans Git Bash.
3. **Le front ensuite.** Dans l'autre ordre, rien ne casse : le bouton répond que la
   création n'a pas abouti.

**Si la création échoue avec la function en place**, lire ses journaux. Elle crée
des comptes de connexion par l'Admin SDK, avec le compte de service par défaut des
functions. Celui-ci a en principe le rôle Éditeur, qui suffit. Si le journal dit `PERMISSION_DENIED` sur `firebaseauth.users.create`, il
faut lui donner le rôle « Administrateur Firebase Authentication ». C'est une
décision et un geste humains.

---

## 8. La liaison Oxygen : `genererCodeLiaison` et `pointEntreeOxygen` (2026-11-12)

Contrat : `C:\dev\oxygen\docs\contrats\liaison-agent.md`, version 5. Deux services,
tous deux en us-central1 seulement, à une instance et 1/6 de vCPU (§5, §7) :

- `genererCodeLiaison`, une callable. C'est le bouton « Code de liaison Oxygen »
  du panneau de l'agent ;
- `pointEntreeOxygen`, une route HTTP que seul le compte de service
  `oxygen-appel` peut appeler. Le serveur Oxygen (Supabase) l'appelle.

Chaque geste ci-dessous est humain, et l'ordre compte.

1. **Créer le compte de service AVANT le déploiement.** Dans la console Google Cloud
   de `c2egf-b0b5a`, ouvrir IAM, puis Comptes de service, et créer `oxygen-appel`
   **sans aucun rôle**. Le déploiement lui donne le droit d'appeler
   `pointEntreeOxygen`, et rien d'autre. S'il n'existe pas encore, le
   déploiement de cette function échoue.
   Vérifier au passage que l'onglet « Clés » de ce compte permet
   « Ajouter une clé ». Si une règle d'organisation l'interdit, s'arrêter : le
   contrat prévoit alors une signature HMAC, qu'il faudra coder.
2. **Les règles et l'index, d'abord :**
   `npx firebase deploy --only "firestore:rules,firestore:indexes" --project production`.
   - Les règles ferment les trois collections `liaisonsOxygen`,
     `codesLiaisonOxygen` et `journalLiaisonsOxygen`. Seul le patron lit le
     journal.
   - L'index ajouté est `history` : `clientId` + `updatedAt` (TC-379). Sa
     construction prend quelques minutes.
   - Si le CLI propose de SUPPRIMER des index absents du fichier, répondre non et
     s'arrêter.
3. **Les deux functions, un soir, seules** (§1, §2, §5) :
   ```
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:genererCodeLiaison,functions:pointEntreeOxygen" --project production
   ```
4. **Deux sondes, pas plus** (chaque sonde occupe une instance) :
   - `curl.exe -X OPTIONS https://us-central1-c2egf-b0b5a.cloudfunctions.net/genererCodeLiaison -H "Origin: https://c2egf.vercel.app" -H "Access-Control-Request-Method: POST"`
     doit répondre `204`. Un `403` renvoie au §6, avec le service `generercodeliaison`.
   - `curl -s -o /dev/null -w "%{http_code}" -X POST https://us-central1-c2egf-b0b5a.cloudfunctions.net/pointEntreeOxygen -H "Content-Type: application/json" -d "{\"action\":\"rechercher\",\"identifiant\":\"0000000\"}"`
     doit répondre **`403`**. Ici, 403 est la bonne réponse : sans jeton, Google
     refuse. Un `200` voudrait dire que la route est publique, et il faudrait la
     supprimer aussitôt.
   - Dans Cloud Shell, `gcloud run services get-iam-policy pointentreeoxygen --region=us-central1`
     ne doit montrer qu'un seul membre :
     `serviceAccount:oxygen-appel@c2egf-b0b5a.iam.gserviceaccount.com`, avec le
     rôle `roles/run.invoker`. S'il manque, l'ajouter avec la commande ci-dessous :
     ```
     gcloud run services add-iam-policy-binding pointentreeoxygen --region=us-central1 --member=serviceAccount:oxygen-appel@c2egf-b0b5a.iam.gserviceaccount.com --role=roles/run.invoker
     ```
5. **La clé, et l'adresse pour Oxygen.**
   - Créer la clé JSON depuis l'onglet « Clés » du compte `oxygen-appel`. La
     coller dans le coffre Supabase sous le nom `CLE_SERVICE_C2EGF`, puis
     effacer le fichier téléchargé.
   - La clé ne passe par aucune conversation, avec aucun agent.
   - La renouveler tous les 90 jours : créer la nouvelle, la poser, puis
     supprimer l'ancienne.
   - L'adresse à donner à la session Oxygen s'obtient avec
     `gcloud run services describe pointentreeoxygen --region=us-central1 --format="value(status.url)"`.
     Elle se termine par `.run.app` et sert aussi d'audience du jeton.
   - Le premier appel avec jeton (`200`) se fait avec la session Oxygen.
6. **Le front en dernier.** Si on pousse le front avant, rien ne casse : le bouton
   répond « Code non obtenu ».

**Ce que coûte la liaison** :
- générer un code : environ 3 lectures ;
- `rechercher` : 1 à 3 lectures ;
- `relier` : environ 6 lectures ;
- une page d'activité : environ 5 lectures, plus les lignes rendues ; 1 de plus pour la
  première (sans curseur), qui rend aussi le nom de l'agent (v5).
Aucune écoute permanente.

### 8.1 Le signal vers Oxygen (contrat demande-operation v9, §10, 2026-11-20)

Quand la caissière valide ou rejette une demande d'agent, `storeTransactionCommand`
prévient le serveur Oxygen, qui réveille le téléphone de l'agent. Aucun secret, aucun
droit à changer : le jeton d'identité est celui du compte de service sous lequel tourne
déjà la function.

1. **L'adresse du compte, pour Oxygen.** Console Google Cloud, Cloud Run,
   `storetransactioncommand`, onglet Sécurité, « Compte de service ». C'est le compte
   par défaut, `594056712396-compute@developer.gserviceaccount.com` (confirmé par
   l'utilisateur et donné à Oxygen le 2026-11-20). Oxygen n'accepte que les jetons de
   cette adresse. Elle doit être la même dans les deux régions.
2. **Oxygen d'abord.** Avant, l'action `signal` répond 400, sans effet.
3. **Puis `storeTransactionCommand`**, seule. Pas de front.
4. **Vérifier** : une demande validée réveille l'app à l'instant. Un signal raté laisse
   une ligne `OXYGEN_SIGNAL_ECHEC` (WARNING) dans les journaux de la function, avec le
   statut HTTP ou le nom de l'erreur : 401 veut dire que l'adresse donnée à Oxygen n'est
   pas la bonne.

### 8.2 Le remboursement depuis l'app (contrat demande-operation v10, §11, 2026-11-26)

L'agent rembourse son crédit, ou un crédit du siège, depuis l'app ; la caissière
accepte ou rejette. Trois functions et le front, dans cet ordre :

1. **Oxygen d'abord.** Sans le drapeau `remboursement` de `listerBoutiques`, l'app ne
   montre rien du remboursement.
2. **Le front, par un push**, Production vérifiée, puis **tous les postes rechargés**.
   Un poste resté sur l'ancienne version lirait un remboursement comme une demande de
   dépôt (« Non terminée / Valider »), alors que le serveur ferait bien le remboursement.
3. **`storeTransactionCommand` et `addTransactionPayment`**, d'abord et seules
   (guillemets autour de `--only`, §1 ; découverte à 120 s, §2). Attendre que les deux
   répondent sur la nouvelle version.
4. **Puis `pointEntreeOxygen`, dans une commande à part.** C'est elle qui lève le
   drapeau (`oxygen.remboursement` vaut `true` dans le profil C2EGF) et accepte
   `rembourser`.
   ⚠ JAMAIS LES TROIS D'UN COUP : `firebase deploy` les publie en parallèle. Si
   `pointEntreeOxygen` passait avant `storeTransactionCommand`, un remboursement
   « Validé » sur un poste non rechargé serait traité par l'ancien serveur comme
   une demande de DÉPÔT : un faux Dépôt validé, et la dette non réglée (relecture
   du 2026-11-26).
5. **Prévenir Oxygen.** Vérifier : un remboursement accepté règle la ligne (Non
   Terminées → historique « Encaissé par … » au reste 0), et l'app de l'agent le voit.

### 8.3 Le nom de l'agent dans l'activité (contrat liaison-agent v5, 2026-12-03)

`lireActivite` rend aussi `prenomAgent` et `nomAgent`, sur la première page (sans
curseur) d'une liaison active, avec les règles de `relier` (v4). Un téléphone reconnecté ou ajouté retrouve
ainsi le nom de l'agent sans nouveau code. Rien d'autre ne change : ni accès, ni front.

1. **`pointEntreeOxygen` seule** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
2. **Sonder sans jeton** : la commande `curl` de `pointEntreeOxygen` (§8, étape 4)
   doit répondre `403`.
3. **Prévenir Oxygen.** L'ordre est libre : sans les deux champs, l'app ne change rien.

---

## 9. Les SIM d'une fiche : `commandeSim` (fiche à plusieurs SIM, plan 1)

Spec : `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md`. Une callable
neuve : ajouter, modifier, retirer une SIM. La caisse l'appelle par la file
d'envoi. Elle naît en us-central1, à une instance et 1/6 de vCPU, comme
`creerBoutique` (§7). `majAnnuaireClients` change aussi : l'annuaire garde
désormais `sims`, `identifiantsAgent` et `autresNumerosPersonnels`.

**Dans cet ordre, un soir, quand personne ne saisit :**

1. **Les règles d'abord** : elles interdisent au navigateur d'écrire la liste
   des SIM. Sans elles, rien ne protège une fiche à plusieurs SIM d'un poste
   resté sur l'ancienne version.
   ```powershell
   npx firebase deploy --only firestore:rules --project production
   ```
2. **Les deux functions** (guillemets autour de `--only`, §1 ; découverte à 120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:commandeSim,functions:majAnnuaireClients" --project production
   ```
3. **Une sonde, sur `commandeSim` seule** :
   `curl.exe -X OPTIONS https://us-central1-c2egf-b0b5a.cloudfunctions.net/commandeSim -H "Origin: https://c2egf.vercel.app" -H "Access-Control-Request-Method: POST"`.
   `204` : prête. `403` : le remède est au §6, avec le nom `commandesim`.
4. **Le front ensuite**, puis **recharger tous les postes caisse**. Un poste qui
   n'est pas rechargé ne voit que la SIM principale d'une fiche.

Aucune reconstruction de l'annuaire : aucune fiche ne porte encore `sims`, et le
déclencheur range chaque fiche modifiée.

---

## 10. Les contrats Oxygen v6 et v11 : une liaison pour toutes les SIM (plan 4)

Spec : `docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md`, « La part CRM
du contrat liaison-agent v6 ». `relier` rend toutes les SIM de la fiche et refuse
`autre_nom` / `fiche_double` ; `lireActivite` lit par SIM et depuis un moment ;
chaque demande dit pour quelle SIM elle est faite, et qui la fait ; la caisse
affiche « Patron » ou « Awa Ouédraogo · Gérante ».

**Prérequis : le §9 fait** (règles, `commandeSim`, front, postes rechargés).

**Dans cet ordre, un soir, quand personne ne saisit :**

1. **L'index du verrou d'abord** : `relier` cherche `clesVerrou` (array-contains-any)
   avec `finLe == null`.
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si la commande propose de supprimer des index absents du fichier : répondre
   **non**. Attendre que l'index `liaisonsOxygen` (`clesVerrou`, `finLe`) soit
   « Activé » dans la console Firestore, onglet Index : sans lui, `relier` échoue
   (FAILED_PRECONDITION), et Oxygen lit « distributeur injoignable ».
2. **`storeTransactionCommand` seule** (guillemets autour de `--only`, §1 ;
   découverte à 120 s, §2) : l'acceptation qui prend la SIM de la demande.
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand" --project production
   ```
3. **Puis `pointEntreeOxygen`, dans une commande à part.**
   ```powershell
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
   ⚠ JAMAIS LES DEUX D'UN COUP : `firebase deploy` les publie en parallèle. Une
   demande portant la SIM n°2, acceptée par l'ancien `storeTransactionCommand`,
   enverrait les unités à la SIM principale.
4. **Sonder sans jeton** : la commande `curl` de `pointEntreeOxygen` (§8, étape 4)
   doit répondre `403`.
5. **Le front**, s'il n'est pas déjà parti avec le §9, puis **recharger tous les
   postes caisse**. Un poste non rechargé accepte quand même les demandes ; il
   n'affiche seulement pas qui les a faites.
6. **Prévenir Oxygen** (session Oxygen). Il lève son drapeau `fiche_unique` sur le
   « publie » de l'utilisateur : jusque-là, il n'envoie ni `codes`, ni `depuis`, ni
   `code`, ni `pointDeVente`, ni `demandeur`, et tout marche comme avant.

---

## 11. Déplacer une SIM d'une fiche à l'autre : `commandeSim` (plan 5)

Spec : `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`.
`commandeSim` gagne l'action `deplacer` : toute caissière fait passer une SIM
de la fiche d'une autre personne à la fiche ouverte, en une transaction. Une
fiche sans code ni numéro qui reçoit une SIM (ajoutée ou déplacée) en fait sa
première, au lieu de l'ajouter derrière une carte vide (plan 7). La fenêtre
« Ajouter une SIM », le bouton « Déplacer vers cette fiche », le bouton
« Créer la fiche avec cette SIM » d'« Ajouter un client » (la fiche part sans
code, puis la SIM y est déplacée), et le retrait de « Modifier » du tableau et
du code de liaison de l'historique sont dans le front.

**Prérequis : le §9 fait** (règles, `commandeSim`, front du plan 1), et le
**§12 fait d'abord** (`pointEntreeOxygen`) : sans lui, quand le nouveau
titulaire d'une SIM déplacée relie son app, la liaison de l'ancien est coupée,
ses autres SIM comprises. Les règles et les index ne changent pas.

**Dans cet ordre, un soir, quand personne ne saisit :**

1. **`commandeSim` seule** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:commandeSim" --project production
   ```
2. **La sonde** du §9, étape 3 : `204`.
3. **Le front**, puis **recharger tous les postes caisse**. Un poste non
   rechargé ne propose pas de déplacer et garde « Modifier » dans le tableau ;
   il ne casse rien. Le front de « Créer la fiche avec cette SIM » exige la
   `commandeSim` du plan 7 : une plus ancienne ajouterait la SIM derrière une
   carte vide sur la fiche neuve.

   ⚠ JAMAIS LE FRONT AVANT LA FUNCTION. L'ancienne `commandeSim` refuse les
   champs `sourceId`/`sourceSimId` (« champs non autorisés »), et la file
   d'envoi tient ce refus pour provisoire (`estRefusDefinitif`) : le
   déplacement reste en attente, retenté toutes les 30 s, et BLOQUE derrière
   lui toutes les opérations de ce poste — ventes et règlements compris —
   jusqu'au déploiement de la function. Si le déploiement de `commandeSim`
   échoue (quota CPU, §5), ne pas promouvoir le front.
4. **Prévenir Oxygen** : une SIM peut désormais changer de fiche ; ses
   opérations suivantes vont à la nouvelle, et une fiche qui perd sa dernière
   SIM disparaît. Rien ne change au contrat.

---

## 12. Une SIM partie ne coupe pas l'agent : `pointEntreeOxygen` (plan 6)

Spec : `docs/superpowers/specs/2026-12-07-sim-partie-oxygen-design.md`. Le
verrou de `relier` ne ferme plus la liaison d'un agent dont une SIM est partie
(déplacée ou retirée) ; `lireActivite` rend ses SIM parties (`anciennesSims`)
et leurs anciennes lignes. Additif pour Oxygen.

**Prérequis : le §10 fait** (index `clesVerrou`, `storeTransactionCommand`,
`pointEntreeOxygen` v6). **À faire AVANT le §11** (ou le même soir, avant
`commandeSim`) :

1. **L'index du journal des SIM d'abord** : `lireActivite` cherche
   `journalSims` par `clientId` et `action`.
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si la commande propose de supprimer des index absents du fichier : répondre
   **non**. Attendre que l'index `journalSims` (`clientId`, `action`) soit
   « Activé » dans la console : sans lui, la première page de `lireActivite`
   échoue, et Oxygen lit « distributeur injoignable ».
2. **`pointEntreeOxygen` seule** (guillemets autour de `--only`, §1 ;
   découverte à 120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
3. **Sonder sans jeton** : la commande `curl` de `pointEntreeOxygen` (§8,
   étape 4) doit répondre `403`.
4. **Prévenir Oxygen** (contrat proposé en v7) — aucun front CRM, aucune règle :
   - `anciennesSims: [{ code?, numero?, partieLe }]` arrive sur la première
     page de `lireActivite` d'une liaison active, même quand `codes` est
     absent (fiche supprimée) ; l'app grise ces SIM et annonce « Cette SIM
     ne vous appartient plus depuis le … » ;
   - deux règles du §10.3 changent : une ligne au code d'une SIM partie compte
     à cette SIM, plus à la principale ; et `codes: [<SIM partie>]` rend ses
     anciennes lignes, au lieu de rien ;
   - tant qu'Oxygen n'a pas la v7 : une non terminée d'une SIM partie peut
     disparaître de l'app du patron (absente de `codesFiche`), et, fiche
     supprimée, `codes` absent ne ferme pas la tenue de la SIM chez lui.

## 13. Une SIM paie le crédit d'une autre : `pointEntreeOxygen` (plan 10)

Spec : `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`,
« Une SIM paie le crédit d'une autre (2026-12-10) ». `rembourser` accepte
comme `code` toute SIM actuellement sur la fiche ; la demande garde `payePar`,
et la caisse dit « Payé par la SIM … ». Aucun index, aucune règle.

1. **`pointEntreeOxygen` seule** (guillemets autour de `--only`, §1 ;
   découverte à 120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
2. **Sonder sans jeton** : la commande `curl` de `pointEntreeOxygen` (§8,
   étape 4) doit répondre `403`.
3. **Le front** (`feat/sim-payeuse` fusionnée dans `feat/espace-patron`,
   poussée, puis Production), et recharger les postes. Un poste non rechargé
   accepte la demande sans dire quelle SIM paie ; il ne casse rien.
4. **Feu vert à Oxygen** (contrat v12 §13) : leur app ne publie qu'après.
   Avant le déploiement, une SIM qui paie le crédit d'une autre reçoit
   `code_inconnu`.

## 14. Les SIM poussées à Oxygen : `commandeSim` (plan 11)

Spec : `docs/superpowers/specs/2026-12-06-fiche-multi-sim-ameliorations-design.md`,
« Les SIM poussées à Oxygen (2026-12-10) ». Après chaque geste sur une SIM,
`commandeSim` envoie à Oxygen les SIM de la fiche, pour chaque liaison active,
sur le canal du signal v9 §10 (même identité, rien de nouveau à mapper chez
Oxygen). Aucun index, aucune règle, aucun front.

1. **`commandeSim` seule** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:commandeSim" --project production
   ```
2. **Feu vert à Oxygen** (contrat liaison-agent §10.6.5). Leur ordre : migration,
   relais déployé par l'utilisateur, puis l'app. Avant le relais, nos signaux
   de SIM sont refusés ou ignorés chez eux. Ce n'est qu'un avertissement
   `OXYGEN_SIGNAL_SIMS_ECHEC` dans les journaux, et le geste réussit quand même.
3. **Vérifier** : ajouter une SIM à la fiche d'un agent relié. Elle doit
   apparaître dans l'app Oxygen sans attendre. Sinon, chercher
   `OXYGEN_SIGNAL_SIMS_ECHEC` dans les journaux de `commandeSim`. Le champ
   `code` donne la cause d'une lecture en échec ; le champ `statut`, celle
   d'un envoi refusé.
4. **Les jours suivants** : `erreur: 'TimeoutError'` dans ces avertissements
   veut dire que les 3 s ne suffisent pas. Le geste réussit quand même, mais
   la SIM n'arrive pas chez Oxygen. La durée de `commandeSim` dans la console
   doit rester sous quelques secondes.

## 15. Le code de la SIM qui paie : `pointEntreeOxygen` et le front

Retour de l'essai du 2026-12-11 : sous un remboursement payé par une autre
SIM de la fiche, la caisse dit « Payé par la SIM <code> » (son numéro si elle
n'en a pas), dans tous les modes. Rien ne change pour Oxygen.

1. **`pointEntreeOxygen` seule** (§13, étape 1), puis la sonde sans jeton
   (`403`).
2. **Le front** (push de `feat/espace-patron`, puis Production), et recharger
   les postes. Une demande déjà en attente garde le numéro qu'elle portait.

## 16. La position de la boutique : `storeTransactionCommand` et `pointEntreeOxygen` (plan 12)

Spec : `docs/superpowers/specs/2026-12-11-position-boutique-design.md`. La
boutique enregistre sa position dans Profil → Configuration (action
`updateStorePosition`). `listerBoutiques` la rend à Oxygen sous la forme
`position: { lat, lng }`, d'accord avec eux. Aucun index, aucune règle.

1. **Les deux functions** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand,functions:pointEntreeOxygen" --project production
   ```
2. **Sonder sans jeton** : `pointEntreeOxygen` répond `403` (§8, étape 4).
3. **Le front** (push de `feat/espace-patron`, puis Production), et recharger
   les postes. Avant le déploiement de `storeTransactionCommand`, le bouton
   « Enregistrer cette position » est refusé (« champs non autorisés ») et
   rien n'est écrit.
   ⚠ Le front change aussi l'en-tête `Permissions-Policy` (`vercel.json`) :
   `geolocation=(self)` au lieu de `geolocation=()`. Sans lui, le navigateur
   répond « refusé » sans rien demander. Un poste qui garde l'ancienne
   version (application installée) doit être rechargé, une fois connecté.
   Essai : sur un poste Chrome, « Trouver la position de ce PC » doit
   demander l'autorisation.
4. **Prévenir Oxygen** que c'est en service. Leur relais ignore le champ
   jusqu'à leur migration ; leur app ne triera par distance qu'avec un
   prochain build.

## 17. La carte de la position de la boutique : le front seul

Spec : `docs/superpowers/specs/2026-12-11-position-boutique-design.md`,
« Carte et précision en direct ». Une petite carte (Leaflet, tuiles
OpenStreetMap), la précision suivie en direct, une épingle qu'on fait glisser.
Aucune function à déployer. Part avec le §18, dans le même front.

1. **Le front** (la branche fusionnée dans `feat/espace-patron`, poussée,
   puis Production), et recharger les postes. La CSP s'ouvre à
   `https://tile.openstreetmap.org` dans `img-src` (`vercel.json`) ; un poste
   resté sur l'ancienne version afficherait une carte grise.
2. **Le serveur de dev local** : `npm install` (Leaflet et qrcode ajoutés),
   puis relancer `npm run dev`.

## 18. La position mesurée par un téléphone : règles, `positionParTelephone`, front

Spec : `docs/superpowers/specs/2026-12-13-position-par-telephone-design.md`.
Le PC affiche un QR code ; un téléphone, sans compte, ouvre `/position/<jeton>`,
mesure au GPS et dépose le point, qui arrive sur la carte du PC.

**Dans cet ordre, un soir, quand personne ne saisit** (§5 ; le front appelle la
function et lit `jetonsPosition`) :

1. **Les règles Firestore** (nouvelle règle `jetonsPosition`) :
   ```powershell
   npx firebase deploy --only firestore:rules --project production
   ```
2. **La function seule** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:positionParTelephone" --project production
   ```
   C'est une function NOUVELLE : une de plus sur le quota CPU (us-central1,
   une instance, `gcf_gen1`, comme `commandeSim`).
3. **Une sonde, sur elle seule** :
   `curl.exe -X OPTIONS https://us-central1-c2egf-b0b5a.cloudfunctions.net/positionParTelephone -H "Origin: https://c2egf.vercel.app" -H "Access-Control-Request-Method: POST"`.
   `204` : prête. `403` : la création a buté sur le quota, le remède est au §6,
   avec le nom `positionpartelephone`. Le téléphone l'appelle sans compte :
   fermée, sa page dirait seulement « Cette opération demande une connexion
   internet. »
4. **Le front** (§17), puis recharger les postes.
5. **Essai, sur la Production** : une Preview protégée par l'authentification
   Vercel refuserait le téléphone, qui n'y est pas connecté. Sur un poste,
   Profil → Configuration → « Mesurer avec mon téléphone » ; scanner le QR code
   avec un téléphone, dans la boutique (essayer aussi le lien ouvert depuis
   WhatsApp, et un iPhone si possible) ; « Mesurer ma position », « Envoyer
   cette position » ; le point arrive sur la carte du PC, puis « Enregistrer
   cette position ». Vérifier aussi que la carte affiche ses tuiles (CSP
   `img-src`) : grise, c'est la CSP.

**Pour mémoire** : les jetons restent dans `jetonsPosition` une fois servis ou
expirés (un petit document par QR code, aucun nettoyage prévu). Si un jour ils
pèsent, une règle TTL de Firestore sur le champ `expireLe` les effacerait :
c'est un réglage de la console, pas un déploiement.

## 19. L'audit du 14 décembre, lot E1 (l'argent) : trois functions, puis le front

Bilan : `audit/BILAN.md` §12 (BUG-10 à BUG-13, BUG-15). Plan :
`docs/superpowers/plans/2026-12-14-audit-e1.md`.

**Dans cet ordre, un soir, quand personne ne saisit :**

0. **Les files d'envoi vides sur chaque poste.** Le bandeau du bas ne doit plus
   rien dire d'opérations « en attente ». C'est la condition de BUG-10 : une
   saisie envoyée avant le déploiement, dont la réponse s'est perdue, n'a pas
   le journal que le nouveau serveur relit. Si elle était renvoyée après le
   déploiement, une fois sa ligne annulée ou corrigée, elle s'appliquerait deux
   fois. Un poste éteint avec des opérations en attente : le rallumer d'abord,
   en ligne, et attendre que sa file se vide.
1. **Les trois functions** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand,functions:addTransactionPayment,functions:addTransactionRefund" --project production
   ```
   Elles existent déjà : aucune nouvelle function, rien de plus sur le quota.
   Après le déploiement, une panne passagère d'un règlement laisse un
   avertissement `SETTLEMENT_PANNE_PASSAGERE` dans Cloud Logging, avec son code
   gRPC : c'est ce qui en dira la fréquence.
2. **Le front**, puis recharger tous les postes.

**Plus tard, sur décision** : la relecture de transition de BUG-10 (la ligne,
puis l'historique, pour un envoi tardif) ne sert qu'aux saisies d'avant le
déploiement. Une fois tous les postes rechargés et leurs files vidées, elle
peut partir, dans un commit à part, et `storeTransactionCommand` se redéploie.

## 20. L'audit du 14 décembre, lot E2 (la sécurité) : règles, cinq functions, front, puis un script

Bilan : `audit/BILAN.md` §12 (SEC-18, SEC-19, SEC-21). Plan :
`docs/superpowers/plans/2026-12-14-audit-e2.md`.

**Dans cet ordre :**

1. **Les règles.** `hasProfile()` relit la boutique du profil : une boutique
   désactivée perd la fiche commune et l'annuaire.
   ```powershell
   npx firebase deploy --only firestore:rules --project production
   ```
2. **Les cinq functions** (guillemets autour de `--only`, §1 ; découverte à
   120 s, §2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:commandeSim,functions:genererCodeLiaison,functions:listClientHistory,functions:positionParTelephone,functions:storeTransactionCommand" --project production
   ```
   - Les quatre premières refusent `STORE_INACTIVE` à une boutique désactivée.
   - `storeTransactionCommand` efface le code de retrait d'un transfert validé
     ou annulé, et ne le recopie plus dans le journal.
   - Elles existent déjà : aucune nouvelle function, rien de plus sur le quota.
   - Si le lot E1 n'est pas encore déployé, `storeTransactionCommand` l'emporte
     avec elle. La condition du §19 vaut alors aussi : les files d'envoi vides
     sur chaque poste d'abord.
3. **Le front** (`react-router-dom` 7.18.7), puis recharger tous les postes.
4. **Plus tard, quand tu le décides : les codes des transferts déjà clos.**
   `scripts/effacerCodesTransfert.mjs` efface le code des transferts validés ou
   annulés avant ce lot, et celui que leurs journaux recopiaient.
   - Le nom et le téléphone restent, et une ligne encore en cours garde son
     code.
   - Le script n'affiche jamais un code, et il ne garde **aucune sauvegarde** :
     c'est la décision. L'effacement ne se défait pas.
   - Sans `--execute`, il ne fait que compter, boutique par boutique.
   ```powershell
   node scripts/effacerCodesTransfert.mjs
   $env:AKAYIS_ALLOW_EFFACER_CODES = "true"
   node scripts/effacerCodesTransfert.mjs --execute --allow-production
   ```
   Il demande ensuite de taper le projectId, dans un vrai terminal. À la fin,
   il relit la base et dit ce qui reste ; ce doit être 0.
   - **Un terminal neuf** : si `FIRESTORE_EMULATOR_HOST` y traîne, le script
     refuse la production (il lirait l'émulateur en se croyant en production).
   - Il lit aussi les dossiers `clients/{id}` qui n'ont plus de fiche `stores`.

## 21. L'audit du 14 décembre, lots E3 (la caisse) et E4 (au fil de l'eau)

Plans : `docs/superpowers/plans/2026-12-15-audit-e3.md` et
`docs/superpowers/plans/2026-12-15-audit-e4.md`.

- **E3 : front seul.** Les messages de refus n'ont plus « [400] », la
  confirmation d'une transaction est une fenêtre imbriquée, « Modifier la
  fiche » n'attend plus le réseau, et « Déplacer vers cette fiche » se confirme
  quand l'autre fiche disparaît.
- **E4 : douze functions, puis le front.**
  ```powershell
  $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
  npx firebase deploy --only "functions:storeTransactionCommand,functions:addTransactionPayment,functions:addTransactionRefund,functions:positionParTelephone,functions:rejectStoreCollaboration,functions:declareInternalDebtSettlement,functions:confirmInternalDebtSettlement,functions:rejectInternalDebtSettlement,functions:declareInternalDebtCompensation,functions:confirmInternalDebtCompensation,functions:rejectInternalDebtCompensation" --project production
  npx firebase deploy --only "functions:pointEntreeOxygen" --project production
  ```
  - `storeTransactionCommand` trie ses erreurs imprévues (RES-05) et garde le
    code réseau d'un signal Oxygen raté (RES-02). Après le commit, son journal
    ne peut plus faire passer une opération faite pour refusée.
  - `addTransactionPayment` et `addTransactionRefund` partagent avec elle la
    reconnaissance des pannes passagères, qui compte maintenant une
    transaction fermée par Firestore (000c740). Le §19 les déploie déjà : ce
    n'est utile que si le §21 part seul.
  - Les dettes entre boutiques et le refus d'une collaboration relisent la
    boutique ; `pointEntreeOxygen` refuse « code_annule » un code émis par une
    boutique désactivée depuis (SEC-22). Le contrat Oxygen ne change pas : la
    raison existe déjà.
  - `positionParTelephone` borne `deposer` à 30 par minute (SEC-20). Un
    dépassement répond `resource-exhausted`, « Trop d’essais. Réessayez dans
    une minute. ».
  - Aucune nouvelle function : rien de plus sur le quota.
- **Plus tard, quand tu veux : une TTL sur les jetons de position (SEC-20).**
  Elle efface d'elle-même les jetons expirés. Dans la console Firebase :
  Firestore → TTL → Créer une règle → groupe de collections `jetonsPosition`,
  champ `expireLe`. Ou, en ligne de commande :
  ```powershell
  gcloud firestore fields ttls update expireLe --collection-group=jetonsPosition --enable-ttl --project=c2egf-b0b5a
  ```

### Tout l'audit d'un coup (§19 à §21), un soir, dans cet ordre

0. **Les files d'envoi vides sur chaque poste** (condition de BUG-10, §19).
1. **Les règles** : `npx firebase deploy --only firestore:rules --project production`.
2. **Les functions** : celles du §19, du §20 et du §21, puis
   `pointEntreeOxygen` seule. `storeTransactionCommand` y figure trois fois :
   un seul déploiement suffit.
3. **Le front**, puis recharger tous les postes.
4. Plus tard : le script des codes de retrait (§20, étape 4) et la TTL
   ci-dessus.

## 22. Le tableau de bord, étape 1 : les index, puis le front

Spec : `docs/superpowers/specs/2026-12-15-tableau-de-bord-design.md`. La
caissière a son tableau de bord (la journée : chiffre d'affaires, dépôts,
retraits, heure par heure, meilleurs agents) ; le gérant a un troisième onglet
« Tableau de bord » (totaux du réseau, chaque boutique ouverte). **Aucune
function à déployer.**

1. **Les index Firestore** (nouveaux index collection-group sur `drafts`, pour
   les totaux du réseau qui comptent les non terminées) :
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si le CLI propose de **supprimer** des index présents en production mais
   absents du fichier, répondre **non**. Attendre qu'ils passent à « Activé »
   dans la console (Firestore › Index), quelques minutes. Avant, l'onglet du
   gérant afficherait « Chiffre indisponible » — sans rien casser d'autre.
2. **Le front** (la branche fusionnée dans `feat/espace-patron`, poussée, puis
   Preview, puis Production), et recharger les postes.
3. **Contrôle** :
   - un compte boutique arrive toujours sur **Transactions** et voit l'onglet
     « Tableau de bord » ; ses chiffres comptent les validées **et** les non
     terminées du jour ;
   - le gérant voit **trois onglets** ; « Tableau de bord » affiche les totaux du
     réseau (aujourd'hui, ou un mois au choix) et ouvre chaque boutique ;
     l'onglet Boutiques n'a plus de carte de chiffre d'affaires.

**Coût en lectures** : la caissière, aucune (le calcul se fait sur ce que le
poste a déjà). Le gérant : 48 agrégations par affichage des totaux (24 sur
`history`, 24 sur `drafts`, ≈ une lecture chacune tant qu'une période compte
moins de mille opérations par requête), et ≈ 60 à 80 lectures par boutique
ouverte, à chaque ouverture ou « Actualiser ».

## 23. Le crédit dans le réseau : un index, `listClientHistory`, le front

Spec : `docs/superpowers/specs/2026-12-15-credits-reseau-design.md`. Quand la
caissière désigne un client, une alerte dit s'il a un dépôt non terminé dans
une boutique du réseau, avec le nom de la boutique et le reste dû. Rien n'est
bloqué. Aucune function nouvelle : c'est un mode de `listClientHistory`.

1. **L'index** `drafts.code` en portée groupe :
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si la commande propose de SUPPRIMER des index, répondre non et s'arrêter :
   `firestore.indexes.json` ne doit qu'en ajouter. Déployé avec le §22, un
   seul `firestore:indexes` pose les index des deux. Attendre qu'il soit
   « Activé » (console Firebase → Firestore → Index → Exemptions d'index
   uniques). Sans lui, la requête est refusée et l'écran dit « Les crédits de
   ce client n'ont pas pu être vérifiés. »
2. **La function** (guillemets autour de `--only`, §1 ; découverte à 120 s,
   §2), les deux régions comme aujourd'hui :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:listClientHistory" --project production
   ```
3. **Le front**, puis recharger les postes.

L'ordre est sans danger : un front arrivé avant la function ou l'index affiche
« Les crédits de ce client n'ont pas pu être vérifiés. » sous la fiche, et la
caisse marche comme avant. Hors ligne, rien ne s'affiche. Essai : désigner un
agent qui a une non terminée de dépôt dans une autre boutique ; l'encadré
orange donne la boutique et le reste.

Coût : ~3 lectures par client désigné (profil, boutique active, la requête),
gardées une minute par poste (docs/rester-dans-le-quota-gratuit.md §A6).

## 24. Réunir les fiches d’une même personne : une function, puis le script

(Numéroté 24 : les §22 et §23 sont le tableau de bord et le crédit dans le réseau.)

Spec : `docs/superpowers/specs/2026-12-16-reunir-fiches-personne-design.md`.
Script et commandes : `docs/purifier-les-clients.md`, « Réunir les fiches d'une
même personne ».

**Dans cet ordre :**

1. **`listClientHistory`, AVANT la première fusion.** Elle lit maintenant les
   opérations des `anciennesFiches` d'une fiche réunie. Sans elle, l'historique
   de la fiche gardée paraîtrait vide du passé des fiches supprimées.
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:listClientHistory" --project production
   ```
   - **Depuis `feat/espace-patron`**, qui a aussi le mode « crédits » du §23 :
     déployée depuis la seule branche de la réunion, elle le retirerait.
   - Elle existe déjà : rien de plus sur le quota. Une lecture de plus par
     ouverture d'historique (la fiche).
   - Aucun index à déployer : un `in` se sert de ceux du `==`.
   - Le front ne change pas.
2. **Tous les postes caisse sur la version multi-SIM**, rechargés.
3. **Le rapport** (aucune écriture) : `node scripts/reunirFiches.mjs`. Le relire
   dans Excel, écrire « oui » dans « valider » sur la ligne gardée des groupes
   à réunir.
4. **La fusion**, un soir, quand personne ne saisit : d'abord l'aperçu
   (`--rapport=<dossier>`), puis `--execute --allow-production` avec
   `AKAYIS_ALLOW_REUNION = "true"`, dans un terminal neuf.
5. **Reporter à la main** les consignes que le rapport signale dans les noms.

Pour défaire un groupe : `--annuler=<dossier>`, d'abord en aperçu.

## 25. Les statistiques du client : index, trois functions, front, puis le rattrapage

Spec : `docs/superpowers/specs/2026-12-18-statistiques-client-design.md`. Chaque
règlement complet d'un dépôt ou d'un retrait note sa durée dans
`statsClients/{fiche}` ; la fiche du client (patron et boutique) affiche moyenne,
plus court, plus long, répartition, espèces / Orange Money, rythme et boutiques ;
le badge de remboursement apparaît aussi dans le formulaire de transaction.
Aucune function nouvelle, aucune règle modifiée (`statsClients` reste fermé au
navigateur par la règle finale).

**Dans cet ordre :**

1. **Les index** (cinq de plus en portée groupe : le rythme sur `history`, et
   le recalcul du plus court / plus long après une suppression, sur `history`
   et `drafts`) :
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si la commande propose de SUPPRIMER des index, répondre non et s'arrêter.
   Attendre qu'ils soient « Activés ». Sans eux, les statistiques de la fiche
   valent `null` (le bloc ne s'affiche pas), et une suppression qui touchait le
   plus court ou le plus long d'un jour laisse ce plus court / plus long périmé
   (la suppression, elle, passe ; l'erreur est dans les journaux des functions).
2. **Les functions**, depuis cette branche une fois fusionnée dans
   `feat/espace-patron` (elle garde le mode « crédits » et les anciennes fiches) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand,functions:addTransactionPayment,functions:listClientHistory" --project production
   ```
   (Guillemets autour de `--only`, §1.) À partir de là, chaque règlement est
   compté et marqué (`statsMesure`).
3. **Le front**, puis recharger les postes.
4. **Le rattrapage**, APRÈS l'étape 2 : `scripts/rattraperStatsClients.mjs`. Il
   ne compte que les lignes réglées que le serveur n'a pas marquées, et se
   relance sans double compte.
   ```powershell
   node scripts/rattraperStatsClients.mjs --toutes
   ```
   lit et dit, boutique par boutique, ce qu'il rattraperait et combien
   d'écritures cela coûte (aucune écriture). Puis, un soir, dans un terminal
   neuf :
   ```powershell
   $env:AKAYIS_ALLOW_RATTRAPAGE_STATS = "true"
   node scripts/rattraperStatsClients.mjs --toutes --execute --allow-production
   ```
   `--plafond=<n>` (5 000 par défaut) borne les lignes lues par passage, le
   rapport compris : un passage exécuté coûte au plus ~10 000 lectures et
   ~5 000 écritures (quota du jour : 50 000 lectures, 20 000 écritures). Quand
   il coupe, le script donne la commande qui reprend à la boutique et à la
   ligne où il s'est arrêté (`--toutes --depuis-boutique=<id>
   --depuis-ligne=<chemin>`) : la relancer le soir suivant, un passage par
   nuit, jusqu'à ce qu'il ne coupe plus.

L'ordre est sans danger : un front arrivé avant les functions n'affiche pas le
bloc (pas de statistiques dans la réponse) et pas de badge ; avant le
rattrapage, les statistiques ne voient que les règlements depuis l'étape 2.
Essai : encaisser une non terminée d'un agent, rouvrir sa fiche chez le patron.
L'émulateur n'applique pas les index : c'est cet essai qui les prouve. Le bloc
des statistiques s'affiche → les index du rythme sont actifs. Dans les jours
qui suivent, chercher dans les journaux des functions « plus court / plus long
non recalculés » : présent, un index du recalcul manque (la suppression, elle,
est passée).

Coût : docs/rester-dans-le-quota-gratuit.md §A7.

## 26. La banque dans le formulaire : cinq functions, puis le front

Spec : `docs/superpowers/specs/2026-12-19-banque-formulaire-design.md`. Un onglet
« Banque » dans « Enregistrer une transaction » : la boutique y verse des espèces
pour du stock (dépôt) ou envoie du stock pour des espèces (retrait), d'un coup
(« Valider ») ou en deux temps (« Non Terminées », puis « Encaisser »). Ni règle
ni index nouveaux.

**Quand :** avec le reste, après le chantier 3 (décision de l'utilisateur du
2026-12-19 : ni push ni déploiement avant la fin des chantiers 2 et 3).

**Dans cet ordre — les functions AVANT le front :** un serveur qui ne connaît pas
`addBankOperation` répond « Commande inconnue. », que la file d'envoi prend pour
un refus définitif ; la saisie serait perdue.

**Depuis `feat/espace-patron` à a3cbedc ou après — jamais une version plus
ancienne :** `storeTransactionCommand` y pose aussi la marque `passageBanque` que
compte le tableau réseau du patron (§27). Une opération en banque saisie avec une
version sans la marque ne serait JAMAIS comptée dans ses passages : il n'y a pas
de rattrapage.

1. **Les quatre functions de la caisse** (guillemets autour de `--only`, §1) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand,functions:addTransactionPayment,functions:addTransactionRefund,functions:listOutstandingDrafts" --project production
   ```
   `storeTransactionCommand` porte les quatre actions de la banque et refuse les
   gestes d'agent sur une ligne de banque ; les deux règlements et
   `listOutstandingDrafts` (le dealer) l'écartent.
2. **`pointEntreeOxygen` seule** (§8) : une ligne de banque n'entre pas dans le
   flux Oxygen.
   ```powershell
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
   Puis la sonde sans jeton (§8, étape 4) : `403`.
3. **Le front**, puis recharger les postes : l'onglet apparaît.

Essai : un dépôt en banque de 1 000 F en « Non Terminées » (l'espèce baisse de
1 000), puis « Encaisser » (le stock monte de 1 000) ; le Total caisse ne bouge
pas. Puis « Annuler » la ligne dans l'historique : les deux soldes reviennent.

Coût : docs/rester-dans-le-quota-gratuit.md §A8.

---

## 27. Le tableau réseau du patron : deux index, la marque de passage, puis le front

Spec : `docs/superpowers/specs/2026-12-19-tableau-reseau-design.md`. Dans l'onglet
Tableau de bord du patron, la carte « Boutiques » donne, pour chaque boutique et
pour tout le réseau, la moyenne des paiements de retrait (durée + badge) et les
passages à la banque. Aucune function nouvelle, aucune règle modifiée.

**Quand :** avec le reste, après le chantier 3 (décision de l'utilisateur du
2026-12-19).

**Dans cet ordre :**

1. **Les index** — deux de plus, en portée **collection** sur `history`
   (`statsMesure.type` + `statsMesure.jour`, `statsMesure.type` +
   `statsMesure.mois`) :
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   Si la commande propose de SUPPRIMER des index, répondre non et s'arrêter.
   Attendre qu'ils soient « Activés » : sans eux, la moyenne des paiements de
   chaque boutique échoue et la carte dit « Indisponible ».
2. **`storeTransactionCommand`** — la même version que §26 : c'est elle qui pose la
   marque `passageBanque` sur chaque opération en banque et la retire à
   l'annulation. **La banque ne doit entrer en service qu'avec cette version** :
   une opération saisie sans la marque ne sera jamais comptée (pas de
   rattrapage). Si §26 est déployé depuis `feat/espace-patron` à a3cbedc ou
   après, rien de plus à faire ; sinon :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:storeTransactionCommand" --project production
   ```
3. **Le front**, puis ouvrir l'onglet Tableau de bord du patron.

**Les mois passés** montrent « — » en paiement des retraits tant que le rattrapage
du §25 (`scripts/rattraperStatsClients.mjs`) n'a pas tourné : seule une ligne
marquée `statsMesure` compte. Les passages à la banque partent de la mise en
service de la banque (§26) : il n'y a rien à rattraper.

Essai : ouvrir le tableau de bord, « Aujourd'hui » : chaque boutique se remplit.
Saisir un dépôt en banque dans une boutique, puis « Actualiser » : son nombre de
passages monte de 1. Annuler la ligne, « Actualiser » : il redescend.

Coût : docs/rester-dans-le-quota-gratuit.md §A9.

## 28. Les index des sommes : le chiffre d'affaires du réseau et la carte d'une boutique

Spec : `docs/superpowers/specs/2026-12-22-boutiques-actives-et-credit-lisible-design.md` §4.

**Ce que ça règle :**
- le tableau de bord du patron disait « Chiffre indisponible » en permanence ;
- la carte « Paiement des retraits et banque » d'une boutique pouvait dire
  « Indisponible ».

**La cause :** Firestore calcule une somme (`sum()`) dans un index. Il faut donc
un index qui porte les champs filtrés ET le champ sommé. Les nôtres n'avaient pas
le champ sommé. L'émulateur des tests n'applique aucun index : seule la
production échouait.

Aucune function, aucune règle. **Le front en ligne n'a pas besoin d'être
redéployé pour le chiffre d'affaires** : il remarche dès que les index sont
« Activés ».

**Dans cet ordre :**

1. **Les index** — onze de plus. Six anciens sont remplacés par leur version avec
   `montant` :
   ```powershell
   npx firebase deploy --only firestore:indexes --project production
   ```
   **Lancer la commande depuis `C:\Users\X1 Carbon\Desktop\c2egf.log`**, à jour
   de `feat/espace-patron`. Elle doit finir par « Deploy complete! » ; une
   erreur rouge veut dire que rien n'a été créé.

   La commande peut proposer de SUPPRIMER des index. **Répondre oui seulement si
   chacun de la liste est l'un de ceux-ci**, sur `history` ou `drafts` (portée
   groupe de collections) :
   - `statut` + `createdAt` ;
   - `type` + `createdAt` ;
   - `type` + `statut` + `createdAt` ;
   - `type` + `statut` + `createdAt` + `montant` (le premier ordre de ce §, que la
     production a refusé le 2026-12-22 : elle veut `statut` avant `type`).

   S'il y en a un autre dans la liste, répondre non : rien ne casse, les anciens
   restent simplement en place.
2. **Attendre qu'ils soient « Activés »** (console Firebase › Firestore › Index).
   Tant qu'ils sont « en cours de création », la console du navigateur dit
   « That index is currently building » ; « You can create it here » veut dire
   que l'index n'existe pas — le déploiement n'a pas eu lieu.
3. **Essai :**
   - ouvrir le tableau de bord du patron : le chiffre d'affaires, les dépôts et
     les retraits s'affichent ;
   - ouvrir une boutique : la carte « Paiement des retraits et banque » se
     remplit.

**Si « Chiffre indisponible » reste** une fois les index activés, ouvrir le site
sur un ordinateur, en patron. Dans la console du navigateur (F12), la ligne
`[totauxReseau] agrégat indisponible` donne l'erreur exacte. Un index manquant y
donne même le lien qui le crée.

---

## 29. Vérifier mon compte (Oxygen) : règles, cinq functions, le répertoire, le front

Spec : `docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md`.
Contrats Oxygen : liaison v8 §11 et demandes v14 §15.

**Ce que ça met en service :**
- Oxygen dépose la lecture de la CNIB du patron (`deposerLecture`) et la position
  de chaque SIM (`poserPositions`) ;
- le CRM calcule le statut « Vérifié / Non vérifié » et le rend à Oxygen ;
- les boutiques le voient dans la fiche, la liste et le formulaire de transaction ;
- la pastille « Faite par » dit si la personne était vérifiée.

**C2EGF passe en premier.** Oxygen n'appelle ces actions qu'une fois prévenu (étape 5).

**Dans cet ordre :**

1. **Les règles**, d'abord : le bloc `oxygen` d'une fiche devient écrit par le
   serveur seul. Sans elles, « Vérifié » se poserait depuis n'importe quel poste.
   ```powershell
   npx firebase deploy --only firestore:rules --project production
   ```
2. **Les cinq functions**, guillemets compris (§1), découverte allongée (§2) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:majAnnuaireClients,functions:reconstruireAnnuaireClients,functions:pointEntreeOxygen,functions:commandeSim,functions:storeTransactionCommand" --project production
   ```
   - `majAnnuaireClients` : l'annuaire reprend le bloc `oxygen`, et tient à jour
     le répertoire des numéros d'identité (`identitesClients`). Il est désormais
     réessayé après une panne ;
   - `reconstruireAnnuaireClients` : la réparation de l'annuaire. **Elle doit
     suivre** : une version ancienne, lancée un jour pour réparer, effacerait
     le bloc `oxygen` de tout l'annuaire, et toutes les caisses afficheraient
     « Non vérifié » ;
   - `pointEntreeOxygen` : les deux actions, le statut dans `lireActivite`, le
     badge de qui demande ;
   - `commandeSim` : une SIM déplacée ou retirée perd sa position ;
   - `storeTransactionCommand` : le badge de qui demande, recopié sur l'opération ;
     et le client d'une opération ne garde jamais le bloc `oxygen`, même envoyé
     par un poste resté sur l'ancien écran.
3. **Le répertoire des numéros**, une fois, quand personne ne saisit :
   ```powershell
   node scripts/remplirIdentitesClients.mjs
   ```
   D'abord le rapport. Il doit dire « Fiches qui portent déjà un bloc oxygen : 0 ».
   Ce compte se fait sur les fiches elles-mêmes. Un autre nombre veut dire qu'un
   poste en a écrit un avant les règles : à regarder avant d'aller plus loin.
   L'écriture refuse alors de partir, sauf avec `--oxygen-vu`. Puis :
   ```powershell
   $env:AKAYIS_ALLOW_IDENTITES = 'true'
   node scripts/remplirIdentitesClients.mjs --execute --allow-production
   ```
   Il demande de taper le projectId. Coût : environ 64 lectures, et une écriture
   par numéro distinct (le rapport en donne le nombre). En décembre 2026 :
   11 888, soit 60 % des 20 000 écritures gratuites du jour. Le lancer un soir,
   et pas le même jour qu'un autre gros script (rattrapage du §25). Il finit par
   « Écrits : <n> documents dans identitesClients. »

   Il pose à la fin la marque « répertoire complet » (`identitesClients/_etat`).
   **Sans elle, le serveur ne dit personne « vérifié »** : un remplissage
   interrompu se relance simplement.
4. **Le front** : d'abord fusionner `feat/verifier-compte` dans
   `feat/espace-patron`, puis le push de `feat/espace-patron`, la Preview, la
   Production. Ensuite, **recharger tous les postes caisse** : un poste resté sur
   l'ancien écran ne montre pas le badge.
5. **Prévenir Oxygen** que C2EGF est en service. **Pas avant l'étape 3** : sans le
   répertoire rempli, le serveur ne dit personne « vérifié » (il ne trouve pas la
   fiche sous son propre numéro), et un numéro déjà porté par une autre fiche
   passerait inaperçu.

**Essai, une fois Oxygen publié :** un agent scanne sa CNIB.
- Dans sa fiche, le bloc « Oxygen » montre ce qui a été lu. Le badge dit
  « Vérifié », ou « Non vérifié » avec la raison.
- Dans la liste des clients, son badge est le même.

## 30. Quatorze SIM par fiche : `commandeSim`, puis le front

Décision du 27 décembre : « lève le maximum de SIM qu'une fiche peut prendre ».
La limite passe de 10 à 14. C'est le plafond : le verrou Oxygen et les crédits
du réseau lisent la fiche et deux identifiants par SIM, et Firestore borne ces
requêtes à 30 termes (1 + 2 × 14 = 29).

**Rien ne presse.** La réunion des fiches tourne sur le poste, avec le code de la
branche : elle fait déjà des fiches de 11 à 14 SIM sans ce déploiement. Le code
en ligne les lit, les modifie et en retire une SIM sans souci ; il refuse
seulement d'en **ajouter** une au-delà de 10 (bouton grisé, ou « 10 SIM au plus
par fiche. »).

**Dans cet ordre :**

1. **`commandeSim`**, seule function qui applique la limite (ajouter une SIM,
   déplacer une SIM vers une autre fiche) :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:commandeSim" --project production
   ```
   Les autres functions qui embarquent `simsFiche.js` (`pointEntreeOxygen`,
   `listClientHistory`…) n'en lisent pas la limite : pas besoin de les redéployer.
2. **Le front** : avec le prochain push de `feat/espace-patron`, puis Preview,
   Production. Dans cet ordre, rien ne se contredit : le front d'avant grise le
   bouton à 10, le serveur accepte jusqu'à 14. Dans l'ordre inverse, la caisse
   proposerait une onzième SIM que le serveur refuserait.
3. **Prévenir Oxygen** :
   - un agent peut avoir jusqu'à 14 SIM ;
   - `poserPositions` prend toujours 10 SIM au plus par envoi : il faut deux
     envois pour une fiche de plus de 10 SIM (les positions s'ajoutent) ;
   - `lireActivite` filtre toujours sur 20 identifiants au plus : demander par
     code, ou sans filtre ;
   - un code corrigé rend caduque la position de la SIM : la renvoyer.

**Essai** : sur une fiche de 10 SIM, « Ajouter une SIM » n'est plus grisé, et la
onzième s'enregistre. À 14, le bouton se grise.

---

## 31. La saisie à la main d'une CNIB usée (contrat v10 §13) : `pointEntreeOxygen`, puis le front

Décision du 27 décembre : une CNIB usée, dont la bande ne se lit plus, se saisit
à la main dans Oxygen. Oxygen ajoute `lecture.source` (`'bande'` ou `'saisie'`) ;
une saisie échappe à `controleFaux`, tout le reste du statut s'applique. Le
journal garde la source, et le bloc Oxygen de la fiche dit « Saisie à la main
le … » au lieu de « Lue le … ».

**Rien ne casse en attendant** : Oxygen n'envoie pas `source` avant notre message
« v10 en service ». Sans `source`, tout se passe comme avant.

**Dans cet ordre :**

1. **`pointEntreeOxygen`**, la seule function qui reçoit les lectures et calcule
   le statut rendu à Oxygen :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:pointEntreeOxygen" --project production
   ```
   `annuaireClients` et `commandeSim` importent le même module, mais ne
   calculent pas le statut : pas besoin de les redéployer.
2. **Le front** : avec le prochain push de `feat/espace-patron`, puis Preview,
   Production, puis recharger les postes. La caisse recalcule le badge : sans le
   nouveau front, une saisie y paraîtrait « Non vérifié » (controleFaux) alors
   que le serveur la rend « Vérifié ».
3. **Prévenir Oxygen** : « v10 en service ». Il peut alors envoyer `source`.

**Essai** : une première saisie de patron par Oxygen. Sur la fiche, le bloc Oxygen
dit « Saisie à la main le … », et le badge suit la fiche (nom, numéro, positions).

---

## 32. La personne à prévenir et le commercial (contrat v11 §14) : règles, quatre functions, puis le front

Décisions du 27 et du 28 décembre. La fiche reçoit une **personne à prévenir**
(un nom, un numéro de 8 chiffres), recopiée du dos de la CNIB. Oxygen envoie la
sienne et, s'il est connu, le commercial qui a remis la SIM. Trois raisons
s'ajoutent au statut : `prevenirAbsent`, `prevenirDifferent`,
`commercialDifferent`. La liste et la fiche disent « Vérifié · saisie » quand la
CNIB a été tapée ; pas le formulaire de transaction.

⚠ **Une fiche sans personne à prévenir ne vérifie plus** (décision de
l'utilisateur) : chaque patron passe une fois à la boutique pour la faire ajouter.

⚠ **Oxygen passe en premier.** Son relais doit déjà connaître les trois raisons
en production (contrat §14.6, étape 1) : une raison inconnue lui rendrait le
statut illisible. Attendre sa confirmation avant l'étape 2.

**Ce déploiement contient aussi le §31** (la saisie à la main) : s'il n'est pas
encore fait, il n'y a rien à faire de plus.

**Dans cet ordre :**

1. **Les règles** : la forme exacte de la personne à prévenir.
   ```powershell
   npx firebase deploy --only firestore:rules --project production
   ```
2. **Les quatre functions** :
   ```powershell
   $env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"
   npx firebase deploy --only "functions:majAnnuaireClients,functions:reconstruireAnnuaireClients,functions:pointEntreeOxygen,functions:storeTransactionCommand" --project production
   ```
   - `majAnnuaireClients` : l'annuaire porte la personne à prévenir. **Avant le
     front** : sinon la caisse l'enregistre et ne la voit pas ;
   - `reconstruireAnnuaireClients` : la réparation de l'annuaire, qui
     l'effacerait dans une version ancienne ;
   - `pointEntreeOxygen` : les deux champs reçus, le statut ;
   - `storeTransactionCommand` : une opération ne garde jamais la personne à
     prévenir, même envoyée par un poste resté sur l'ancien écran.
3. **Le front** : push de `feat/espace-patron`, Preview, Production, puis
   recharger les postes.
4. **Prévenir Oxygen** : « v10 et v11 en service ». Il active alors l'envoi, puis
   allume « Vérifier mon compte » en dernier.

**Essai** : dans « Modifier la fiche », remplir la personne à prévenir et
enregistrer : elle se lit dans Détails, sous « La personne ». La vider des deux
côtés la retire.

---

## Ce qu'il n'y a PAS à déployer

- `firestore.rules` et `firestore.indexes.json` ne changent que si on les a
  modifiés. Les vérifier d'un `git diff` plutôt que de les redéployer par
  réflexe — et après toute modification du profil client, lancer
  `npm run check:generated`, qui dit si le bloc généré des règles a dérivé.
- L'écoute des ravitaillements encore dus (`subscribeToOpenReplenishments`)
  n'utilise **qu'un filtre d'égalité**, servi par l'index automatique de
  Firestore. Aucun index composite à déployer — et c'est pour cela qu'elle ne
  trie pas côté serveur (voir `src/services/historyService.js`).

## Ce qui est déjà neutralisé

`firebase.json` porte `"disallowLegacyRuntimeConfig": true`. Sans ce drapeau, le
CLI interroge `runtimeconfig.googleapis.com` à chaque déploiement — l'API de
l'ancien `functions.config()`, que ce dépôt n'utilise nulle part. L'appel ne
rapportait rien et faisait échouer le déploiement dès qu'il expirait, sur un
message sans rapport :

```
Error: An unexpected error has occurred.
```

---

## Quand ça échoue quand même

`firebase-debug.log`, à la racine, porte le détail de la **dernière** tentative.
Y chercher la dernière requête HTTP avant l'erreur : elle nomme presque toujours
la cause. Ne pas filtrer ce fichier à l'aveugle — c'est la fin du journal qui
porte le verdict, et un `Select-String` trop étroit l'avale.

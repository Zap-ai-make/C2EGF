# Audit C2EGF BURKINA — 14–15 septembre 2026

## Synthèse

**La base a un vrai socle de qualité. Depuis le lot critique du 16 septembre 2026, le serveur protège aussi les écritures financières du circuit boutique.** Les circuits dealer, collaborations et règlements disposaient déjà de validations, de transactions atomiques et de nombreux tests. Les écritures directes de soldes, brouillons et historiques boutique sont désormais fermées ; une commande serveur atomique applique les mouvements et leur audit.

Trois constats étaient classés **CRITIQUES** : soldes boutique arbitraires sans audit, auto-enrôlement donnant accès au fichier clients global, et suppression/recréation de brouillons partiellement réglés. Ils ont été corrigés et leurs six reproductions sur émulateur sont devenues des assertions de refus. Aucune exploitation d'un système distant n'a été effectuée.

Deux défauts fonctionnels concrets ont ensuite été fermés : l'historique de collaboration est désormais visible par la requête filtrée de la boutique, et les quatre commandes de mouvement dealer résistent aux répétitions réseau grâce à une clé d'intention atomique.

**La meilleure évolution est progressive : rendre le serveur seul responsable des mouvements financiers, terminer le pilotage par profil, puis simplifier les couches existantes.** Une réécriture globale ou une migration massive vers TypeScript n'est pas justifiée par cet audit.

### État de remédiation — lots 1, 3A, 3B, 3C, 3D, 4A et vingt-et-un sous-lots 4B exécutés

- **SEC-01 corrigé** : la nouvelle Function `storeTransactionCommand` relit l'acteur et la boutique, valide le profil C2EGF, puis écrit soldes, mouvement et audit dans une transaction. L'initialisation reste limitée à zéro et l'édition manuelle est refusée par le profil C2EGF.
- **SEC-02 corrigé** : `onboarding.selfRegistration` est un axe de profil. Il vaut `false` pour C2EGF ; les règles refusent l'auto-création de boutique/profil et l'interface ne propose plus l'inscription. Les accès passent par le gérant.
- **SEC-03 corrigé** : les écritures directes sur brouillons, historiques et soldes sont refusées. La suppression locale d'un brouillon portant des champs de règlement est aussi bloquée. L'annulation serveur est terminale, auditée et n'applique la contre-écriture qu'une fois.
- **BUG-01 / BUG-02 corrigés** : schéma d'historique canonique pour les collaborations et idempotence transactionnelle des mouvements dealer.
- **SEC-04 / SEC-05 corrigés** : profil C2EGF imposé au serveur et activité de la boutique exigée dans les règles et commandes sensibles.
- **SEC-06 à SEC-09 corrigés** : imports Excel bornés et validés, PII non persistées, en-têtes HTTP déclarés et environnements Firebase hors production fermés par défaut.
- **QUA-01 / BUG-04 / UI-01 corrigés** : erreurs temps réel remontées, réponses obsolètes ignorées et formulaires/modales accessibles.
- **BUG-03 / BUG-05 corrigés** : rapports exhaustifs au-delà de 500 lignes, historiques ordonnés avant pagination et journée métier calculée dans le fuseau du profil avec bascule à minuit.
- **PERF-01 / PERF-02 / QUA-02 / DOC-01 corrigés côté navigateur** : routes chargées à la demande, historique boutique limité à 100 lignes puis paginé explicitement, journée courante suivie séparément pour garder le tableau de bord exact, et agrégat « Dehors » calculé par une callable qui ne transmet plus les brouillons ni les données client au dealer. Le scan serveur de tous les brouillons reste un coût à matérialiser si le volume l'exige.
- **QUA-03 corrigé** : dix modules sans appelant produit, test, script ou configuration ont été retirés dans un commit local dédié et réversible. Les outils de preview et `ProtectedRoute` restent en place car ils ont des consommateurs confirmés.
- **QUA-04, profils corrigés** : les pages administrateur et dealer partagent désormais une seule présentation de profil, sans changement de contenu ni d'état vide. Les autres duplications recensées restent des lots indépendants.
- **QUA-04, pagination administrateur corrigée** : les quatre listes administrateur partagent le même bouton « Charger plus », tandis que chaque page conserve sa condition de fin et sa logique de chargement. La caractérisation vérifie curseur, attente, ajout et dernière page.
- **QUA-04, lecture des profils financiers corrigée sur cinq handlers** : une seule fonction porte la lecture et l'erreur de profil absent pour confirmation/rejet de demande et inventaire dealer. Chaque handler conserve son validateur de rôle et sa relecture autoritative dans la transaction.
- **QUA-04, profils des transferts boutique–dealer corrigés** : création, confirmation et rejet utilisent le même helper sans retirer la relecture transactionnelle. Trois caractérisations prouvent que les changements concurrents de rôle ou d'activité bloquent transfert, solde et audits.
- **QUA-04, profils des clôtures dealer corrigés** : création, confirmation et rejet utilisent le helper commun tout en conservant leurs validateurs et leurs relectures transactionnelles. Trois caractérisations couvrent désactivation, changement de boutique et retrait du rôle concurrents.
- **QUA-04, profils des règlements corrigés** : paiement et remboursement partagent la lecture et les validateurs de profil, sans changer leurs différences de refus entre prévalidation et transaction. Deux caractérisations couvrent désactivation et changement de boutique concurrents sans écriture financière.
- **QUA-04, profils des collaborations corrigés** : création, confirmation et rejet partagent la lecture validée du profil tout en conservant leurs relectures transactionnelles. Trois caractérisations couvrent désactivation et réaffectation de boutique concurrentes sans collaboration, mouvement financier ni audit indu.
- **QUA-04, profils des règlements de dette interne corrigés** : déclaration, confirmation et rejet partagent la lecture validée du profil tout en conservant leurs relectures transactionnelles. Trois caractérisations couvrent désactivation et réaffectation de boutique concurrentes sans tranche, imputation, mouvement de stock ni audit indu.
- **QUA-04, profils des compensations de dettes corrigés** : déclaration, confirmation et rejet partagent la lecture validée du profil tout en conservant leurs relectures transactionnelles. Trois caractérisations couvrent désactivation et réaffectation de boutique concurrentes sans tranche, imputation des deux dettes, miroir, mouvement de stock ni audit indu.
- **QUA-04, profils des lectures serveur corrigés** : l'annuaire de collaboration et l'agrégat des brouillons dealer partagent la lecture validée du profil. Leurs validateurs de rôle restent distincts et le lecteur transactionnel plus large de `storeTransactionCommand` reste séparé.
- **QUA-04, pagination temps réel corrigée** : les listes de ravitaillements dealer et boutique partagent désormais l'abonnement de première page, la pagination par curseur, la déduplication et les gardes contre les réponses périmées. Filtres, recherche et rendu restent propres à chaque métier.
- **QUA-04, initialisation Auth Admin corrigée** : la génération de lien de réinitialisation et la mise à jour de mot de passe partagent le chargement gardé du compte de service, l'initialisation du SDK et le traitement CLI. Le SDK reste inaccessible tant que le projet `demo-*` n'est pas validé.
- **QUA-04, résolution des projets Admin corrigée** : les gardes de reset et de restauration partagent l'extraction du `project_id` et la vérification de cohérence avec `GCLOUD_PROJECT`. Leurs autorisations d'exécution restent séparées, notamment le déverrouillage renforcé propre au reset.
- **QUA-04, rejet des dettes internes corrigé** : règlements et compensations partagent l'orchestration transactionnelle du rejet. Chaque export fixe son type de tranche ; les refus croisés et les champs d'audit propres à chaque circuit restent distincts.
- **QUA-04, socle des settlements corrigé** : paiement et remboursement partagent la relecture transactionnelle du profil et de la boutique, le contrôle d'idempotence et les champs d'audit communs. Leurs validations, impacts financiers, plafonds et règles de finalisation restent séparés.
- **QUA-04, décisions de clôture dealer corrigées** : confirmation et rejet partagent désormais la relecture transactionnelle, les contrôles de boutique et de statut, la transition terminale et le socle d'audit. Les deux handlers conservent leurs payloads autorisés ; seul le rejet valide et journalise un motif.
- **QUA-04, commandes d'inventaire dealer corrigées** : approvisionnement et diminution partagent l'authentification, la validation, l'idempotence, la transaction et l'audit. Le crédit conserve sa garde de dépassement d'entier sûr et le débit sa garde de solde insuffisant.
- **QUA-04, lecture des transferts dealer corrigée** : confirmation et rejet partagent la relecture autoritative du dealer et les contrôles du transfert en attente. Le crédit d'inventaire et du flux reste propre à la confirmation ; la restauration boutique et les deux audits restent propres au rejet.
- **QUA-04, actions de collaboration corrigées** : le détail des dettes et le panneau de collaborations partagent désormais leurs boutons d'action et leur champ de motif. Les libellés, textes d'aide, états désactivés, focus et variantes visuelles restent identiques.
- **QUA-04, confirmations de dettes internes corrigées** : règlement et compensation partagent désormais l'authentification, le payload, les deux lectures de profil, l'autorisation créancière et la validation de la tranche déclarée. Le règlement conserve l'imputation d'une dette et le mouvement éventuel de stock ; la compensation conserve l'imputation de deux dettes, le miroir et l'absence de mouvement.
- **QUA-04, décisions de collaboration corrigées** : confirmation et rejet partagent désormais la relecture transactionnelle du profil, la collaboration destinée à la fournisseuse et le contrôle de son état `pending`. Les effets financiers, la dette et l'historique restent propres à la confirmation ; le motif et la clôture sans effet financier restent propres au rejet.
- **Simplification urgente du démarrage C2EGF** : un axe front `storeWorkspace` masque temporairement les demandes dealer et les dettes internes dans la navigation boutique. Transactions ne présente plus que « Transaction client » ; Historique conserve « Transactions clients » et regroupe la consultation dealer sous « Ravitaillement ». Le pilote garde l'espace complet, les routes et les capacités serveur restent disponibles pour une réactivation par profil.
- Branches locales : `codex/audit-critical-remediation` (commit `99e25b5`), `codex/audit-important-business` (`a66250e`), `codex/audit-important-security` (`49ffeb3`), `codex/audit-important-data-ops` (`ca34881`) puis `codex/audit-history-aggregation` (`9a1bf79`, nettoyage QUA-03 `cf86162`, profils QUA-04 `e2122df`, pagination QUA-04 `7f4458c`, profils financiers QUA-04 `c574e67`, profils des transferts dealer `4e2bbf7` et `4d9253a`, profils des clôtures dealer `dac6454`, profils des règlements `5adb8e6`, profils des collaborations `0ca48a8`, profils des règlements de dette `2aaa867`, profils des compensations `b37566a`, profils des lectures serveur `9f21318`, pagination temps réel `5622f52`, Auth Admin `0ee0413`, résolution des projets Admin `6c47539`, rejet des dettes internes `5382230`, socle des settlements `a8106ff`, décisions de clôture dealer `00682ef`, commandes d'inventaire dealer `924f108`, lecture des transferts dealer `1159082`, actions de collaboration `64e615a`, confirmations de dettes internes `5aab089`, décisions de collaboration `10eea94`, simplification du parcours C2EGF `5cc9f93`). Aucun déploiement, accès à un projet réel, script administrateur destructif ou push distant.

## Périmètre, méthode et limites

- Référence Git : `b88dfbc5ad33866d829d80726b57aa7f3d6893f8` ; état de travail conservé. Des modifications dans `.claude/agents/`, ainsi que `METHODE-REFONTE-DESIGN.md` et `vercel-env.ps1`, existaient avant l'audit.
- Inventaire reproductible : **481 fichiers suivis ; 255 fichiers de code dans `src`, `functions/src`, `scripts`, `config` ; 40 638 lignes**, commentaires et lignes vides inclus. Commande : `node audit/inventory.mjs`. Détails : [INVENTORY.json](INVENTORY.json).
- Couverture : inventaire et recherches transversales sur ces domaines ; lecture approfondie des frontières de confiance, services financiers, profils, abonnements, imports, scripts administratifs et écrans concernés. Ce n'est pas une certification de lecture ligne par ligne ni un pentest de production.
- Référence méthodologique : `ADOPTION.md`, `SECURITY.md`, `ARCHITECTURE.md`, `DESIGN.md`, documentation des profils. Les anciens audits ont été confrontés au code, pas repris comme état actuel.
- L'audit initial n'ajoutait que ses pièces de travail sous `audit/`. Les lots de remédiation validés ont ensuite modifié le produit et ses dépendances. Aucun déploiement, script admin destructif ni push distant n'a été exécuté.
- Les tests utilisent exclusivement des projets `demo-*`. Les scripts de reproduction vérifient explicitement un hôte local d'émulateur. Le navigateur de QA bloque les requêtes externes et emploie une configuration Firebase fictive.
- Gravité : **CRITIQUE** = confidentialité/intégrité du CRM directement compromise ; **IMPORTANT** = défaut substantiel ou risque exploitable sous conditions ; **MINEUR** = dette sans incident actuel établi. Effort **S/M/L** relatif, pas un devis.

### Vérifications exécutées

| Contrôle | Résultat |
|---|---|
| `npm run lint` | Réussi après remédiation ; attention à son périmètre, QUA-02 |
| `npm run test:unit` | **89 fichiers, 2 448 tests réussis** |
| `npm run test:components` | **21 fichiers, 313 tests réussis** |
| Suite `vitest.firestore.config.js`, émulateur `demo-akayis-test` | **20 fichiers, 433 tests réussis** |
| Suite `vitest.functions.config.js`, émulateur `demo-akayis-test` | **12 fichiers, 326 tests réussis** |
| Suite `vitest.integration.config.js`, émulateurs `demo-akayis-test` | **2 fichiers, 42 tests réussis** |
| `npm run build` | Réussi ; bundle principal **1 207,33 kB, gzip 323,82 kB** ; chunk xlsx 499,86 kB ; précache PWA 2 449,11 KiB |
| Générateurs règles et Functions, `--client c2egf_burkina --check` | Les trois artefacts générés correspondent au profil |
| `npm run check:secrets` | Aucune signature de secret à haute confiance dans les fichiers suivis |
| `node audit/reproduce-rules.mjs` | **6 scénarios fermés** : écritures directes et auto-enrôlement refusés |
| `audit/reproduce-backend.mjs` | Preuve d'exposition initiale conservée ; fermeture vérifiée par `tc-060`, `tc-067`, `tc-070`, `tc-072` et `tc-112` |
| `node audit/scan-secrets.mjs` | **907 blobs texte Git examinés ; aucune signature détectée** |
| `node audit/visual-check.mjs` | Authentification, boutique et dealer capturés après remédiation ; vues inspectées en **1 440 px et 390 px**. Aucun lien d'auto-inscription C2EGF ne subsiste |
| Banc visuel local de la simplification C2EGF | Navigation et onglets réels inspectés en **1 440 px et 390 px**, trafic externe bloqué ; libellés attendus, rangées d'onglets sans débordement et aucune erreur console |
| `npm audit --omit=dev --audit-level=high` | **Zéro vulnérabilité connue dans le graphe de production** après mises à jour ciblées ; cela ne remplace pas les avis éditeur |

La première exécution unitaire, concurrente avec d'autres contrôles, a rencontré un timeout ; deux relances complètes passent. L'émulateur Java a d'abord échoué sur une socket locale Windows ; l'option temporaire `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=.` a permis l'exécution des suites Firestore et intégration. Le scan Git a subi un refus temporaire du contrôle d'approbation pour limite d'usage, puis a pu être exécuté après la reprise demandée.

Le scan de secrets couvre des signatures de clés privées et jetons connus dans les blobs texte atteignables de Git. Il ne couvre pas tous les mots de passe possibles, les formats inconnus, les objets Git inatteignables ou tous les fichiers locaux ignorés/non suivis. Les clés de configuration web Firebase ne sont pas assimilées à des clés privées Admin.

## 1. Sécurité et intégrité financière

### SEC-01 — Soldes boutique arbitraires, sans mouvement justificatif

**CRITIQUE · CORRIGÉ le 16 septembre 2026 · non-régression sur émulateur.**

- Localisation : [firestore.rules:549](../firestore.rules#L549), création/mise à jour à la ligne 558 ; [balanceService.js:108](../src/services/balanceService.js#L108) ; [createStoreDealerTransfer.js:67](../functions/src/storeTransfers/createStoreDealerTransfer.js#L67).
- La règle vérifie le schéma et l'appartenance à la boutique, mais pas la provenance du solde ni un mouvement lié. Un utilisateur boutique peut fixer son stock et sa liquidité à 9 000 000 sans écrire d'audit. Il peut ensuite demander un retour dealer, dont le serveur lit ce solde comme disponible. La confirmation dealer reste nécessaire : il ne s'agit pas d'un crédit automatique de son inventaire.
- `cashier.canEditBalances=false` ne protège pas cette API. La recherche de ce champ ne trouve d'ailleurs aucun consommateur dans `src` : le profil ne pilote pas réellement cette affordance, même si les écrans actuels peuvent masquer l'édition autrement.
- Correction : déplacer création, édition, annulation et initialisation des mouvements dans des commandes serveur ; y garantir soldes, autorisations et audit atomiques. Fermer ensuite les écritures directes. Ne pas simplement interdire la règle avant de migrer les appels existants.
- Test cible : édition directe refusée ; mouvement légitime accepté ; audit obligatoire ; isolation A/B ; reprise et concurrence ; initialisation à zéro.

### SEC-02 — Auto-enrôlement et accès immédiat au fichier clients global

**CRITIQUE · CORRIGÉ le 16 septembre 2026 · non-régression sur émulateur.**

- Localisation : [firestore.rules:297](../firestore.rules#L297), [firestore.rules:326](../firestore.rules#L326), [firestore.rules:341](../firestore.rules#L341), [AuthContext.jsx:129](../src/context/AuthContext.jsx#L129), `AuthSidebar.jsx` et `SignUpForm.jsx`.
- Une identité Firebase sans profil peut créer atomiquement sa boutique et son profil actif `store_admin`, puis lire `globalClients`, dont les fiches d'autres boutiques. L'interface propose cette inscription ; aucun parrainage, invitation ou validation du gérant n'est exigé par les règles. L'exploitation par un nouvel internaute dépend de l'ouverture effective de la création de comptes Auth, configuration distante non inspectée.
- Le partage du répertoire entre boutiques autorisées peut être légitime. Le problème est l'absence de contrôle d'admission au réseau, pas le partage en lui-même. Les modifications inter-boutiques de fiches ont, elles, été restreintes dans les règles actuelles.
- Correction : admission serveur par invitation/validation, état inactif par défaut, contrôle des droits de lecture après approbation. Déclarer dans le profil tout choix d'onboarding propre à un client.
- Test cible : compte Auth nouvellement créé incapable de s'accorder seul l'accès au répertoire ; boutique invitée fonctionnelle ; A ne peut pas modifier les clients de B.

### SEC-03 — Brouillon réglé supprimable/recréable ; historique réversible sans audit

**CRITIQUE · CORRIGÉ le 16 septembre 2026 · non-régression sur émulateur et tests Functions.**

- Localisation : [firestore.rules:519](../firestore.rules#L519), [firestore.rules:536](../firestore.rules#L536), [draftService.js:150](../src/services/draftService.js#L150), [historyService.js:90](../src/services/historyService.js#L90).
- Le gel des champs de règlement sur `update` est contournable : supprimer un brouillon partiellement payé est autorisé, puis le recréer au même identifiant avec un autre type, montant et client. Les sous-documents `settlements` restent présents, mais le parent a perdu sa comptabilité et sa filiation. La reproduction conserve une tranche de 40 et recrée le parent avec un autre montant/type.
- Un historique peut aussi passer de `Validée` à `Annulée`, puis revenir à `Validée`, par écritures directes de statut, sans mouvement compensatoire ni audit associé. Les transactions client utilisées dans le parcours normal ne contraignent pas un client modifié à suivre ce parcours.
- Correction : interdire la suppression des brouillons ayant engagé un règlement ; traiter les annulations au serveur avec état terminal et journal append-only. Éviter la réutilisation d'identifiants déjà réglés. Conserver les tranches et leur parent consultables.
- Test cible : supprimer/recréer un parent partiellement réglé échoue ; l'annulation autorisée ne s'applique qu'une fois et produit la contre-écriture attendue.

### SEC-04 — Profil C2EGF partiellement imposé côté serveur

**IMPORTANT · CORRIGÉ le 22 septembre 2026 · profil imposé par règles et handlers.**

- Localisation : [firestore.rules:102](../firestore.rules#L102), [firestore.rules:227](../firestore.rules#L227), [addTransactionPayment.js:30](../functions/src/settlements/addTransactionPayment.js#L30), `addTransactionRefund.js`, `config/clients/c2egf-burkina.js`.
- Les règles acceptent encore `Crédit` et des réseaux hors Orange. Les règlements utilisent une liste fixe de six méthodes. Une demande `Moov Money` est acceptée par le handler C2EGF et crédite le stock Moov, invisible dans les cartes du client. Les générateurs sont à jour : c'est leur couverture qui est incomplète, pas une dérive des fichiers générés.
- Correction : dériver types, réseaux et méthodes serveur du profil central. Prévoir explicitement le traitement des opérations historiques d'un réseau ensuite désactivé ; ne pas les rendre impossibles à solder.
- Test cible : nouvelle opération hors profil refusée sur API directe ; opérations autorisées et régularisation historique testées séparément.
- Résultat : le bloc de règles généré expose les réseaux, types et méthodes du profil C2EGF ; `validTransaction` refuse les types et réseaux désactivés. Les nouveaux paiements utilisent `STORE_PAYMENT_METHODS`. Un remboursement sur une méthode retirée reste possible uniquement si le récapitulatif historique contient encore un net suffisant sur ce réseau.

### SEC-05 — Désactiver une boutique ne révoque pas ses accès serveur

**IMPORTANT · CORRIGÉ le 22 septembre 2026 · révocation testée sur émulateur.**

- Localisation : [firestore.rules:24](../firestore.rules#L24), [firestore.rules:49](../firestore.rules#L49), [AuthContext.jsx:43](../src/context/AuthContext.jsx#L43), [dealerRequests/shared.js:173](../functions/src/dealerRequests/shared.js#L173).
- Le front vérifie `stores/{id}.active` à la connexion ; les helpers d'autorisation utilisent surtout `users/{uid}.active`. Avec une boutique inactive mais un utilisateur encore actif, une session/API directe peut toujours écrire ses soldes. Certains flux vérifient l'activité de la boutique cible, ce qui ne constitue pas une révocation globale.
- Correction : définir la sémantique de désactivation et l'imposer dans les règles et commandes sensibles, ou désactiver atomiquement tous les comptes concernés via un workflow contrôlé. Ne pas compter sur le seul blocage de l'écran de connexion.
- Test cible : token existant après désactivation, lectures et écritures A/B, règlements en cours selon politique explicite.
- Résultat : `isStoreMember` et `isStoreAdmin` exigent désormais un document boutique actif. Les commandes de transaction, règlement et transfert boutique relisent aussi cet état côté serveur. Un profil utilisateur encore actif ne conserve donc aucun accès aux données de sa boutique désactivée et ne peut plus initier de mouvement sensible.

### SEC-06 — Import Excel sur une version vulnérable et sans limite de taille

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · formats, limites et graphe npm vérifiés.**

- Localisation : `package.json` (`xlsx:^0.18.5`), version installée **0.18.5**, [excelUtils.js:341](../src/utils/excelUtils.js#L341), [excelUtils.js:384](../src/utils/excelUtils.js#L384), [historique/ActionButtons.jsx:35](../src/components/historique/ActionButtons.jsx#L35).
- Les deux imports appellent `XLSX.read()` sur le fichier fourni. La validation clients accepte extension **ou** type déclaré, sans taille maximale ; l'import historique n'applique pas cette validation. Parsing sur le thread UI et imports lancés en masse : un gros fichier peut bloquer l'interface, même sans exploiter une CVE.
- L'éditeur indique que les versions jusqu'à 0.19.2 sont affectées par une pollution de prototype et jusqu'à 0.20.1 par un ReDoS. Sources : [avis SheetJS CVE-2023-30533](https://cdn.sheetjs.com/advisories/CVE-2023-30533), [avis SheetJS CVE-2024-22363](https://cdn.sheetjs.com/advisories/CVE-2024-22363). Le chemin d'import est concerné ; un usage exclusivement export ne suffirait pas à établir le premier risque.
- Correction : choisir une version corrigée depuis une distribution officielle vérifiée, ou un remplacement ciblé ; borner taille, lignes, colonnes et volume décompressé ; valider le contenu et utiliser un worker pour le parsing si nécessaire. Ne pas lancer un `npm update` global.
- Test cible : formats valides, mauvais type réel, fichier trop gros, limites de lignes, erreur partielle, conservation des zéros initiaux. L'import historique utilise aussi `parseFloat`, à remplacer par le parseur métier après caractérisation des anciens imports.
- Résultat : SheetJS vient désormais de la distribution officielle en version 0.20.3. Les deux imports partagent la même validation : 5 Mo compressés, 50 Mo décompressés annoncés, 1 000 entrées d'archive, 1 000 lignes et 32 colonnes ; extension, MIME et signature réelle sont contrôlés avant parsing. L'import historique utilise `parseFcfaAmount` et valide toutes les lignes localement avant la première écriture ; une ligne localement invalide bloque donc le fichier entier. La vérification a aussi révélé des avis transitifs plus récents : React Router 7.18.4, Firebase 12.19.0 et deux surcharges transitives corrigées ont été appliqués séparément. `npm audit --omit=dev` retourne zéro vulnérabilité connue.

### SEC-07 — Brouillon client persistant partagé entre utilisateurs du navigateur

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · non-persistance et purge legacy testées.**

- Localisation : [ClientForm.jsx:21](../src/components/ClientForm.jsx#L21), lignes 27 et 65 ; [clientIsolation.js:15](../src/config/clientIsolation.js#L15) ; [AuthContext.jsx:213](../src/context/AuthContext.jsx#L213).
- La clé `client_form_draft` n'est préfixée que par l'instance client, pas par utilisateur/boutique. Elle conserve nom, téléphone et pièce d'identité ; la déconnexion ne la supprime pas. Sur un poste partagé, le prochain compte peut récupérer la saisie précédente. Le répertoire global ne justifie pas de partager une saisie non enregistrée.
- Correction : éviter la persistance des champs sensibles, ou isoler par compte avec durée de vie et nettoyage explicites. Examiner aussi les migrations legacy `localStorage`, qui ne portent pas d'identité d'origine vérifiée.
- Test cible : A saisit sans enregistrer, se déconnecte ; B ne récupère rien ; expiration et stockage indisponible gérés.
- Résultat : le formulaire reste uniquement en mémoire React et supprime au montage l'ancienne clé persistante. Aucun nom, téléphone ou numéro d'identité saisi n'est restauré pour le compte suivant.

### SEC-08 — Durcissement HTTP absent de la configuration Vercel

**IMPORTANT · CORRIGÉ dans la configuration le 23 septembre 2026 · site distant non déployé ni interrogé.**

- Localisation : `vercel.json`, `public/_headers`, `index.html`.
- `vercel.json` ne contient que build, sortie et rewrite. Aucun CSP ni contrôle d'encadrement n'y est défini. `_headers` porte quelques protections, mais n'est pas la configuration native d'en-têtes Vercel ; il ne faut pas présumer qu'il protège cet hébergement. La CSP manque également à cet endroit.
- Correction : configurer les en-têtes sur la cible réelle, avec les origines Firebase nécessaires et une CSP testée progressivement ; vérifier le résultat HTTP après déploiement humain. Le HTTPS/HSTS éventuellement fourni par l'hébergeur n'a pas été déclaré absent.
- Source : [configuration Vercel](https://vercel.com/docs/project-configuration/vercel-json).
- Résultat : `vercel.json` déclare CSP, HSTS, refus d'encadrement, `nosniff`, politique de référent et permissions minimales. La CSP autorise les origines Firebase nécessaires au client. Son effet distant devra être contrôlé après un déploiement humain.

### SEC-09 — Démarrage dev non fermé par défaut vis-à-vis de Firebase

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · politique fail-closed testée.**

- Localisation : [src/config/firebase.js:76](../src/config/firebase.js#L76), connexion aux émulateurs à la ligne 96.
- En dev, un flag absent/faux laisse les SDK utiliser la configuration Firebase chargée ; aucun garde n'impose `demo-*`. En build preview, `isDev` vaut faux : même le flag d'émulation ne connecte pas les SDK aux émulateurs. Le commentaire du `catch` laisse entendre qu'un émulateur absent est ignoré ; ces connecteurs ne sont pas un test de disponibilité réseau.
- Correction : mode de test explicite qui impose projet démo et hôtes locaux avant initialisation, erreur bloquante en cas d'incohérence. Distinguer preview de production et preview de QA.
- Test cible : dev/QA avec projet réel ou sans flag doit refuser de démarrer ; configuration demo valide acceptée.
- Résultat : `resolveFirebaseRuntime` bloque tout mode développement/QA sans émulateurs, tout projet ne commençant pas par `demo-` et tout hôte non local, avant l'initialisation Firebase. Les connecteurs ne masquent plus leurs erreurs. `.env.example` fournit une configuration locale cohérente et le build de production reste explicite.

### Durcissements à valider dans l'environnement réel

`functions/src/index.js:85` laisse `enforceAppCheck:false` ; aucune politique de quota par acteur n'est portée par les handlers. `maxInstances:3` borne les instances, pas les opérations autorisées ni un budget global. Prévoir App Check et limitation adaptée aux commandes sensibles après validation de la configuration client. **Ce n'est pas une preuve de contournement de l'authentification.** CORS, règles Auth, MFA, durée/révocation des sessions, sauvegardes automatiques/PITR, alertes et IAM effectifs nécessitent une vérification humaine de la configuration distante. Les scripts de backup/restauration ne prouvent pas qu'une sauvegarde planifiée fonctionne.

## 2. Défauts fonctionnels et fiabilité

### BUG-01 — La collaboration confirmée est absente de l'historique boutique

**IMPORTANT · CORRIGÉ le 22 septembre 2026 · requête réelle vérifiée sur émulateur.**

- Localisation : [confirmStoreCollaboration.js:184](../functions/src/collaborations/confirmStoreCollaboration.js#L184), [historyService.js:151](../src/services/historyService.js#L151).
- La Function écrit sous `clients/{requestingStoreId}/history` mais omet `storeId`. L'abonnement exige `where('storeId','==',activeStore.id)` : le document existe, mais la requête renvoie zéro résultat dans la reproduction.
- Correction : établir le schéma canonique d'historique et l'appliquer à cette écriture. Prévoir une reprise contrôlée des documents déjà créés. **Avant de rendre ces lignes visibles**, empêcher leur annulation financière générique : une trace de collaboration n'a pas déplacé les soldes de la demandeuse, alors que `reverseHistoryTransactionImpact` ne distingue pas `collaborationId`.
- Test cible : créer → confirmer → lire avec la requête réelle du front ; date et identité visibles ; aucune contre-écriture boutique pour une simple trace de collaboration.
- Résultat : la confirmation écrit `storeId` et `storeName`, et le test interroge réellement l'historique avec `where('storeId', '==', storeId)`. La garde serveur du lot critique refuse déjà l'annulation d'une trace portant `collaborationId`.

### BUG-02 — Reprise réseau pouvant doubler un mouvement dealer

**IMPORTANT · CORRIGÉ le 22 septembre 2026 · répétition et concurrence vérifiées.**

- Localisation : [replenishDealerInventory.js:28](../functions/src/storeTransfers/replenishDealerInventory.js#L28), `decreaseDealerInventory.js:30`, `createStoreDealerTransfer.js:29`, `createPartnerDeposit.js`.
- Une même requête d'approvisionnement de 100, appliquée deux fois, produit 200. La transaction garantit l'atomicité de chaque appel, pas l'unicité de l'intention. Si la réponse est perdue après commit, une nouvelle tentative peut doubler le mouvement. Les autres commandes citées présentent la même absence de clé à la lecture ; elles n'ont pas toutes été rejouées dynamiquement.
- Correction : identifiant stable par intention, enregistré avec acteur/payload/résultat dans la transaction. Même clé et même payload renvoient le résultat ; payload différent produit un conflit. Réutiliser le principe déjà présent pour règlements et dettes.
- Test cible : réponse perdue après commit, appels concurrents, payload modifié, nouvelle intention distincte.
- Résultat : les quatre commandes citées exigent une clé stable et écrivent un reçu atomique avec le mouvement. Une répétition identique renvoie le résultat initial, une réutilisation avec un autre payload produit `IDEMPOTENCY_CONFLICT`, et deux appels concurrents ne créent qu'un débit et une trace. Les formulaires conservent la clé après une erreur réseau tant que l'intention ne change pas.

### BUG-03 — Rapports plafonnés et historique sans ordre chronologique global

**IMPORTANT · CORRIGÉ le 24 septembre 2026 · 501 demandes et ordre des requêtes couverts.**

- Localisation : [adminService.js:369](../src/services/adminService.js#L369), ligne 450 et [ligne 524](../src/services/adminService.js#L524), [AdminReports.jsx:220](../src/pages/admin/AdminReports.jsx#L220), [ligne 313](../src/pages/admin/AdminReports.jsx#L313).
- Le rapport agrège au maximum 500 demandes. **Un avertissement existe**, mais apparaît dans le détail ; les indicateurs supérieurs présentent quand même un montant « Toutes boutiques ». Au-delà de la limite, ces indicateurs ne couvrent pas la période complète.
- Les historiques paginent sans `orderBy(createdAt)`, puis trient chaque page localement. Le tri n'est donc globalement correct qu'une fois toutes les pages chargées. La recherche est aussi limitée aux pages chargées ; `AdminHistory` l'annonce et maintient « Charger plus », ce qui évite de la qualifier de disparition silencieuse.
- Correction : agrégats serveur ou parcours paginé exhaustif pour les rapports ; ordre indexé stable avec curseur pour l'historique, après normalisation des dates legacy. Mettre l'état incomplet au niveau des totaux tant que le plafond subsiste.
- Test cible : 501+ opérations et dates volontairement décorrélées des identifiants ; comparer total et ordre attendus.
- Résultat : le rapport parcourt toutes les tranches de 500 jusqu'à épuisement et n'affiche plus de total présenté comme complet sur une tranche. Les deux historiques appliquent `orderBy(createdAt, desc)` avant le curseur ; l'index collection-group correspondant est déjà déclaré. Avant activation sur un jeu ancien réel, les documents sans `createdAt` doivent être recensés et normalisés, car Firestore les exclut d'une requête ordonnée. Aucun jeu distant n'a été lu ou migré pendant ce lot.

### BUG-04 — Une réponse ancienne peut remplacer un filtre plus récent

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · ordre inverse reproduit en test.**

- Localisation : [AdminHistory.jsx:57](../src/pages/admin/AdminHistory.jsx#L57), effets à partir de la ligne 104.
- `load` écrit `records`, curseur et état après sa promesse sans génération de requête. Si la requête A se termine après une requête B déclenchée par un nouveau filtre, les données de A peuvent s'afficher sous le filtre B. L'auth dispose déjà d'un compteur de génération pour un problème analogue.
- Correction : garde de génération/annulation, remise à zéro cohérente et pagination liée à la requête courante ; partager un petit hook seulement si plusieurs pages ont exactement le même besoin.
- Test cible : deux promesses résolues dans l'ordre inverse, puis changement de boutique pendant « Charger plus ».
- Résultat : chaque remise à zéro incrémente une génération ; seules les données, erreurs, curseurs et indicateurs de la génération active peuvent modifier l'écran. Le test résout la réponse courante avant l'ancienne et vérifie que l'ancienne reste ignorée.

### QUA-01 — Erreurs d'abonnement non transmises aux écrans

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · erreurs et timeout transmis explicitement.**

- Localisation : [firestore.js:554](../src/services/firestore.js#L554), [ClientsContext.jsx:79](../src/context/ClientsContext.jsx#L79), [transactions.jsx:92](../src/context/transactions.jsx#L92), [draftService.js:181](../src/services/draftService.js#L181), [balanceService.js:153](../src/services/balanceService.js#L153).
- Le service appelle une propriété `callback.onError` que les callbacks des contextes ne définissent pas. D'autres abonnements se contentent de logger. Un refus de permission ou une perte durable de connexion peut donc laisser un affichage vide/périmé sans état d'erreur pertinent. Le timeout du listener appelle par ailleurs `unsubscribeFromCollection(subscriptionKey)`, alors que cette méthode compare un nom de collection, pas cette clé.
- Correction : contrat explicite `{onNext,onError}` ou adoption ciblée de `resilientOnSnapshot`, déjà présent ; conserver les dernières données avec indicateur périmé, au lieu de les présenter comme actuelles.
- Test cible : snapshot refusé, reconnexion, démontage avant réponse, deuxième abonné et timeout.
- Résultat : les abonnements normalisent désormais une fonction historique ou un observateur `{onNext,onError}`. Clients, transactions, brouillons et soldes remontent les refus Firestore sans effacer les dernières données. Le timeout ferme directement la souscription identifiée par sa clé et notifie ses observateurs, au lieu d'appeler l'API par nom de collection. Les tests couvrent la propagation des erreurs des soldes et brouillons ; le démontage et le partage de listener restent couverts par les suites existantes.

### BUG-05 — Fuseau métier déclaré mais non utilisé dans plusieurs calculs

**IMPORTANT sous condition d'un poste réglé dans un autre fuseau · CORRIGÉ le 24 septembre 2026.**

- Localisation : `config/clients/_pilot.js:100`, `src/utils/formatters.js:27`, `src/hooks/useTodayTransactions.js:14`, `src/services/adminService.js:517`.
- Le profil déclare `Africa/Ouagadougou`, tandis que ces chemins utilisent le fuseau du navigateur (`toDateString`, `toLocaleDateString` sans `timeZone`, `setHours`). Près de minuit, une session sur un poste hors UTC peut classer/afficher une opération dans un autre jour métier. `useTodayTransactions` ne se réévalue pas non plus au passage de minuit si la liste reste inchangée.
- Correction : un module de dates métier alimenté par le profil, avec bornes UTC de la journée métier ; rafraîchissement temporel explicite là où l'écran reste ouvert.
- Test cible : même timestamp depuis deux fuseaux, changement de mois et passage de minuit.
- Résultat : `businessDate.js` dérive le fuseau du profil, calcule les bornes UTC y compris lors d'un changement d'heure et interprète les dates françaises stockées comme dates murales métier. Les rapports utilisent une borne de fin exclusive et le tableau de bord programme sa réévaluation au prochain minuit métier. Les formateurs partagés fixent aussi explicitement ce fuseau.

## 3. Performance, architecture et maintenance

### PERF-01 — Historique complet chargé et dédupliqué en coût quadratique

**IMPORTANT à mesure que les données croissent · CORRIGÉ côté navigateur le 24 septembre 2026 ; coût serveur résiduel documenté.**

- Localisation : `historyService.js:146`, `transactions.jsx:103`, `ClientsContext.jsx:84`, `dealerService.js:300`.
- L'abonnement historique boutique ne pose pas de limite ni période par défaut. Les contextes exécutent `filter(...findIndex(...))` sur les snapshots complets : coût O(n²), alors que les identifiants d'un snapshot Firestore sont uniques. La virtualisation du tableau réduit le DOM, pas les lectures ni ces calculs. Le dealer lit également tous les brouillons pour son rapprochement ; cet accès est une décision antérieure explicite, pas une découverte d'IDOR.
- Correction : pagination/période pour l'historique, agrégats adaptés aux tableaux de bord, `Map`/`Set` seulement là où plusieurs sources doivent réellement être fusionnées. Mesurer avec un volume réaliste avant d'ajouter une couche de cache.
- Résultat : les trois `filter(...findIndex(...))` sur snapshots uniques ont été supprimés. L'historique boutique écoute les 100 dernières lignes, expose « Charger les transactions précédentes » avec un curseur et fusionne les pages par identifiant. Une écoute limitée à la journée métier conserve les indicateurs du tableau de bord exacts au-delà de 100 opérations quotidiennes et se renouvelle à minuit. Le dealer appelle `listOutstandingDrafts` : le serveur vérifie son profil, agrège les brouillons des boutiques actives et ne renvoie que les totaux utiles ; les règles refusent désormais au dealer toute lecture directe ou `collectionGroup` des brouillons, sur deux boutiques testées. La callable parcourt encore tous les brouillons côté serveur : une vue matérialisée avec reprise/backfill serait le lot suivant si les mesures de volume montrent que ce coût devient significatif. Les historiques réels sans `createdAt` doivent toujours être recensés et normalisés avant activation, aucune donnée distante n'ayant été ouverte pendant l'audit.

### PERF-02 — Toutes les grandes routes partagent un bundle initial volumineux

**IMPORTANT pour les connexions mobiles · CORRIGÉ le 24 septembre 2026 · mesuré au build.**

- Localisation : imports statiques de `src/App.jsx`, `vite.config.js`.
- Le bundle principal minifié mesure 1 608,93 kB (429,56 kB gzip), et la PWA précache environ 2,1 MiB. `xlsx` est déjà chargé par import dynamique, bonne pratique à conserver. Les espaces admin/dealer/boutique restent importés ensemble.
- Correction : découper les routes avec `React.lazy`/`Suspense`, puis mesurer le coût réel de Recharts/Firebase et le téléchargement PWA. Vérifier le fonctionnement hors ligne avant de changer le précache ; ne pas simplement masquer l'avertissement de taille.
- Résultat : les pages boutique, admin et dealer sont chargées avec `React.lazy` sous un `Suspense` commun. Le bundle principal passe de 1 608,93 kB (429,56 kB gzip) dans la mesure initiale à 1 205,23 kB (323,23 kB gzip), soit environ 25 % de moins en taille brute. Le précache reste exhaustif (61 entrées, 2 450,09 KiB), donc les chunks de route restent disponibles hors ligne ; sa politique n'a pas été assouplie.

### QUA-02 — Les garde-fous qualité ne couvrent pas tout le dépôt

**IMPORTANT · CORRIGÉ le 24 septembre 2026.**

- Localisation : [eslint.config.js:10](../eslint.config.js#L10), `package.json`, `firebase.json`.
- Les règles ESLint recommandées ciblent `.js/.jsx`, pas `.mjs` : les scripts administratifs ne bénéficient pas de cette même analyse. `varsIgnorePattern:'^[A-Z_]'` laisse aussi passer des imports/constantes inutilisés commençant par une majuscule. Le lint ne détecte pas les fichiers inutilisés.
- Aucun hook actif de scan, pipeline `.github/.husky` ou script de porte qualité sécurité n'a été trouvé dans les chemins inspectés. Les commandes de génération `--check` existent mais ne sont pas intégrées au build ou à un `predeploy`. Des contrôles externes peuvent exister ; ils n'ont pas été inspectés.
- Correction : configuration Node pour les `.mjs`, contrôle local reproductible de secrets/dépendances/profil, puis tests de règles et build. L'outil importe moins que le contrôle effectif. Conserver un mode sans dépendance à un remote puisque ce dépôt est volontairement local.
- Résultat : ESLint couvre `.mjs` et `eslint-plugin-react` distingue les composants utilisés en JSX, ce qui a permis de retirer 19 déclarations réellement inutilisées sans réintroduire l'exception générale des majuscules. `quality:check` enchaîne artefacts générés, scan de signatures suivies, audit de dépendances, lint, tests locaux et build ; `quality:check:emulators` couvre Firestore, intégration et Functions sur `demo-*`, et `quality:check:full` réunit les deux.

### QUA-03 — Code non relié à l'application supprimé après tri

**MINEUR · CORRIGÉ le 24 septembre 2026 · commit local réversible `cf86162`.**

L'inventaire trouve 15 modules `src` non atteignables depuis `src/main.jsx`. **Ce n'est pas une liste de 15 fichiers à supprimer.**

| Catégorie | Fichiers | Décision |
|---|---|---|
| Candidats sans appelant produit trouvé | `components/historique/HistoriqueFilters.jsx`, `components/ui/WorkspaceTopbar.jsx`, `components/ui/StatCard.jsx`, `pages/admin/AdminHome.jsx`, `pages/admin/AdminStoresPlaceholder.jsx`, `utils/contextFactory.jsx` | **Supprimés** après vérification des références et tests |
| Sous-arbres devenus inaccessibles | `components/ui/DashboardCard.jsx` → `CardHeader.jsx` ; `utils/initializeApp.jsx` → `performanceMonitor.jsx` | **Supprimés ensemble** après vérification des anciens usages et configurations |
| Compatibilité encore testée | `components/auth/ProtectedRoute.jsx` | Garder jusqu'à migration explicite des tests/consommateurs de compatibilité vers `RoleGuard` |
| Outils de QA | `src/preview.jsx` et les trois `src/preview-doubles/*` | **Conserver** : `preview.html` et `scripts/lib/banc.mjs` les utilisent hors point d'entrée production |

`listAllNetworkBalances` n'a pas d'appelant trouvé dans `src` ; sa requête suspecte et son repli `[]` ne sont donc pas présentés comme un défaut d'écran actuellement utilisé. Le vieux composant `StatCard.jsx` ne doit pas être confondu avec la fonction locale du même nom dans `AdminReports.jsx`.

Les recherches sur les chemins et chaque symbole exporté n'ont trouvé aucun import statique ou dynamique, test, script, configuration ou usage métier des dix fichiers supprimés. Le lot retire 969 lignes. La référence avant suppression est le commit `fa473d3` et la restauration ciblée reste possible depuis `cf86162^`. Après suppression : lint réussi, 87 fichiers et 2 423 tests unitaires réussis, 20 fichiers et 310 tests composants réussis, build réussi, artefacts générés conformes et scan de secrets propre. Un premier lancement unitaire en parallèle a dépassé le délai de 5 secondes sur un test dealer ; ce fichier a réussi seul (32/32), puis la suite complète lancée seule a réussi (2 423/2 423).

### QUA-04 — Duplication réelle, mais plusieurs ressemblances sont intentionnelles

**MINEUR sauf divergence métier · sous-lot profils CORRIGÉ le 24 septembre 2026 · effort S/M par lot.**

L'analyse trouve **220 fenêtres identiques de 12 lignes significatives**, qui se chevauchent : **ce n'est ni un pourcentage de duplication, ni 220 blocs distincts**. Exemples vérifiés :

- `AdminProfile.jsx` / `DealerProfile.jsx` : **corrigé dans `e2122df`**. `ProfileSummary` porte la présentation commune ; chaque page conserve seulement son titre, son rôle, son identifiant de test et la lecture du profil connecté. Une caractérisation commune couvre les deux contenus et l'état non chargé. Le vrai écran dealer a été inspecté en 1 440 px et 390 px, sans débordement.
- `ChangePasswordModal.jsx` / `ForgotPasswordModal.jsx` : **déjà corrigé dans `49ffeb3`**. Les deux utilisent `Dialog`, avec libellés reliés, fermeture par Échap, piège et restitution du focus couverts par `tc-123-dialog.test.jsx`. Le constat initial n'avait pas été actualisé après le lot 3B ; aucune seconde abstraction n'a été ajoutée.
- Pagination dans `AdminClients`, `AdminDealer`, `AdminStores`, `AdminUsers` : **corrigée dans `7f4458c`**. `LoadMoreButton` porte le rendu commun ; la caractérisation de chaque page vérifie que le curseur courant est transmis, que l'attente est visible et désactivée, que les résultats sont ajoutés et que le bouton disparaît à la dernière page. Le rendu a été inspecté en 1 440 px et 390 px, sans débordement. Les états de chargement, erreur et vide restent volontairement composés dans chaque page avec les composants existants.
- Prévalidation/relecture de profil dans les handlers de confirmation/rejet et d'inventaire : **premier sous-lot corrigé dans `c574e67` pour cinq commandes** (`confirmDealerRequest`, `rejectDealerRequest`, `replenishDealerInventory`, `decreaseDealerInventory`, `createPartnerDeposit`). `readValidatedProfile` choisit seulement le lecteur — référence hors transaction ou `transaction.get` dedans — puis applique le validateur propre au rôle. Les cinq prévalidations et les cinq relectures transactionnelles restent présentes.
- Transferts boutique–dealer : **sous-lot corrigé dans `4e2bbf7` et `4d9253a` pour les trois commandes** (`createStoreDealerTransfer`, `confirmStoreDealerTransfer`, `rejectStoreDealerTransfer`). Les trois prévalidations et les trois relectures transactionnelles restent présentes. Trois tests de concurrence ajoutés à TC-067 vérifient qu'une désactivation ou un retrait du rôle entre ces lectures laisse les soldes inchangés, ne crée aucun transfert ou conserve le transfert pending, et n'écrit aucun audit. TC-067 passe avant et après chaque étape avec 37 tests au point d'arrêt ; la suite Functions complète passe avec 12 fichiers et 310 tests. Les autres handlers similaires restent hors périmètre sans audit propre.
- Clôtures dealer : **sous-lot corrigé dans `dac6454` pour trois commandes** (`createDealerClosure`, `confirmDealerClosure`, `rejectDealerClosure`). Les trois prévalidations et les trois relectures transactionnelles restent présentes. Trois tests ajoutés à TC-044 vérifient qu'une désactivation, un changement de boutique ou un retrait du rôle entre ces lectures ne crée ni ne traite une clôture et ne produit aucun audit. TC-044 passe avant et après avec 35 tests ; la suite Functions complète passe avec 12 fichiers et 309 tests. Une première exécution complète a subi un abandon transactionnel temporaire dans un test concurrent de TC-035, hors périmètre ; TC-035 isolé a réussi 46/46, puis la suite complète relancée seule a réussi 309/309.
- Règlements boutique : **sous-lot corrigé dans `5adb8e6` pour deux commandes** (`addTransactionPayment`, `addTransactionRefund`). `readValidatedProfile` porte les quatre lectures ; `profileValidation.js` conserve les refus propres à la prévalidation et à la transaction, y compris le changement de boutique. Deux tests ajoutés à TC-060 vérifient qu'une désactivation ou une réaffectation concurrente ne produit aucune écriture et n'atteint pas les lectures financières. TC-060 passe avant et après avec 52 tests ; la suite unitaire complète passe avec 89 fichiers et 2 433 tests, et la suite Functions avec 12 fichiers et 310 tests.
- Collaborations entre boutiques : **sous-lot corrigé dans `0ca48a8` pour trois commandes** (`createStoreCollaboration`, `confirmStoreCollaboration`, `rejectStoreCollaboration`). `readValidatedProfile` porte les six lectures et laisse à chaque commande son validateur de rôle et de boutique. Trois tests ajoutés à TC-112 vérifient qu'une désactivation ou une réaffectation concurrente ne crée pas la collaboration ou la conserve en attente, sans modifier le stock fournisseur, les dettes, l'historique ni les audits. TC-112 passe avant et après avec 53 tests ; la suite unitaire complète passe avec 89 fichiers et 2 433 tests, et la suite Functions avec 12 fichiers et 313 tests.
- Règlements de dette interne : **sous-lot corrigé dans `2aaa867` pour trois commandes** (`declareInternalDebtSettlement`, `confirmInternalDebtSettlement`, `rejectInternalDebtSettlement`). `readValidatedProfile` porte les six lectures sans déplacer l'ordre transactionnel, l'idempotence ni les validations de dette et de tranche. Trois tests ajoutés à TC-114 vérifient qu'une désactivation ou une réaffectation concurrente ne crée pas de tranche ou la conserve déclarée, sans imputer la dette, modifier les stocks ni écrire d'audit chez l'acteur. TC-114 passe avant et après avec 43 tests ; la suite unitaire complète passe avec 89 fichiers et 2 433 tests, et la suite Functions avec 12 fichiers et 316 tests. Un premier lancement complet s'est arrêté avec un code de processus Windows sans rapport Vitest ; la relance isolée a réussi intégralement.
- Compensations de dettes internes : **sous-lot corrigé dans `b37566a` pour trois commandes** (`declareInternalDebtCompensation`, `confirmInternalDebtCompensation`, `rejectInternalDebtCompensation`). `readValidatedProfile` porte les six lectures sans déplacer l'ordre transactionnel, l'idempotence, le plafond ni les validations de paire opposée. Trois tests ajoutés à TC-115 vérifient qu'une désactivation ou une réaffectation concurrente ne crée pas de tranche ou la conserve déclarée, sans imputer les deux dettes, créer de miroir, modifier les stocks ni écrire d'audit chez l'acteur. TC-115 passe avant et après avec 37 tests ; la suite unitaire complète passe avec 89 fichiers et 2 433 tests, et la suite Functions avec 12 fichiers et 319 tests.
- Lectures serveur sans transaction : **sous-lot corrigé dans `9f21318` pour deux callables** (`listStoreCollaborationProviders`, `listOutstandingDrafts`). Le helper commun porte les deux lectures et l'erreur de profil absent ; chaque callable conserve son validateur de rôle. Deux tests ajoutés à TC-112 et deux à TC-213 vérifient qu'un profil absent ou inactif bloque la lecture des boutiques ou brouillons. TC-112 passe avant et après avec 55 tests, TC-213 avec 7 tests ; la suite unitaire complète passe avec 89 fichiers et 2 435 tests, et la suite Functions avec 12 fichiers et 321 tests. La première passe Functions a rencontré l'abandon transactionnel temporaire déjà connu de TC-035 ; TC-035 isolé passe 46/46, puis la suite complète repasse 321/321. La recherche finale ne laisse qu'un lecteur spécifique dans `storeTransactionCommand`, qui valide aussi la boutique et accepte les membres : le fusionner affaiblirait sa frontière métier.
- Pagination temps réel des ravitaillements : **sous-lot corrigé dans `5622f52` pour deux pages** (`DealerRequests`, `StoreAdminDealerRequests`). `useRealtimePaginatedRequests` porte la première page temps réel, les pages à curseur, la fusion sans doublons, le rafraîchissement et les gardes de génération/opération. Les filtres dealer et boutique restent dans leurs pages. TC-031, TC-033 et TC-041 passent avant et après avec 165 tests ; la suite unitaire complète passe avec 89 fichiers et 2 435 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Les deux écrans réels ont été inspectés à 1 440 px et 390 px. La mesure courante passe de 170 à 154 fenêtres identiques, et cette paire de pages de 16 à 0.
- Scripts Auth Admin : **sous-lot corrigé dans `0ee0413` pour deux commandes** (`generatePasswordResetLink`, `updateAccountPassword`). `initializeGuardedAdminAuth` porte la lecture du compte de service, la validation stricte `demo-*` avant chargement du SDK et l'initialisation Auth ; son adaptateur CLI conserve les messages et codes de sortie existants. TC-042 et TC-043 passent avant avec 32 tests, puis après avec 38 tests. Les doublures prouvent que la production, une incohérence de projet, des credentials absents ou un JSON invalide n'atteignent jamais le SDK. La suite unitaire complète passe avec 89 fichiers et 2 441 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Aucun script Admin ni projet Firebase n'a été exécuté. La mesure courante passe de 154 à 144 fenêtres identiques, et cette paire de scripts de 10 à 0.
- Gardes reset/restauration : **sous-lot corrigé dans `6c47539` pour deux politiques distinctes** (`resolveResetProject`, `resolveRestoreProject`). `resolveServiceAccountProject` porte seulement l'extraction typée du `project_id` et la cohérence avec `GCLOUD_PROJECT`. La restauration continue d'exiger un compte de service et de limiter toute écriture à `demo-*`; le reset conserve son mode environnement seul, son dry-run et ses verrous de production spécifiques. TC-043 et TC-075 passent avant avec 42 tests, puis la caractérisation étendue et l'extraction passent avec 46 tests. La suite unitaire complète passe avec 89 fichiers et 2 445 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Aucun reset, restauration ou projet Firebase n'a été exécuté. La mesure courante passe de 144 à 139 fenêtres identiques, et cette paire de gardes de 7 à 0.
- Rejet des dettes internes : **sous-lot corrigé dans `5382230` pour les circuits règlement et compensation** (`rejectInternalDebtSettlement`, `rejectInternalDebtCompensation`). `rejectInternalDebtShared` porte l'authentification, la validation du payload, les deux lectures de profil, les lectures transactionnelles de dette et tranche, la transition terminale et l'audit. Deux fonctions internes nommées fixent le type attendu sans accepter ce choix depuis le client ; les messages de mauvais circuit, `method` et `oppositeDebtId` restent propres à chaque cas. Deux caractérisations ajoutées vérifient que chaque rejet refuse la tranche de l'autre circuit sans écriture. TC-114 et TC-115 passent avant et après avec 82 tests. La suite Functions complète passe avec 12 fichiers et 323 tests, les unitaires avec 89 fichiers et 2 445 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. La mesure courante passe de 139 à 108 fenêtres identiques, et cette paire de handlers de 30 à 0.
- Paiement et remboursement de transaction : **sous-lot corrigé dans `a8106ff` pour deux handlers** (`addTransactionPayment`, `addTransactionRefund`). `settlementShared` porte la relecture transactionnelle du profil, le contrôle de la boutique active, les références et snapshots communs, le conflit d'idempotence et le socle du document d'audit. Les règles de méthode autorisée, de reste dû, de net remboursable, d'impact financier, de résumé, de finalisation et de déplacement vers l'historique restent dans chaque handler. Une caractérisation ajoutée prouve qu'un remboursement est refusé avant écriture lorsque la boutique est inactive. TC-060, TC-081 et TC-082 passent avant et après avec 94 tests. La suite unitaire complète passe avec 89 fichiers et 2 446 tests, la suite Functions avec 12 fichiers et 323 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. La mesure courante passe de 108 à 87 fenêtres identiques, et cette paire de handlers de 21 à 0.
- Confirmation et rejet de clôture dealer : **sous-lot corrigé dans `00682ef` pour deux handlers** (`confirmDealerClosure`, `rejectDealerClosure`). `dealerClosureDecisionShared` porte la validation de l'identifiant, les deux lectures de profil, les contrôles transactionnels de boutique et de statut, la transition terminale et le socle d'audit. Deux fonctions internes nommées fixent la décision ; le client ne choisit pas un statut arbitraire. Les listes de champs autorisés et la validation du motif restent dans les handlers publics. Une caractérisation ajoutée garantit que l'audit de confirmation ne reçoit pas de `rejectionReason`. TC-044 passe avant et après avec 35 tests. La suite unitaire complète passe avec 89 fichiers et 2 446 tests, la suite Functions avec 12 fichiers et 323 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Une première exécution simultanée des suites navigateur et du build a saturé sept workers unitaires et sept workers composants ; les deux suites relancées isolément ont réussi intégralement. La mesure courante passe de 87 à 70 fenêtres identiques, et cette paire de handlers de 17 à 0.
- Approvisionnement et diminution de l'inventaire dealer : **sous-lot corrigé dans `924f108` pour deux handlers** (`replenishDealerInventory`, `decreaseDealerInventory`). `dealerInventoryCommandShared` porte l'authentification, la validation du payload, les deux lectures de profil, la résolution du réseau, l'idempotence, la lecture et l'écriture du solde, le reçu de commande et l'audit. Deux fonctions nommées fixent l'action et son type d'audit sans accepter ce choix depuis le client. Le calcul commun conserve deux gardes distinctes : `BALANCE_OVERFLOW` au crédit et `INSUFFICIENT_DEALER_BALANCE` au débit. Une caractérisation ajoutée vérifie le dépassement d'entier sûr sans écriture. TC-067 et TC-072 passent avant et après avec 49 tests. La suite unitaire complète passe avec 89 fichiers et 2 446 tests, la suite Functions avec 12 fichiers et 324 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. La mesure courante passe de 70 à 55 fenêtres identiques, et cette paire de handlers de 15 à 0.
- Confirmation et rejet des transferts boutique–dealer : **sous-lot corrigé dans `1159082` pour deux handlers** (`confirmStoreDealerTransfer`, `rejectStoreDealerTransfer`). `storeDealerTransferDecisionShared` porte la prévalidation du dealer, sa relecture transactionnelle, la lecture du transfert, les contrôles de destinataire et de statut, puis la validation du type, du réseau et du montant persistés. La confirmation conserve seule le crédit éventuel de stock dealer et le compteur `revenuCumul`; le rejet conserve seul la restauration boutique et ses deux audits. Deux caractérisations ajoutées vérifient qu'un montant ou un type persisté invalide ne produit aucune écriture. TC-067 passe avant et après avec 40 tests. La suite unitaire complète passe avec 89 fichiers et 2 446 tests, la suite Functions avec 12 fichiers et 326 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Les premières tentatives ont rencontré des processus d'émulateur locaux résiduels ; une instance entièrement isolée sur des ports dédiés a validé le test ciblé et la suite complète. La mesure courante passe de 55 à 42 fenêtres identiques, et cette paire de handlers de 13 à 0.
- Actions des dettes et collaborations : **sous-lot corrigé dans `64e615a` pour deux composants** (`PartnerDetails`, `CollaborationsPanel`). `ActionButton` porte les trois variantes et tous leurs états interactifs ; `RejectionReasonField` porte le label, la borne annoncée, le textarea et le texte d'aide paramétré. Les dialogues, règles de soumission, messages d'erreur et commandes métier restent dans leurs écrans. TC-124 et TC-125 passent avant et après avec 62 tests. La suite unitaire complète passe avec 89 fichiers et 2 446 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Les deux surfaces et leurs dialogues de rejet ont été inspectés à 1 440 px et 390 px, avec focus visible et sans débordement. La mesure courante passe de 42 à 35 fenêtres identiques, et cette paire de composants de 7 à 0.
- Confirmation des dettes internes : **sous-lot corrigé dans `5aab089` pour les circuits règlement et compensation** (`confirmInternalDebtSettlement`, `confirmInternalDebtCompensation`). `internalDebtConfirmationShared` porte l'authentification, le payload, la prévalidation du profil, sa relecture transactionnelle, l'autorisation de la créancière, la lecture de la tranche, l'aiguillage fixe du circuit, son état et son montant. Deux fonctions nommées fixent le circuit sans accepter ce choix depuis le client. L'imputation d'une dette avec mouvement éventuel de stock reste dans le règlement ; l'imputation atomique de deux dettes, la capacité, le miroir et les deux audits restent dans la compensation. Les refus croisés déjà caractérisés dans TC-114 et TC-115 passent avant et après avec 82 tests. La suite Functions complète passe avec 12 fichiers et 326 tests, les unitaires avec 89 fichiers et 2 446 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. Le premier lancement simultané des suites unitaires et composants a saturé sept workers dans chaque suite ; les relances isolées ont réussi intégralement. La mesure courante passe de 35 à 27 fenêtres identiques, et cette paire de handlers de 3 à 0.
- Confirmation et rejet des collaborations entre boutiques : **sous-lot corrigé dans `10eea94` pour deux handlers** (`confirmStoreCollaboration`, `rejectStoreCollaboration`). `storeCollaborationDecisionShared` porte la relecture transactionnelle du profil, la lecture de la collaboration, l'autorisation de la fournisseuse et le contrôle de l'état `pending`. La confirmation conserve seule la validation des données persistées, l'activité de la boutique, le débit du solde fournisseur, la dette, la trace d'historique et leur audit ; le rejet conserve seul le motif et sa transition sans mouvement. TC-112 passe avant et après avec 55 tests. La suite Functions complète passe avec 12 fichiers et 326 tests, les unitaires avec 89 fichiers et 2 446 tests, les composants avec 20 fichiers et 310 tests. Lint, build, artefacts générés et secrets passent. La mesure courante passe de 27 à 25 fenêtres identiques, et cette paire de handlers de 2 à 0.
- `functions/src/settlements/financialUtils.js` / `src/utils/financialImpact.js` : duplication volontaire de fonctions pures, contrôlée par `tc-081-financial-parity.test.js`. Conserver ce test ; un module partagé n'est utile que si le packaging Functions/front reste simple.
- `formatters.js` / `formatFirestoreDate.js` : affichage similaire, gardes d'entrée pas strictement identiques. `parseAmount`, `parseStrictInteger`, `parseFcfaAmount` diffèrent notamment pour espaces et types ; **ne pas les fusionner aveuglément**.

### QUA-05 — Frontières de modules encore trop larges

**MINEUR structurel · effort M par extraction motivée.**

`firestore.js` compte 1 049 lignes et mélange accès générique, cache, listeners, clients, migrations et façade financière. Des délégations `DraftService`, `HistoryService`, `BalanceService` existent déjà : partir d'elles, sans recommencer une architecture parallèle. Le contexte injecté expose beaucoup de méthodes ; privilégier une dépendance étroite par service lorsqu'un changement le justifie.

Les composants `CollaborationsPanel` (676 lignes), `TransactionForm` (639) et `StoreAdminDealerRequestDetails` (630) sont des points de vigilance, **pas des bugs à cause de leur taille**. Extraire calculs purs, orchestration asynchrone et dialogue seulement avec un besoin testable. Les longues explications dans certains fichiers pourraient devenir une courte décision documentaire, en gardant les invariants près du code.

## 4. Interface et accessibilité

### UI-01 — Formulaire client sans labels associés, anciennes modales non accessibles

**IMPORTANT · CORRIGÉ le 23 septembre 2026 · clavier, inertie et rendu mobile vérifiés.**

- Localisation : [ClientForm.jsx:132](../src/components/ClientForm.jsx#L132), [ForgotPasswordModal.jsx:96](../src/components/auth/ForgotPasswordModal.jsx#L96), [ChangePasswordModal.jsx:105](../src/components/auth/ChangePasswordModal.jsx#L105), `components/ui/Dialog.jsx`.
- Les labels du formulaire client ne portent pas de `htmlFor` et les inputs correspondants n'ont pas d'identifiant/nom accessible alternatif. Les deux anciennes modales Auth n'ont pas de rôle dialog, de piège/restauration du focus ni de gestion Échap. Le composant `Dialog` a déjà une partie de cette mécanique, mais son commentaire « fond inerte » n'est pas réalisé par un attribut `inert` : `aria-modal` ne bloque pas à lui seul les interactions DOM.
- Correction : associer les labels, migrer ces modales vers le composant commun, vérifier focus et arrière-plan inerte. S'assurer que le focus reste visible après erreurs et fermeture.
- Test cible : `getByRole`/`getByLabelText`, Tab/Shift+Tab, Échap, restauration du focus et capture mobile.
- Résultat : tous les champs client sont associés à leurs labels. Les deux modales Auth utilisent `Dialog`, avec nom/description accessibles, piège et restauration du focus, Échap et arrière-plan réellement `inert`. Une capture Playwright à 390 px confirme le rendu de la récupération de mot de passe et le focus initial sur l'adresse email.

Les thèmes et composants sémantiques existants constituent un socle utile. Quelques pages admin emploient encore des classes vertes/grises en dur plutôt que les tokens C2EGF : dette de cohérence, pas une raison de redessiner tout le CRM. Un avis sur tous les contrastes/états réels demanderait une matrice visuelle complète, distincte de quelques captures de référence.

## 5. Documentation et exploitation

### DOC-01 — Contrats de projet en retard sur la configuration de production

**IMPORTANT pour les décisions opérationnelles · CORRIGÉ le 24 septembre 2026.**

- `AGENTS.md` dit encore « aucun projet Firebase ni production ». `.firebaserc` porte `production:c2egf-b0b5a`, le profil cite ce projet et `functions/src/index.js` décrit des déploiements et quotas rencontrés. Cela prouve que les instructions ne reflètent plus la configuration locale ; l'état exact du service distant n'a pas été vérifié.
- `docs/adaptation-nouveau-client.md` conserve aussi des indications TAOFIC anciennes et présente un namespace client comme isolation générale, alors que `users`, `stores`, `globalClients` restent à la racine et les données métier sont organisées par boutique.
- Correction : remettre à jour le statut de production, le registre clients, l'isolation effective par projet, la procédure de validation des artefacts générés et les responsabilités de sauvegarde. Les anciens audits doivent être datés comme historiques ; leur phrase « aucun test / aucune Function » est désormais fausse pour le code actuel.
- Aucun projet Firebase réel n'a été contacté pour cet audit ; les règles de prudence production ont été maintenues.
- Résultat : `AGENTS.md` décrit désormais l'alias C2EGF sans présumer l'état distant et active immédiatement les interdits de production. Le guide d'adaptation explique l'isolation effective par projet, les collections racine, la vérification des artefacts et la responsabilité de sauvegarde ; ses anciens identifiants TAOFIC ont été retirés de la procédure courante.

## 6. Ce qui est sain et doit être conservé

- Les contrôles de rôle côté règles et handlers ne dépendent pas seulement de l'interface ; les commandes financières relisent généralement le profil dans la transaction.
- Les opérations dealer/collaborations/dettes sont atomiques, valident les montants entiers sûrs et conservent une piste d'audit.
- Le dealer unique est recherché avec `limit(2)` pour détecter une anomalie, plutôt que choisir arbitrairement un compte.
- Les règlements partiels gèlent déjà leurs champs serveur et leur type ; le trou de suppression/recréation doit être fermé sans enlever ces protections.
- Les tests de règles A/B, de parité financière et les tests de concurrence métier existants sont une vraie base pour corriger progressivement.
- Les règles refusent par défaut les chemins non ouverts ; l'historique n'est plus directement supprimable.
- Les profils et leurs générateurs existent, avec vérification `--check` ; il faut compléter leur couverture, pas créer une seconde configuration client.
- Les scripts admin disposent de gardes de projet et de contrôles de sauvegarde ; aucun n'a été lancé contre des données réelles.
- Aucun point d'injection HTML brut, `eval` ou requête HTTP arbitraire n'a été trouvé dans les recherches ciblées de `src`. Cela ne constitue pas une preuve d'absence de toute XSS/SSRF. Les mots de passe passent par Firebase Auth ; ne pas ajouter un hachage maison dans React.

## 7. Plan de remédiation proposé

| Lot | Contenu | Critère de sortie |
|---|---|---|
| 1 — sécurité critique | SEC-01, SEC-02, SEC-03 ; caractériser avant modification, fermer les admissions non autorisées et la suppression/recréation ; migration serveur des mouvements par sous-lots | Reproductions d'exposition transformées en tests de refus ; parcours légitimes A/B conservés ; audit et concurrence vérifiés |
| 2 — autres critiques | Aucun autre critique confirmé dans ce bilan | Revoir ce lot si les vérifications d'exploitation révèlent un critique |
| 3A — importants métier | BUG-01 avec garde anti-annulation de trace, BUG-02, SEC-04, SEC-05 | ✅ Terminé : requêtes réelles, reprise réseau, concurrence, profil et révocation testés |
| 3B — importants sécurité/fiabilité | SEC-06 à SEC-09, QUA-01, BUG-04, UI-01 | ✅ Terminé : imports bornés, isolation navigateur, erreurs visibles, concurrence et modales testées |
| 3C — importants données/exploitation | BUG-03, BUG-05, PERF-02, QUA-02, DOC-01 et première réduction de PERF-01 | ✅ Terminé le 24 septembre |
| 3D — historique et agrégat dealer | Pagination visible de l'archive, exactitude du jour courant, agrégat serveur et fermeture des brouillons au dealer | ✅ Terminé le 24 septembre ; scan serveur à matérialiser seulement si les mesures le justifient |
| 4A — code non relié | QUA-03 : suppression des dix modules sans appelant confirmé | ✅ Terminé le 24 septembre ; suppression démontrée, testée et réversible par commit local |
| 4B-profils — duplication UI | QUA-04 : présentation commune des profils administrateur et dealer | ✅ Terminé le 24 septembre ; contenu, état vide et rendu responsive caractérisés |
| 4B-pagination — duplication UI | QUA-04 : bouton de page suivante commun aux quatre listes administrateur | ✅ Terminé le 24 septembre ; curseur, attente, ajout, fin et rendu responsive caractérisés |
| 4B-profils financiers — duplication serveur | QUA-04 : lecture validée du profil dans cinq handlers financiers | ✅ Terminé le 25 septembre ; refus, concurrence, idempotence et audit validés sur émulateur démo |
| 4B-profils transferts — duplication serveur | QUA-04 : lecture validée du profil dans les trois commandes boutique–dealer | ✅ Terminé le 25 septembre ; concurrence, soldes, création, statut et audits validés sur émulateur démo |
| 4B-profils clôtures — duplication serveur | QUA-04 : lecture validée du profil dans les trois commandes de clôture dealer | ✅ Terminé le 25 septembre ; concurrence, création, traitement et audits validés sur émulateur démo |
| 4B-profils règlements — duplication serveur | QUA-04 : lecture et validation du profil dans paiement et remboursement | ✅ Terminé le 25 septembre ; concurrence, refus et absence d'écriture validés |
| 4B-profils collaborations — duplication serveur | QUA-04 : lecture validée du profil dans les trois commandes de collaboration entre boutiques | ✅ Terminé le 25 septembre ; concurrence, statut, stock, dettes, historique et audits validés sur émulateur démo |
| 4B-profils règlements de dette — duplication serveur | QUA-04 : lecture validée du profil dans les trois commandes de règlement de dette interne | ✅ Terminé le 26 septembre ; concurrence, tranche, dette, stocks et audits validés sur émulateur démo |
| 4B-profils compensations — duplication serveur | QUA-04 : lecture validée du profil dans les trois commandes de compensation de dettes internes | ✅ Terminé le 26 septembre ; concurrence, deux dettes, miroir, stocks et audits validés sur émulateur démo |
| 4B-profils lectures — duplication serveur | QUA-04 : lecture validée du profil dans l'annuaire de collaboration et l'agrégat dealer | ✅ Terminé le 26 septembre ; absence, inactivité, rôles et non-lecture des données protégées validés |
| 4B-pagination temps réel — duplication front | QUA-04 : abonnement, curseurs et concurrence communs aux listes de ravitaillements dealer et boutique | ✅ Terminé le 27 septembre ; 165 caractérisations, suites globales et rendu bureau/mobile validés |
| 4B-Auth Admin — duplication scripts | QUA-04 : chargement gardé du compte de service et initialisation Auth communs aux deux scripts de compte | ✅ Terminé le 27 septembre ; garde avant SDK, messages CLI et absence d'accès distant validés par 38 caractérisations |
| 4B-projets Admin — duplication gardes | QUA-04 : extraction du project_id et cohérence d'environnement communes aux gardes reset/restauration | ✅ Terminé le 27 septembre ; 46 caractérisations, politiques d'exécution distinctes et absence d'accès distant validées |
| 4B-rejet dettes — duplication serveur | QUA-04 : orchestration transactionnelle commune aux rejets de règlement et de compensation | ✅ Terminé le 28 septembre ; 82 caractérisations ciblées, refus croisés, audits et suites globales validés |
| 4B-settlements — duplication serveur | QUA-04 : contexte transactionnel, idempotence et audit communs au paiement et au remboursement | ✅ Terminé le 28 septembre ; 94 caractérisations ciblées, calculs propres conservés et suites globales validées |
| 4B-décisions clôtures — duplication serveur | QUA-04 : transition transactionnelle et audit communs à la confirmation et au rejet d'une clôture dealer | ✅ Terminé le 28 septembre ; 35 caractérisations ciblées, concurrence, champs terminaux et audits validés |
| 4B-inventaire dealer — duplication serveur | QUA-04 : commande financière et audit communs à l'approvisionnement et à la diminution | ✅ Terminé le 28 septembre ; 49 caractérisations ciblées, idempotence, réseaux et bornes financières validés |
| 4B-transferts dealer — duplication serveur | QUA-04 : lecture et validation transactionnelles communes à la confirmation et au rejet | ✅ Terminé le 28 septembre ; 40 caractérisations ciblées, profils, données persistées et effets financiers validés |
| 4B-actions collaborations — duplication UI | QUA-04 : boutons d'action et champ de rejet communs aux dettes et collaborations | ✅ Terminé le 28 septembre ; 62 caractérisations ciblées et rendu bureau/mobile validés |
| 4B-confirmations dettes — duplication serveur | QUA-04 : validation et contexte transactionnel communs aux confirmations de règlement et de compensation | ✅ Terminé le 29 septembre ; 82 caractérisations ciblées, refus croisés, effets financiers distincts et suites globales validés |
| 4B-décisions collaborations — duplication serveur | QUA-04 : profil, autorisation et état communs à la confirmation et au rejet d'une collaboration | ✅ Terminé le 29 septembre ; 55 caractérisations ciblées, effets financiers distincts et suites globales validés |
| Backlog — mineurs | Reste de QUA-04, QUA-05, cohérence des tokens | Petits refactors sans changement métier, motivés par un besoin testable ; liste de reprise dans [REPRISE-APRES-URGENCE.md](REPRISE-APRES-URGENCE.md) |

Une correction de sécurité et un refactor esthétique ne doivent pas partager un lot. Toute restriction variable par client doit être nommée dans `_pilot.js`, dérivée pour les couches concernées et testée avec au moins le pilote et C2EGF. Le typage progressif/JSDoc peut renforcer les payloads et documents aux frontières ; éviter de migrer tout le dépôt avant d'avoir fermé les failles.

**Point d'arrêt ADOPTION.md : les lots 1, 3A, 3B, 3C, 3D, 4A, 4B-profils, 4B-pagination, 4B-profils financiers, 4B-profils transferts, 4B-profils clôtures, 4B-profils règlements, 4B-profils collaborations, 4B-profils règlements de dette, 4B-profils compensations, 4B-profils lectures, 4B-pagination temps réel, 4B-Auth Admin, 4B-projets Admin, 4B-rejet dettes, 4B-settlements, 4B-décisions clôtures, 4B-inventaire dealer, 4B-transferts dealer, 4B-actions collaborations, 4B-confirmations dettes et 4B-décisions collaborations sont terminés. La simplification C2EGF est terminée et testée. La normalisation d'éventuels historiques réels sans `createdAt`, la matérialisation éventuelle de l'agrégat dealer, le reste de QUA-04 et QUA-05 restent des chantiers séparés, consignés dans [REPRISE-APRES-URGENCE.md](REPRISE-APRES-URGENCE.md) ; aucun autre changement métier n'est implicite.**

## 8. Reproduction et pièces de travail

- [INVENTORY.json](INVENTORY.json) / [inventory.mjs](inventory.mjs) : métriques, import graph, fenêtres identiques.
- [SECRET-SCAN.json](SECRET-SCAN.json) / [scan-secrets.mjs](scan-secrets.mjs) : recherche de signatures Git, sans exposition des valeurs.
- [reproduce-rules.mjs](reproduce-rules.mjs) : six non-régressions de sécurité. Les assertions qui passent confirment désormais le refus des anciens chemins d'exposition.
- [reproduce-backend.mjs](reproduce-backend.mjs) : trois constats avec handlers réels.
- [visual-check.mjs](visual-check.mjs) : banc de capture avec données fictives et réseau externe bloqué.

Exemple PowerShell, depuis la racine, pour les reproductions :

```powershell
$env:JAVA_TOOL_OPTIONS='-Djdk.net.unixdomain.tmpdir=.'
firebase emulators:exec --only firestore --project demo-akayis-test 'node audit/reproduce-rules.mjs && node audit/reproduce-backend.mjs'
```

Les jeux fictifs utilisent leurs propres projets `demo-c2egf-audit-repro` et `demo-c2egf-audit-backend`, uniquement sur l'hôte d'émulateur local. Les scripts ne doivent jamais être adaptés pour viser une base réelle.

## 9. Audit de reprise — 29 octobre 2026

Branche `feat/espace-patron`, HEAD `f6d3be6`, arbre de travail conservé : `src/lib/ia/assistant.js`, `vercel.json` modifiés et `src/config/appCheck.js` non suivi (App Check de l'assistant, travail en cours, non touché). Depuis le point de reprise du 29 septembre (`e78dcc7`) : 81 commits, environ 14 800 lignes ajoutées et 2 900 retirées dans `src`, `functions/src`, `config` et `scripts`. Aucun déploiement, accès distant ni script administrateur n'a été lancé ; les suites émulateur tournent sur `demo-akayis-test`.

### Vérifications exécutées

| Contrôle | Résultat |
|---|---|
| `npm run check:generated` | Les trois artefacts correspondent au profil |
| `npm run check:secrets` | Aucune signature de secret dans les fichiers suivis |
| `npm run check:audit` | **Échec**, voir QUA-06 |
| `npm run lint` | Réussi |
| `test:unit` | **111 fichiers, 2 998 tests réussis.** Une première passe, lancée en même temps que knip et jscpd, a laissé 7 fichiers sans worker (« Timeout waiting for worker ») et rendu le code 1 malgré « 104 passed » ; ces 7 fichiers relancés seuls passent (338 tests). Lire le code de sortie, pas le résumé |
| `test:components` | **48 fichiers, 652 tests réussis** |
| Suites émulateur, `demo-akayis-test` | Intégration **2 fichiers, 42 tests réussis**. Firestore **435 tests**, Functions **463 tests** : la passe complète a rendu 7 et 1 dépassements de délai (5 s et 10 s, aucune assertion fausse) dans `dealerRequests.rules.test.js` et `tc-044`, tournant en parallèle d'autres suites ; ces deux fichiers relancés seuls passent (176 et 35 tests) |
| `npm run build` | Réussi ; bundle principal **1 320,03 kB, gzip 354,99 kB** (1 207,33 / 323,82 en septembre) ; chunk `Dashboard` 340,78 kB ; xlsx 499,86 kB |
| `node audit/inventory.mjs` | 617 fichiers suivis, 308 fichiers source, 52 747 lignes ; **41 fenêtres identiques** (25 au 29 septembre) |
| `jscpd` (8 lignes, 70 jetons) | 23 clones, 392 lignes, **0,65 %** du code source |
| `knip`, entrées déclarées (main, preview, functions, scripts, audit, tests) | 5 fichiers sans usage en production, environ 45 déclarations jamais utilisées (détail QUA-07) |

### BUG-06 — Les quatre outils de lecture de l'assistant plantent à chaque appel

**IMPORTANT · CORRIGÉ le 29 octobre 2026 · commit `c81ee38`.**

- Localisation : `src/lib/ia/outils.js` (import ligne 30 avant correction), [firestore.js:1256](../src/services/firestore.js#L1256).
- `outils.js` importe `getClients`, `getDrafts` et `getHistory` depuis le bloc `export const { … } = firestoreService`. La déstructuration détache les méthodes de leur instance : appelées seules, `this` vaut `undefined`. Reproduit sur le vrai module, Firebase simulé : `getClients => TypeError: Cannot read properties of undefined (reading 'requireActiveStore')`, et de même pour `_draftService` et `_historyService`.
- Effet : `bilanDuJour`, `chercherClient`, `creancesEnCours` et `operationsRecentes` échouent toujours. `traduirePanne` transforme l'erreur en « Je n'ai pas pu lire l'historique. », qui ressemble à une panne passagère et masque un défaut de code.
- Pourquoi les tests passent : `tc-300` ne couvre que les modules purs ; aucun test n'exécute `executerOutil` contre `firestore.js`.
- Correction : appeler `firestoreService.getClients()` (etc.) dans `outils.js`, avec un test qui exécute chaque outil de lecture sur le vrai singleton et des collections simulées. Retirer ensuite le bloc déstructuré, dans un lot distinct : ses 15 autres noms n'ont aucun appelant, et chacun lèverait la même erreur.
- Résultat : les quatre outils passent par le singleton. `tc-301` les exécute contre le vrai `firestoreService`, avec seulement le SDK Firestore simulé, et vérifie que la boutique lue est bien la boutique active. Rouge avant (5 refus « Je n'ai pas pu lire »), vert après. Le bloc déstructuré a ensuite été retiré (lot R3, `c5887c1`).

### BUG-07 — Le « bilan du jour » additionnait tout l'historique

**IMPORTANT · CORRIGÉ le 29 octobre 2026 · commit `ef38abf`.** Trouvé pendant BUG-06, qu'il suivait de près : tant qu'aucune lecture n'aboutissait, il ne pouvait pas se voir.

- La déclaration lue par le modèle promet « le point complet de la journée », mais `bilanDuJour` totalisait toute la collection `history` de la boutique. Une fois BUG-06 corrigé seul, l'assistant aurait annoncé le cumul depuis l'ouverture comme le chiffre du jour.
- Correction : le bilan reprend la journée du tableau de bord (`useTodayTransactions`) au lieu d'en écrire une seconde : date saisie dans la journée métier du profil, via `businessDate.js`. Les annulées et les lignes sans date lisible sont écartées. Les créances en cours restent toutes comptées.
- Test : `tc-301` [OJ-01] rouge avant (4 opérations au lieu de 2 : la veille à 23 h 55 et une ligne sans date comptaient), vert après ; [OJ-02] empêche le filtre de s'étendre aux créances. Suites unitaires (112 fichiers, 3 005 tests) et composants (48, 652), lint et build réussis.

### Observations sur l'assistant

**Traitées le 29 octobre 2026 · commit `a6915f4`.** Décision du responsable : un bilan frais et borné, sur la période que la personne demande (la journée par défaut ; « 10 jours », « 1 mois », « 3 mois » sinon).

- **Fraîcheur.** `getHistory`, `getDrafts` et `getClients` passent par `getCollection`, dont le cache garde 5 minutes. Les opérations de caisse passent par la callable `storeTransactionCommand`, qui n'invalide pas ce cache. Deux questions à trois minutes d'écart pouvaient donc rendre le même bilan. **Traité pour le bilan** : `getHistoryBetween` lit sans cache ; `tc-301` [OJ-04] le prouve.
- **Volume.** Chaque lecture d'historique chargeait toute la collection de la boutique. **Traité pour toute lecture avec période** : requête bornée par `createdAt`, la fenêtre de l'écoute journalière de `transactions.jsx` ; les lignes lues passent ensuite par la règle du tableau de bord (champ `date`). Une période est plafonnée à 366 jours.
- **`operations_recentes`** n'avait aucun paramètre de période. **Traité** : `jours`, même lecture bornée ; chaque réponse avec période porte `periode` (du, au), que la déclaration oblige le modèle à annoncer.
- **Restant, assumé.** Sans `jours`, `operations_recentes` lit encore tout l'historique, avec cache : c'est le comportement d'avant, gardé pour « retrouve l'opération de X » sans date. Clients et créances restent lus avec le cache de 5 minutes. Dans `assistant.js`, travail App Check non commité, `nommerLecture('bilan_du_jour')` affiche « je fais le point de la journée » même pour trois mois : à ajuster avec ce chantier.

### QUA-06 — La porte qualité ne peut plus passer : avis `re2js`

**IMPORTANT pour le processus · CORRIGÉ le 29 octobre 2026 · commit `039e2f3`.**

- `check:audit` échoue : `re2js` 2.8.6, GHSA-gg6h-894w-4m9c (high, déni de service quadratique sur lookbehind), via `firebase` → `@firebase/firestore` 4.17.2. Dépendance de production du navigateur.
- `quality:check` s'arrête donc à cette étape ; lint, tests et build ne sont plus enchaînés par lui.
- Correction : `re2js` 2.8.7 et plus corrige, dans la plage `^2.8.3` déjà déclarée par Firestore. Mettre à jour ce seul paquet dans le lockfile (`npm update re2js`), puis relancer `check:audit` et les suites. Pas de mise à jour groupée.
- Résultat : `npm update re2js` a résolu 2.9.1, la plus haute version de la plage ; c'est la seule entrée du lockfile modifiée. `quality:check` passe entièrement (unitaires 3 005, composants 652, build), l'intégration sur émulateur aussi (42 tests). Le bundle principal prend 4,9 kB (2,5 kB gzip).

### SEC-10 — Classeurs clients à la racine, ni suivis ni ignorés

**IMPORTANT préventif · CORRIGÉ le 29 octobre 2026 · commit `2e02fd8`.**

- `commerciaux/` (8 `.xlsx` et leurs `.inspect.ndjson` d'environ 600 kB chacun) et `numeros-agent/` (10 `.xlsx`) contiennent des données d'agents. Ils sont hors `.gitignore`, alors que le dépôt a un remote GitHub (`origin`). Un `git add .` les publierait.
- Vérifié : `git log --all` ne trouve aucun commit qui les contienne. Rien n'a fuité.
- Correction : les ajouter à `.gitignore`, avec `/*.xlsx` et `*.inspect.ndjson`, sur le modèle de la règle `/*.csv` déjà en place.
- Résultat : les deux dossiers, `/*.xlsx`, `/*.xls` et `*.inspect.ndjson` sont ignorés ; `git status` ne les liste plus, et `git check-ignore` confirme qu'un classeur sous `tests/` reste versionnable.

### QUA-07 — Code mort apparu ou resté depuis septembre

**MINEUR · CORRIGÉ le 29 octobre 2026 · commits `75c3344`, `c44373d`, `ac06e74`, `3d23303`, `1ef0a5d`, `e97070b`.** Chaque suppression suit la règle d'`AGENTS.md` : imports statiques et dynamiques, scripts, configuration, usage métier, tests avant et après, commit local réversible. Le constat initial ci-dessous est conservé ; le résultat suit la liste.

Fichiers sans usage en production :

| Fichier | Consommateurs | Avis |
|---|---|---|
| `src/services/adminService.js` | `tc-073`, `tc-078` seulement | Devenu orphelin avec `eb95ad2` (retrait d'`AdminClients`). Candidat à la suppression avec ses tests |
| `src/components/auth/ProtectedRoute.jsx` | `tc-026` seulement | Déjà connu (QUA-03) ; à retirer lors de la migration vers `RoleGuard` |
| `src/preview.jsx`, `src/preview-doubles/*` | `preview.html`, `scripts/lib/banc.mjs` | Outils de QA, **à conserver** |

Déclarations présentes une seule fois dans leur fichier, à leur définition, et utilisées nulle part, tests compris :

- `src/utils/chartHelpers.js` : 7 des 9 exports (`getDateFromTransaction`, `isToday`, `isThisMonth`, `calculatePercentage`, `createChartData`, `getDaysSinceDate`, `formatDateRange`).
- `src/utils/authHelpers.js` : `formatUserName`, `getDaysFromDate`, `sanitizeUserDataForDisplay`, `generateFormId`, `checkBrowserSupport`, `createLoadingState`, `getDefaultUserProfile`.
- `src/services/closureService.js` : `listDealerOwnClosures`, `listAllClosures`, `getClosureCount`. Seule `listStoreClosures` sert. Ce sont aussi les deux clones internes que relève jscpd.
- `src/constants/dashboardTheme.js` : `CHART_TEXT_COLORS`, `getColorTheme`, `calculatePercentage` (homonyme de celle de `chartHelpers.js`).
- `src/constants/collaborationConstants.js` : `DEBT_SETTLEMENT_STATUS_LABELS`, `COLLAB_DIRECTION_LABELS`, `DEBT_DIRECTION_LABELS`.
- `src/constants/workspaceTheme.js` : `getRoleAccent`, `BTN_PRIMARY`. `src/utils/helpers.js` : `getNetworkCode`, `formatTime`. `src/components/ui/ErrorBoundary.jsx` : `withErrorBoundary`. `src/constants/authMessages.js` : `GLOBAL_ROLES`. `src/constants/index.js` : `TOAST_TYPES`. `src/config/firebase.js` : `firebaseInfo`. `src/config/clientIsolation.js` : `clientIsolationInfo`.
- `functions/src/clients/historiqueClient.js` : `VARIANTES_DEPOT`, `VARIANTES_RETRAIT`.
- `scripts/lib/adminApp.mjs` : `db`, `isEmulator`, `closeAdminApp`. `scripts/lib/importChampsAgent.mjs` : ré-exports `COLONNE_INTERDITE`, `LONGUEUR_NUMERO`, `champParCle`. **Erreur de ce constat pour `adminApp.mjs`, voir le résultat.**

Utilisées par les tests seulement : `SkeletonCards` (`SkeletonList.jsx`), `LONGUEUR_CODE_AGENT` (`agentFields.js`), `retoursDe` (`ravitaillement.js`), `compterRangees` (`regroupement.js`). Environ soixante autres exports ne servent que dans leur propre fichier ou dans les tests : le mot `export` y est superflu, mais ce n'est pas du code mort, et ces exports ne justifient pas un lot.

Résultat du lot R4 :

| Commit | Retiré |
|---|---|
| `75c3344` | `adminService.js` entier, avec `tc-073` et `tc-078` qui n'existaient que pour lui. Bundle identique à l'octet : le module n'était déjà plus embarqué |
| `c44373d` | `closureService` : `listDealerOwnClosures`, `listAllClosures`, `getClosureCount`, et les imports qu'elles seules utilisaient |
| `ac06e74` | `chartHelpers` (7 fonctions) et `dashboardTheme` (`CHART_TEXT_COLORS`, `getColorTheme`, `calculatePercentage`, `LEGACY_ALIASES`) |
| `3d23303` | `authHelpers` (7 fonctions, dont `getDefaultUserProfile`, qui fabriquait un profil `store_admin` par défaut) et `GLOBAL_ROLES` |
| `1ef0a5d` | Trois tables de libellés de collaboration, `TOAST_TYPES`, `getNetworkCode`, `formatTime`, `withErrorBoundary` |
| `e97070b` | `firebaseInfo`, `clientIsolationInfo`, et `VARIANTES_DEPOT` / `VARIANTES_RETRAIT` côté Functions (leur avertissement remonte sur `plierType`) |

Mesure de sortie (`node audit/inventory.mjs`) : 307 fichiers source et 52 303 lignes, contre 308 et 52 747 ; seuls les modules déjà connus (`ProtectedRoute`, preview) restent hors du graphe de `main.jsx`. Les 41 fenêtres identiques ne bougent pas : les clones de `closureService` faisaient moins de 12 lignes. `quality:check` : unitaires 110 fichiers et 2 982 tests (les 22 de `tc-073` et `tc-078` en moins), composants 652, lint et build.

Conservé volontairement :

- **`scripts/lib/adminApp.mjs` : le constat ci-dessus était faux.** Les trois scripts d'utilisateur technique chargent le module par `await import()` dans une variable `adminMod`, puis le déstructurent ; knip ne suit pas ce chemin. Les cinq exports servent. Vérifier les imports dynamiques, comme l'exige `AGENTS.md`, a évité de casser `createTechnicalUser`, `deleteTechnicalUser` et `verifyTechnicalUser`.
- `workspaceTheme.js` (`getRoleAccent`, `ROLE_ACCENT`, `BTN_PRIMARY`) : des jetons de design, que `specs/S3-le-poste-shell-dealer.md` demande de réutiliser.
- La façade de ré-export d'`importChampsAgent.mjs` : quatre noms en trop dans des scripts qui écrivent en production, sans gain qui justifie d'y toucher.
- `ProtectedRoute.jsx`, la preview et ses doublures, pour les raisons déjà dites ; les symboles qui ne servent qu'aux tests.
- 36 doublures de test déclarent encore `firebaseInfo: {}` dans leur `vi.mock` : une clé en trop n'y casse rien.

### QUA-04 (suite) — Duplication : de 25 à 41 fenêtres

**MINEUR · effort S/M par paire.**

| Paire | Fenêtres | Avis |
|---|---|---|
| Scripts de purge clients : `arbitrerCodesAgent`, `fusionnerClients`, `relireFusions`, `lib/executerImportAgent` | 19 | Nouveau. Prélude de chargement du compte de service et de résolution du projet recopié, de la même famille que `initializeGuardedAdminAuth`. Ces scripts écrivent en production et la purge est finie : factoriser seulement s'ils resservent |
| `NavBar.jsx` / `DealerLayout.jsx` : `initiales` | (jscpd 22 l.) | **Corrigé (`dc9f008`)** : `src/utils/initiales.js`, testé par NAV-18 pour les deux barres |
| `dealerService` / `storeTransferService` | 3 | Déjà au backlog |
| `findClient` / `inspectPath` | 3 | Déjà au backlog |
| `DealerInventoryBar` / `DealerTransferForm` / `DealerTransfers` | 2 | Déjà au backlog |
| `financialUtils` / `financialImpact` ; `resetDataToZero` / `restoreFromBackup` ; `resolveAndAssertAdminProject` / `resolveServiceAccountProject` | 5 / 4 / 3 | **À conserver** (parité testée, politiques de sécurité distinctes) |
| `addTransactionPayment` / `addTransactionRefund` | (jscpd 34 l.) | Résidu du squelette d'appel aux helpers communs de `a8106ff` : conserver |

### PERF-03 — L'assistant entre dans le bundle initial

**MINEUR · effort M · mesuré le 29 octobre 2026, correction à faire après le commit d'App Check.**

- `Layout.jsx` importe `Assistant` de façon statique : `firebase/ai`, et `firebase/app-check` dans le travail en cours, sont chargés par chaque session boutique, que l'assistant s'ouvre ou non.
- Le bundle principal a pris 113 kB (31 kB gzip) depuis septembre. L'assistant est la cause probable ; ce n'est pas mesuré.
- Correction : mesurer la composition du bundle, puis charger le panneau à la demande (`lazy`) s'il pèse ce que l'on suppose.
- Mesure (build avec sourcemaps hors de `dist/`, `source-map-explorer`, arbre de travail compris) : sur 1 293,7 KiB minifiés, l'assistant en porte **83,8** : `@firebase/ai` 46,5, `@firebase/app-check` 22,2, `src/lib/ia` 15,1, sans compter `Assistant.jsx`. L'hypothèse tient. Le reste : `@firebase/firestore` 416,5, `react-dom` 171,5, `re2js` 146,5, `@firebase/auth` 121,6, le code de l'application 175,1.
- `re2js` n'explique pas la hausse : même version de Firestore (4.17.2) et de `re2js` en septembre. Il fait partie de Firestore et ne se retire pas sans changer de SDK.
- Le chargement à la demande passe par `Assistant.jsx` et `assistant.js`, au cœur du travail App Check non commité : à faire après lui, avec une capture du panneau ouvert, pour ne pas croiser deux chantiers.

### DOC-02 — `AGENTS.md` affirme que le dépôt n'a aucun remote

**MINEUR · CORRIGÉ le 29 octobre 2026 · commit `1ed4488`.** `AGENTS.md` dit « aucun remote, aucun lien avec le dépôt d'origine » et « ce dépôt n'a volontairement aucun remote ». `origin` pointe vers `github.com/Zap-ai-make/C2EGF`. L'interdit de `git push` sans demande explicite reste juste ; la description de l'état doit être corrigée.

### Point de vigilance hors constat

`src/config/appCheck.js`, non suivi, affirme qu'App Check devient obligatoire pour AI Logic le 2 novembre 2026. Ce n'est pas vérifié ici. Si c'est exact, l'assistant cessera de répondre en production tant que ce travail n'est pas commité, configuré et déployé par un humain.

### Plan de remédiation proposé

| Lot | Contenu | Critère de sortie |
|---|---|---|
| R1 | BUG-06 : `outils.js` appelle le singleton ; test qui exécute les quatre outils de lecture. BUG-07, trouvé en chemin : bilan borné à la journée | ✅ Terminé le 29 octobre (`c81ee38`, `ef38abf`) ; tests rouges puis verts, suites globales, lint et build |
| R2 | QUA-06 : `re2js` seul ; SEC-10 : `.gitignore` | ✅ Terminé le 29 octobre (`2e02fd8`, `039e2f3`) ; `quality:check` et intégration verts, classeurs ignorés |
| R3 | Retrait du bloc d'exports déstructurés de `firestore.js` | ✅ Terminé le 29 octobre (`c5887c1`) ; aucun import restant, le test de `tc-018` qui figeait le bloc est retiré, `quality:check` vert |
| R4 | QUA-07 : `adminService.js`, `closureService` et déclarations mortes, par petits commits | ✅ Terminé le 29 octobre (six commits, `75c3344` à `e97070b`) ; règle d'`AGENTS.md` appliquée, faux positif `adminApp.mjs` écarté, `quality:check` vert |
| Backlog | QUA-04 suite, PERF-03 (mesure d'abord), DOC-02 | DOC-02 corrigé (`1ed4488`) ; `initiales` factorisée (`dc9f008`) ; PERF-03 mesuré, chargement à la demande après App Check. Le reste de QUA-04 attend un besoin testable : services de transfert dealer, scripts qui écrivent en production |

## 10. Audit complet — 31 octobre 2026

Branche `feat/espace-patron`, HEAD `2165ccb`, arbre de travail conservé : aucun fichier suivi modifié. Les fichiers non suivis sont `METHODE-REFONTE-DESIGN.md`, `vercel-env.ps1` (sans aucune valeur : il lit `.env.vercel`, qui est ignoré) et des pièces de travail sous `audit/`.

Depuis l'audit de reprise (`f6d3be6`), 45 commits, dont seize de remédiation le 29 octobre. Les autres portent l'assistant (préparation d'opérations, dictée, volet, lecture de la caisse), le comptoir (client inconnu enregistré sans quitter la saisie, code agent reconnu en entier) et l'historique (retours, règlements en plusieurs moyens, retrait de « Vider les soldes »). 64 fichiers touchés dans `src`, `functions/src`, `config`, `scripts`, `firestore.rules` et `vercel.json` : 3 999 lignes ajoutées, 1 625 retirées.

Méthode d'`ADOPTION.md`, en trois passes : sécurité (`SECURITY.md` §13), cinq piliers (`ARCHITECTURE.md` §9), interface (`DESIGN.md` §14). Les frontières de confiance ont été lues en entier, en priorité le code ajouté depuis le 29 octobre ; le reste a été couvert par recherches transversales. Ce n'est ni une lecture ligne par ligne de tout le dépôt ni un pentest de production. Aucun déploiement, accès distant, écriture en production ni script administrateur. Les émulateurs ont tourné sur des projets `demo-*`, et le banc visuel avec le trafic externe bloqué.

### Synthèse

**Le socle tient.**

- **Commandes financières.** Celles relues pour cet audit (`storeTransactionCommand`, les règlements, `listClientHistory`) relisent le profil et la boutique dans leur transaction, valident chaque entrée et écrivent leur audit.
- **Règles.** Elles n'ont pas bougé depuis le 29 octobre, et leurs six reproductions restent fermées.
- **Assistant.** Il n'écrit rien sans le clic de la caissière. La commande qu'il envoie est construite par le même code que le formulaire, puis rejugée sur l'état de l'instant.
- **Hygiène.** Aucun HTML brut, aucun secret dans les fichiers suivis ni dans l'historique Git, aucun avis de dépendance haut ou critique non traité.
- **Poids.** Le bundle principal a perdu 77 kB depuis que le panneau de l'assistant arrive à la demande.

**Quatre constats importants, dont un daté** (cinq à la première rédaction, BUG-08 requalifié depuis).

- **SEC-11, action humaine.** App Check doit être appliqué (« enforce ») sur AI Logic avant le **2 novembre**. Sinon, Firebase désactive le service et l'assistant se tait.
- **BUG-08, requalifié en mineur le 2 novembre.** La première rédaction disait qu'une somme due au dealer pouvait disparaître de l'écran : c'est faux, une écoute dédiée le couvre depuis `30501f7`. Reste que l'onglet Ravitaillement et la Corbeille ne montrent que les lignes chargées, sans le dire.
- **BUG-09.** Plusieurs refus du serveur arrivent encore en « Une erreur interne s'est produite. », alors que l'historique est conçu pour afficher leur raison. Corrigé le 2 novembre (lot B1).
- **UI-03.** Le champ « Montant » de la saisie, la recherche client et deux filtres n'ont pas de nom accessible.
- **SEC-12.** Aucune décision écrite ne dit quelles données personnelles partent au modèle. Décision écrite le 2 novembre (lot C), avec SEC-13 corrigé.

Rien de critique.

### Vérifications exécutées

| Contrôle | Résultat |
|---|---|
| `npm run quality:check` | **Réussi** (code 0). Il enchaîne les sept contrôles des lignes suivantes |
| `check:generated` · `check:secrets` · `lint` | Les trois artefacts correspondent au profil · aucune signature dans les fichiers suivis · réussi |
| `check:audit` | Aucun avis haut ou critique non traité. Une exception active, documentée et datée : GHSA-m9gg-hp2v-232j (`@grpc/grpc-js`, défaut de serveur gRPC, absent du bundle navigateur) |
| `test:unit` | **120 fichiers, 3 143 tests réussis** |
| `test:components` | **53 fichiers, 685 tests réussis** |
| `npm run build` | Bundle principal **1 242,92 kB, gzip 337,86** (1 320,03 / 354,99 le 29 octobre) ; `PanneauAssistant` 135,40 kB, chargé au premier clic ; `Dashboard` 340,78 kB ; xlsx 499,86 kB |
| Intégration, `demo-akayis-test` | **2 fichiers, 42 tests réussis** |
| Functions, `demo-akayis-test` | **19 fichiers, 444 tests réussis** |
| Règles Firestore, `demo-akayis-test` | Première passe : 17 fichiers sur 20 réussis (252 tests), 7 dépassements de délai, 176 tests sautés après un délai d'initialisation dépassé. Relancés seuls, les trois fichiers butent encore sur l'initialisation à 10 s. Relancés ensemble avec des délais élargis en ligne de commande (`--hookTimeout=120000 --testTimeout=60000`) : **233 sur 233**. Les 435 tests passent ; aucune assertion fausse |
| Functions bout-en-bout, `demo-akayis-test` | Première passe : **0 sur 40**, aucune fonction chargée (QUA-09). Avec `FUNCTIONS_DISCOVERY_TIMEOUT=120` : 39 sur 40, le dernier sur un délai de hook ; `tc-045` relancé avec délais élargis : **13 sur 13** |
| `node audit/reproduce-rules.mjs` | **6 scénarios fermés** (SEC-01 à SEC-05) |
| `node audit/scan-secrets.mjs` | **1 822 blobs texte Git examinés, aucune signature** |
| `node audit/inventory.mjs` | 640 fichiers suivis, 318 fichiers source, 55 096 lignes ; **41 fenêtres identiques, inchangé**. Hors du graphe de `main.jsx`, seulement les modules connus (`ProtectedRoute`, banc et doublures) |
| `jscpd` (8 lignes, 70 jetons) | **20 clones, 325 lignes, 0,52 %** (23 et 0,65 % le 29 octobre). Tous déjà au backlog, sauf un clone interne de 9 lignes dans `outils.js` |
| `knip`, mêmes entrées que le 29 octobre | Aucun fichier mort nouveau. 46 exports signalés : 43 servent dans leur fichier ou ailleurs (le mot `export` y est superflu) ; 3 ne servent nulle part, voir QUA-07 (suite) |
| Banc visuel (`audit/captures-31-10.mjs`) | Boutique, saisie, assistant et dealer en **1 440 et 390 px** : aucun débordement horizontal, aucune erreur console, aucun bouton ni image sans nom ; **7 champs sans nom accessible** (UI-03) |
| `npm outdated` | Voir QUA-08 |

Pendant la passe, la machine (8 Go) n'avait qu'environ 0,4 Go de mémoire libre. Les dépassements de délai des suites émulateur viennent de là : relancés avec des délais plus larges, les mêmes tests passent sans changer une ligne. QUA-09 propose de fixer ces délais dans la configuration.

### SEC-11 — App Check doit être appliqué sur AI Logic avant le 2 novembre 2026

**IMPORTANT · URGENT (J-2) · action humaine, hors de portée d'un agent.** C'était le « point de vigilance hors constat » du 29 octobre ; il est vérifié.

- **L'échéance.** La documentation Firebase d'AI Logic l'annonce : à partir du **2 novembre 2026**, AI Logic n'est plus utilisable si App Check n'est pas appliqué (« enforce »). Les projets configurés avant juillet 2026 doivent l'activer eux-mêmes dans la console. Sinon, le service répond `403 PERMISSION_DENIED` : « Firebase AI Logic has been deactivated in this project ».
- **Le code est prêt** (`8341dae`, `d0e7c0a`). [appCheck.js](../src/config/appCheck.js) s'active à la première question, avec reCAPTCHA Enterprise. Sans `VITE_FIREBASE_APPCHECK_KEY` dans le build, il ne s'active pas et l'assistant se tait ; la caisse continue de fonctionner, comme le veut `docs/ia/LOT-APPCHECK.md`.
- **Ce qui est hors de portée d'un agent :**
  - la clé reCAPTCHA Enterprise et ses domaines ;
  - l'application d'App Check pour AI Logic dans la console ;
  - la variable dans Vercel, en production et en preview ;
  - un build déployé qui contient cette variable.
- **Correction** : vérifier ces quatre points avant le 2 novembre, puis poser une question à l'assistant en production. Effort S.

### BUG-08 — L'onglet Ravitaillement et la Corbeille ne montrent que les lignes chargées

**REQUALIFIÉ le 2 novembre 2026 : IMPORTANT → MINEUR · effort S à M · CORRIGÉ le même jour (lot B3, correction minimale) · commit `829fc54`.**

- **⚠ Erreur de ce constat.** La première rédaction affirmait que les livraisons encore dues disparaissaient de l'écran au-delà de cent opérations (badge, formulaire de retour, assistant). **C'est faux, et c'était déjà corrigé.** Le contexte écoute les livraisons ouvertes sans limite (`subscribeToOpenReplenishments`, `replenishmentStatus == 'open'`, [transactions.jsx:254](../src/context/transactions.jsx#L254)) et les fusionne dans `completedTransactions` ([transactions.jsx:117](../src/context/transactions.jsx#L117)). C'est le correctif `30501f7`, protégé par TC-241 [1] : « Une dette de ravitaillement sortie de la page de 100 lignes disparaissait ». L'audit avait lu la taille de la fenêtre sans lire les sources qui s'y ajoutent ; l'erreur a été vue en ouvrant le lot B3, avant d'écrire une ligne.
- **Ce qui reste vrai.** `completedTransactions` est une fenêtre : les **100** dernières lignes ([historyService.js:45](../src/services/historyService.js#L45)), plus la journée, plus les livraisons ouvertes, plus les pages chargées à la main. Deux onglets en dérivent une liste sans dire qu'elle est partielle :
  - **l'onglet Ravitaillement** ([HistoriqueArchives.jsx:330](../src/components/historique/HistoriqueArchives.jsx#L330)) montre toutes les livraisons dues, mais pas les livraisons soldées, retours et clôtures plus anciens que la fenêtre ;
  - **la Corbeille** ([useHistoriqueFilters.js:51](../src/hooks/useHistoriqueFilters.js#L51)) ne montre pas une ligne supprimée dont la saisie est plus ancienne que la fenêtre.

  Le bouton « Charger les transactions précédentes » n'existe que dans l'onglet Transactions clients ([Historique.jsx:167](../src/pages/Historique.jsx#L167)). Conséquence concrète : un retour de la semaine dernière, saisi par erreur, ne se retrouve pas dans l'onglet Ravitaillement pour être annulé, sauf à charger d'abord des pages depuis l'onglet clients. Le lot du 31 octobre, en y déplaçant les retours, a rendu le cas plus fréquent.
- **Deux corrections possibles, à choisir :**
  - **minimale, sans index** : le même bouton de chargement dans les deux onglets, avec la date jusqu'où la liste remonte. Chaque clic lit cent lignes de tout type, et peut n'ajouter aucun mouvement ;
  - **propre, avec index** : une requête paginée par onglet, `type in […]` trié par `createdAt`, et `statut == 'Supprimée'` trié par `deletedAt`. Il faut deux index composites, à déployer par un humain **avant** le site.
- **Correction retenue par le responsable : la minimale.** Les deux onglets portent le bouton de chargement de l'onglet clients, et une phrase qui dit jusqu'où la liste remonte :
  - Ravitaillement : « Mouvements depuis le JJ/MM/AAAA. Les livraisons encore dues sont toutes affichées, même plus anciennes. » ;
  - Corbeille : « Lignes saisies depuis le JJ/MM/AAAA. ».

  La date vient du contexte (`historyDepuis`) : le jour de saisie de la plus ancienne ligne chargée, lu sur `createdAt`, le champ qui ordonne les pages (`jourDeSaisie`). Elle recule à chaque clic, ce qui montre que le clic a servi même s'il n'ajoute aucun mouvement. Tout chargé : ni phrase ni bouton. L'onglet clients n'a pas bougé (TC-116). Aucun index, rien à déployer côté Firebase.
- **Tests.** TC-321 (page) était rouge avant la correction, 7 sur 8 ; il est vert après. TC-322 (contexte) échoue sans la modification du contexte et passe avec. Le banc a un nouvel espace, `?espace=historique`, capturé en 1 440 et 390 px : pas de débordement, pas de champ anonyme.

### BUG-09 — Des refus du serveur arrivent encore en « erreur interne »

**IMPORTANT · effort S · CORRIGÉ le 2 novembre 2026 (lot B1) · commit `b44c1ac`.** Même famille que le correctif `9e21312`, qui n'a traité que les soldes insuffisants.

- **Localisation.** Avant correction, [financialUtils.js](../functions/src/settlements/financialUtils.js) levait encore dix `Error` simples. [callable.js:34](../functions/src/callable.js#L34) ne laisse passer que `DealerRequestError` : tout le reste devient « Une erreur interne s'est produite. », et `storeTransactionCommand` ne les reformule pas.
- **Effet.** Une caissière qui annule une ligne que le serveur ne sait pas défaire lit une panne au lieu de la raison. Le tableau de l'historique est pourtant écrit pour afficher le refus « mot pour mot » ([HistoriqueTable.jsx:118](../src/components/historique/HistoriqueTable.jsx#L118)).
- **Portée exacte, établie au moment de corriger.** Sur les dix `Error`, quatre sont des refus qu'une ligne réelle peut atteindre :
  - un retrait validé d'un geste, écrit avant la répartition de liquidité ;
  - une ligne d'historique incomplète, par exemple un montant enregistré en texte ;
  - une ligne défaite sous une ancienne graphie (« Annulee »), que le garde exact de `refuserSiIntouchable` ne reconnaît pas ;
  - un crédit validé d'un geste, seulement pour les profils qui ouvrent le crédit (pas C2EGF).

  Les six autres (vase, montant, type inconnu) sont des contrôles défensifs que la commande valide déjà en amont : ils restent des pannes, comme TC-315 [RS-06] l'a décidé.
- **Erreur de ce constat, corrigée.** La première rédaction disait que « deux postes qui annulent la même ligne » liraient une panne. C'est faux : le bouton « Annuler » passe par `trashHistory`, dont `refuserSiIntouchable` refuse déjà une ligne défaite avec un `STORE_TRANSACTION_INVALID` lisible. Seule `cancelHistory` arrivait sans ce garde, et l'interface ne l'appelle plus (`deleteFromHistory` n'a aucun appelant). La reproduction appelait le calcul directement, sans passer par la commande.
- **Correction.** `refusMetier()` lève ces quatre refus en `DealerRequestError` `STORE_TRANSACTION_INVALID`, le mot de `refuserSiIntouchable`, sans changer leur texte. Le clone du front n'a pas à bouger : TC-081 compare les messages, qui sont inchangés.
- **Test.** TC-319 était rouge avant la correction (6 échecs sur 7 : quatre refus mal typés, et le parcours `trashHistory` → `wrapCallable` qui rendait `internal`). Il est vert après : `invalid-argument`, la raison mot pour mot, rien d'écrit. [RA-02] vérifie que les contrôles défensifs restent des pannes.
- **À redéployer :** `storeTransactionCommand`, `addTransactionPayment` et `addTransactionRefund`, qui partagent ce module.

### UI-03 — Le montant de la saisie et trois filtres n'ont pas de nom accessible

**IMPORTANT (non-négociable de `DESIGN.md`) · effort S · CORRIGÉ le 2 novembre 2026 (lot B2) · commit `817f19a`.** Relevé par le banc, aux deux largeurs. Même nature qu'UI-01, corrigé en septembre pour le formulaire client.

- « Montant (FCFA) : » ([TransactionForm.jsx:301](../src/components/transactions/TransactionForm.jsx#L301)) est un libellé visible mais non relié : ni `htmlFor` ni `id`. Le libellé « Réseau : », masqué chez C2EGF (un seul réseau), a le même défaut.
- La recherche client de la saisie ([ClientSearch.jsx:76](../src/components/transactions/ClientSearch.jsx#L76)), ainsi que la recherche et le filtre de mois de la liste des clients ([ClientsTable.jsx:86](../src/components/ClientsTable.jsx#L86)), n'ont qu'un placeholder.
- « Éléments par page » ([Pagination.jsx:53](../src/components/Pagination.jsx#L53)) n'est pas relié à sa liste.
- **Portée élargie au moment de corriger.** Le banc ne monte ni l'Historique ni le panneau de règlement. Un relevé de toutes les sources (`src/**/*.jsx`) a trouvé **13 champs** sans nom accessible dans 10 fichiers, dont six de plus que le banc :
  - au comptoir : la recherche client et les dates « Du » / « Au » de l'Historique, le montant d'une tranche de règlement (un `<p>`, pas un `<label>`), et ses boutons « − » / « + » ;
  - hors comptoir : la saisie en ligne d'un solde (`NetworkCard`), le montant d'un transfert dealer et le motif de rejet d'une clôture.
- **Correction.** Libellé visible relié par `useId` (`htmlFor`/`id`), ou `aria-label` quand l'écran n'a jamais eu de libellé visible ; « Retirer 500 FCFA » et « Ajouter 500 FCFA » sur les boutons de la tranche. Aucun changement visuel : le libellé de la tranche reste du même style, en bloc.
- **Test.** TC-320 était rouge avant la correction (6 sur 6). [CN-01] lit toutes les sources, comme TC-225 : un champ anonyme ajouté demain le fait échouer. [CN-02] à [CN-06] montent les composants et retrouvent chaque champ par son libellé (`getByLabelText`), seule preuve que le lien existe vraiment.

### SEC-12 — Aucune décision écrite sur les données personnelles qui partent au modèle

**IMPORTANT (gouvernance) · effort S · décision du responsable · DÉCIDÉ le 2 novembre 2026 (lot C) : [docs/ia/DONNEES-ENVOYEES.md](../docs/ia/DONNEES-ENVOYEES.md).**

- La feuille de route de l'assistant l'exige (`feuillederoute_assistant_ia.md`, ligne 495) : « Ajoutez une décision écrite sur ce qui part au modèle. » `docs/ia/` n'en contenait pas.
- **Ce qui part vers Google** (AI Logic, backend Agent Platform) : le prompt (nom de la caissière, boutique), la question, et les résultats des outils de lecture. Concrètement :
  - `chercher_client` renvoie le nom, le code et le numéro agent, et le **numéro personnel** de chaque fiche trouvée ([outils.js:409](../src/lib/ia/outils.js#L409)) ;
  - les créances, les opérations récentes et les cartes préparées transmettent les noms et codes des clients, avec les montants ;
  - la dictée passe par le moteur de reconnaissance du navigateur ; le modèle ne reçoit que le texte, à « Envoyer ».
- **⚠ Erreur de ce constat, corrigée.** La première rédaction disait que « le bilan transmet les montants et les noms des clients ». C'est faux : `bilan_du_jour` ne rend que des nombres et des totaux. Les noms partent par les trois outils cités ci-dessus.
- **Plus large qu'écrit, vu en ouvrant le lot.** `chercher_client` lit `globalClients` en entier, les fiches de **toutes les boutiques**, et rend aussi la boutique d'origine. C'est le cas que `docs/ia/QUESTIONS-DU-COMPTOIR.md` §2 demandait de trancher avant le lot 2 (« bloquant ») ; la case n'avait jamais été cochée, et le code avait livré le statu quo.
- **Décisions du responsable, 2 novembre 2026 :**
  - le numéro personnel continue de partir, comme la fiche le montre ;
  - la fiche d'un client d'une autre boutique part comme l'écran la montre : issue (c) du §2, la consigne « aucune information de A vers B » admet l'exception de la fiche client ;
  - SEC-13 : le navigateur ne garde plus que le texte (ci-dessous).
- **Livré.** La page `docs/ia/DONNEES-ENVOYEES.md` : vers qui, ce qui part outil par outil, ce qui ne part pas, et ce que Google en fait d'après sa documentation (pas d'entraînement ; cache de 24 h par défaut ; journalisation anti-abus jusqu'à 90 jours sur détection, sauf contrat cadre). Le §2 du dossier est coché, le README porte l'exception. TC-301 [OL-06] fige le choix : une fiche de Pissy lue depuis Gounghin arrive entière, numéro personnel compris. Aucun code de l'assistant ne change pour SEC-12.

### SEC-13 — Les conversations de l'assistant restent en clair dans le navigateur après la déconnexion

**MINEUR → IMPORTANT, requalifié le 2 novembre 2026 · effort S · CORRIGÉ le même jour (lot C) · commit `7f3b82f`.**

- [conversations.js](../src/lib/ia/conversations.js) range vingt conversations par personne et par boutique dans `localStorage`, en clair : noms, montants, réponses. La déconnexion ([AuthContext.jsx:212](../src/context/AuthContext.jsx#L212)) ne les efface pas.
- C'est voulu : c'est ce qui permet de « reprendre une conversation » (fiche 26). Et la clé porte l'uid, donc une autre caissière ne les voit pas dans l'interface. Mais quiconque ouvre les outils du navigateur sur ce poste peut les lire.
- **Plus grave qu'écrit, vu en ouvrant le lot.** La mémoire rangée avec chaque conversation était l'historique brut du SDK (`getHistory()`), **résultats d'outils compris** : jusqu'à cinquante fiches par recherche, numéros personnels et boutiques d'origine inclus. Le commentaire du module et `docs/ia/README.md` affirmaient le contraire : « ce que l'écran a montré, et rien de plus ».
- **Décision du responsable : garder le texte, pas les données brutes.** Les conversations se reprennent toujours ; la déconnexion ne les efface pas.
- **Correction.** `memoireSansDonnees` ne range que les questions et les réponses écrites : ni appel ni résultat d'outil, ni réflexion du modèle. Elle rend une mémoire que le SDK accepte à la reprise : elle commence par une question, et deux contenus du même rôle ne s'y suivent pas. Un rangement d'avant est purgé à sa relecture. Pendant la conversation, rien ne change.
- **Une alerte retirée.** L'ouverture du lot a d'abord fait craindre que la coupe à 40 contenus fasse commencer la mémoire reprise par une réponse, et casse la reprise. Le contrôle du SDK passe pourtant : il range les résultats d'outils sous le rôle « user ». Un résultat d'outil orphelin en tête de mémoire restait possible, mais un refus du serveur n'a pas été vérifié. La nouvelle mémoire supprime le cas, sans qu'il soit compté comme défaut.
- **Tests.** TC-323 était rouge avant la correction (7 sur 7) ; il est vert après. [MR-02] à [MR-04] passent la mémoire rangée au constructeur même de `ChatSession`, qui la refuserait. Depuis `firebase` 13 (3 novembre 2026), qui n'exporte plus cette classe, ils passent par `startChat`, qui fait le même contrôle. [MR-08] prouve que ce contrôle refuse encore une mémoire mal formée. TC-313 [HI-02] et TC-312 [VO-06], [VO-07] rangeaient des mémoires impossibles (sans contenu, ou commençant par le modèle) : ils emploient désormais un échange réel.

### QUA-08 — Dépendances en retard, sans avis bloquant

**MINEUR · CORRIGÉ du 2 au 3 novembre 2026 · un paquet par commit, toutes les suites à chaque fois.**

- `check:audit` passe, et l'exception `@grpc/grpc-js` a sa condition de retrait.
- **Majeures en attente** : `firebase` 12.19 → 13.1, `firebase-admin` 13.10 → 14.5 (racine et `functions/`), `vite` 7 → 8, `vitest` 4 → 5, `eslint` 9 → 10.
- **Mineures en attente** : `firebase-functions` 7.2.5 → 7.4.0 (l'émulateur le signale à chaque démarrage), React 19.1 → 19.3, `recharts`, `tailwindcss`, `lucide-react`.
- **Correction** : un paquet à la fois, avec les suites complètes à chaque fois. Commencer par `firebase-functions` ; les majeures Firebase après lecture de leurs notes de version.
- **2 novembre 2026 : `firebase-functions` 7.2.5 → 7.4.0 (`e3384b3`), seul.** Les notes de version de 7.3.0 à 7.4.0 ne touchent rien que ce code emploie : ni `timeoutSeconds`, ni CORS, ni déclencheur Auth, ni `logger/compat`.
  - **Ce qu'elles taisent :** depuis 7.3.2 (« update dependencies to close CVEs »), le SDK dépend d'**Express 5** et non plus 4. Les 54 versions qui bougent dans le lockfile en viennent toutes. Le code n'importe pas Express et n'a aucune `onRequest` ; seule la couche HTTP interne des callables change, celle qu'appelle `test:functions:e2e`.
  - **Vérifié :** `check:audit`, Functions 444 sur 444, bout-en-bout 40 sur 40.
  - **Une affirmation de ce constat non reproduite :** l'émulateur n'a signalé de version périmée ni avec la 7.2.5 ni avec la 7.4.0 sur ce poste.
  - **À savoir :** toute function redéployée part désormais avec ce SDK, y compris les trois du lot B1.
- **2 novembre 2026 : `react` et `react-dom` 19.1.1 → 19.3.1 (`df58af8`), ensemble puisqu'ils exigent la même version.** Trois paquets bougent : eux et `scheduler`. Les correctifs 19.1.x et 19.2.1 à 19.2.9 ne touchent que les Server Components, absents ici. Dans 19.2.0 et 19.3.0, ce qui pouvait nous concerner a été vérifié dans le code :
  - le format de `useId` (deux-points → trait bas) n'est lu nulle part ;
  - aucune transition ni valeur différée ;
  - les champs numériques sont contrôlés ;
  - aucune action de formulaire.

  **Vérifié :** audit, lint, unitaires, composants, build. Au banc, en `StrictMode` et en développement, 11 écrans à deux largeurs : aucune erreur ni aucun avertissement console. **Prix :** le bundle principal gagne 36,6 kB (1 280,21 kB, gzip 348,13).
- **2 et 3 novembre 2026 : `recharts` 3.2.1 → 3.10.1 (`c988d7e`), puis une seule copie d'`immer` (`01e49da`).** Seul `FluxChart.jsx` emploie `recharts`, avec un graphique en barres empilées. Il n'utilise aucune des fonctions dépréciées ou retirées entre ces versions (légende, camembert, aires, `CartesianAxis`).
  - **Mesuré au banc**, géométrie SVG avant/après : barres 1 px plus larges, effet de l'arrondi de la 3.9. Étiquettes, grille, ligne du zéro et infobulle sont identiques, et la console reste vide.
  - **Prix :** le morceau `Dashboard`, page d'accueil de la boutique, passe de 340,78 à 412,75 kB. Dans ces 72 kB, 7,6 kB venaient d'une seconde copie d'`immer` : `recharts` voulait la 11, son `@reduxjs/toolkit` 2.9 la 10.
  - **Choix du responsable : prendre, et dédoublonner.** `@reduxjs/toolkit` 2.13.0, que seul `recharts` emploie, ramène une copie unique d'`immer`. Coût final : +64 kB (+16 kB compressés).
- **3 novembre 2026 : `tailwindcss` et `@tailwindcss/vite` 4.1.13 → 4.3.3 (`f9fabf3`).** La 4.3.3 est épinglée : la 4.3.4 est parue la veille.
  - **Ce qui suit :** `lightningcss` passe aussi de 1.30.1 à 1.32.0 à la racine, puisque Tailwind l'exige exactement. C'est la bibliothèque de `scripts/compatCss.mjs`.
  - **CSS final comparé règle par règle**, après `compatCss`. Une fois normalisées l'écriture des espacements et les espaces, il reste :
    - la pile `font-sans` par défaut, que notre `body` remplace ;
    - `0` qui devient `0px` dans deux variables ;
    - `lg:px-0` déplié en deux propriétés ;
    - le focus de Firefox, qui ne touche plus les `iframe`.
  - **Au banc, au pixel près :** 21 captures sur 22 identiques. La 22e ne diffère que par l'horloge du banc.
- **3 novembre 2026 : `lucide-react` 1.34.0 → 1.66.0 (`7500b9b`).** Les 47 icônes importées ont été rendues avec les deux versions :
  - aucune ne manque, et les cinq anciens noms restent des alias ;
  - seule la coche de `CheckCircle2` est redessinée, à peine plus ample. Elle ne sert qu'au toast « Succès » ;
  - douze icônes gagnent des classes CSS, qu'aucun code ni test ne vise.

  Au banc, le rendu est identique au pixel, hors horloge du banc. Bundle principal : +3,15 kB.
- **Observation, 3 novembre : deux fois sur deux, la première passe de `check:audit` après un `npm install` a échoué** (Tailwind, puis `lucide-react`). Elle annonçait l'exception `@grpc/grpc-js` « devenue inutile ».
  - Toutes les passes suivantes l'ont trouvée active, dont six réponses brutes de `npm audit` capturées : 4 paquets signalés, l'avis présent. La cause n'est pas reproduite.
  - Le script lit une réponse qui ne contient pas l'avis comme une exception périmée. **Il échoue, ce qui est prudent, mais son message pousse à retirer une exception encore nécessaire.**
  - **Corrigé le 3 novembre 2026 (`2505186`).** La lecture du rapport sort dans `scripts/lib/analyseAudit.mjs` :
    - une sortie vide, illisible ou sans `metadata` est refusée, et jamais lue comme « aucun avis » ;
    - avant de déclarer une exception périmée, l'audit est relancé une fois, et c'est le second qui fait foi ;
    - une exception absente des deux audits est annoncée avec le nombre d'avis reçus. S'il est nul, le script ajoute qu'il faut vérifier `npm audit` à la main.

    TC-325 était rouge, puis vert. De bout en bout, une copie du script avec une fausse exception audite deux fois, puis la déclare périmée.
- **Les mineures sont faites.** Restent les majeures, chacune après lecture de ses notes.
- **3 novembre 2026 : `firebase` 12.19.0 → 13.1.0, avec `@firebase/rules-unit-testing` 6.0.0 (`b2734f4`).** Les deux montent ensemble : la 5.x exige `firebase` 12, la 6.0.0 exige la 13. La 13.1.0 est épinglée, la 13.2.0 étant parue la veille.
  - **Seul AI Logic rompt.**
    - `ChatSession` n'est plus une classe exportée. Le code ne l'employait pas, mais TC-323 si : il passe désormais par `startChat`.
    - Les parts d'un message sont maintenant typées. Le SDK déduit le type de la forme, ce qui a été lu dans son code, et [MR-09] range un historique typé à l'identique.
    - `VertexAIBackend` disparaît, mais nous employons `AgentPlatformBackend`.
  - **Vérifié :** toutes les suites, émulateurs compris : intégration, règles avec le nouveau `rules-unit-testing`, Functions et bout-en-bout. Au banc, au pixel près : identique.
  - **Prix :** +28,7 kB au total (+8,6 kB compressés), presque tout dans le bundle principal, qui porte Firestore.
  - **Vu en chemin :**
    - deux cas de TC-266 ont dépassé leur seconde une fois, sous la charge de toute la batterie. Relancés, ils passent, à 249 et 327 ms. À surveiller ;
    - `check:audit` a d'abord échoué faute de réseau (`ENOTFOUND registry.npmjs.org`). Le script corrigé l'a dit « rapport incomplet », et non plus « exception périmée ». C'est vraisemblablement la cause des deux faux signaux de la veille.
- **3 novembre 2026 : `firebase-admin` 13.10.0 → 14.5.0, à la racine et dans `functions/` (`bd4fd3d`).** La 14.5.0 a six semaines. Les notes ont été lues de 14.0.0 à 14.5.0, avec celles des majeures que la 14 entraîne : `@google-cloud/firestore` 7 → 9, `google-auth-library` 10 → 11, `gaxios` 8 et `gcp-metadata` 9.
  - **Leur seule rupture commune : Node 22 minimum.** Les Cloud Functions y sont déjà ; le prérequis du README passe de 20 à 22.
  - **Ce que la 14 retire n'est pas employé ici :**
    - l'espace de noms historique : toutes les importations passent par `firebase-admin/app`, `/auth` et `/firestore` ;
    - Instance ID ;
    - les anciens types de messagerie.
  - **La refonte des erreurs garde `auth/user-not-found`**, que six endroits des scripts comparent. C'est lu dans le code de la 14.5.0, qui fait lui-même cette comparaison.
  - **Vérifié :** toutes les suites, émulateurs compris, et le point d'entrée des functions, qui charge ses 26 exports. Le bundle navigateur est inchangé, aux mêmes empreintes : à la racine, `firebase-admin` ne sert qu'aux tests et aux scripts.
  - **Vu en chemin :**
    - **La 14 cherche le serveur de métadonnées de Google Cloud avant sa première opération, et attend son échec.** Comptez environ 3 s par processus, avec un `MetadataLookupWarning`. C'est mesuré contre la 13.10.0, sur le même émulateur : la 13 n'attend pas. Les trois suites qui emploient le SDK admin coupent cette détection par `METADATA_SERVER_DETECTION=none` (`c2bab8c`). Functions passe de 278 à 206 s, l'intégration de 185 à 122 s. En production, ce serveur existe et répond.
    - **Les scripts d'administration lancés à la main paieront ces 3 s.** Ceux qui chargent une clé par `cert()` afficheront en plus un avertissement de `google-auth-library` sur `fromJSON`, que la 14.5.0 appelle sans le neutraliser. Une sonde l'a confirmé. Sans conséquence.
    - **`functions/` compte 6 avis « moderate » après, contre 8 avant.** Avant, ils venaient tous d'un seul avis, sur `uuid`. Après, ils viennent de deux avis, sur `glob` et `minimatch`, par la chaîne `firestore-api` → `google-gax` 5 → `rimraf`. Firestore 9.4.0 fixe `firestore-api` en 0.2.x, et la correction est dans la 0.7. Aucun ne bloque `check:audit`.
  - **À savoir :** le prochain déploiement des functions part avec ce SDK.
- **3 novembre 2026 : `vite` 7.1.5 → 8.3.5, en trois commits.** Deux plugins refusaient la 8 ; ils sont d'abord montés seuls, sur `vite` 7, qu'ils acceptent encore.
  - **`@vitejs/plugin-react-swc` 4.0.1 → 4.3.3 (`b6cb4f0`).** Aucune rupture dans les notes. Il entraîne `@swc/core` 1.13.5 → 1.16.21, et le build reste identique au fichier près.
  - **`vite-plugin-pwa` 1.0.3 → 1.3.0 (`2bdf3e9`).** La 2.0.0, majeure d'un mois, est écartée. Il entraîne Workbox 7.3 → 7.4, et le Rollup de `vite` 7 passe à 4.67. Le service worker garde ses 62 entrées de précache et ses 5 routes. Dans le JS, seuls changent l'ordre des exports entre morceaux et deux simplifications équivalentes.
  - **`vite` 8.3.5 (`e8ea8da`).** Rolldown et Oxc remplacent Rollup et esbuild. La configuration n'emploie aucune des options retirées, et aucun import par défaut ne vise un paquet CommonJS.
  - **Deux cibles figées dans `vite.config.js` :**
    - la cible JS de Vite 7, que Vite 8 relève à Chrome 111 et Safari 16.4. Aujourd'hui, le JS produit est le même avec l'une ou l'autre ; la relever reste une décision ;
    - `cssTarget: 'esnext'`. Vite 8 minifie le CSS avec Lightning CSS, qui convertissait déjà les couleurs, et `compatCss` perdait ses replis `display-p3`. Désormais, Vite minifie et `compatCss` convertit, comme avant.
  - **CSS final comparé règle par règle :** 12 règles sont écrites autrement, avec des valeurs égales (`calc`, `7.0%`, arrêts de dégradé explicites, préfixes répétés).
  - **Le découpage change.** `index.html` chargeait un fichier JS de 1 310 kB ; il en charge 9, dont 7 morceaux partagés et préchargés. Le premier chargement passe de 356 à 343 kB gzip, tout le JS de 780 à 753 kB gzip. Le précache reprend les 62 entrées d'avant, plus les 7 morceaux.
  - **Vérifié :** toutes les suites, émulateurs compris, et un aller-retour Excel par le morceau `xlsx` construit. Au banc, en développement et sur un build de production du banc : identique au pixel hors horloge, console vide. Ce banc de production est nouveau, et sa méthode a été validée sur `vite` 7 : même rendu que le développement.
  - **Vu en chemin :**
    - au tout premier démarrage du serveur de développement après la mise à jour, deux écrans du banc sont restés blancs : React signale `createRoot()` appelé deux fois sur la même page. Je ne l'ai pas reproduit en deux reprises, dont une avec le cache des dépendances vidé. Cela ne touche que le développement : recharger la page suffit ;
    - dans les tests, le plugin SWC recommande `@vitejs/plugin-react`, plus rapide sous Vite 8 puisque nous n'employons aucun plugin SWC. Ce serait un changement à part.
- **3 novembre 2026 : `vitest` 4.1.9 → 5.0.5 (`b096edc`).** La 5.1.0, parue la veille, est écartée. Vitest 5 exige Node 22.12 et Vite 6.4 ou plus, ce que le projet a déjà.
  - **Les ruptures ont été cherchées dans les tests, et aucune ne s'y trouve :**
    - `vi.mock` hors du premier niveau, désormais une erreur ;
    - `.rejects` non attendu, désormais un échec. Les 82 appels de l'utilitaire `expectError` des tests Functions sont tous attendus ;
    - faux minuteurs et `Temporal`, `toThrow('')`, `test.sequential`, points d'entrée retirés, motifs `-t`.
  - **`clearMocks` vaut désormais `true`** : l'historique des appels est effacé avant chaque test. Ce défaut est gardé : tous les tests passent, donc aucun ne comptait sur des appels faits avant lui.
  - **Vérifié :** toutes les suites, émulateurs compris. Les durées sont comparables à celles de Vitest 4.
- **3 novembre 2026 : `eslint` 9.35 → 10.13.0, en deux commits.** La 10.14.0 a quatre jours.
  - **`eslint-plugin-react-hooks` 5.2.0 → 7.1.1 (`5a9a38f`), d'abord, sur ESLint 9.**
    - Depuis la 7, ses préréglages activent les règles du React Compiler : `recommended-latest` passe de 2 règles à 17. Le préréglage est donc remplacé par nos deux règles, écrites en clair, et la configuration résolue reste identique.
    - Mesuré sans l'adopter : les règles du compilateur signaleraient 48 erreurs dans 33 fichiers, dont 37 pour `set-state-in-effect`. Les adopter est une décision.
  - **`eslint` 10.13.0 et `@eslint/js` 10.0.1 (`f4fbdba`).**
    - `eslint-plugin-react` est retiré. Aucune de ses versions n'accepte ESLint 10, et il ne servait qu'à `react/jsx-uses-vars`. ESLint 10 suit lui-même les références JSX. Le témoin le montre : sous ESLint 9 sans la règle, 537 faux « inutilisé » ; sous ESLint 10 sans le plugin, aucun.
    - `no-unassigned-vars` et `preserve-caught-error` entrent dans `eslint:recommended` sans rien signaler.
    - `no-useless-assignment` y entre aussi, et relève six valeurs initiales défensives jamais lues dans les scripts des comptes techniques. Elle est désactivée : l'adopter, c'est retoucher ces scripts.
    - Lint : 566 fichiers, aucun message.
  - **À savoir :** ESLint 10 exige Node 20.19 ou 22.13 au moins, y compris dans l'éditeur. Si le lint de l'éditeur cesse de fonctionner, il faut regarder la version de Node que celui-ci emploie.
- **Toutes les majeures sont faites.** La batterie complète passe sur l'état final (`f4fbdba`) :

  | Contrôle | Résultat |
  |---|---|
  | Tests unitaires | 3 180 sur 3 180 |
  | Tests de composants | 701 sur 701 |
  | Intégration | 42 sur 42 |
  | Règles Firestore | 435 sur 435 |
  | Functions | 444 sur 444 |
  | Functions de bout en bout | 40 sur 40 |

  `check:generated`, `check:secrets`, `check:audit`, le lint et le build passent aussi.

  Trois suites possibles, chacune un choix :
  - adopter les règles du React Compiler, avec 48 signalements à traiter ;
  - activer `no-useless-assignment`, en retouchant six lignes de scripts ;
  - passer de `@vitejs/plugin-react-swc` à `@vitejs/plugin-react`, que recommande Vite 8. **Fait le 3 novembre, à la demande du responsable** (voir ci-dessous).
- **3 novembre 2026 : `@vitejs/plugin-react-swc` 4.3.3 → `@vitejs/plugin-react` 6.0.0 (`37c4088`).** La 6 n'a plus Babel : JSX et Fast Refresh passent par Oxc, intégré à Vite 8.
  - **Pourquoi la 6.0.0, épinglée exactement.** Les versions 6.0.1 à 6.2.1 déclarent une chaîne de dépendances facultatives (`@rolldown/plugin-babel` ^0.2 → `@babel/plugin-transform-runtime` ^8.0.0-rc). npm 11.11 y retient une préversion qui exige Babel 8, en conflit avec le Babel 7 de `workbox-build`, et refuse l'installation (ERESOLVE). La 6.0.0 s'arrête à `@rolldown/plugin-babel` ^0.1.7, hors de cette chaîne. Forcer l'installation par `--legacy-peer-deps` aurait laissé le conflit au prochain `npm install`, celui de Vercel compris.
  - **Ce qui manque à la 6.0.0 :** deux corrections de développement (le HMR des composants composés, `vite dev` sous `NODE_ENV=production`) et des réglages du React Compiler, que nous n'employons pas. Rien pour le build. À revoir quand `workbox-build` passera à Babel 8, ou que la chaîne sera corrigée.
  - **Vérifié :**
    - le build est identique au fichier près (mêmes 59 empreintes) : sous Vite 8, l'ancien plugin laissait déjà Oxc compiler le JSX au build ;
    - Fast Refresh est actif en développement ;
    - lint, unitaires, composants et `check:audit` passent ;
    - au banc de développement : identique au pixel hors horloge, console vide ;
    - `npm install` à vide reste stable.
  - **Vu en chemin :** TC-200-A (« affiche la position ») a dépassé une fois la limite de 5 s, à 6,7 s, pendant que la machine était saturée, la suite ayant pris 451 s au lieu de 256. Au repos, il prend 1,1 s. Seul, il passe trois fois sur trois, et la suite relancée passe entière. C'est le même phénomène que TC-266.

### QUA-09 — Les suites émulateur échouent sous charge pour une raison d'environnement

**MINEUR · effort S · CORRIGÉ le 2 novembre 2026 · commit `2a39878`.**

- **`test:functions:e2e` : 40 échecs sur 40** au premier passage. L'émulateur n'a chargé aucune fonction (« Cannot determine backend specification. Timeout after 10000 »), mais `emulators:exec` a quand même lancé les tests : tous ont reçu `functions/not-found`. C'est le piège des dix secondes de `docs/deployer-les-functions.md`, côté tests.
- **Suite Firestore.** Trois fichiers ont échoué, uniquement par dépassement de délai (initialisation à 10 s, tests à 5 s, un verrou de transaction expiré). Le premier fichier d'un émulateur froid ne charge pas ses règles en 10 s sur cette machine.
- **Correction** : fixer `FUNCTIONS_DISCOVERY_TIMEOUT` pour `test:functions:e2e`, et élargir `hookTimeout` dans `vitest.firestore.config.js`. Aucun changement de règle ni de test.
- **Fait.** `test:functions:e2e` passe par `scripts/firebaseEmulateurs.mjs`, qui pose la variable à 120 s sauf si la personne en a donné une. La bibliothèque standard suffit : pas de `cross-env`. Sous Windows, `firebase` est un `.cmd`, donc la commande passe par le shell, et le script remet les guillemets autour de la commande vitest. Délais : 120 s pour la mise en place, 60 s par test, ceux qui avaient fait passer les suites relancées à la main.
- **Vérifié** : bout-en-bout 40 sur 40, Firestore 435 sur 435, du premier coup sur le même poste.

### PERF-04 — L'historique d'un agent compte boutique par boutique

**MINEUR · effort S · MESURÉ le 2 novembre 2026 : quelques dollars par mois, correction non proposée.**

- À chaque ouverture d'un historique, [listClientHistory.js:183](../functions/src/clients/listClientHistory.js#L183) relit toute la collection `stores`, puis lance une agrégation par boutique ([ligne 224](../functions/src/clients/listClientHistory.js#L224)). La flotte visée compte 84 boutiques (`docs/ia/COUT-LECTURES.md`, banc dealer), soit environ 86 requêtes par ouverture.
- **Correction** : mesurer d'abord. Si le coût compte, borner le décompte aux boutiques présentes dans la page lue, ou ne le faire qu'à la demande.
- **Mesuré le 2 novembre 2026, par le code, pas en production.** Avec 84 boutiques :
  - **première page, environ 222 lectures facturées** : le profil (1), la page (51 au plus), les non terminées de l'agent, `stores` (84), deux comptes globaux, et un compte par boutique (84, une lecture au moins chacun). La boutique pèse 168 lectures, les trois quarts ;
  - **page suivante, environ 137 lectures** : le profil, le repère, la page, et `stores` relue (84), qui sert aux noms des lignes.

  Avec l'hypothèse de `docs/ia/COUT-LECTURES.md` (84 boutiques × 20 ouvertures par jour × 30 jours), cela fait environ 11 millions de lectures par mois. C'est l'ordre de grandeur que ce document chiffre à **quelques dollars**. La latence des 84 comptes, lancés en parallèle, ne se mesure qu'en production.
- **Décision proposée : ne pas corriger.** Le coût ne compte pas, et les deux corrections changent ce que l'écran affiche : soit des comptes par boutique limités à la page lue, soit un clic de plus. À rouvrir si une ouverture paraît lente au comptoir, ou si la facture de lectures dit autre chose.

### UI-02 — Le panneau de l'assistant sort des jetons de couleur

**MINEUR · effort S · CORRIGÉ le 2 novembre 2026 · commit `8a2c4c8`.**

- `PanneauAssistant.jsx` et `CarteAConfirmer.jsx` emploient 50 classes de palette brute (`slate-*`, `amber-*`) pour 26 jetons C2EGF. `HistoriqueTable.jsx` et `HistoriqueArchives.jsx` n'en ont qu'une à eux deux.
- C'est le même chantier que la « cohérence visuelle » de [REPRISE-APRES-URGENCE.md](REPRISE-APRES-URGENCE.md), étendu au panneau. À faire avec une capture avant/après.
- **Correction.** `slate-N` devient `gray-N`, au même niveau : `index.css` retinte la rampe `gray` vers le bleu de marque sans qu'aucun niveau perde en contraste, et `slate` la contournait. Cela fait 46 classes dans le panneau et 2 dans `TableRow.jsx`, le dernier `slate` de `src`. L'avertissement et l'erreur passent d'`amber` à `warn-soft` / `warn` : 5,38:1, au-dessus de l'AA.
- **Vérifié.** TC-324 [JC-02] était rouge avant, vert après. Captures à 1 440 et 390 px : rendu quasi identique. La carte de ravitaillement du banc porte un avertissement, qui reste lisible.

### UI-04 — Trente classes de couleur nommaient des jetons absents du thème

**Trouvé le 2 novembre 2026 en traitant UI-02 · MINEUR · CORRIGÉ le même jour · commit `3160060`.**

- **Le mécanisme.** Tailwind v4 ne produit aucune règle pour une couleur que le thème ne définit pas, sans erreur ni avertissement. Seul le CSS construit le montre.
- **`brand-300` et `brand-700`, 22 fois dans 10 fichiers.** La rampe de marque n'a que 50, 100, 200, 400, 500 et 600. Mesuré au banc avant correction :
  - la carte « À confirmer » de l'assistant était cerclée de **noir**, la bordure prenant la couleur du texte ;
  - les boutons « Charger les … précédents » de l'Historique étaient en texte noir sur bordure noire ;
  - le soulignement du lien « Stock » du dealer était de la couleur du texte ;
  - le survol des boutons pleins de l'assistant ne faisait rien.

  Remplacées selon le rôle écrit de chaque nuance : 300 → 200 (filets, bordures), 700 → 600 (assombri). Les trois boutons pleins de l'assistant passent à la convention de `BTN_PRIMARY` : `brand-500`, survol `brand-600`.
- **`surface-2`, 8 fois dans 5 fichiers depuis le 8 octobre (`03c8ee9`), jamais défini.** Les lignes de groupe, les en-têtes de section, les encarts de l'aide et un état vide restaient transparents. Le jeton est défini dans `index.css` à #f7f9fc : plus clair que `canvas`, qui sert aussi au survol des lignes de groupe, si bien que le survol reste visible.
- **Garde.** TC-324 [JC-01] lit les sources : toute couleur d'une famille C2EGF doit être définie dans `index.css`. Rouge avant (30 classes), vert après. Captures avant/après à 1 440 et 390 px : aucun débordement, aucune erreur console.

### DOC-03 — Configuration de l'assistant absente de `.env.example`, état du Lot 0 périmé

**MINEUR · effort S · CORRIGÉ le 2 novembre 2026 · commit `211d3f1`.** Les cinq variables sont dans `.env.example`, en commentaire et sans valeur, chacune avec ce qui se passe quand elle manque. Le tableau du Lot 0 dit l'état réel : le code d'App Check et la CSP sont en place, mais il reste à appliquer App Check dans la console et à mettre la clé dans Vercel (SEC-11). La facturation et l'API du modèle sont faites depuis le 30 octobre. Le README ne prête plus à TC-211 que ce qu'il vérifie : `script-src` et `frame-src`.

- Le code lit cinq variables que `.env.example` ne cite pas : `VITE_FIREBASE_APPCHECK_KEY`, `VITE_APPCHECK_DEBUG_TOKEN`, `VITE_AI_BACKEND`, `VITE_AI_LOCATION`, `VITE_AI_MODEL`. Sans la première, l'assistant se tait (SEC-11).
- `docs/ia/README.md` (lignes 59 à 61) marque encore App Check et la CSP « ❌ », alors que les deux sont dans le code et dans `vercel.json`.

### QUA-07 (suite) — Trois exports sans usage

- `getRoleAccent` et `BTN_PRIMARY` (`workspaceTheme.js`) : conservés le 29 octobre comme jetons de design.
- `NETWORK_CODES` (`src/utils/constants.js`) : un reste de l'import du produit. Son seul consommateur, `getNetworkCode`, a été retiré par `1ef0a5d`.
- À retirer au fil de l'eau, selon la règle d'`AGENTS.md`.
- **2 novembre 2026 : `NETWORK_CODES` retiré (`bed97f5`).** Son dernier lecteur était le repli du code client dans le formulaire, sorti par `5237d66`. Ce repli ne servait pas : la ligne suivante refusait l'opération quand le client n'avait pas de code pour le réseau. Le bundle n'a pas bougé (1 243,61 kB), car la constante était déjà éliminée à la construction. `getRoleAccent` et `BTN_PRIMARY` restent, pour la raison donnée le 29 octobre.

### QUA-05 (suite) — Deux gros modules de plus

- `PanneauAssistant.jsx` (731 lignes) et `preparations.js` (712) rejoignent `firestore.js` (1 247), `TransactionTable.jsx` (849) et `CollaborationsPanel.jsx` (656).
- Chacun porte une seule responsabilité, avec beaucoup de commentaires. Pas de lot tant qu'aucun besoin testable ne le justifie.

### PERF-03 — Fermé

Le panneau arrive par `lazy` ([Assistant.jsx:19](../src/components/Assistant.jsx#L19)). Le bundle principal passe de 1 320,03 à 1 242,92 kB, et le panneau (135,40 kB) ne se charge qu'au premier clic.

### Vérifié et sain

- **L'assistant ne peut rien écrire seul.** Il prépare une carte. Au clic, `confirmerCarte` rejoue la même demande sur l'état de l'instant et refuse si l'exécution a changé. Les commandes de ravitaillement et de retour sont construites par `preparerRavitaillement` et `preparerRetour`, le code même du formulaire. Le serveur revalide tout.
- **Aucun HTML brut dans la chaîne de l'assistant.** `markdown.js` découpe le texte, sans `dangerouslySetInnerHTML`.
- **Le jeton de débogage d'App Check** n'est lu que sous `import.meta.env.DEV`.
- **La CSP de `vercel.json`** couvre Firebase, les Functions, AI Logic (`*.googleapis.com`) et reCAPTCHA. Le micro n'est autorisé que pour l'origine du site.
- **Les codes agent des règlements** passent par `cleanSettlementAgentCode`. **Les curseurs de `listClientHistory`** sont bornés à `clients/*/history/*`. Seul `operatorName` sort vers une autre boutique, jamais l'e-mail.
- **Un code tapé en entier ne désigne une fiche que si elle est la seule.** Sinon, le formulaire demande de choisir.
- **Les écarts relevés et écartés :**
  - le « Total caisse » de l'en-tête diffère volontairement du fonds de roulement : il inclut les opérations en attente (`totalCaisse`) ;
  - `globalClients` reste lisible par toute boutique, une décision documentée (`docs/ia/README.md`) ;
  - « dépôt à distance » est le mot du comptoir pour un dépôt non terminé.
- **Toujours ouvert, validation humaine** (inchangé, [REPRISE-APRES-URGENCE.md](REPRISE-APRES-URGENCE.md)) :
  - `enforceAppCheck: false` et l'absence de limite par acteur sur les 26 callables ;
  - durée et révocation des sessions ;
  - sauvegardes, PITR et preuve de restauration ;
  - IAM, alertes, en-têtes réellement servis.

### Plan de remédiation proposé

| Lot | Contenu | Critère de sortie |
|---|---|---|
| B1 | BUG-09 : refus typés, texte inchangé | ✅ Terminé le 2 novembre (`b44c1ac`) : TC-319 rouge puis vert, TC-081 inchangé, suites unitaires et Functions ; trois functions à redéployer |
| B2 | UI-03 : libellés reliés, 13 champs | ✅ Terminé le 2 novembre (`817f19a`) : TC-320 rouge puis vert, garde sur toutes les sources |
| B3 | BUG-08, requalifié mineur : l'onglet Ravitaillement et la Corbeille chargent leurs lignes plus anciennes | ✅ Terminé le 2 novembre (`829fc54`), correction minimale choisie par le responsable : TC-321 et TC-322, banc `?espace=historique` |
| C — décision | SEC-12, et SEC-13 avec elle | ✅ Décidé le 2 novembre : `docs/ia/DONNEES-ENVOYEES.md`. Numéro personnel et fiches des autres boutiques inchangés, figés par TC-301 [OL-06] ; navigateur : le texte seul (`7f3b82f`), TC-323 rouge puis vert |
| Backlog — mineurs | QUA-09, DOC-03, QUA-08 (un paquet à la fois), UI-02, PERF-04 (mesure d'abord), QUA-07 suite | ✅ Traité le 2 novembre, un commit par point : QUA-09 `2a39878`, DOC-03 `211d3f1`, QUA-07 `bed97f5`, QUA-08 premier paquet `e3384b3`, UI-04 (trouvé en chemin) `3160060`, UI-02 `8a2c4c8`. PERF-04 mesuré, correction non proposée. Les autres paquets de QUA-08 ont suivi un par un, les 2 et 3 novembre, jusqu'à `eslint` 10 `f4fbdba` |
| A — humain, en dernier | SEC-11 : clé reCAPTCHA Enterprise et domaines, App Check appliqué à AI Logic dans la console, `VITE_FIREBASE_APPCHECK_KEY` dans Vercel, redéploiement du site | Une question posée à l'assistant en production reçoit sa réponse |

Une correction métier et un nettoyage ne partagent pas un lot. B1 et B3 touchent tous deux le serveur : leurs déploiements restent une décision humaine.

**Point d'arrêt ADOPTION.md : périmètre validé par le responsable le 2 novembre 2026, B1 puis B2.** Même jour, il a placé le lot A (App Check) en dernière priorité. Son échéance tombait ce même jour : tant qu'il n'est pas fait, l'assistant peut être coupé par Firebase. La caisse, elle, n'en dépend pas.

## Évolution — le remboursement au siège (14 novembre 2026)

Le siège donne du stock à crédit aux agents la nuit ; le lendemain, l'agent rembourse dans une boutique, qui envoie l'argent au siège. Conception : `docs/superpowers/specs/2026-11-14-remboursement-siege-design.md` ; plan : `docs/superpowers/plans/2026-11-14-remboursement-siege.md`. Branche `feat/remboursement-siege`, non poussée.

- **Livré** : troisième nature « Remb. siège » du formulaire, « Reçu en Stock / Espèce », « Valider » et « Non Terminées » ; bouton « Envoyer au siège » sur la ligne en attente, par tranches, toujours depuis le stock ; annulation qui défait toutes les jambes ; passage par la file d'envoi (hors connexion). Drapeau de profil `siegeRepayment.enabled`, allumé pour C2EGF seul.
- **Moteur des dépôts et retraits inchangé.** Quatre commandes à part dans `storeTransactionCommand` ; les commandes génériques et les deux règlements refusent désormais une ligne « Remb. siège » par un code métier. Avant (TC-381, caractérisation), `deleteDraft`, `trashDraft`, `trashHistory` et `cancelHistory` levaient sur ce type une erreur nue, que la file aurait renvoyée sans fin en bloquant la caisse.
- **Lecteurs** : exclu du chiffre d'affaires (15 agrégations au lieu de 12), de l'agrégat dealer, de « l'argent dehors » (qui le comptait comme illisible) et du flux Oxygen. L'assistant ne le propose plus au règlement, ne le compte plus dans les créances ni dans « total encaissé », et le rend à part (`remboursements_siege`). Dans l'historique de l'agent : teinte de marque, « envoi au siège en attente » au lieu d'un reste. Sur le tableau de bord du patron (15 novembre, décision de l'utilisateur) : exclu du volume — concentration, volume des commerciaux, cadence de la projection de rupture — mais toujours compté comme visite (couverture, décrochages, agents actifs), puisque l'agent est venu au comptoir (TC-105 RS).
- **Changement pour les dépôts et retraits, à savoir** : le bouton « Confirmer » du formulaire porte désormais un verrou synchrone pour toutes les natures. Avant, deux clics dans le même instant sur un dépôt mettaient deux opérations en file.
- **Décisions de conception prises pour l'utilisateur** (spec, « Les décisions prises par moi ») : approche à part plutôt qu'un troisième type dans le moteur ; bouton « Envoyer au siège » (« Rembourser » existait déjà) ; exclu du chiffre d'affaires ; exclu du flux Oxygen tant que le contrat n'est pas rouvert ; « Annuler » défait tout, à tout moment ; « Modifier » seulement avant la première tranche ; pas de correction d'une ligne validée (annuler puis ressaisir) ; paiement mixte en deux saisies ; aucune réserve cochée d'office.
- **Vérifié** : `quality:check` (unitaires 146/3448, composants 70/864, lint, build) et `quality:check:emulators` (Firestore 22/452, intégration 2/42, functions 29/642), tous verts. Essai réel sur émulateurs, navigateur piloté : cas 1, 2, 2b, 3, 4, A et le cas 3 hors connexion — soldes exacts à chaque geste, appliqués une seule fois au retour du réseau. Relecture indépendante de toute la branche : aucun défaut critique ; ses trois remarques à effet (assistant, historique de l'agent, texte de la fenêtre « Annuler ») corrigées avec leurs tests.
- **Functions déployées par l'utilisateur le 15 novembre 2026**, en une commande, sans échec (cinq dans les deux régions, `pointEntreeOxygen` en us-central1). Le retrait du volume du tableau de bord est du front seul. Reste le front.
- **Bleu ciel et Total caisse (15 novembre, à la demande de l'utilisateur)** : la ligne, l'historique et la nature choisie passent du marine au bleu ciel (jetons `siege` #0270b0 et `siege-soft` #e0f2fe, AA) ; une troisième case « Remb. siège » au-dessus des non terminées dit le nombre et ce qui reste à envoyer. **Le Total caisse retranche désormais ce reste**, comme un retrait non terminé : avant, chaque remboursement en attente le gonflait de son montant. L'assistant lit la même part (`remboursements_siege_non_envoyes`). Essai réel sur émulateurs : 100 000 reçus en espèces puis une tranche de 30 000, Total caisse resté à 800 000 aux deux gestes. Front seul. Conception : `docs/superpowers/specs/2026-11-15-remb-siege-bleu-ciel-design.md`.
- **Les cases filtrent le tableau (16 novembre, à la demande de l'utilisateur)** : au-dessus des non terminées, « Tout » (choisi par défaut, le nombre de toutes les opérations en attente, sans montant), puis Dépôts, Retraits, Remb. siège ; un clic ne montre qu'une nature, recliquer revient à Tout ; les chiffres des cases ne bougent jamais ; une case à zéro ne se clique pas ; une nature retombée à zéro rend Tout. Une seule lecture de la nature (`natureEnAttente`) pour les cases et le filtre. Fiche d'aide 8 complétée. Front seul. Conception : `docs/superpowers/specs/2026-11-16-filtre-non-terminees-design.md`.
- **Demandes d'agent, côté CRM (17 novembre, contrat Oxygen v4)** :
  - **Côté agent** : un agent lance un dépôt ou un retrait depuis l'app Oxygen, adressé à une boutique. La demande vit à part, dans `clients/{boutique}/demandesAgent`, et ne compte ni dans les cases, ni dans le Total caisse, ni dans les soldes.
  - **Point d'entrée privé** : il gagne `listerBoutiques`, `demander`, `annuler`, `lireDemandes` (option `enAttente`) et `etatDemande`. La clé de l'app est l'identifiant du document, et un agent peut avoir autant de demandes en attente qu'il veut (décidé par l'utilisateur).
  - **Caisse** : la caissière les voit en tête des non terminées, en violet (maquette B), quel que soit le filtre. Trois gestes : **Non terminée**, **Valider** et **Rejeter**.
  - **Côté serveur** : `acceptAgentRequest` crée l'opération sous l'identifiant de la demande, dans la transaction qui ferme la demande. Une demande annulée par l'agent ne se valide plus (`DEMANDE_CLOSE`), et un solde insuffisant la laisse en attente. `rejectAgentRequest` ferme la demande sans motif. Les deux exigent le réseau et ne passent pas par la file d'envoi.
  - **Hors ligne** : les demandes ne s'affichent pas.
  - **Double saisie** : « Déjà saisi à HH:MM ? » signale qu'une opération identique a déjà été saisie à la main.
  - **Le reste** : une règle Firestore (lecture par la boutique, aucune écriture cliente), deux index de groupe, et la fiche d'aide 7 complétée.
  - **Trace** : l'opération porte un champ `demandeId`, qui la suit dans l'historique et à la correction.
  - **À déployer, sur décision de l'utilisateur, dans cet ordre** :
    1. les règles et les index, puis attendre que les deux index `demandesAgent` soient READY ;
    2. les functions `pointEntreeOxygen` et `storeTransactionCommand` ;
    3. le même jour, le front, puis faire recharger chaque poste ;
    4. seulement alors, le feu vert à Oxygen.
  - **Conception** : `docs/superpowers/specs/2026-11-17-demandes-agent-design.md`.
  - **Déployé et éprouvé le 17 novembre** : premier essai réel réussi (demande du téléphone, validée à la caisse, réponse aussitôt sur l'Accueil d'Oxygen).
- **Demandes d'agent, suites de la relecture (17 novembre, à la demande de l'utilisateur)** :
  - **Deux caisses, deux réponses** : le rejeu d'une acceptation ignorait le statut. Valider sur un poste après « Non terminée » sur l'autre rendait un succès sans rien valider. La demande garde `statutInitial` ; seul le même geste se rejoue, un autre reçoit `DEMANDE_CLOSE` « Cette demande a déjà été acceptée. » (TC-394-15).
  - **Le cache de l'appareil** : sur un Wi-Fi sans internet, l'écoute montrait des demandes peut-être annulées depuis. Une réponse du cache peut désormais retirer une demande, jamais en montrer une que le serveur n'a pas confirmée ; après 10 s sans le serveur, elles partent (`includeMetadataChanges`, TC-397-11, TC-397-13, TC-397-14, EH-06).
    - **Ce que l'essai réel a appris** : Firestore répond aussi depuis le cache, environ 300 ms, à chaque fermeture d'une demande. Une première version, qui ne gardait que les réponses du serveur, vidait alors le tableau et le faisait clignoter. Corrigé avant toute mise en ligne.
    - **Éprouvé sur émulateurs, cache persistant, navigateur neuf** : caisse fermée, l'agent annule, la caisse rouvre sur un Wi-Fi sans internet (`navigator.onLine` vrai). L'ancien code affiche la demande annulée ; le nouveau n'en affiche aucune, et les non terminées viennent bien du cache. Le réseau revenu, seule la demande encore en attente revient.
    - **Non éprouvé en réel** : la connexion qui tombe en cours de journée. Bloquer les requêtes laisse ouverte la connexion déjà établie, et Firestore ne se croit pas coupé. Le minuteur de 10 s n'est couvert que par TC-397-14.
  - **Le verrou des réponses** : il était global, et un clic sur une autre demande était ignoré pendant qu'une réponse partait. Il est par demande, et une demande répondue quitte le tableau dès la réponse, sans attendre l'écoute (TC-397-04, TC-397-12). À l'essai réel, avec une réponse retenue 3 s, la ligne qui part est grisée, la voisine reste cliquable, et les deux aboutissent.
  - **Total caisse** : un test fixe qu'une demande en attente n'y compte pas (TC-390-2).
  - **En ligne le 17 novembre 2026** : le front a été poussé à 14:22 UTC (378411f), et le bundle de production contient le nouveau code. L'utilisateur a ensuite déployé la function `storeTransactionCommand`.
- **Numéros de la boutique (17 novembre, demandés par l'app Oxygen)** :
  - **Saisie** : la boutique saisit elle-même son numéro flotte (pour l'appeler) et son numéro dealer Orange (la SIM qui reçoit la monnaie des agents), depuis son Profil. C'est une décision de l'utilisateur, qui a accepté le risque : le compte boutique pourrait mettre une autre SIM.
  - **Journal** : chaque changement y est inscrit, avec l'avant et l'après.
  - **Serveur** : une action `updateStoreNumbers` sur `storeTransactionCommand`, plutôt qu'une nouvelle function, à cause du quota Cloud Run. Elle exige le compte boutique et 8 chiffres ; un champ vidé efface le numéro ; rien n'est écrit si rien ne change (TC-398, TC-399).
  - **Point d'entrée Oxygen** (contrat §9) :
    - `listerBoutiques` rend `flotte`, jamais le numéro dealer ;
    - `demander` rend `dealer` seulement pour un retrait. Il est relu au moment de la réponse, rejeu compris, et jamais recopié dans la demande ;
    - une valeur non conforme sur la fiche n'est pas rendue (TC-393-20 à 22).
  - **Écran** : une carte « Numéros de la boutique » dans le Profil, visible du seul compte boutique. Le bouton est grisé hors ligne. Si les numéros sont illisibles, la carte n'affiche aucun champ (TC-400).
  - **Éprouvé sur émulateurs** :
    - saisie avec des espaces, enregistrée sans ;
    - refus d'un numéro court ;
    - fiche et journal vérifiés ;
    - liste des boutiques, retrait (avec le numéro dealer) et dépôt (sans) par le vrai point d'entrée ;
    - captures à 1440 et 390.
  - **Observé, non corrigé, commun à tout le CRM** : le SDK Firebase ajoute « [400] » à chaque message d'erreur d'une function (« Numéro dealer Orange : 8 chiffres. [400] »). Une ligne de `storeTransactionCommandService.js` le retirerait.
  - **En ligne le 17 novembre 2026** :
    - l'utilisateur a déployé les functions `storeTransactionCommand` et `pointEntreeOxygen` ;
    - le front a été poussé à 16:36 UTC (00e1b55), et le bundle de production contenait la carte du Profil à 16:40 UTC ;
    - Oxygen a été prévenu ; il déploie sa fonction (f6b65ae) sur l'accord de l'utilisateur.
  - **Conception** : `docs/superpowers/specs/2026-11-17-numeros-boutique-design.md`.
- **Le signal à Oxygen (20 novembre, contrat v9 §10, à la demande de l'utilisateur)** :
  - **Pourquoi** : l'agent voit à l'instant la réponse de la caissière, au lieu de jusqu'à 10 s. L'app Oxygen ne relit plus l'état que toutes les 30 s : trois fois moins d'appels à `pointEntreeOxygen`.
  - **Serveur** : après `acceptAgentRequest` ou `rejectAgentRequest`, `storeTransactionCommand` envoie à Oxygen un signal sans contenu (l'identifiant de la demande). Le jeton d'identité vient du serveur de métadonnées, sans dépendance ajoutée. Un seul appel, 3 s au plus, jamais pour un rejeu ; rien sur un projet `demo-*` (TC-401, TC-394-16 à 19).
  - **La caissière** : jamais d'erreur à cause du signal ; un échec laisse une ligne `OXYGEN_SIGNAL_ECHEC` au journal. Le signal est attendu (Cloud Run gèle l'instance après la réponse), mais sa carte disparaît dès l'écriture.
  - **En service le 21 novembre 2026.**
    - L'adresse du compte de service, `594056712396-compute@developer.gserviceaccount.com`, a été confirmée par l'utilisateur et donnée à Oxygen.
    - Oxygen a mis l'action `signal` en ligne (liaison v12), puis l'utilisateur a déployé `storeTransactionCommand`.
    - Journal d'Oxygen : à 09:36:25, « signal c2egf 202 », et l'app a lu `validee` 0,7 s après ; à 09:37:02, même chose pour un rejet, lu 0,6 s après. Aucun refus d'identité.
    - Le contrat v9 est en service des deux côtés. L'app passera de 10 à 30 s de relecture à sa prochaine mise à jour. Pas de front. Procédure : `docs/deployer-les-functions.md` §8.1.
  - **Conception** : `docs/superpowers/specs/2026-11-20-signal-oxygen-design.md`.
- **Ordre de déploiement, functions d'abord, puis le front** (un front sans ses functions verrait chaque saisie refusée « Commande inconnue. ») : `storeTransactionCommand`, `addTransactionPayment`, `addTransactionRefund`, `listOutstandingDrafts`, `listClientHistory`, `pointEntreeOxygen`. Les fonctions de collaboration n'ont reçu qu'une constante inutilisée du profil généré : leur redéploiement n'est pas nécessaire. Procédure : `docs/deployer-les-functions.md`. Geste humain.
- **Observé à l'essai, non corrigé (commun à toute non terminée)** : une ligne annulée peut réapparaître depuis le cache si le réseau tombe dans la seconde qui suit l'annulation, avant que l'écoute n'ait reçu la suppression ; elle disparaît au retour du réseau. Le même mécanisme vaut pour un dépôt annulé.

## 11. Audit complet — 18 novembre 2026

Branche `feat/espace-patron`, HEAD `3b397e3` : la production, plus une note de bilan locale. Aucun fichier suivi n'a été modifié par l'audit ; le seul fichier ajouté est `audit/captures-18-11.mjs`, non suivi comme `captures-31-10.mjs`.

**Le périmètre.** Depuis l'audit complet du 31 octobre (`2165ccb`), 146 commits ont été faits, et 126 fichiers ont changé dans `src`, `functions/src`, `config`, `scripts`, `firestore.rules`, `firestore.indexes.json` et `vercel.json` : 8 692 lignes ajoutées, 938 retirées. Ils portent :
- le travail sans connexion (lots G0 à G4, H) ;
- l'annuaire des clients en 64 tranches ;
- l'espace du patron et la création de boutique ;
- la liaison à l'app Oxygen, ses demandes d'agent et les numéros de la boutique ;
- le remboursement au siège ;
- les filtres des non terminées.

**La méthode** est celle d'`ADOPTION.md`, en trois passes : sécurité, cinq piliers, interface.
- **Lecture** : les frontières de confiance nées depuis le 31 octobre ont été lues en entier, et le reste couvert par recherches transversales. Ce n'est pas une lecture ligne par ligne de tout le dépôt.
- **Hors du périmètre** : aucun déploiement, aucun accès à la console, aucune écriture en production. Les émulateurs ont tourné sur des projets `demo-*`.
- **Production** : la seule lecture est celle du JavaScript public servi par c2egf.vercel.app.

### Synthèse

**Le socle tient.**

- **Règles.** Les blocs ajoutés sont fermés :
  - l'annuaire se lit exactement comme `globalClients`, et personne ne l'écrit depuis un navigateur ;
  - liaisons et codes Oxygen sont fermés à tous ;
  - le journal des liaisons n'est lisible que par le patron ;
  - les demandes d'agent sont lisibles par leur seule boutique.

  Les six reproductions des faiblesses de septembre restent fermées.
- **Point d'entrée Oxygen.**
  - Seul le compte de service d'Oxygen peut l'appeler, et sans projet reconnu, l'accès est refusé à tous (`private`).
  - Les entrées sont validées par liste blanche et formats stricts, les actions choisies par une table fermée.
  - Les codes de liaison sont hachés et annulés au cinquième échec.
- **Commandes.**
  - `storeTransactionCommand`, les règlements et `creerBoutique` relisent profil et boutique dans leur transaction et valident chaque entrée.
  - Les nouveaux gestes (demandes d'agent, numéros, remboursement au siège) écrivent leur journal et se rejouent sans s'appliquer deux fois.
  - `creerBoutique` est réservée au patron, et retire le compte si l'écriture échoue.
- **Hygiène.**
  - Aucun HTML brut, aucun `eval`, aucun `console.log`, aucun secret dans 2 392 blobs Git.
  - Aucun avis de dépendance haut ou critique non traité.
  - La politique de contenu de `vercel.json` n'a pas changé.
- **Interface.** Les 24 captures (banc du 31 octobre et nouveaux écrans, deux largeurs) n'ont aucun débordement, aucun champ ni bouton sans nom, et aucune erreur console. UI-03 est donc bien corrigé.
- **Poids.** Au démarrage : `index` 426,78 kB et le morceau partagé 686,16 kB, soit environ 1 113 kB, contre 1 243 kB d'un seul bloc le 31 octobre.

**Un constat important, et cinq mineurs.**

- **SEC-14, important.** Le garde-fou du numéro dealer ne garde rien. Le journal où chaque changement est inscrit n'est lisible que par la boutique elle-même ; ni le patron ni aucun écran ne le lit.
- **PERF-05.** Le point d'entrée Oxygen sert une requête à la fois.
- **SEC-15.** Une opération peut être antidatée jusqu'à 7 jours, sans que rien ne le montre.
- **UI-05.** Chaque refus du serveur s'affiche suivi de « [400] ».
- **SEC-16.** Les caissières peuvent lire le compte Oxygen de l'agent.
- **UI-06.** Sur téléphone, les boutons d'une demande d'agent sont hors de l'écran.

Rien de critique.

### Vérifications exécutées

| Contrôle | Résultat |
|---|---|
| `npm run quality:check` | **Réussi** (code 0, 579 s) |
| `check:generated` · `check:secrets` · `lint` | Les quatre artefacts correspondent au profil (règles, dealer, boutique, Oxygen) · aucune signature dans les fichiers suivis · réussi |
| `check:audit` | Aucun avis haut ou critique non traité, à la racine ni dans `functions`. Une exception active, inchangée : GHSA-m9gg-hp2v-232j (`@grpc/grpc-js`), depuis le 2026-10-23 |
| `test:unit` | **149 fichiers, 3 481 tests réussis** (3 143 le 31 octobre) |
| `test:components` | **74 fichiers, 902 tests réussis** (685) |
| `npm run build` | `index` **426,78 kB, gzip 134,06** ; morceau partagé `jsx-runtime` **686,16 kB, gzip 206,24**, chargé au démarrage ; `Dashboard` 392,80 kB ; xlsx 491,98 kB ; `PanneauAssistant` 115,32 kB, au premier clic. Rolldown avertit d'un morceau de plus de 500 kB |
| Règles Firestore, `demo-akayis-test` | **23 fichiers, 456 tests réussis**, en une passe, sans dépassement de délai (QUA-09 tient) |
| Intégration, `demo-akayis-test` | **2 fichiers, 42 tests réussis** |
| Functions, `demo-akayis-test` | **32 fichiers, 683 tests réussis** (444) |
| Functions bout-en-bout, `demo-akayis-test` | **3 fichiers, 40 tests réussis**, avec `FUNCTIONS_DISCOVERY_TIMEOUT=120` |
| `audit/reproduce-rules.mjs` | **6 scénarios fermés** (SEC-01 à SEC-05) |
| `audit/scan-secrets.mjs` | **2 392 blobs texte Git examinés, aucune signature** |
| `audit/inventory.mjs` | 763 fichiers suivis, 362 fichiers source, 62 795 lignes ; **44 fenêtres identiques** (41). Hors du graphe de `main.jsx`, seulement les modules connus (`ProtectedRoute`, banc et doublures) |
| `jscpd`, `knip` | **Non lancés** : ils ne sont pas installés dans le dépôt, et l'audit ne télécharge rien |
| Banc du 31 octobre (`audit/captures-31-10.mjs`) | Six espaces en **1 440 et 390 px** : aucun débordement, aucun champ ni bouton sans nom, aucune image sans texte, aucune erreur console |
| Nouveaux écrans (`audit/captures-18-11.mjs`, émulateurs `demo-c2egf-local`) | Transactions avec deux demandes d'agent, Profil et sa carte des numéros, Clients, Historique, et pour le patron Clients et Boutiques, en **1 440 et 390 px** : mêmes zéros. Voir UI-06 |
| Bundle de production | La clé de site reCAPTCHA et le code d'App Check sont présents (SEC-11, ci-dessous) |
| `npm outdated` | Voir QUA-08 (suite) |

### SEC-14 — Le journal des numéros de la boutique n'est lu par personne

**IMPORTANT · effort S à M · décision de l'utilisateur · CORRIGÉ le 18 novembre 2026 (`be3a2f3`, première option) · EN PRODUCTION le 20 novembre 2026.**
- **Écriture** : chaque vrai changement date la fiche (`numerosModifiesLe`).
- **Affichage** : la page Boutiques du patron montre flotte, dealer Orange et la date ; un changement de moins de 7 jours, première saisie comprise, ressort en orange (TC-399-05, CAI-09, TC-271-22 et 23).
- **Oxygen**, le même jour, à l'accord de l'utilisateur : `listerBoutiques` avec `avecToutes` rend le numéro dealer (`0b4643e`, contrat §9.1 v8). Oxygen retient le premier numéro vu et bloque le retrait chez une boutique dont le numéro change, jusqu'au déblocage signé par l'utilisateur.
- **Essai réel sur émulateurs** : saisie dans le Profil, ligne orange chez le patron à 1440 et 390, numéro dealer dans la liste d'Oxygen.

- **Le contexte.** Depuis le 17 novembre, la boutique saisit elle-même son numéro dealer, la SIM où les agents envoient leurs unités lors d'un retrait. L'utilisateur a accepté le risque qu'une boutique y mette une autre SIM, avec un garde-fou : chaque changement va au journal, avec l'avant et l'après.
- **Le défaut.** Ce journal est `clients/{boutique}/auditLogs`, et ses règles n'en ouvrent la lecture qu'aux membres de la boutique (`firestore.rules`, `match /auditLogs` sous `match /clients/{storeId}`). Le patron ne peut pas le lire, et aucun écran ne l'affiche.
- **L'effet.** Si une boutique mettait sa propre SIM, seule elle-même (et quiconque ouvre la console Firebase) pourrait le voir. Les unités envoyées par les agents seraient perdues pour eux, sans que personne au réseau ne le sache.
- **Correction proposée**, au choix de l'utilisateur :
  - afficher les deux numéros, et la date du dernier changement, sur la page Boutiques du patron ;
  - ou ouvrir au patron la lecture de ce journal ;
  - ou revenir à la saisie par le patron, que l'audit recommandait le 17 novembre.

  Dans les trois cas, un test fixe qui voit quoi.

### PERF-05 — Le point d'entrée Oxygen sert une requête à la fois

**MINEUR, à mesurer avant d'élargir · effort S.**

- **Le réglage.** `pointEntreeOxygen` tourne avec `maxInstances: 1` et `cpu: 'gcf_gen1'` (1/6 de vCPU). La documentation de firebase-functions le dit : sous un vCPU, une instance ne sert qu'**une** requête à la fois. Ce choix, pris pour le quota Cloud Run, n'est écrit nulle part comme une limite de débit.
- **La charge.** Depuis les demandes d'agent, l'Accueil d'Oxygen relit `lireDemandes` toutes les 10 s pour chaque agent qui attend une réponse. S'y ajoutent `listerBoutiques`, `demander`, l'activité et les liaisons.
- **L'effet.** À l'échelle du pilote, rien. Avec plusieurs dizaines d'agents en attente au même moment, ou pendant un démarrage à froid, les requêtes s'attendent. Au-delà de 30 s, Oxygen dit à l'agent « distributeur injoignable ».
- **Correction proposée** :
  - après une semaine d'usage, lire dans Cloud Run la latence et le nombre de refus 429 de ce service ;
  - s'ils montent, passer à 2 ou 3 instances, ce qui pèse sur le quota CPU de us-central1 ;
  - dans tous les cas, écrire la limite dans `docs/deployer-les-functions.md`.

### SEC-15 — Une opération antidatée jusqu'à 7 jours ne se voit nulle part

**MINEUR · effort S.**

- **Le mécanisme.** Partie en retard, une saisie garde le jour où elle a eu lieu (lot G4a) : le poste envoie un âge (`ageMs`), le serveur le retranche de son heure, dans la limite de 7 jours (`instantDeLaCaisse.js`). Le serveur garde aussi l'heure réelle de réception, `recuLe`.
- **Le défaut.** `recuLe` n'est lu par aucun écran, aucun rapport, aucune function. L'âge vient du poste : un appel construit à la main peut ranger une opération dans un jour passé, déjà relu par le patron, et rien ne la distingue d'une saisie à l'heure.
- **Correction proposée** : dans le détail d'une ligne de l'historique, et pour le patron, afficher « saisie hors ligne, reçue le … » quand `recuLe` existe.

### UI-05 — Chaque refus du serveur s'affiche suivi de « [400] »

**MINEUR · effort S · commun à tout le CRM.**

- **La cause.** Le SDK Firebase ajoute le code HTTP au message de toute erreur d'une function (`@firebase/functions`, `_errorForResponse`). La caissière lit donc « Numéro dealer Orange : 8 chiffres. [400] », ou « Cette demande a déjà été acceptée. [400] ».
- **Correction proposée** : `storeTransactionCommandService.js` traduit déjà « internal [0] » (TC-356). Retirer le suffixe ` [nnn]` dans `callableError`, et dans les autres enveloppes de callables, avec un test qui le fixe.

### SEC-16 — Les caissières peuvent lire le compte Oxygen de l'agent

**MINEUR · effort S · ouvert depuis la relecture du 17 novembre.**

- **Le défaut.** Le document `clients/{boutique}/demandesAgent/{clé}` porte `compteOxygen` et `liaisonId`, que la règle laisse lire à toute la boutique. L'écran ne les montre pas, mais un poste peut les lire.
- **Correction proposée** : ranger ces deux champs hors de ce que la caisse lit, avec Oxygen au courant, puisque `lireDemandes` filtre sur `compteOxygen`.

### UI-06 — Sur téléphone, les boutons d'une demande d'agent sont hors de l'écran

**MINEUR · effort M.**

- **Le défaut.** À 390 px, le tableau des non terminées défile dans son cadre : les gestes d'une ligne (Non terminée, Valider, Rejeter pour une demande) sont à droite, hors de l'écran, et le bouton rond de l'assistant recouvre une colonne.
- **La portée.** C'était déjà le cas pour toute ligne non terminée. La caisse travaille sur PC, d'où le classement en mineur.
- **Correction proposée** : sur téléphone, présenter chaque ligne en carte, avec ses gestes dessous.

### SEC-11 — App Check : la clé est en ligne, l'application d'App Check reste à confirmer

Son statut n'avait pas été mis à jour depuis le 31 octobre.
- **Vérifié le 18 novembre** : le JavaScript de production contient la clé de site reCAPTCHA et le code d'App Check. La variable est donc dans Vercel, et un build déployé la porte.
- **Hors de portée d'un agent** : l'application (« enforce ») d'App Check sur AI Logic dans la console.
- **À confirmer par l'utilisateur** : une question posée à l'assistant en production reçoit-elle sa réponse ?

### QUA-05 (suite) et QUA-08 (suite)

- **Gros modules.** Pas un défaut, mais à découper quand on les touchera :
  - `storeTransactionCommand.js` a presque doublé (703 → 1 208 lignes). Il porte maintenant les demandes d'agent et les numéros de la boutique, qui ne sont pas des transactions : ils y sont pour ne pas ajouter de function au quota Cloud Run ;
  - `TransactionTable.jsx` : 849 → 1 147 lignes ;
  - `transactions.jsx` : 581 → 854 lignes ;
  - `firestore.js` : 1 247 → 1 433 lignes.
- **Dépendances.** Aucune n'a d'avis bloquant.
  - Mineures en retard : `firebase` 13.1.0 → 13.4.0, `firebase-admin` 14.5.0 → 14.5.1 (racine et `functions`), `vite` 8.3.5 → 8.3.8, `vitest` 5.0.5 → 5.1.1, `eslint` 10.13 → 10.15, `lucide-react` 1.66 → 1.75, `@playwright/test` 1.62 → 1.65.
  - Majeures disponibles : `vite-plugin-pwa` 2.0, `@testing-library/jest-dom` 7, `globals` 17, `eslint-plugin-react-refresh` 0.5.
  - À traiter comme en novembre : un paquet par commit, toutes les suites à chaque fois.

### Rappels : des limites acceptées, que les nouveautés élargissent

- **Liaison Oxygen.** N'importe quelle boutique peut générer un code de liaison pour n'importe quel agent (règle 10 du contrat). La caissière est la seule barrière, et chaque code est journalisé. Depuis les demandes d'agent, un compte Oxygen relié à la mauvaise fiche peut lire l'activité de l'agent et envoyer des demandes à son nom. Un dépôt part toutefois vers le code de la fiche, pas vers le demandeur.
- **Copie de l'annuaire.** Elle reste sur l'appareil après la déconnexion (lot G2), environ 15 700 fiches. Un accès physique à un poste suffit pour la lire.
- **Toujours ouvert, validation humaine**, inchangé depuis le 31 octobre ([REPRISE-APRES-URGENCE.md](REPRISE-APRES-URGENCE.md)) :
  - `enforceAppCheck: false`, et aucune limite par acteur sur les callables ;
  - la durée et la révocation des sessions ;
  - les sauvegardes, PITR et la preuve de restauration ;
  - l'IAM, les alertes et les en-têtes réellement servis.

### Vérifié et sain

- **`firestore.rules`** : les 53 lignes ajoutées depuis le 31 octobre ne laissent écrire aucun navigateur. L'annuaire a la même lecture que `globalClients` (`hasProfile() || isSystemManager()`).
- **`pointEntreeOxygen`** :
  - un refus métier en 200, une panne en 400, 403 ou 500, jamais confondus ;
  - aucune lecture sans borne : 50 lignes au plus pour les boutiques servies, 200 pour les demandes ;
  - `dealer` rendu seulement pour un retrait, relu au moment de la réponse, et jamais un numéro non conforme.
- **`genererCodeLiaison`** : le compte boutique seul, un code par fiche (le nouveau annule l'ancien), haché, valable 15 minutes, journalisé avec la boutique.
- **`creerBoutique`** : le patron seul. Un nom ou un e-mail déjà pris est refusé, et un second clic rend la boutique déjà créée au lieu d'une erreur.
- **Règlements et remboursement au siège** :
  - un numéro déjà porté par l'historique est refusé (`IDEMPOTENCY_CONFLICT`) ;
  - un remboursement au siège ne se règle ni ne se rembourse par tranche ;
  - les refus métier arrivent lisibles (BUG-09 tient).
- **Demandes d'agent** :
  - l'opération est datée par le serveur ;
  - le rejeu ne s'applique pas deux fois, et un autre statut reçoit `DEMANDE_CLOSE` ;
  - accepter et rejeter ne passent jamais par la file d'envoi ;
  - la caisse n'affiche que les demandes confirmées par le serveur.
- **File d'envoi** : une base par compte. La déconnexion est refusée tant qu'une opération attend.

### Plan de remédiation proposé

| Lot | Contenu | Critère de sortie |
|---|---|---|
| D1 — décision | SEC-14 : qui voit le numéro dealer et ses changements | L'utilisateur choisit ; un test rouge puis vert fixe ce que le patron voit |
| D2 | UI-05 : le suffixe « [400] » retiré de tous les messages de refus | Un test rouge puis vert sur `callableError` ; aucun message de refus ne finit par ` [nnn]` |
| D3 | SEC-15 : « saisie hors ligne, reçue le … » dans le détail des lignes antidatées | Un test de composant ; une capture |
| D4 — mesure | PERF-05 : latence et refus 429 du point d'entrée après une semaine d'usage | Les chiffres dans le bilan ; la limite écrite dans `docs/deployer-les-functions.md` |
| Backlog | SEC-16 (avec Oxygen), UI-06, QUA-05 suite, QUA-08 suite (un paquet par commit) ; TC-089, fragile sous charge, relevé le 18 novembre : il attend le cadre du formulaire, puis cherche la liste des réseaux encore en chargement (`getByTestId` au lieu de `findByTestId`), un échec sur une suite complète, vert seul et à la relance ; TC-358 (« dépôt validé d’un geste ») et TC-394-01, relevés le 20 novembre : sous charge (processeur à 74 % hors tests), le `beforeEach` qui vide l'émulateur et réécrit les fiches dépasse le `hookTimeout` de 10 s par défaut. TC-358 échoue de même au commit d'avant (92ed66b), deux fois sur deux : défaut des tests, pas du code | Comme le 2 novembre, un commit par point |
| A — humain | SEC-11 : confirmer qu'App Check est appliqué à AI Logic, et que l'assistant répond en production | Une question posée en production reçoit sa réponse |

Une correction métier et un nettoyage ne partagent pas un lot. D1 et D3 touchent l'écran et peut-être les règles ; leurs déploiements restent une décision humaine.

**Point d'arrêt `ADOPTION.md`** : rien n'est corrigé tant que l'utilisateur n'a pas validé le périmètre.

### SEC-17 — Un code de liaison consommé se rejouait sans limite de temps (relevé après l'audit, par Oxygen)

**IMPORTANT · effort S · CORRIGÉ le 18 novembre 2026 (`ada088e`) · EN PRODUCTION le 19 novembre 2026.**

- **Le défaut.** `verifierCode` (`functions/src/oxygen/liaison.js`) acceptait le rejeu d'un code consommé (même code, même compte, même usage) sans regarder l'heure. Le rejeu n'existe que pour une réponse perdue, quelques secondes après l'usage.
- **L'effet.** Avec le « code oublié » qu'Oxygen prépare depuis un téléphone inconnu (code agent + code de liaison), quiconque avait vu un code une fois aurait pu le rejouer des jours plus tard, poser un nouveau code secret et prendre le compte de l'agent. Ce chemin n'était pas en service : le défaut n'était pas exploitable avant lui.
- **La correction**, convenue avec Oxygen :
  - un rejeu ne vaut que jusqu'à la plus tardive de deux heures : l'expiration du code (15 min après sa génération), ou son usage + 2 min (`MARGE_REJEU_MS`) ;
  - au-delà, la réponse est `code_deja_utilise`, que l'app traduit déjà : « Ce code n'est plus valable. Demandez-en un nouveau à la boutique. » ;
  - la même règle vaut pour les deux usages, relier et code secret ;
  - tests : TC-376-12b, TC-377-22b et TC-377-32, rouges puis verts. TC-377-22, qui fixait l'ancien rejeu après l'expiration, couvre maintenant le cas légitime : un code utilisé à 14 min 30, rejoué juste après la 15e.
- **Mise en service** : la function `pointEntreeOxygen`, sur décision de l'utilisateur, **avant** le « code oublié » d'Oxygen depuis un téléphone inconnu.
- **Déployé le 19 novembre 2026** par l'utilisateur, avec `storeTransactionCommand` : le correctif SEC-17, le §9.1 v8 et la date du dernier changement des numéros (SEC-14). Une sonde sans jeton sur `pointEntreeOxygen` répond 403. Oxygen est prévenu.
- **Front en Production le 20 novembre 2026 à 09:24 UTC** (04e8e7c). Le push du 19 à 11:33 UTC n'avait donné qu'une Preview ; l'utilisateur l'a promue. Le JavaScript de production contient `numerosModifiesLe`, `numeros-date-` et « Numéros non saisis ». À retenir : un push ne garantit pas la Production ; regarder `/deployments` après chaque push.


## Évolution — les transferts d'argent (23 novembre 2026)

Certaines boutiques font aussi Western Union, Ria ou MoneyGram, et leurs soldes ne collaient plus à la caisse réelle. Conception : `docs/superpowers/specs/2026-11-23-transferts-argent-design.md` ; plan : `docs/superpowers/plans/2026-11-23-transferts-argent.md`. Branche `feat/transferts-argent`, non poussée, non déployée.

- **Profil** : « ID utilisateur », « Statut du compte » et la carte « Activité » retirés (le hook `useUserActivity`, devenu orphelin, supprimé) ; nouvelle carte **Configuration** avec les numéros de la boutique et la case « Western Union, Ria, MoneyGram et autres ». La case enregistre au clic, par le réseau, jamais par la file (`updateStoreSettings`, journal avant/après).
- **Saisie** : la boutique qui a coché voit deux mini-onglets dans « Enregistrer une transaction » : « Agent » (inchangé) et « Western Union · Ria · MoneyGram ». Service (dont « Autres » + « Précisez »), Transfert ou Retrait, nom du client (obligatoire), téléphone et code (facultatifs), montant, « Reçu en / Payé en » Stock ou Espèce. Un seul bouton, « Non Terminées ». Pas de frais (décision de l'utilisateur).
- **Fermeture** : « Envoyer au siège » (transfert, − stock) ou « Encaisser » (retrait, + stock), par tranches ; « Annuler » défait tout ; « Modifier » avant la première tranche.
- **Serveur** : quatre commandes à part (`addMoneyTransfer`, `settleMoneyTransfer`, `updateMoneyTransfer`, `trashMoneyTransfer`), une réserve à la fois, le + d'abord ; les commandes génériques et les deux règlements refusent une ligne de transfert. Drapeau de profil `moneyTransfer.enabled`, allumé pour C2EGF. Seule la saisie exige l'option : une boutique qui décoche ferme encore ses lignes.
- **Lecteurs** : hors chiffre d'affaires (18 agrégations au lieu de 15), hors statistiques d'agent, hors « argent dehors », hors agrégat dealer, hors flux Oxygen, hors historique d'agent (la ligne n'a ni `client`, ni `clientId`, ni `code`). Le Total caisse retranche ce qui reste à envoyer au siège et ajoute ce que le siège doit rendre : il ne bouge ni à la saisie ni aux tranches. Deux cases au-dessus des non terminées, « Transferts à envoyer » et « Retraits à encaisser ». Teinte prune (`transfert` #9d174d, 7,88:1).
- **Vérifié** : `quality:check` (unitaires 156/3525, composants 79/935 après la mise à jour de TC-309, lint, build) et `test:functions` (37/725), tous verts. Essai réel sur émulateurs, navigateur piloté (`audit/essai-transferts-23-11.mjs`) : case du Profil, T1 (transfert 50 000 en espèce), R1 (retrait 75 000 en espèce), envoi de 20 000, encaissement de 75 000, annulation de T1 — soldes exacts à chaque geste, Total caisse resté à 500 000, aucune erreur console, aucun débordement à 390 et 1440 px.
- **Relecture indépendante de toute la branche** : aucun défaut critique. Quatre remarques importantes corrigées avec leurs tests (TC-415) : la recherche de l'historique trouve un transfert par son nom, son code ou son téléphone ; la corbeille, la fenêtre « Annuler » de l'historique et le journal des modifications montrent le nom et le libellé (plus « Client inconnu · Transfert argent ») ; deux cases, « Transferts à envoyer » et « Retraits à encaisser », montrent chacune son reste, pour que le Total caisse se vérifie à la main ; la fiche de la boutique est relue après le réglage, pour qu'un démarrage hors ligne voie l'onglet. Après correction : unitaires 156/3525, composants 80/943, lint et build verts. Huit remarques mineures notées pour plus tard (repli de `resteATraiter`, `+226` refusé au téléphone, accessibilité des onglets, commentaires périmés…).
- **Historique (24 novembre, à la demande de l'utilisateur)** : un onglet **Transferts** à part, juste après « Transactions clients », avec les mêmes filtres de date et de recherche (nom, code, téléphone) et le même export. Les transferts ne se mêlent plus aux transactions des agents. L'onglet n'apparaît que pour la boutique qui a coché l'option, ou qui a encore des transferts dans son historique. TC-416 ; unitaires 156/3525, composants 81/949, build verts.
- **À déployer, sur décision de l'utilisateur, functions d'abord** : `storeTransactionCommand`, `addTransactionPayment`, `addTransactionRefund`, `listOutstandingDrafts`, `pointEntreeOxygen` et `listClientHistory` (`docs/deployer-les-functions.md`). Puis le front. Un front sans ses functions verrait la case refusée et chaque saisie de transfert refusée « Commande inconnue. ».


## Évolution — Oxygen accueille l'agent par son nom (24 novembre 2026)

Demande de l'utilisateur, convenue avec la session Oxygen : une fois le code de liaison validé, l'app Oxygen accueille l'agent par son nom et le pose dans son Profil. Contrat `liaison-agent.md` version 4, §5.2. Branche `feat/oxygen-nom-agent`.

- **Ce qui change** : `relier` rend aussi `prenomAgent` et `nomAgent`, les champs `prenom` et `nom` de la fiche dont le code a été accepté (pas d'une fiche jumelle), espaces rognés et compactés, casse telle quelle, chacun absent s'il est vide (`nomsAgentFiche`, `functions/src/oxygen/liaison.js`). Ils sont gardés dans `resultat` : le rejeu les rend aussi. Un code consommé avant le déploiement se rejoue sans eux, ce qui reste rétrocompatible.
- **Ce qui ne change pas** : `rechercher` ne rend jamais de nom. Avant le bon code, n'importe qui apprendrait qui se cache derrière un code agent.
- **Deux champs, pas une chaîne** : la fiche écrit « NOM PRÉNOM », en majuscules et sans accents (100 % des 6 982 fiches de l'export local des doublons), et 928 prénoms y sont composés : Oxygen ne saurait pas où couper. Oxygen fait la mise en casse.
- **Tests** : TC-376-25 et 26 (la règle pure), TC-377-14b (espaces, champ vide) ; TC-377-14, 22, 24, 26 et 27 vérifient la forme exacte, le rejeu et la fiche jumelle.
- **À déployer, sur décision de l'utilisateur** : `pointEntreeOxygen` seule. Oxygen sait faire sans les deux champs : l'ordre de mise en service n'importe pas.


## Correctif — plus de minimum de 500 F au règlement (26 novembre 2026)

Relevé en préparant le remboursement depuis l'app Oxygen : « Encaisser » et « Payer par » refusaient tout montant sous 500 F (`verifierMontantReglement`), même quand le reste dû était plus petit. Un reste de 300 F, ou un crédit de 300 F dès le départ, ne pouvait plus se régler. La saisie d'une transaction et le serveur (`addTransactionPayment`) acceptaient déjà tout entier > 0.

- **Décision de l'utilisateur** : « même une transaction, un remboursement… de 1 F doit passer ». `MONTANT_MINIMUM_REGLEMENT` vaut 1, le refus dit « Montant invalide (entier supérieur à 0) », et le bouton − descend sous 500 (les boutons − et + avancent toujours de 500 en 500).
- **Tests** : TC-307 RG-03 et RG-03b, TC-306 PR-03, PR-03b et PR-03c. Unitaires 156/3528, composants 81/951, lint et build verts.
- **Mise en service** : front seul, par un push, sur demande de l'utilisateur. Aucune function. Même règle au contrat Oxygen v10 §11 pour le remboursement depuis l'app.


## Évolution — le remboursement depuis l'app Oxygen (26 novembre 2026)

Demandé par l'utilisateur, convenu avec la session Oxygen (oxygen-f2) : l'agent rembourse son crédit depuis l'app, la caissière accepte ou rejette. Contrat `demande-operation.md` v10 §11, relu par cette session (sept points et deux précisions repris au contrat). Plan : `docs/superpowers/plans/2026-11-26-remboursement-agent.md`. Branche `feat/remboursement-agent`.

- **Le cœur d'« Encaisser » partagé** (`functions/src/settlements/tranche.js`) : `addTransactionPayment` et l'acceptation d'un remboursement font la même tranche (mêmes champs, même statut final, mêmes soldes). Chaque tranche est aussi écrite sur la ligne, `reglements: [{ montant, mode, le }]`, au plus 50 ; `le` est l'instant de la caisse.
- **Point d'entrée** : `rembourser` (seulement un Dépôt « Non Terminées » de l'agent, créé pendant ses périodes de liaison ; plafond = reste − l'autre demande en attente ; une demande en attente par mode ; aucun minimum) et `rembourserSiege` (aucune cible, aucun contrôle de dette). La demande rend `nature`, `cibleId`, `mode`. `listerBoutiques` porte `remboursement: true`, ouvert par le profil (`oxygen.remboursement`, vrai pour C2EGF seulement).
- **Caisse** : la demande remonte en tête, « Remboursement demandé par l’agent », avec le montant et le mode, sous la ligne visée (voir « Plus de doublon » plus bas). « Accepter » fait la tranche dans la transaction qui ferme la demande, jamais par la file ; tout se revérifie (ligne encore en attente, Dépôt du même agent, montant ≤ reste). Un remboursement siège accepté devient une ligne « Remb. siège » toujours Non Terminées, dans la réserve du mode.
- **Historique de l'agent** (`lireActivite`) : `reglements`, `mode`, `demandeId` ; les « Remb. siège » de l'agent entrent dans le flux, lus « Validée » ou « Supprimée », sans rien de l'envoi au siège ; `operatorName` ne sort plus.
- **Tests** : TC-417, TC-418, TC-420, TC-421, TC-422, TC-235-RG, TC-375-08, TC-377-RS/42/43 ; formes exactes mises à jour dans TC-392, TC-393, TC-396.
- **Relecture indépendante de toute la branche** : aucun défaut critique. Un point important, corrigé dans la procédure : déployer `pointEntreeOxygen` SEULE et APRÈS `storeTransactionCommand` et `addTransactionPayment`, sinon un poste non rechargé ferait d'un remboursement « Validé » un faux Dépôt validé sur l'ancien serveur. Six remarques mineures, toutes corrigées le 27 novembre à la demande de l'utilisateur : signal « Encaissé à … ? » quand la ligne a reçu une tranche après la demande ; modes tirés des méthodes de règlement du profil ; date lue comme `lireActivite` ; remboursement siège sans code agent refusé à l'acceptation ; `typePlie` retiré ; tests ajoutés (Encaisser et Accepter comparés champ par champ, collision d'historique, demande annulée, liaison fermée).
- **Plus de doublon à la caisse (27 novembre, remarque de l'utilisateur)** : la ligne qu'un remboursement règle remonte ELLE-MÊME en tête, une seule fois, avec ses gestes ; chaque demande se lit juste dessous (Accepter, Rejeter). Elle sort de la liste ordinaire, groupes et filtre compris, et ne compte pas parmi les lignes cachées. TC-422-01/01b/01c/07/08.
- **Une demande qui arrive se signale (27 novembre, demandé par l'utilisateur)** : toutes les demandes d'agent, opérations comme remboursements. Un petit son (deux notes de Web Audio, aucun fichier), un seul quand plusieurs arrivent ensemble (2 s) ; le cadre de la ligne bat, un point battant à la place du téléphone. Le cadre et non le fond : un fond plus foncé ferait tomber le vert d'un dépôt à 3,6:1. Ce qui attend déjà à l'ouverture de la session ne sonne pas ; ce qui arrive pendant une coupure sonne au retour du réseau ; seul le serveur annonce une arrivée. Le navigateur bloque le son tant que la page n'a reçu aucun geste depuis son chargement. TC-423.
- **Corrections de l'utilisateur, le même jour** : (1) les 20 s de pulsation se comptent DEVANT la caissière — la ligne bat jusqu'à son premier geste (souris, clavier, toucher, page visible) devant le tableau, puis 20 s ; un écran en veille ne les consomme plus (`useRegardDeLaCaissiere`). (2) Une pastille rouge sur « Transactions » compte les seules demandes d'agent en attente, sur tous les écrans. Pour cela l'écoute quitte le tableau : `useEcouteDemandesAgent`, montée une fois par `DemandesAgentProvider` (App.jsx), lue par `useDemandesAgent` dans le tableau et la barre. Le son sonne donc aussi depuis les autres écrans, et l'écoute ne se rouvre plus à chaque retour sur Transactions. TC-423-09 à 17.
- **Relecture indépendante des quatre derniers commits (27 novembre)** : aucun défaut critique. Un point important, corrigé : la tranche écrite par l'acceptation d'un remboursement ressemblait à un encaissement au comptoir, et la demande de l'autre mode sur la même ligne affichait à tort « Encaissé à … ? » — la caissière l'aurait rejetée. L'entrée de `reglements` porte désormais `demandeId` (`calculerTranche`), que `encaisseApres` ignore ; Oxygen ne la voit pas (`lireActivite` ne rend que montant, mode, instant). Mineurs corrigés : une déconnexion oublie ce que la session a vu (la caissière suivante n'entend pas sonner ce qui attendait) ; la tête du tableau suit un seul ordre, la plus ancienne demande d'abord, ligne visée ou non. Accepté et documenté : la demande est datée par le serveur, la tranche du comptoir par le poste ; un poste en retard peut taire le signal, le reste revérifié au serveur borne toujours l'acceptation. TC-417-05, TC-421-01/08, TC-422-08b/09, TC-423-08c.
- **Un cadre par remboursement (28 novembre, maquette B choisie par l'utilisateur)** : en production, plusieurs lignes du même agent à la suite embrouillaient la caissière. La ligne visée et ses demandes — ou un remboursement seul, siège ou ligne partie — tiennent dans un cadre violet (`<tbody>` encadré), sous un bandeau « Prénom NOM · Remboursement demandé », avec un espace autour ; la demande dit « Il rembourse depuis Oxygen ». « Vos transactions » sépare ensuite les demandes des opérations ordinaires. Une demande d'opération reste une rangée violette, sans cadre. TC-422-10 à 14. Relecture indépendante : aucun défaut critique ; un point important, corrigé — dans un cadre, la ligne qui arrive battait sur le bord même du cadre, de la même couleur, qui la couvrait (mesuré au pixel) ; elle bat maintenant 2 px à l'intérieur (`-outline-offset-6`, TC-423-10b, vu sur le banc au creux et à la crête). Mineurs corrigés : l'aide parle comme l'écran ; le séparateur reste quand un filtre ne laisse que le cadre ; il est un en-tête de groupe (`th scope="rowgroup"`) ; une seule règle « encadré » (`estRemboursement`) ; les cadres s'appellent `cadre-…` dans les tests.
- **Mise en service** : `docs/deployer-les-functions.md` §8.2 — Oxygen ; puis le front et les postes rechargés ; puis `storeTransactionCommand` et `addTransactionPayment` ; puis, à part, `pointEntreeOxygen`.

## Évolution — le nom de l'agent revient avec l'activité (3 décembre 2026)

Demande de l'utilisateur, convenue avec la session Oxygen : après une déconnexion, ou sur un téléphone ajouté, le Profil d'Oxygen revenait sans le nom de l'agent. Seul `relier` le rendait, et le code est consommé. Le nom doit toujours venir de C2EGF, jamais du serveur Oxygen. Contrat `liaison-agent.md` version 5 (« vérifier sans consommer » passe en v6). Branche `feat/liaison-v5-noms`.

- **Ce qui change** : la première page de `lireActivite` (sans curseur), pour une liaison ACTIVE, rend aussi `prenomAgent` et `nomAgent`, tirés de la fiche de la liaison telle qu'elle est au moment de la lecture, avec les règles de `relier` (`nomsAgentFiche`). Une lecture de plus par première page ; les pages suivantes ne relisent pas la fiche. Une fiche disparue n'empêche pas la lecture : les champs manquent, c'est tout.
- **Ce qui ne change pas** : aucun accès nouveau (`lireActivite` ne sert que le serveur Oxygen, pour une liaison active de ce compte) ; `rechercher` ne rend toujours aucun nom ; aucun changement côté front.
- **Relecture de sécurité automatique (même jour)** : `lireActivite` sert aussi une liaison fermée, qui relit son passé (règle 5). Elle aurait reçu le nom ACTUEL de la fiche, qui a pu changer de main depuis. Corrigé avant tout déploiement : le nom n'est rendu qu'à une liaison active (`finLe` vide).
- **Tests** : TC-377-44 (première page, fiche corrigée après la liaison), 45 (pas de nom avec curseur ; vérifié en le faisant échouer), 46 (champ vide, fiche disparue), 47 (liaison fermée : le passé, pas le nom).
- **À déployer, sur décision de l'utilisateur** : `pointEntreeOxygen` seule (`docs/deployer-les-functions.md` §8.3). L'ordre avec Oxygen est libre.

## 12. Audit complet — 14 décembre 2026

Branche `feat/espace-patron`, HEAD `f9d7c38` : la production, plus une note de déploiement locale. L'audit n'a modifié aucun fichier suivi, sauf ce bilan.

**Le périmètre.** Depuis l'audit complet du 18 novembre (`3b397e3`), il y a eu 143 commits. Ils ont touché 114 fichiers dans `src`, `functions/src`, `config`, `scripts`, `firestore.rules`, `firestore.indexes.json` et `vercel.json` : 8 571 lignes ajoutées, 1 063 retirées. Ces commits portent :
- les transferts d'argent ;
- le remboursement depuis l'app Oxygen et la SIM qui paie ;
- la fiche à plusieurs SIM (`commandeSim`), avec les SIM poussées à Oxygen ;
- la mise en commun des tranches de règlement (`tranche.js`) ;
- la position de la boutique, sa carte et la mesure par téléphone (`positionParTelephone`, page publique `/position/:jeton`).

**La méthode** est celle d'`ADOPTION.md`, en trois passes : sécurité, cinq piliers, interface.
- **Relecture.** Cinq relecteurs indépendants (Opus), en lecture seule et en parallèle, ont chacun pris un angle :
  - la sécurité ;
  - la logique métier et l'argent ;
  - le front React ;
  - l'interface et l'accessibilité ;
  - les erreurs avalées et la résilience.

  Chaque constat important a ensuite été relu dans le code par l'auteur du bilan. Les contrôles mécaniques ont tourné en même temps.
- **Hors du périmètre.** Aucun déploiement, aucun accès à la console, aucune lecture ni écriture en production. Les émulateurs ont tourné sur des projets `demo-*`, sur un port à part (8180).
- **Tests de règles.** Les 24 fichiers de tests de règles écrits avant le 13 décembre n'ont pas tourné : ils visent le port 8080 en dur, celui de l'émulateur de développement de l'utilisateur. Voir QUA-10.

### Synthèse

**Le socle tient toujours.**
- **Règles.** Les nouveaux blocs sont fermés aux navigateurs : `sims`, `identifiantsAgent`, `anciennesFiches`, `journalSims`, `demandesAgent` et `jetonsPosition`. Avec deux boutiques, il n'y a aucune nouvelle lecture croisée.
- **Point d'entrée Oxygen.** Il reste réservé à son compte de service. Ce qui sort vers Oxygen passe par des listes blanches : la position se limite à `{ lat, lng }`, et les transferts d'argent sont exclus.
- **Commandes.**
  - Elles relisent le profil et la boutique dans leur transaction, valident chaque entrée par liste blanche, journalisent chaque mouvement d'argent avec les soldes avant et après, et se rejouent par `commandeId`.
  - `tranche.js` fait exactement ce que faisait `addTransactionPayment` le 18 novembre.
  - Le remboursement depuis Oxygen revérifie le reste à l'acceptation.
  - Le Total caisse exclut, comme décidé, l'argent du siège et le reste des transferts.
- **Hygiène.**
  - Aucune signature de secret dans 2 995 blobs Git.
  - Aucun HTML brut, et tous les liens externes portent `rel="noopener noreferrer"`.
  - La CSP ne s'est ouverte qu'aux tuiles OpenStreetMap, avec `geolocation=(self)`.
  - Leaflet et `qrcode` ne chargent qu'avec le Profil.

**Ce qui inquiète.** Aucun constat critique, mais quatre défauts touchent l'argent. Tous sont rares, et tous sont silencieux :
- **BUG-10** : une saisie renvoyée par la file, après que sa ligne a été soldée ou annulée ailleurs, est appliquée une seconde fois. Deux relecteurs l'ont trouvé indépendamment.
- **BUG-11** : corriger une ligne réglée en deux modes la revalide tout entière dans le dernier mode.
- **BUG-12** : une panne passagère d'un règlement devient un refus définitif, sans trace au serveur.
- **BUG-13** : un règlement parti en retard est daté de sa réception. La décision G4 n° 3 n'est pas tenue pour les règlements.

**Les autres constats importants :**
- **SEC-18** : une boutique désactivée garde la base clients et les gestes sur les SIM.
- **SEC-19** : `check:audit` est rouge. De nouveaux avis touchent `react-router`, `websocket-driver` et `cross-spawn` ; aucun n'est exploitable ici.
- **BUG-14** : hors ligne, « Modifier la fiche » perd les SIM avec le nom.
- **UI-07** : Échap sur la confirmation d'une transaction ferme toute la saisie.

S'y ajoutent une quinzaine de constats mineurs, et six points qui attendent une décision de l'utilisateur.

### Vérifications exécutées

| Contrôle | Résultat |
|---|---|
| `check:generated` · `check:secrets` · `lint` | Réussis |
| `check:audit` | **Échoue.** Racine : `react-router` 7.18.4 (2 avis hauts), `websocket-driver` 0.7.5 (1 critique, 7 hauts). `functions` : les mêmes `websocket-driver`, plus `cross-spawn` 7.0.6 (1 critique, 2 hauts). Voir SEC-19 |
| `npm run build` | `index` **440,64 kB**, gzip 138,61 (426,78 le 18 novembre) ; `jsx-runtime` partagé **682,93 kB**, gzip 205,26 ; `Profil` 202,45 kB, avec Leaflet et qrcode ; `MesurePosition` 2,32 kB ; `Dashboard` 393,39 kB ; xlsx 491,98 kB ; `PanneauAssistant` 115,66 kB. Rolldown avertit d'un morceau de plus de 500 kB |
| `test:unit` | **170 fichiers, 3 672 tests ; 1 échec sous charge** : GE-02 (TC-206), vert seul (33/33). Voir QUA-11 |
| `test:components` | **98 fichiers, 1 149 tests réussis** |
| Functions, `demo-akayis-test` (port 8180) | **51 fichiers, 877 tests réussis** (683 le 18 novembre) |
| Règle `jetonsPosition` (port 8180) | **4 tests réussis** |
| `audit/reproduce-rules.mjs` (port 8180) | **6 scénarios fermés** (SEC-01 à SEC-05) |
| Règles, les 24 autres fichiers | **Non lancés** : port 8080 en dur (QUA-10) |
| Intégration et functions de bout en bout | **Non lancés** : ports 8080 et 9099 en dur, ou besoin de l'émulateur des functions |
| `audit/scan-secrets.mjs` | **2 995 blobs texte Git examinés, aucune signature** |
| `audit/inventory.mjs` | 883 fichiers suivis (763) ; 395 fichiers source (362) ; 70 250 lignes (62 795). **186 fenêtres identiques** (44). Parmi elles, 136 entre les deux `simsFiche.js`, jumeaux voulus et tenus par TC-424, et 7 entre `EnvoiSiegeMenu` et `TrancheTransfertMenu` |
| `npm outdated` | Aucun retard majeur sur les dépendances d'exécution. `firebase` 13.1 → 13.5, `firebase-admin` 14.5 → 14.6, `react-router-dom` 7.18.4 → 7.18.7 (voir SEC-19) |
| Production | Bundle et en-têtes lus le 14 décembre : `MesurePosition-*.js` présent, `geolocation=(self)`, `tile.openstreetmap.org` dans la CSP. Sonde `OPTIONS` sur `positionParTelephone` : 204 |

### BUG-10 — Une saisie renvoyée après que sa ligne a quitté les non terminées est appliquée deux fois

**IMPORTANT · effort M · vérifié dans le code · trouvé par deux relecteurs.**

- **Où.** `functions/src/storeTransactions/storeTransactionCommand.js`, dans les gardes de rejeu de :
  - `add` (vers la ligne 728) ;
  - `addSiegeRepayment` (vers 1230) ;
  - `addMoneyTransfer` (vers 1382).
- **Le défaut.** La garde ne lit que `drafts/{commandeId}`, ou `history/{commandeId}` pour une ligne validée d'un geste. Or une ligne réglée en entier passe dans `history/{même id}`, et une ligne annulée, rouverte ou corrigée part sous un autre identifiant. Un renvoi arrivé ensuite ne trouve plus rien : il recrée la ligne et rejoue l'impact sur les soldes.
- **Scénario.**
  1. Le poste 1 saisit un dépôt à crédit de 100 000. Le serveur l'écrit, mais la réponse se perd.
  2. Le poste 2 encaisse la ligne en entier. On aboutit au même point si la caissière accepte un remboursement Oxygen, qui ne passe pas par la file.
  3. Le poste 1 renvoie sa saisie : le stock perd encore 100 000. Un crédit déjà payé réapparaît dans les Non Terminées, et chez Oxygen.
- **Ancienneté.** Le défaut date du lot G3a pour `add` et `addSiegeRepayment` ; `addMoneyTransfer` le recopie. TC-405-12 ne rejoue jamais la saisie après le passage de la ligne à l'historique.
- **Correction.** Le journal de la commande prend un identifiant fixe, `auditLogs/cmd_{commandeId}`, et la garde le lit à la place de la ligne. Ce journal ne bouge jamais. Cette lecture remplace la lecture actuelle : aucune lecture ni écriture de plus, ce qui respecte la décision G4 n° 2 (pas de lecture supplémentaire à chaque saisie).
- **Tests rouges d'abord.**
  - Rejouer la saisie à la fin de TC-405-12.
  - Rejouer `add` après un encaissement complet, puis après une annulation.

### BUG-11 — Corriger une ligne réglée en deux modes la revalide tout entière dans le dernier mode

**IMPORTANT · effort S pour refuser, M pour rejouer réseau par réseau · vérifié dans le code.**

- **Où.**
  - `correctHistory` (vers la ligne 1051) défait l'impact réseau par réseau (`reverseHistoryTransactionImpact`, `settlementSummary.netByNetwork`).
  - `validationDuBrouillon` réapplique ensuite tout le montant dans `history.paymentMethod`, c'est-à-dire le mode de la dernière tranche.
  - Le même chemin passe par `reopenHistory` puis `validateDraft`.
  - La nouvelle ligne perd aussi `settlementSummary` et `reglements`.
- **Scénario.**
  1. Un crédit de 100 000 est remboursé en deux fois : 40 000 en espèces au comptoir, puis 60 000 en Orange Money depuis Oxygen.
  2. Le gérant corrige seulement le code de la ligne.
  3. La ligne devient « 100 000 Encaissé par Orange Money » : le stock gagne 40 000 et les espèces en perdent 40 000.
  4. Le Total caisse ne bouge pas, mais le livre est faux. S'il reste moins de 40 000 en espèces, la correction est même refusée (« liquidité insuffisante »).
- **Ancienneté.** Le défaut date du lot G4a, et le remboursement depuis l'app en fait un chemin prévu. TC-358 compare le geste unique à l'enchaînement, mais ne vérifie pas les soldes.
- **Correction minimale.** Refuser au serveur, et dans `raisonNonModifiable`, toute ligne réglée sur plus d'un réseau, avec le message : « Réglée en plusieurs modes : annulez puis ressaisissez. »

### BUG-12 — Une panne passagère d'un règlement devient un refus définitif, sans trace

**IMPORTANT · effort S · vérifié dans le code.**

- **Où.**
  - `functions/src/settlements/addTransactionPayment.js` (vers la ligne 178) et `addTransactionRefund.js` (vers 258) : toute erreur qui n'est pas métier devient `TRANSACTION_FAILED`, qu'il s'agisse d'une contention, d'un délai dépassé ou d'une indisponibilité. L'erreur d'origine n'est journalisée nulle part.
  - `src/services/fileEnvoi.js`, `estRefusDefinitif` : tout code en majuscules y passe pour un refus définitif.
- **Scénario.**
  1. Au retour du réseau, deux postes vident leur file en même temps sur `networkBalances/current`, et une tranche tombe sur une contention.
  2. La caissière lit « 1 opération refusée — La transaction a échoué. Veuillez réessayer. », avec un seul bouton : « Retirer ».
  3. Si elle ne refait pas le geste, l'argent encaissé n'est pas enregistré, et rien n'apparaît dans Cloud Logging.
- **Correction.**
  - Front, déployable seul : `TRANSACTION_FAILED` devient une erreur à retenter, sous la même clé d'idempotence (test dans TC-352).
  - Serveur : journaliser `err` avant de lever.
  - Une vingtaine de commandes plus anciennes ont le même `catch` : transferts entre boutiques, collaborations, clôtures, demandes dealer. Elles ne passent pas par la file, donc pour elles seul le journal manque.

### BUG-13 — Un règlement parti en retard est daté de sa réception

**IMPORTANT · effort S · vérifié dans le code.**

- **Où.**
  - `src/services/settlementService.js` (vers la ligne 39) : `addTransactionPayment` ne transmet pas `ageMs`. Pourtant la file le lui passe (`envois.js`), et le serveur l'accepte (`instantDeLaCaisse`).
  - TC-353 simule le service : il voit `ageMs` arriver au service, jamais sa perte.
- **Effet.** La décision G4 n° 3 (« une opération partie en retard garde le jour où elle a eu lieu ») n'est pas tenue pour les règlements :
  - un encaissement fait lundi soir hors ligne est daté de mardi, sans `recuLe` ;
  - le délai moyen et l'attente sont faussés ;
  - Oxygen montre la mauvaise date ;
  - « Encaissé à … ? » peut s'afficher à tort, et pousser la caissière à rejeter un remboursement légitime.
- **Correction.** Transmettre `ageMs` quand c'est un entier sûr, et le tester sans simuler le service, sur la charge passée à `httpsCallable`. Front seul.

### SEC-18 — Une boutique désactivée garde la base clients et les gestes sur les SIM

**IMPORTANT · effort S · vérifié dans le code, pas rejoué.**

- **Où.**
  - `firestore.rules`, `hasProfile()` (lignes 30 à 36) : contrairement à `isStoreMember`, elle ne relit pas `stores/{storeId}.active`. C'est elle qui garde `globalClients` et `annuaireClients`.
  - `functions/src/clients/commandeSim.js` vérifie le profil actif et le rôle seulement ; la boutique n'est jamais lue.
  - Même manque, plus ancien : `genererCodeLiaison`, `listClientHistory`, et `positionParTelephone` (`ouvrir`).
- **Le défaut.** SEC-05 a fixé la règle : une boutique passée à `active: false` perd ses accès, même si ses comptes restent actifs. Les données propres à la boutique respectent cette règle. La fiche commune, l'annuaire et `commandeSim` ne la respectent pas.
- **Scénario.** Un compte d'une boutique désactivée, qui appelle le SDK directement, peut encore :
  - lire les 64 tranches de l'annuaire, soit environ 15 700 fiches avec numéro d'identité et numéro personnel ;
  - modifier n'importe quelle fiche ;
  - ajouter, déplacer ou effacer des SIM par `commandeSim`.
- **Correction.**
  - Ajouter la boutique active à `hasProfile()`. Cela coûte une lecture de règle de plus par requête, pas par document.
  - Relire la boutique, dans la transaction, dans `commandeSim`, `genererCodeLiaison`, `listClientHistory` et `ouvrir`.
  - Ajouter un test avec deux boutiques, dont une désactivée.

### SEC-19 — `check:audit` est rouge

**IMPORTANT, parce que la porte de qualité est fermée · effort S · exploitabilité faible, vérifiée.**

- **`react-router` et `react-router-dom` 7.18.4** : deux avis hauts (GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj), corrigés en 7.18.5. Ils visent le rendu serveur et le décodeur turbo-stream du mode framework. L'application, elle, utilise `BrowserRouter` en mode déclaratif, sans loader.
- **`websocket-driver` 0.7.5** : huit avis, dont un critique (GHSA-v36f-rjg3-3v46), corrigés en 0.8.3.
  - La version est épinglée par `overrides` dans `package.json` depuis `49ffeb3` (23 septembre).
  - Elle est tirée par `faye-websocket`, donc par `@firebase/database`. Ni Realtime Database ni `getDatabase` ne sont utilisés, et le navigateur sert avec le WebSocket natif.
  - `faye-websocket` 0.11.4 accepte `websocket-driver >= 0.5.1`.
- **`cross-spawn` 7.0.6, dans `functions`** : un avis critique et deux hauts, qui ne visent que Windows. Le paquet vient de google-gax, par rimraf, glob et foreground-child. Les functions tournent sous Linux.
- **Correction.** Un paquet par commit (`AGENTS.md`) :
  1. `react-router-dom` en 7.18.5 ou plus ;
  2. l'override `websocket-driver` en 0.8.3, à la racine et dans `functions` (correction pendant le lot E2 : `functions` n'a pas d'override, son lock suffit) ;
  3. `cross-spawn` en 7.1.1 ou plus.

  Ce qui ne pourrait pas monter prend une exception datée et justifiée dans `scripts/auditWithExceptions.mjs`.

### BUG-14 — Hors ligne, « Modifier la fiche » perd les SIM avec le nom

**IMPORTANT · effort S · ordre des appels vérifié, comportement exact de Firestore probable.**

- **Où.** `src/components/clients/ModifierFiche.jsx` (vers la ligne 207) : `enregistrer` attend `editClient` avant les `commandeSim`, qui passent par la file. `editClient` est une écriture directe : `getDoc` puis `updateDoc`, avec trois nouvelles tentatives.
- **Ce qui se passe hors ligne.**
  - Fiche absente du cache : `getDoc` échoue en `unavailable`, que `classifyError` ne range pas en erreur réseau. Après 7 à 10 s, la caissière lit « Une erreur inattendue s'est produite. », et ni le nom ni la SIM ne sont enregistrés.
  - Fiche en cache : le bouton reste sur « Enregistrement… » jusqu'au retour du réseau.
  - Les deux contredisent la règle « la caissière n'attend jamais le réseau ».
- **Correction.**
  - Envoyer d'abord les gestes sur les SIM, par la file, puis la personne.
  - Hors ligne, si la personne a changé, dire « Nom et numéros : connexion nécessaire. » et enregistrer quand même les SIM.
  - Ranger `unavailable` parmi les erreurs réseau.

### UI-07 — Échap sur la confirmation d'une transaction ferme toute la saisie

**IMPORTANT · effort S à M · vérifié dans le code.**

- **Où.**
  - `src/components/transactions/TransactionForm.jsx` (vers les lignes 684 à 718) : un calque fait main, sans rôle ni nom.
  - `TransfertArgentForm.jsx` (vers 250 à 281) : `role="dialog"`, mais aucun focus géré.
  - Les deux s'ouvrent dans le `Dialog` « Enregistrer une transaction » de `Transactions.jsx`, hors de sa pile.
- **Effet.**
  - Échap déclenche la fermeture du dialogue parent : le client, le montant, le réseau et le transfert sont perdus, sans brouillon.
  - Le focus n'entre pas dans la confirmation, et Tab parcourt les champs cachés dessous.
  - Un lecteur d'écran n'annonce rien.
- **Pourquoi c'est important.** C'est le geste le plus fréquent de la caisse. Le défaut existait avant le 18 novembre dans `TransactionForm`, et `TransfertArgentForm` l'a recopié.
- **Correction.** Un `Dialog` imbriqué : la pile ne ferme que la confirmation, et le focus revient au bouton.

### Mineurs

**Argent et données**

- **BUG-15 — « Encaissé à … ? » ignore les tranches encore dans la file** (`src/utils/demandesAgent.js`, `encaisseApres`).
  - Scénario : une tranche en espèces attend dans la file, et la caissière accepte une demande Orange Money du même montant. L'agent paie deux fois, puis la tranche en espèces est refusée.
  - La fenêtre est étroite : la file part dès le retour du réseau.
  - Correction : compter `reglementsEnAttente`, ou griser « Accepter » tant que la ligne a une tranche en attente. S.
- **BUG-16 — L'anti-doublon serveur de `commandeSim` ne voit pas les anciennes fiches à une SIM dont le code porte des séparateurs** (« 70-12-34-56 »).
  - Ces fiches n'ont pas `identifiantsAgent`, et le serveur compare la valeur exacte.
  - Il faut d'abord mesurer leur nombre par une lecture de la base. C'est une décision humaine, puisque cette lecture se fait en production.
  - Ensuite, normaliser les codes, ou poser `identifiantsAgent` sur toutes les fiches. S, puis M.
- **BUG-17 — Une tranche rendue par « Rembourser » reste dans `reglements`.** L'historique Oxygen affiche « payé » alors que le reste est revenu. À convenir avec Oxygen. S.
- **SEC-16 élargi.** `demandeur.compte` et `demandeur.personne`, des identifiants Oxygen, sont maintenant recopiés de la demande vers la ligne et vers chaque tranche (`traceDeLaDemande`, `tranche.js`), et toute la boutique les lit.
  - Correction : ne garder que `nom` et `titre`.
  - Cela touche la forme de `lireActivite` : à convenir avec Oxygen, comme SEC-16.
- **SEC-20 — Pour `deposer` (`positionParTelephone`), `maxInstances: 1` borne les appels simultanés, pas le volume.** Chaque jeton bien formé coûte une lecture, et une rafale occupe l'unique instance.
  - Sans revenir sur la décision de laisser `deposer` public : un jeton signé (un HMAC qui porte l'expiration), vérifié en mémoire avant toute lecture, ou App Check sur cette seule callable (à voir avec SEC-11).
  - Plus une TTL sur `expireLe`. S à M.
- **SEC-21 — Le `codeTransfert` est gardé sans limite**, avec le téléphone et le nom du client, et recopié dans `auditLogs`. C'est le code qui permet de retirer l'argent chez Western Union, Ria ou MoneyGram.
  - La durée de conservation est à décider par l'utilisateur.
  - Au minimum : effacer le code quand la ligne est validée ou supprimée, et ne plus le recopier dans le journal. S.
- **SEC-22 — D'autres callables ne relisent pas la boutique** (relevé pendant le lot E2, hors du périmètre de SEC-18).
  - Les commandes de dettes internes et de collaboration (`declareInternalDebtSettlement`, `declareInternalDebtCompensation`, leurs confirmations et refus, `rejectStoreCollaboration`) lisent le profil, pas la boutique. Les collaborations sont actives (`COLLABORATIONS_ENABLED`).
  - `relier` (Oxygen) ne relit pas la boutique qui a émis le code : un code émis avant la désactivation reste utilisable 15 minutes.
  - Correction : `exigerBoutiqueActive`, comme pour SEC-18. S. Lot E4.

**Résilience**

- **RES-01 — L'ordre de la file suit l'horloge du poste** (`stockageEnvois.js`). Une horloge reculée envoie un règlement avant sa saisie, qui est alors refusé définitivement. Correction : un ordre monotone persistant. S à M.
- **RES-02 — Un signal Oxygen en échec réseau ne garde que `error.name`.** Ajouter `cause: error?.cause?.code`. S.
- **RES-03 — Une panne d'IndexedDB arrête la file sans relance** (`fileEnvoi.js`). Ajouter une relance après 30 s dans le `catch` de `vider`, et un `.catch` dans `abonner`. S.
- **RES-04 — Scripts d'administration.** `deleteExistingAccounts.mjs` et `restoreDeletedAccount.mjs` avalent deux échecs : la suppression d'un profil, et l'écriture du journal d'audit. Ajouter un `console.error` et un code de sortie non nul. S.

**Front et interface**

- **UI-05 élargi.** Le suffixe « [400] » n'est retiré qu'en aval (`fileEnvoi.js`, `positionTelephoneService.js`), pas à la source (`callableError`, `simService`).
  - Les nouveaux écrans l'affichent : la position et les numéros du Profil, la case des transferts, le retrait d'une SIM par le patron.
  - « deadline-exceeded » s'afficherait en anglais.
  - La correction reste celle du lot D2 du 18 novembre.
- **PERF-06 — Le contrôle de doublon des SIM parcourt toute la base à chaque frappe.**
  - `porteurDe` prend environ 33 ms sur 15 700 fiches. « Modifier la fiche » avec 3 SIM prend environ 230 ms par rendu.
  - La valeur de `ClientsContext` n'est pas mémoïsée.
  - Correction : un index « chiffres → porteur », mémoïsé dans le contexte. S à M.
- **UI-08 — Dans « Détails », le patron voit un bouton « Code de liaison Oxygen » qui ne peut qu'échouer** (`DetailsFichePanel.jsx`). `genererCodeLiaison` refuse `system_manager`, et ce bouton reçoit en plus le focus à l'ouverture. Correction : une prop pour le masquer. S. Relevé par deux relecteurs.
- **UI-09 — Accessibilité des écrans récents.** Treize points, tous S, à traiter au fil de l'eau (`DESIGN.md` §14) :
  - Profil : les zones de message sont montées avec leur texte, et le focus tombe sur la page après « Enregistrer » (position, numéros, case des transferts) ;
  - « Retirer une SIM » : l'erreur reste affichée pour la SIM suivante ;
  - « Modifier la fiche » : le focus ne se déplace pas, et le retour perd la recherche et la page ;
  - les alertes des SIM ne sont pas reliées à leurs champs ;
  - « Voir sur la carte » : le nom accessible diffère du libellé visible ;
  - l'épingle Leaflet est un « bouton » sans action au clavier ;
  - les annonces de la recherche GPS sont bavardes, et les avertissements ne sont pas annoncés ;
  - `OptimisticToast`, seul canal des refus des gestes de ligne, n'a ni rôle ni `aria-live` ;
  - les refus des SIM sont en `outflow` au lieu de `danger` ;
  - Boutiques du patron : un changement récent ne se signale que par la couleur et la graisse (c'est le garde-fou de SEC-14) ;
  - « Modifier » et « Retirer » se répètent sans numéro de SIM, et les raisons de désactivation ne sont que dans `title` ;
  - la page du téléphone affiche le bandeau hors ligne du CRM.
- **UI-10 — Les toasts de succès naissent avec leur texte** (relevé par la relecture du lot E4, laissé ouvert).
  - `Toast.jsx` et `OptimisticToast.jsx` montent un `role="status"` déjà rempli. Un lecteur d'écran ne lit pas toujours une zone qui naît avec son texte : « SIM … supprimée » après un retrait depuis une ligne peut passer sans un mot. Les erreurs, en `role="alert"`, sont lues.
  - Le motif est antérieur à l'audit et sert neuf écrans (`toasts.map`). La correction est une zone d'annonce toujours montée par conteneur, où le texte arrive ensuite ; elle touche les neuf, et les tests qui cherchent un `status`.
  - Rien ne se perd à l'écran : le toast se voit, et la liste montre le geste fait. S à M, à faire dans un lot à part si l'utilisateur le veut.

**Qualité**

- **QUA-10 — Les tests de règles visent le port 8080 en dur.** Ils ne peuvent pas tourner à côté de l'émulateur de développement. Seul `jetonsPosition.rules.test.js` lit `FIRESTORE_EMULATOR_HOST`. Correction : faire lire l'hôte à `tests/firestore/helpers.js`, comme le fait déjà `reproduce-rules.mjs`. S. **Avancé pendant le lot E2** : `helpers.js` a `emulateurFirestore()`, que lisent cinq fichiers (les quatre touchés par SEC-18 et TC-463). Il en reste 19.
- **RES-05 — `storeTransactionCommand` n'a pas de `catch`** (relevé par la relecture du lot E1). Une erreur déterministe et ordinaire, comme « Type de transaction non reconnu. » de `financialUtils`, y devient `internal`. La file, ordonnée, la retenterait alors sans fin pour les saisies, les annulations et les corrections, et bloquerait tout derrière elle. Correction : le tri de BUG-12 (`estPannePassagere`) ; le reste en refus journalisé. S à M. Lot E4.
- **QUA-11 — Tests fragiles sous charge.** GE-02 (TC-206), VO-01 (TC-312), TC-448-24, puis le 14 décembre TC-200 (« transit », « recharge le réseau »), TC-442-01 et TC-266-09 (la page historique encore en chargement différé), ont dépassé leur délai sur une suite complète et passent seuls. TC-456-30 attendait la coupure de l’écoute sans `waitFor` : corrigé pendant le lot E1. TC-256 (des données d'un autre fichier) et TC-458 (le premier `beforeEach` limité à 10 s) ont été corrigés le 13 décembre (`0555791`, `8b9f049`).

### À décider par l'utilisateur

1. **« Déplacer vers cette fiche » efface l'autre fiche en un clic** quand elle n'a plus de SIM (`DeplacerSim.jsx`, choix de la spec du 6 décembre). Faut-il une confirmation, dans ce cas seulement ?
2. **Fiche à une SIM.** Son code et son numéro restent modifiables par écriture directe depuis n'importe quelle boutique, ce que permet la spec du 4 décembre. Ces modifications passent sans contrôle de doublon au serveur, sans `journalSims` et sans signal à Oxygen. Une demande acceptée sans `code` prend le code actuel de la fiche. Oxygen envoie-t-il toujours `code` (contrat v11) ? À confirmer avec Oxygen.
3. **Les caisses du patron** (`listNetworkCaisses`) montrent le stock et les espèces bruts, argent du siège et des transferts compris. Est-ce voulu ?
4. **Le rôle `member`** est accepté par les functions mais absent du front, qui le refuse à la connexion. Existe-t-il des comptes `member` ?
5. **Une SIM payeuse déplacée** vers une autre fiche entre la demande et l'acceptation n'est pas revérifiée (la spec dit « l'acceptation ne change pas »). Est-ce acceptable ?
6. **Durée de conservation des codes de transfert** (SEC-21).

**Réponses de l'utilisateur, le 14 décembre 2026 :**

1. Oui : une confirmation quand l'autre fiche va disparaître. Lot E3.
2. Rien à demander à Oxygen. Une demande dont le code n'est pas sur la fiche n'aboutit pas, et le serveur revérifie la SIM à l'acceptation. Aucun changement.
3. Oui : les caisses brutes du patron sont voulues. Aucun changement.
4. Les caissières travaillent sur le compte de la boutique : il n'existe pas de comptes `member` à part. Aucun changement. Le rôle reste accepté, sans emploi, par les functions.
5. Oui : c'est acceptable. Aucun changement.
6. Oui : effacer le code de retrait quand le transfert est terminé ou annulé, et ne plus le recopier dans le journal. Lot E2. Les codes des lignes déjà closes en production demandent un script, que l'utilisateur lancera.

### Vérifié et sain

- **Règles.**
  - Les champs de la fiche à plusieurs SIM sont fermés aux navigateurs. La SIM principale est figée, et une telle fiche ne se supprime pas depuis un navigateur.
  - `jetonsPosition` n'est lisible que par le compte qui a ouvert le jeton.
  - Le refus par défaut final est présent.
- **Commandes.**
  - `storeTransactionCommand` : `readActor` relit le profil et la boutique active, le `storeId` vient du profil, les montants sont des entiers sûrs, et chaque geste écrit son journal.
  - `acceptAgentRequest` et `accepterRemboursement` font toutes leurs lectures avant d'écrire, et revérifient le type, la fiche, le mode et le reste.
  - `addTransactionPayment` et `addTransactionRefund` sont intacts après leur découpage.
  - `commandeSim` contrôle les doublons dans la transaction, et son journal sert de clé de rejeu.
- **Oxygen.**
  - Le point d'entrée n'accepte que son compte de service, avec une table d'actions fermée.
  - Les codes de liaison sont hachés, valables 15 minutes, bloqués après 5 échecs, et leur rejeu est borné (SEC-17).
  - Le nom de l'agent n'est rendu qu'à une liaison active.
  - Les signaux partent en HTTPS, avec un jeton d'identité, un délai de 3 s et un journal nommé. Rien ne part d'un projet `demo-*`.
- **Page publique `/position/:jeton`.**
  - Le jeton fait 128 bits, vit 10 minutes et ne sert qu'une fois. Tout jeton invalide reçoit le même refus.
  - La page ne fait que proposer un point : l'enregistrement reste au `store_admin`, avec un journal.
- **Front.**
  - Toutes les écoutes se ferment : demandes d'agent, jeton de position, `watchPosition`, carte Leaflet.
  - Des verrous empêchent le double clic.
  - Les gestes sur les SIM passent par la file. La position, le code de liaison et le QR code sont grisés hors ligne.
  - `Dialog.jsx` gère le focus, son piège, Échap et la restitution.
  - Aucun jeton de couleur absent du thème, aucun emoji brut, et les animations sont sous `motion-safe`.
- **Index et instances.** Les nouveaux index composites correspondent aux requêtes. Les callables récentes tournent en us-central1, avec `maxInstances: 1` et `cpu: 'gcf_gen1'`.

### Plan de remédiation proposé

| Lot | Contenu | Critère de sortie |
|---|---|---|
| E1 — l'argent | BUG-10, BUG-11 (refus), BUG-12, BUG-13 ; BUG-15 avec eux | Pour chacun, un test rouge puis vert ; suites functions, unit et composants vertes. Déploiement humain : `storeTransactionCommand`, `addTransactionPayment`, `addTransactionRefund`, puis le front |
| E2 — sécurité | SEC-18 (règles et quatre callables, test à deux boutiques dont une désactivée) ; SEC-19 (un paquet par commit) | `check:audit` vert ; test de règle rouge puis vert. Déploiement humain : les règles, puis les functions |
| E3 — la caisse au quotidien | BUG-14, UI-07, UI-05 à la source, UI-08 | Tests de composant rouges puis verts |
| E4 — au fil de l’eau | RES-01 à RES-05, PERF-06, UI-09, QUA-10, SEC-20, SEC-22 | Un commit par point |
| D — décisions | Les six points ci-dessus ; SEC-16 élargi et BUG-17 avec Oxygen ; mesure de BUG-16 en production (humaine) | Réponses de l'utilisateur, puis d'Oxygen |

Une correction métier et un nettoyage ne partagent pas un lot. Tout déploiement reste une décision humaine.

**Point d'arrêt `ADOPTION.md`** : rien n'est corrigé tant que l'utilisateur n'a pas validé le périmètre.

### Suivi des lots

- **E1, l'argent** : BUG-10 à BUG-13 et BUG-15 corrigés, relus (aucun critique, aucun important, six mineurs corrigés), sur la branche `fix/audit-e1`. Plan et détail : `docs/superpowers/plans/2026-12-14-audit-e1.md`. Déploiement : `docs/deployer-les-functions.md` §19.
- **E2, la sécurité** : SEC-18, SEC-19 et SEC-21 corrigés, relus (aucun critique, aucun important, cinq mineurs corrigés), sur la branche `fix/audit-e2`, partie de E1. `check:audit` est vert. Plan et détail : `docs/superpowers/plans/2026-12-14-audit-e2.md`. Déploiement : §20. Le script des codes déjà clos (`scripts/effacerCodesTransfert.mjs`) reste à lancer par l'utilisateur. Relevé en route : SEC-22, versé au lot E4.
- **E3, la caisse au quotidien** : UI-05 à la source, UI-08, la décision n° 1 (confirmer « Déplacer » quand l'autre fiche disparaît), BUG-14 et UI-07 sont corrigés, sur la branche `fix/audit-e3`. La relecture a trouvé un important, corrigé : la fenêtre restée ouverte après l'envoi des SIM se croyait en doublon d'elle-même. Ses mineurs sont corrigés aussi. Front seul. Plan : `docs/superpowers/plans/2026-12-15-audit-e3.md`.
- **E4, au fil de l'eau** : RES-01 à RES-05, PERF-06, UI-09 (les treize points), QUA-10, SEC-20 et SEC-22 sont corrigés, sur la branche `fix/audit-e4`. Une régression de RES-05, vue par TC-351 IDEM-08, est corrigée : une transaction fermée ou expirée se retente. La relecture indépendante (Opus, le 15 décembre) n'a trouvé ni critique ni important. Ses huit mineurs sont corrigés sur la branche `fix/relecture-e4`, dont le journal d'après le commit, qui pouvait faire passer une opération faite pour refusée. Un point qu'elle laissait ouvert devient UI-10. Plan : `docs/superpowers/plans/2026-12-15-audit-e4.md`. Déploiement : `docs/deployer-les-functions.md` §21, avec le récapitulatif de tout l'audit.

**Réponses de l'utilisateur, le 15 décembre 2026, aux questions laissées par les lots :**

1. Une ligne remboursée en deux modes s'annule puis se ressaisit (BUG-11). C'est accepté : aucun changement.
2. La décision d'effacer les codes de retrait ne couvre pas les sauvegardes de Firestore (SEC-21). Aucun changement.
3. Hors ligne, un nom changé dans « Modifier la fiche » attend la connexion (BUG-14). C'est accepté : aucun changement.
4. Oui : à la création aussi, prendre la dernière SIM d'une autre fiche se confirme, avec la même règle que la décision n° 1. Fait sur la branche `fix/audit-d` (TC-448-25 à 27, d'abord numérotés 19 à 21, des numéros déjà pris).

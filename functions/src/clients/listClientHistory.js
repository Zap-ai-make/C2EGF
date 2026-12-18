/**
 * listClientHistory.js — tout ce qu'un agent a fait, quelle que soit la boutique.
 *
 * POURQUOI CETTE FONCTION EXISTE
 * ──────────────────────────────
 * `firestore.rules` ferme `clients/{storeId}/history` aux autres boutiques, et
 * la lecture par groupe de collections est réservée au gérant système. Aucune
 * requête navigateur ne peut donc répondre à « combien cet agent doit-il, toutes
 * boutiques confondues ». L'Admin SDK le peut, et c'est ici qu'on décide ce qui
 * sort — exactement le motif de `listOutstandingDrafts` pour le dealer.
 *
 * ⚠ LE DEALER EST REFUSÉ. Les règles ne lui donnent qu'un agrégat sans identité
 *   client ; cette fonction rend des noms et des montants nominatifs.
 */

import { AggregateField } from 'firebase-admin/firestore'
import { DealerRequestError } from '../errors.js'
import {
  exigerBoutiqueActive,
  readValidatedProfile,
  validateAuthUid,
  validateInputPayload,
} from '../dealerRequests/shared.js'
import { construireHistoriqueClient, enMillisecondes } from './historiqueClient.js'
import { listerCreditsReseau, validerDemandeCredits } from './creditsReseau.js'
import { validerClientId } from './validerClientId.js'
import { COLLECTION_STATS, additionnerStats, resumerStats } from './statsClient.js'
import { simsDe } from './simsFiche.js'

/** La taille d'une page. Le panneau charge la suite à la demande. */
export const PAGE = 50

// Réexporté : `commandeSim` et `genererCodeLiaison` le lisent ici depuis toujours.
export { validerClientId }

/**
 * Le curseur, ou `null` s'il n'y en a pas.
 *
 * ⚠ C'EST LE CHEMIN DU DERNIER DOCUMENT LU, PAS UN HORODATAGE. Mesuré sur
 *   émulateur : un curseur construit depuis `toMillis()` perd les nanosecondes,
 *   et tout document de la même milliseconde mais de nanos inférieurs disparaît
 *   de la page suivante — sans erreur, sans compteur. Repartir du SNAPSHOT
 *   compare les valeurs réelles, à pleine précision.
 *
 * ⚠ UN CURSEUR MAL FORMÉ EST REFUSÉ, JAMAIS IGNORÉ. L'ignorer renverrait
 *   silencieusement la première page : l'appelant croirait avancer et relirait
 *   indéfiniment les mêmes lignes.
 */
export function validerCurseur(valeur) {
  if (valeur === undefined || valeur === null) return null
  const chemin = valeur?.chemin
  if (
    typeof valeur !== 'object'
    || Array.isArray(valeur)
    || typeof chemin !== 'string'
    || !/^clients\/[^/]+\/history\/[^/]+$/.test(chemin)
  ) {
    throw new DealerRequestError('INVALID_HISTORY_CURSOR', 'Curseur de pagination invalide.')
  }
  return { chemin }
}

/**
 * Les rôles qui peuvent lire l'historique nominatif d'un agent.
 *
 * ⚠ UNE LISTE BLANCHE, PAS UNE LISTE NOIRE. Ce contrôle refusait nommément le
 *   dealer et laissait passer tout le reste. Un rôle ajouté plus tard — un
 *   partenaire, un auditeur, un compte de service — aurait hérité en silence de
 *   l'accès à l'historique financier nominatif de TOUS les agents, dans TOUTES
 *   les boutiques. Un oubli ne doit pas ouvrir une porte ; il doit en fermer une.
 *
 * ⚠ LES NOMS SONT CEUX DE `firestore.rules`, et il faut les y lire plutôt que
 *   les deviner : le rôle de caissière s'appelle `member`, pas `store_member`.
 *   Le test de ce handler utilisait justement `store_member` — un rôle qui
 *   n'existe nulle part — et la liste noire le laissait passer. Il prouvait donc
 *   que la fonction accepte un rôle inexistant, et ne prouvait rien sur le rôle
 *   réel. Voir `firestore.rules` : `profile().role in ['store_admin', 'member']`.
 *
 * `system_manager` y figure parce que les règles lui accordent déjà la lecture
 * globale de l'historique (`match /{path=**}/history/{docId}`) : l'exclure ici
 * lui refuserait par la fonction ce qu'il obtient par la base.
 */
const ROLES_AUTORISES = Object.freeze(['store_admin', 'member', 'system_manager'])

const validerProfilBoutique = (profile) => {
  if (!profile?.active) {
    throw new DealerRequestError('PROFILE_INACTIVE', 'Votre compte est désactivé.')
  }
  if (!ROLES_AUTORISES.includes(profile?.role)) {
    throw new DealerRequestError(
      'HISTORY_ROLE_FORBIDDEN',
      "L'historique nominatif d'un agent n'est accessible qu'aux comptes de boutique.",
    )
  }
}

/** La limite d'un `in` de Firestore. */
const MAX_FICHES_HISTORIQUE = 30

/**
 * Les fiches dont on lit les opérations : celle demandée, puis ses
 * `anciennesFiches` — celles qu'une réunion a supprimées
 * (spec 2026-12-16-reunir-fiches-personne-design.md). La réunion n'écrit
 * aucune opération : chacune garde le `clientId` de sa fiche d'origine.
 */
function fichesDeLHistorique(clientId, fiche) {
  const ids = [clientId]
  const anciennes = Array.isArray(fiche?.anciennesFiches) ? fiche.anciennesFiches : []
  for (const id of anciennes) {
    if (typeof id === 'string' && id && !id.includes('/') && !ids.includes(id)) ids.push(id)
  }
  return ids.slice(0, MAX_FICHES_HISTORIQUE)
}

/**
 * Les totaux, calculés sur TOUT l'historique du client.
 *
 * ⚠ ILS NE PORTENT PAS SUR LA PAGE. Un nombre qui grandit à chaque « charger
 *   plus » se lit comme un total alors qu'il n'en est pas un.
 *
 * ⚠ CE SONT DES COMPTES, PAS DES SOMMES, ET C'EST UNE DÉCISION. Une ligne
 *   annulée ou mise à la corbeille garde son `montant` alors que l'argent est
 *   déjà revenu aux soldes : l'additionner ferait dire au panneau que l'agent a
 *   déposé une somme qui n'existe plus. L'exclure proprement demanderait de
 *   soustraire des agrégats filtrés sur le statut ET sur le type — deux
 *   énumérations qui sous-estiment en silence ce qu'elles ne connaissent pas.
 *   Les seuls chiffres financiers du panneau viennent donc des non terminées,
 *   qui sont lues en entier : `resteAEncaisser` et `resteAPayer`.
 *
 * ⚠ LE COMPTE GLOBAL SE FAIT SANS `orderBy`, ET C'EST TOUT LE POINT. Firestore
 *   exclut d'une requête triée les documents qui ne portent pas le champ trié :
 *   une vieille ligne sans `createdAt` ne peut pas être listée. Mesuré sur
 *   émulateur : 3 documents au total, 2 seulement une fois `orderBy('createdAt')`
 *   posé. L'écart devient `nonDatees` — un nombre affiché plutôt qu'un silence.
 */
async function calculerTotaux(db, duClient) {
  const base = duClient(db.collectionGroup('history'))

  const [global, datees] = await Promise.all([
    base.aggregate({ n: AggregateField.count() }).get(),
    base.orderBy('createdAt', 'desc').aggregate({ n: AggregateField.count() }).get(),
  ])

  const operations = global.data().n ?? 0
  return { operations, nonDatees: Math.max(0, operations - (datees.data().n ?? 0)) }
}

/** Le compte d'opérations par boutique — une requête par boutique active. */
async function compterParBoutique(db, duClient, boutiques) {
  const comptes = await Promise.all(boutiques.map(async ({ storeId, storeName }) => {
    const snap = await duClient(db.collection(`clients/${storeId}/history`))
      .aggregate({ n: AggregateField.count() })
      .get()
    return { storeId, storeName, operations: snap.data().n ?? 0 }
  }))
  return comptes
    .filter((b) => b.operations > 0)
    .sort((a, b) => b.operations - a.operations || a.storeName.localeCompare(b.storeName, 'fr'))
}

const JOUR_MS = 24 * 3_600_000

/** Les périodes du rythme, en jours. */
const PERIODES_RYTHME = Object.freeze({ '7j': 7, '30j': 30, '12m': 365 })

/** Les lignes qui n'ont pas eu lieu, écrites par `storeTransactionCommand`. */
const STATUTS_RETIRES = Object.freeze(['Supprimée', 'Annulée'])

/** « 18/12/2026 », la date d'ajout d'une SIM, en millisecondes ; 0 si illisible. */
const dateAjoutEnMs = (dateAjout) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dateAjout ?? '').trim())
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : 0
}

/**
 * Le plus tôt connu où la personne a travaillé avec le réseau : la création de
 * la fiche, ou 0 (pas de borne) si elle n'est pas datée.
 *
 * ⚠ UNE FICHE RÉUNIE EST PLUS VIEILLE QUE SA FICHE GARDÉE. Les anciennes
 *   fiches sont supprimées avec leur `createdAt` ; leurs SIM, déplacées dans la
 *   gardée, gardent leur date d'ajout. Sans elles, le rythme sur douze mois
 *   ignorerait les opérations faites avant la création de la gardée.
 */
function debutDeLaFiche(fiche, reunie) {
  const creeLe = enMillisecondes(fiche?.createdAt)
  if (!reunie || !creeLe) return creeLe
  const ajouts = simsDe(fiche).map((sim) => dateAjoutEnMs(sim.dateAjout)).filter((t) => t > 0)
  return Math.min(creeLe, ...ajouts)
}

/**
 * Les statistiques de la fiche (spec 2026-12-18-statistiques-client §9, §10.1).
 *
 * ⚠ UNE LECTURE PAR FICHE, PAS UNE PAR OPÉRATION. Les durées sont tenues au
 *   règlement dans `statsClients` ; seul le rythme se compte ici, par
 *   agrégation (une lecture par millier de lignes).
 *
 * ⚠ LE RYTHME COMPTE TOUT, PUIS RETIRE LES LIGNES QUI N'ONT PAS EU LIEU.
 *   Firestore refuse `not-in` à côté du `in` d'une fiche réunie ; deux comptes
 *   et une soustraction marchent dans les deux cas.
 *
 * ⚠ UNE FICHE RÉCENTE N'EST PAS DIVISÉE PAR 52. La période part au plus tôt
 *   de la création de la fiche : un agent arrivé il y a deux semaines lirait
 *   sinon « 0,2 opération par semaine » sur douze mois.
 */
async function lireStatistiques(db, { ids, duClient, fiche, maintenant = new Date() }) {
  const documents = await db.getAll(...ids.map((id) => db.collection(COLLECTION_STATS).doc(id)))
  const stats = additionnerStats(documents.map((d) => (d.exists ? d.data() : null)))

  const creeLe = debutDeLaFiche(fiche, ids.length > 1)
  const rythme = {}
  await Promise.all(Object.entries(PERIODES_RYTHME).map(async ([periode, jours]) => {
    const debut = Math.max(maintenant.getTime() - jours * JOUR_MS, creeLe)
    const base = duClient(db.collectionGroup('history')).where('createdAt', '>=', new Date(debut))
    const [tout, retirees] = await Promise.all([
      base.aggregate({ n: AggregateField.count() }).get(),
      base.where('statut', 'in', STATUTS_RETIRES).aggregate({ n: AggregateField.count() }).get(),
    ])
    const operations = Math.max(0, (tout.data().n ?? 0) - (retirees.data().n ?? 0))
    const semaines = Math.max(1, (maintenant.getTime() - debut) / JOUR_MS / 7)
    rythme[periode] = { operations, parSemaine: Math.round((operations / semaines) * 10) / 10 }
  }))

  return { ...resumerStats(stats, maintenant), rythme }
}

/**
 * Le badge du client choisi à la caisse : une lecture, dans l'appel des
 * crédits qui part déjà (spec §10.2).
 *
 * ⚠ UN BADGE ILLISIBLE NE COÛTE PAS L'ALERTE DES CRÉDITS. Il est rendu
 *   absent (`undefined`), et le poste garde celui qu'il connaissait.
 */
async function lireBadge(db, clientId) {
  try {
    const snap = await db.collection(COLLECTION_STATS).doc(clientId).get()
    return resumerStats(snap.exists ? snap.data() : null, new Date()).badge
  } catch (erreur) {
    console.error('[listClientHistory] badge indisponible', erreur)
    return undefined
  }
}

export async function listClientHistoryHandler(request, { db, Filter, taillePage = PAGE }) {
  const actorUid = validateAuthUid(request.auth?.uid)
  const data = request.data ?? {}
  // ⚠ LE MODE `credits` (spec 2026-12-15-credits-reseau) A SA PROPRE LISTE
  //   BLANCHE. La caisse le demande à chaque client désigné ; il vit ici, et
  //   pas dans une function à part, parce que le quota CPU de la région compte
  //   chaque function (docs/deployer-les-functions.md).
  const credits = data.mode !== undefined
  validateInputPayload(data, credits ? ['mode', 'clientId', 'codes', 'sansBadge'] : ['clientId', 'curseur'])
  const demandeCredits = credits ? validerDemandeCredits(data) : null
  const clientId = credits ? null : validerClientId(data.clientId)
  // La fiche est relue (ses `anciennesFiches`) : « a/b » serait un chemin de
  // collection. Refusé net, comme `commandeSim`, plutôt qu'une erreur interne.
  if (clientId?.includes('/')) throw new DealerRequestError('INVALID_CLIENT_ID', 'Identifiant client invalide.')
  const curseur = credits ? null : validerCurseur(data.curseur)

  const { profile } = await readValidatedProfile(db, actorUid, validerProfilBoutique)
  // SEC-18 : une boutique désactivée ne lit plus l'historique d'un agent.
  // Le patron n'a pas de boutique.
  if (profile.role !== 'system_manager') await exigerBoutiqueActive(db, profile.storeId)

  if (credits) {
    // Le poste qui connaît déjà le badge du jour le dit : une lecture de moins.
    const [resultat, badge] = await Promise.all([
      listerCreditsReseau(db, Filter, { ...demandeCredits, storeIdAppelant: profile.storeId ?? null }),
      demandeCredits.clientId && data.sansBadge !== true ? lireBadge(db, demandeCredits.clientId) : undefined,
    ])
    return { success: true, ...resultat, ...(badge !== undefined ? { badge } : {}) }
  }

  // Une fiche réunie lit aussi les opérations de ses anciennes fiches. Une
  // lecture de plus ; sans `anciennesFiches`, les requêtes d'avant, à l'identique.
  const fiche = (await db.doc(`globalClients/${clientId}`).get()).data()
  const ids = fichesDeLHistorique(clientId, fiche)
  const duClient = (requete) => (ids.length === 1
    ? requete.where('clientId', '==', clientId)
    : requete.where('clientId', 'in', ids))

  // ⚠ `__name__` EN SECOND CRITÈRE : deux opérations peuvent partager la même
  //   seconde. Un curseur posé sur le seul `createdAt` sauterait les ex æquo ou
  //   les rendrait deux fois. Firestore ajoute `__name__` dans la direction du
  //   dernier `orderBy` — l'index composite couvre donc déjà cette requête.
  let requete = duClient(db.collectionGroup('history'))
    .orderBy('createdAt', 'desc')
    .orderBy('__name__', 'desc')
  if (curseur) {
    // ⚠ ON REPART DU SNAPSHOT, pas d'une valeur reconstruite : `startAfter`
    //   compare alors les champs triés à leur précision réelle, nanosecondes
    //   comprises. Une lecture de document de plus par page, contre des lignes
    //   d'argent qui disparaissent en silence : le marché est vite fait.
    const depuis = await db.doc(curseur.chemin).get()
    if (!depuis.exists) {
      throw new DealerRequestError(
        'INVALID_HISTORY_CURSOR',
        "Le repère de pagination n'existe plus. Rouvrir l'historique.",
      )
    }
    requete = requete.startAfter(depuis)
  }

  const premierePage = curseur === null

  // On demande une ligne de plus que la page : sa présence dit qu'il reste à
  // lire, sans coûter une seconde requête pour le savoir.
  const [historySnap, draftsSnap, storesSnap] = await Promise.all([
    requete.limit(taillePage + 1).get(),
    premierePage
      ? duClient(db.collectionGroup('drafts')).get()
      : Promise.resolve({ docs: [] }),
    db.collection('stores').get(),
  ])

  const nomsDeBoutique = new Map(storesSnap.docs.map((d) => [d.id, d.data()?.name ?? d.id]))

  const encore = historySnap.docs.length > taillePage
  const documentsPage = encore ? historySnap.docs.slice(0, taillePage) : historySnap.docs

  const { enCours, lignes, attente } = construireHistoriqueClient({
    history: documentsPage.map((d) => ({ id: d.id, chemin: d.ref.path, donnees: d.data() ?? {} })),
    drafts: draftsSnap.docs.map((d) => ({ id: d.id, chemin: d.ref.path, donnees: d.data() ?? {} })),
    nomsDeBoutique,
  })

  // ⚠ LE CURSEUR SORT DU DERNIER DOCUMENT LU, PAS DE LA DERNIÈRE LIGNE RENDUE.
  //   Un ravitaillement écarté par `construireHistoriqueClient` ne figure pas
  //   dans `lignes` mais occupe bien une place dans le tri : partir de la
  //   dernière ligne rendue le relirait à chaque page, et la pagination
  //   tournerait en rond sans jamais atteindre la fin.
  const dernier = documentsPage[documentsPage.length - 1]
  const curseurSuivant = encore && dernier ? { chemin: dernier.ref.path } : null

  // ⚠ UNE AGRÉGATION QUI ÉCHOUE NE DOIT PAS EMPORTER LES LIGNES. Les quatre
  //   agrégats partageaient un Promise.all sans garde : un index d'agrégation
  //   absent, un quota dépassé, et la réponse ENTIÈRE était perdue — y compris
  //   `lignes` et `enCours`, parfaitement lisibles. `wrapCallable` convertit
  //   alors l'erreur en 'internal', que le navigateur affiche « Une erreur
  //   inattendue s'est produite. » : aucun diagnostic, et un bouton Réessayer
  //   qui échouera toujours. La spec tranche noir sur blanc — ne PAS afficher
  //   de totaux plutôt qu'en afficher de faux.
  //
  // ⚠ `attente` SURVIT AU REPLI, et ce n'est pas un détail. Il ne vient d'aucun
  //   agrégat : il est calculé sur les non terminées, lues en entier. Le laisser
  //   tomber avec les comptes ferait afficher « 0 à encaisser · 0 à payer » en
  //   pied d'un encart dont chaque ligne montre son reste.
  let totaux = null
  let statistiques = null
  if (premierePage) {
    const boutiques = storesSnap.docs.map((d) => ({ storeId: d.id, storeName: d.data()?.name ?? d.id }))
    const lireTotaux = async () => {
      try {
        const [globaux, parBoutique] = await Promise.all([
          calculerTotaux(db, duClient),
          compterParBoutique(db, duClient, boutiques),
        ])
        return { ...globaux, ...attente, parBoutique }
      } catch (erreur) {
        console.error('[listClientHistory] agregats indisponibles', erreur)
        // `operations: null` dit « je ne sais pas », là où 0 dirait « aucune ».
        return { operations: null, nonDatees: 0, parBoutique: [], ...attente }
      }
    }
    // Même règle que les totaux : des statistiques illisibles n'emportent ni
    // les lignes ni les totaux, elles valent `null` et l'écran les tait.
    const lireStats = async () => {
      try {
        return await lireStatistiques(db, { ids, duClient, fiche })
      } catch (erreur) {
        console.error('[listClientHistory] statistiques indisponibles', erreur)
        return null
      }
    }
    ;[totaux, statistiques] = await Promise.all([lireTotaux(), lireStats()])
  }

  return {
    success: true,
    enCours,
    lignes,
    totaux,
    curseurSuivant,
    encore,
    ...(premierePage ? { statistiques } : {}),
  }
}

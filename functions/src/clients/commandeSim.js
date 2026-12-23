/**
 * commandeSim.js — ajouter, modifier, retirer une SIM d'une fiche client.
 *
 * Spec : docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Les gestes ».
 *
 * POURQUOI LE SERVEUR, ET PAS LE NAVIGATEUR
 * ─────────────────────────────────────────
 * La fiche est commune : toute boutique peut la modifier. Accrocher une SIM à
 * une fiche reliée à Oxygen ouvre l'activité future de cette SIM au compte du
 * patron de l'agent. La liste des SIM n'est donc écrite qu'ici, où l'anti-doublon
 * se fait DANS une transaction — deux boutiques qui envoient le même code en
 * même temps ne passent pas toutes les deux — et où chaque geste est journalisé.
 * Les règles Firestore refusent qu'un navigateur touche à ces champs.
 *
 * ⚠ LA BOUTIQUE D'UNE SIM AJOUTÉE VIENT DU PROFIL, JAMAIS DE LA CHARGE. C'est
 *   elle qui pourra retirer la SIM : la laisser choisir par l'appelant lui
 *   donnerait ce droit sur une SIM qu'elle n'a pas enregistrée.
 *
 * ⚠ LE JOURNAL EST AUSSI LA CLÉ DE REJEU. La file d'envoi renvoie un geste dont
 *   la réponse s'est perdue ; `journalSims/{commandeId}` existe alors déjà, et
 *   son `resultat` est rendu tel quel, sans rien réécrire. Sans cela, un renvoi
 *   ajouterait la SIM deux fois — ou refuserait la seconde comme un doublon
 *   d'elle-même, et la caisse afficherait un refus pour un geste réussi.
 */

import { DealerRequestError, HTTP_CODES } from '../errors.js'
import { exigerBoutiqueActive, readValidatedProfile, validateAuthUid, validateInputPayload } from '../dealerRequests/shared.js'
import { validerClientId } from './listClientHistory.js'
import { appliquerGeste, deplacerSim, identifiantsAgentDe, simsDe } from './simsFiche.js'
import { COLLECTION_JOURNAL_SIMS } from './journalSims.js'
import { COLLECTION_JOURNAL_VERIFICATION } from './identitesClients.js'
import { envoyerSignal } from '../oxygen/signal.js'
import { pousserSimsAOxygen } from '../oxygen/simsPoussees.js'

export { COLLECTION_JOURNAL_SIMS }

const CLES = Object.freeze(['commandeId', 'action', 'clientId', 'simId', 'sim', 'dateAjout', 'ageMs', 'sourceId', 'sourceSimId'])
const CHAMPS_SIM = Object.freeze(['codeAgent', 'numeroAgent', 'localite', 'agentCommercial'])
const ACTIONS = Object.freeze(['ajouter', 'modifier', 'retirer', 'deplacer'])

/** Ajouter et modifier : les comptes de boutique. Liste blanche (voir `listClientHistory.js`). */
const ROLES_BOUTIQUE = Object.freeze(['store_admin', 'member'])

/** Retirer : aussi le patron de C2EGF, sur n'importe quelle SIM. */
const PATRON = 'system_manager'

const DATE_FR = /^\d{2}\/\d{2}\/\d{4}$/

const texte = (valeur) => String(valeur ?? '').trim()
const chiffres = (valeur) => texte(valeur).replace(/\D/g, '')

const commandeInvalide = (message) => new DealerRequestError('INVALID_COMMANDE', message)

const identifiantSimple = (valeur) =>
  typeof valeur === 'string' && valeur.length > 0 && valeur.length <= 128 && valeur === valeur.trim() && !valeur.includes('/')

function validerCommande(data) {
  validateInputPayload(data, CLES)
  if (!identifiantSimple(data.commandeId)) throw commandeInvalide('Identifiant de commande invalide.')
  if (!ACTIONS.includes(data.action)) throw commandeInvalide('Geste inconnu.')
  const clientId = validerClientId(data.clientId)
  // `globalClients/a/b/c` est un chemin de document valide : voir genererCodeLiaison.js.
  if (clientId.includes('/')) throw new DealerRequestError('INVALID_CLIENT_ID', 'Identifiant client invalide.')
  if (!identifiantSimple(data.simId)) throw commandeInvalide('Identifiant de SIM invalide.')

  let sim
  if (data.action !== 'retirer') {
    const brute = data.sim
    if (!brute || typeof brute !== 'object' || Array.isArray(brute) || Object.getPrototypeOf(brute) !== Object.prototype) {
      throw commandeInvalide('Informations de SIM manquantes.')
    }
    const cles = Reflect.ownKeys(brute)
    if (cles.some((cle) => !CHAMPS_SIM.includes(cle) || typeof brute[cle] !== 'string')) {
      throw commandeInvalide('Informations de SIM invalides.')
    }
    sim = { ...brute }
  }

  const commande = { commandeId: data.commandeId, action: data.action, clientId, simId: data.simId, sim, dateAjout: data.dateAjout }
  if (data.action !== 'deplacer') return commande

  // Déplacer : la fiche qui porte la SIM, et la SIM sur elle.
  if (typeof data.sourceId !== 'string') throw commandeInvalide('Fiche de départ invalide.')
  const sourceId = validerClientId(data.sourceId)
  if (sourceId.includes('/')) throw new DealerRequestError('INVALID_CLIENT_ID', 'Identifiant client invalide.')
  if (sourceId === clientId) throw commandeInvalide('Une SIM ne se déplace pas vers sa propre fiche.')
  if (!identifiantSimple(data.sourceSimId)) throw commandeInvalide('Identifiant de SIM invalide.')
  return { ...commande, sourceId, sourceSimId: data.sourceSimId }
}

const validerProfil = (action) => (profile) => {
  if (!profile?.active) throw new DealerRequestError('PROFILE_INACTIVE', 'Votre compte est désactivé.')
  const boutique = ROLES_BOUTIQUE.includes(profile?.role)
  if (!boutique && !(action === 'retirer' && profile?.role === PATRON)) {
    throw new DealerRequestError('ROLE_FORBIDDEN', 'Seule une boutique peut modifier les SIM d’une fiche.')
  }
  if (boutique && (typeof profile.storeId !== 'string' || !profile.storeId)) {
    throw new DealerRequestError('STORE_ID_REQUIRED', 'Votre compte n’est rattaché à aucune boutique.')
  }
}

/** La date du jour à Ouagadougou (UTC), au format de `dateAjout`. */
const dateDuJour = (ms) => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'UTC' })

/** Les refus du module pur deviennent des refus métier, de même code. */
function enRefusMetier(calcul) {
  try {
    return calcul()
  } catch (erreur) {
    if (erreur?.code && HTTP_CODES[erreur.code]) throw new DealerRequestError(erreur.code, erreur.message)
    throw erreur
  }
}

const gesteApplique = (fiche, geste, boutique) => enRefusMetier(() => appliquerGeste(fiche, geste, { boutique }))

const dejaPrise = (message) => new DealerRequestError('SIM_DEJA_PRISE', message)

function messagePorteur(donnees) {
  const nom = `${donnees?.nom ?? ''} ${donnees?.prenom ?? ''}`.trim()
  const porteur = nom ? `de « ${nom} »` : 'd’une fiche sans nom'
  const boutique = texte(donnees?.registeredStoreName)
  return `Ce code/numéro agent est déjà celui ${porteur}${boutique ? `, enregistré par ${boutique}` : ''}.`
}

/**
 * Refuse une valeur nouvelle déjà portée ailleurs.
 *
 * ⚠ LES QUATRE CHEMINS DE `porteurDe` (src/utils/simsFiche.js) ET DE
 *   `_refuserDoublonAgent` : le code, le numéro, le vieux `orange` — où vivent
 *   les fiches d'avant la séparation — et `identifiantsAgent` en chiffres seuls,
 *   qui voit les SIM non principales et les écritures avec espaces.
 *
 * ⚠ LA FICHE ELLE-MÊME N'EST PAS UN DOUBLON, SES AUTRES SIM LE SONT. Ses champs
 *   du haut valent ceux de la principale : sans cette distinction, modifier la
 *   principale sans changer son code se refuserait à elle-même.
 */
async function refuserDoublons(t, db, clientId, nouvelle, avant, apres, ignores = []) {
  const fiches = db.collection('globalClients')
  for (const champ of ['codeAgent', 'numeroAgent']) {
    const valeur = apres[champ]
    if (!valeur || valeur === avant?.[champ]) continue
    const enChiffres = chiffres(valeur)

    const requetes = ['codeAgent', 'numeroAgent', 'orange'].map((c) => fiches.where(c, '==', valeur).limit(3))
    if (enChiffres) requetes.push(fiches.where('identifiantsAgent', 'array-contains', enChiffres).limit(3))
    const resultats = await Promise.all(requetes.map((requete) => t.get(requete)))

    const autre = resultats.flatMap((r) => r.docs).find((doc) => doc.id !== clientId && !ignores.includes(doc.id))
    if (autre) throw dejaPrise(messagePorteur(autre.data()))

    const soeur = simsDe(nouvelle).find((sim) => sim.id !== apres.id && (
      sim.codeAgent === valeur || sim.numeroAgent === valeur
      || (enChiffres && (chiffres(sim.codeAgent) === enChiffres || chiffres(sim.numeroAgent) === enChiffres))
    ))
    if (soeur) throw dejaPrise('Ce code/numéro agent est déjà sur une autre SIM de cette fiche.')
  }
}

/**
 * Déplacer une SIM (spec 2026-12-06) : les deux fiches dans la même transaction.
 *
 * ⚠ TOUTE CAISSIÈRE, QUELLE QUE SOIT LA BOUTIQUE DE LA SIM OU DE LA FICHE
 *   (décision de l'utilisateur du 2026-12-06). Pas de RETRAIT_INTERDIT ici :
 *   le journal garde qui a déplacé, d'où et vers où.
 *
 * ⚠ LA SOURCE PORTE ENCORE LA SIM EN BASE pendant le contrôle de doublon : elle
 *   n'est pas un doublon d'elle-même (`ignores`). Une troisième fiche, si.
 *
 * ⚠ UNE FICHE EFFACÉE SE RETROUVE DANS LE JOURNAL (relecture finale, I2). Avec
 *   sa dernière SIM, n'importe quelle boutique efface la fiche d'une autre :
 *   le journal, réservé au serveur, en garde la copie entière
 *   (`ficheSupprimee`), de quoi savoir qui c'était et la reconstituer.
 */
/**
 * La position qu'Oxygen a déclarée pour une SIM (vérifier mon compte, spec
 * 2026-12-23) est celle du point de vente d'UN agent : elle ne suit pas la SIM
 * chez un autre agent, ni sous un autre code (Oxygen la renverra sous le
 * nouveau). Rien si la SIM n'en avait pas.
 */
const avaitPosition = (fiche, simId) => Boolean(fiche?.oxygen?.positions && Object.hasOwn(fiche.oxygen.positions, simId))

function sansPositionDe(fiche, simId) {
  if (!avaitPosition(fiche, simId)) return fiche
  const { [simId]: _partie, ...positions } = fiche.oxygen.positions
  return { ...fiche, oxygen: { ...fiche.oxygen, positions } }
}

/** L'effacement, au journal de vérification, dans la même transaction que le geste. */
function journaliserPositionEffacee(t, db, { clientId, simId, heure, cause }) {
  t.set(db.collection(COLLECTION_JOURNAL_VERIFICATION).doc(), {
    type: 'position', clientId, simId, heure, position: null, cause, appliquee: true,
  })
}

const codeChange = (avant, apres) => texte(avant?.codeAgent) !== texte(apres?.codeAgent)
  || texte(avant?.numeroAgent) !== texte(apres?.numeroAgent)

async function deplacerDansLaTransaction(t, { db, Timestamp, maintenant, commande, ficheRef, journalRef, boutique, uid, profile }) {
  const sourceRef = db.doc(`globalClients/${commande.sourceId}`)
  const [deja, cibleSnap, sourceSnap] = await Promise.all([t.get(journalRef), t.get(ficheRef), t.get(sourceRef)])
  if (deja.exists) return { resultat: deja.data().resultat, codesChanges: true }
  if (!cibleSnap.exists) throw new DealerRequestError('CLIENT_NOT_FOUND', 'Fiche introuvable.')
  if (!sourceSnap.exists) throw new DealerRequestError('SIM_INCONNUE', 'Cette SIM n’est plus sur la fiche.')

  const ms = maintenant()
  const dateAjout = DATE_FR.test(texte(commande.dateAjout)) ? texte(commande.dateAjout) : dateDuJour(ms)
  const { source, cible, avant, apres } = enRefusMetier(() => deplacerSim(
    sourceSnap.data(),
    cibleSnap.data(),
    { simId: commande.simId, sourceSimId: commande.sourceSimId, sim: commande.sim, dateAjout },
    { boutique },
  ))
  await refuserDoublons(t, db, commande.clientId, cible, null, apres, [commande.sourceId])

  const heure = Timestamp.fromMillis(ms)
  const resultat = {
    success: true, clientId: commande.clientId, simId: commande.simId, sourceId: commande.sourceId, sourceSupprimee: source === null,
  }

  if (source === null) t.delete(sourceRef)
  else t.set(sourceRef, { ...sansPositionDe(source, commande.sourceSimId), updatedAt: heure })
  t.set(ficheRef, { ...cible, updatedAt: heure })
  if (avaitPosition(sourceSnap.data(), commande.sourceSimId)) {
    journaliserPositionEffacee(t, db, { clientId: commande.sourceId, simId: commande.sourceSimId, heure, cause: 'deplacement' })
  }
  t.set(journalRef, {
    commandeId: commande.commandeId,
    action: commande.action,
    clientId: commande.clientId,
    sourceId: commande.sourceId,
    simId: commande.simId,
    sourceSimId: commande.sourceSimId,
    avant,
    apres,
    identifiants: identifiantsAgentDe([avant, apres]),
    ...(source === null ? { ficheSupprimee: sourceSnap.data() } : {}),
    storeId: boutique.storeId,
    storeName: boutique.storeName,
    uid,
    role: profile.role,
    heure,
    resultat,
  })
  return { resultat, codesChanges: true }
}

/**
 * `signalerSims` : l'envoi d'un signal à Oxygen (`envoyerSignal`), injecté par
 * les tests ; `logWriter` : où va l'échec d'un envoi.
 *
 * Les deux transactions rendent `{ resultat, codesChanges }` : `codesChanges`
 * faux pour une modification qui ne touche ni le code ni le numéro — Oxygen
 * n'en reçoit rien ; vrai pour un rejeu, dont on ne sait plus ce qu'il a changé.
 */
export async function commandeSimHandler(request, { db, Timestamp, maintenant = Date.now, signalerSims = envoyerSignal, logWriter }) {
  const uid = validateAuthUid(request.auth?.uid)
  const commande = validerCommande(request.data ?? {})
  const { profile } = await readValidatedProfile(db, uid, validerProfil(commande.action))

  const ficheRef = db.doc(`globalClients/${commande.clientId}`)
  const journalRef = db.collection(COLLECTION_JOURNAL_SIMS).doc(commande.commandeId)
  const boutique = { storeId: texte(profile.storeId), storeName: texte(profile.storeName || profile.name) }
  const contexte = { db, Timestamp, maintenant, commande, ficheRef, journalRef, boutique, uid, profile }

  // ⚠ LA BOUTIQUE, DANS LA TRANSACTION ET AVANT TOUT (SEC-18) : un rejeu après
  //   la désactivation est refusé lui aussi. Le patron (`retirer`) n'en a pas.
  const { resultat, codesChanges } = await db.runTransaction(async (t) => {
    if (ROLES_BOUTIQUE.includes(profile.role)) await exigerBoutiqueActive(db, boutique.storeId, t)
    return commande.action === 'deplacer' ? deplacerDansLaTransaction(t, contexte) : gesteDansLaTransaction(t, contexte)
  })

  // Les SIM poussées à Oxygen (spec 2026-12-10), APRÈS la transaction : un
  // signal ne part que pour un geste écrit, et lit l'état qui en sort. Un
  // rejeu le renvoie — Oxygen le traite sans effet de plus. Ne lève jamais.
  // ⚠ LES FICHES DU RÉSULTAT, PAS DE LA REQUÊTE (relecture, M1) : un rejeu rend
  //   le résultat gardé sans relire `clientId` ; une requête qui nommerait une
  //   autre fiche ferait signaler celle-ci à volonté.
  if (codesChanges) {
    const touchees = [resultat.clientId, resultat.sourceId].filter(Boolean)
    await pousserSimsAOxygen(db, touchees, { signaler: signalerSims, maintenant, ...(logWriter ? { logWriter } : {}) })
  }
  return resultat
}

/** Ajouter, modifier, retirer : un geste sur une seule fiche. */
async function gesteDansLaTransaction(t, { db, Timestamp, maintenant, commande, ficheRef, journalRef, boutique, uid, profile }) {
  const [deja, ficheSnap] = await Promise.all([t.get(journalRef), t.get(ficheRef)])
  if (deja.exists) return { resultat: deja.data().resultat, codesChanges: true }
  if (!ficheSnap.exists) throw new DealerRequestError('CLIENT_NOT_FOUND', 'Fiche introuvable.')
  const fiche = ficheSnap.data()

  // ⚠ LA DERNIÈRE SIM SUIT LA FICHE. La retirer supprime la fiche, et la
  //   spec réserve la suppression d'une fiche à sa boutique d'origine — même
  //   si cette dernière SIM a été ajoutée par une autre boutique (revue
  //   finale, I2). Les autres SIM se retirent par la boutique qui les a
  //   enregistrées. Même règle à l'écran : `boutiqueQuiRetire`.
  if (commande.action === 'retirer' && profile.role !== PATRON) {
    const sims = simsDe(fiche)
    const visee = sims.find((sim) => sim.id === commande.simId)
    if (visee && sims.length === 1 && texte(fiche.registeredStoreId) !== boutique.storeId) {
      throw new DealerRequestError('RETRAIT_INTERDIT', 'Seule la boutique qui a créé cette fiche peut la supprimer.')
    }
    if (visee && sims.length > 1 && visee.registeredStoreId !== boutique.storeId) {
      throw new DealerRequestError('RETRAIT_INTERDIT', 'Seule la boutique qui a enregistré cette SIM peut la retirer.')
    }
  }

  const ms = maintenant()
  const dateAjout = DATE_FR.test(texte(commande.dateAjout)) ? texte(commande.dateAjout) : dateDuJour(ms)
  const { fiche: nouvelle, avant, apres } = gesteApplique(
    fiche,
    { action: commande.action, simId: commande.simId, sim: commande.sim, dateAjout },
    boutique,
  )
  if (apres) await refuserDoublons(t, db, commande.clientId, nouvelle, avant, apres)

  const heure = Timestamp.fromMillis(ms)
  const resultat = { success: true, clientId: commande.clientId, simId: commande.simId, supprimee: nouvelle === null }

  const perdPosition = commande.action === 'retirer' || (commande.action === 'modifier' && codeChange(avant, apres))
  if (nouvelle === null) t.delete(ficheRef)
  else t.set(ficheRef, { ...(perdPosition ? sansPositionDe(nouvelle, commande.simId) : nouvelle), updatedAt: heure })
  if (perdPosition && avaitPosition(fiche, commande.simId)) {
    journaliserPositionEffacee(t, db, {
      clientId: commande.clientId, simId: commande.simId, heure, cause: commande.action === 'retirer' ? 'retrait' : 'modification',
    })
  }

  t.set(journalRef, {
    commandeId: commande.commandeId,
    action: commande.action,
    clientId: commande.clientId,
    simId: commande.simId,
    avant,
    apres,
    identifiants: identifiantsAgentDe([avant, apres].filter(Boolean)),
    storeId: boutique.storeId,
    storeName: boutique.storeName,
    uid,
    role: profile.role,
    heure,
    resultat,
  })

  // La localité ou le commercial seuls : rien de ce qu'Oxygen reçoit ne change.
  const memes = (champ) => chiffres(avant?.[champ]) === chiffres(apres?.[champ])
  const codesChanges = commande.action !== 'modifier' || !memes('codeAgent') || !memes('numeroAgent')
  return { resultat, codesChanges }
}

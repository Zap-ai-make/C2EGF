import { badgeDeMoyenne } from './badgeRemboursement.js'

/**
 * Le tableau réseau du patron — la partie PURE : quelles agrégations poser pour
 * une boutique, comment les combiner, le résumé du réseau, les classements
 * (spec docs/superpowers/specs/2026-12-19-tableau-reseau-design.md). Le service
 * les exécute (`services/tableauReseauService.js`) ; TC-551 les exécute sur
 * l'émulateur. Les deux passent donc par la même arithmétique.
 *
 * ⚠ LA MOYENNE NE COMPTE QUE LES RETRAITS MIS EN ATTENTE PUIS PAYÉS (décision
 *   de l'utilisateur, réponse A) : ceux qui portent `statsMesure`, posée au
 *   paiement complet. Un retrait payé tout de suite n'a pas de mesure.
 * ⚠ UN PASSAGE À LA BANQUE = UNE OPÉRATION EN BANQUE, comptée par sa marque
 *   `passageBanque` (posée à la saisie, retirée à l'annulation), en attente
 *   (`drafts`) comme validée (`history`). Une ligne est dans l'un ou l'autre,
 *   jamais les deux : lire `history` puis `drafts` peut en manquer une qui passe
 *   entre les deux, jamais la compter deux fois.
 * ⚠ JAMAIS UN CHIFFRE PARTIEL. Une agrégation en échec rend la boutique
 *   illisible (`{ ok: false }`) ; une boutique illisible ou pas encore lue rend
 *   le réseau incomplet.
 */

const champDe = (periode) => (periode?.type === 'mois' ? 'mois' : 'jour')

/**
 * Les agrégations d'une boutique, chacune `{ nombre: count(), somme: sum(somme) }`.
 *
 * @param {string} storeId
 * @param {{type: 'jour'|'mois', cle: string}} periode
 * @param {{banque: boolean}} options
 * @returns {Array<{cle: string, chemin: string, filtres: Array<[string, '==', string]>, somme: string}>}
 */
export function requetesBoutique(storeId, periode, { banque }) {
  const champ = champDe(periode)
  const requetes = [{
    cle: 'paiements',
    chemin: `clients/${storeId}/history`,
    filtres: [['statsMesure.type', '==', 'retrait'], [`statsMesure.${champ}`, '==', periode.cle]],
    somme: 'statsMesure.ms',
  }]
  if (!banque) return requetes
  const passage = [[`passageBanque.${champ}`, '==', periode.cle]]
  return [
    ...requetes,
    { cle: 'banqueHistorique', chemin: `clients/${storeId}/history`, filtres: passage, somme: 'passageBanque.depot' },
    { cle: 'banqueEnAttente', chemin: `clients/${storeId}/drafts`, filtres: passage, somme: 'passageBanque.depot' },
  ]
}

const lisible = (r) => r?.ok === true && Number.isFinite(r.nombre) && Number.isFinite(r.somme)

const paiementDe = (nombre, sommeMs) => {
  const moyenneMs = nombre > 0 ? sommeMs / nombre : null
  return { moyenneMs, badge: badgeDeMoyenne(moyenneMs) }
}

/**
 * @param {Map<string, {ok: true, nombre: number, somme: number} | {ok: false}>} resultats  par `cle`
 * @returns {{ok: true, paiement: {nombre, sommeMs, moyenneMs, badge}, banque: {passages, depots, retraits}|null} | {ok: false}}
 */
export function combinerBoutique(resultats, { banque }) {
  const paiements = resultats.get('paiements')
  const historique = resultats.get('banqueHistorique')
  const enAttente = resultats.get('banqueEnAttente')
  if (!lisible(paiements) || (banque && (!lisible(historique) || !lisible(enAttente)))) return { ok: false }

  const nombre = paiements.nombre
  const sommeMs = paiements.somme
  const passages = banque ? historique.nombre + enAttente.nombre : 0
  const depots = banque ? historique.somme + enAttente.somme : 0
  return {
    ok: true,
    paiement: { nombre, sommeMs, ...paiementDe(nombre, sommeMs) },
    banque: banque ? { passages, depots, retraits: passages - depots } : null,
  }
}

/**
 * « Tout le réseau » : la moyenne pondérée par le nombre de retraits mesurés,
 * et la somme des passages. Entier ou rien.
 *
 * @param {Array<ReturnType<typeof combinerBoutique> | null>} chiffres  `null` = pas encore lue
 */
export function resumerReseau(chiffres, { banque }) {
  if (chiffres.some((c) => c && c.ok === false)) return { complet: false, paiement: null, banque: null }
  const lus = chiffres.filter(Boolean)
  const nombre = lus.reduce((s, c) => s + c.paiement.nombre, 0)
  const sommeMs = lus.reduce((s, c) => s + c.paiement.sommeMs, 0)
  const somme = (cle) => lus.reduce((s, c) => s + (c.banque?.[cle] ?? 0), 0)
  return {
    complet: lus.length === chiffres.length,
    paiement: paiementDe(nombre, sommeMs),
    banque: banque ? { passages: somme('passages'), depots: somme('depots'), retraits: somme('retraits') } : null,
  }
}

const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr')

/** Une clé de tri : les lignes sans valeur (« — », illisibles, pas lues) vont à la fin. */
const tris = {
  paiement: (l) => (l.chiffres?.ok ? l.chiffres.paiement.moyenneMs : null),
  banque: (l) => (l.chiffres?.ok && l.chiffres.banque ? l.chiffres.banque.passages : null),
}

/**
 * @param {Array<{id: string, nom: string, chiffres: object|null}>} lignes
 * @param {'nom'|'paiement'|'banque'} tri
 */
export function classerBoutiques(lignes, tri) {
  const copie = [...lignes]
  const valeur = tris[tri]
  if (!valeur) return copie.sort(parNom)
  return copie.sort((a, b) => {
    const va = valeur(a)
    const vb = valeur(b)
    if (va === null && vb === null) return parNom(a, b)
    if (va === null) return 1
    if (vb === null) return -1
    return vb - va || parNom(a, b)
  })
}

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** « 2 dépôts · 1 retrait », « 1 dépôt » ; vide sans passage. */
export function detailPassages(depots, retraits) {
  return [depots ? pluriel(depots, 'dépôt') : '', retraits ? pluriel(retraits, 'retrait') : '']
    .filter(Boolean)
    .join(' · ')
}

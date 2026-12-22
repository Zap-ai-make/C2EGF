/**
 * Qui a travaillé ces dernières 24 h, et le bilan du réseau sur ces
 * boutiques-là seulement (spec 2026-12-22-boutiques-actives-et-credit-lisible
 * §2). Module pur : `maintenant` est un paramètre, jamais l'horloge lue ici.
 *
 * ⚠ LE SIGNAL EST LE DOCUMENT DE SOLDES, DÉJÀ LU. Chaque opération réécrit
 *   `clients/{id}/networkBalances/current.updatedAt` ; `listNetworkCaisses` le
 *   rend en `derniereActivite`. Aucune lecture de plus.
 * ⚠ UNE BOUTIQUE INACTIVE NE COMPTE POUR RIEN (décision de l'utilisateur,
 *   2026-12-22) : ses soldes figés gonfleraient le stock et les espèces, et son
 *   crédit d'une époque où personne ne saisissait plus rien n'est pas un chiffre
 *   du réseau d'aujourd'hui.
 * ⚠ SANS DATE, INACTIVE. Une boutique sans document de soldes, ou à la date
 *   illisible, n'a pas montré qu'elle travaille.
 */

export const ACTIVITE_MS = 24 * 3_600_000

const instant = (date) => (date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : null)

/** Vrai si la boutique a bougé il y a 24 h au plus (borne comprise). */
export function aTravaille(caisse, maintenant) {
  const depuis = instant(caisse?.derniereActivite)
  return depuis !== null && depuis >= maintenant - ACTIVITE_MS
}

/**
 * Le bilan du réseau, sur les seules boutiques actives.
 *
 * @param {object[]} caisses  la liste de `listNetworkCaisses`
 * @param {object|null} dehors  la réponse de `listArgentDehors`, `null` tant qu'elle manque
 * @param {number} maintenant  l'instant de la lecture, en millisecondes
 * @param {{ toutes?: boolean }} [options]  `toutes` : chaque caisse compte — des
 *   soldes venus du cache de l'appareil ne disent pas qui a travaillé ces
 *   dernières 24 h (relecture finale du chantier 6, I-1)
 * @returns {{ comptees: number, total: number, sommeStock: number, sommeLiquidite: number,
 *   illisibles: number, depots: number|null, retraits: number|null }}
 */
export function bilanDesActives(caisses, dehors, maintenant, { toutes = false } = {}) {
  const actives = (caisses ?? []).filter((c) => toutes || aTravaille(c, maintenant))
  const ids = new Set(actives.map((c) => c.storeId))
  const dehorsDesActives = (dehors?.parBoutique ?? []).filter((l) => ids.has(l.storeId))
  const somme = (lignes, cle) => lignes.reduce((s, l) => s + (l[cle] ?? 0), 0)
  return {
    comptees: actives.length,
    total: (caisses ?? []).length,
    sommeStock: somme(actives, 'stock'),
    sommeLiquidite: somme(actives, 'liquidite'),
    illisibles: actives.filter((c) => c.stock === null || c.liquidite === null).length,
    depots: dehors ? somme(dehorsDesActives, 'depots') : null,
    retraits: dehors ? somme(dehorsDesActives, 'retraits') : null,
  }
}

/** « Rien depuis 3 jours » ; « Aucun mouvement » sans date. */
export function rienDepuis(derniereActivite, maintenant) {
  const depuis = instant(derniereActivite)
  if (depuis === null) return 'Aucun mouvement'
  const jours = Math.max(1, Math.floor((maintenant - depuis) / ACTIVITE_MS))
  return `Rien depuis ${jours} jour${jours > 1 ? 's' : ''}`
}

import { garderReserve, lireReserve, surOubli } from './reservePatron.js'

/**
 * Les dernières valeurs d'un écran du patron, une par clé (une boutique et son
 * jour, un client…) : en mémoire, et sur son téléphone pour la prochaine
 * ouverture (spec 2026-12-28-patron-instantane §3).
 *
 * ⚠ LA CLÉ PORTE TOUT CE QUI CHANGE LA VALEUR, le jour compris : une valeur
 *   d'hier n'est alors jamais rendue pour aujourd'hui.
 *
 * @param {string} nom   le nom dans la réserve
 * @param {number} max   au-delà, la plus anciennement gardée s'en va
 * @param {{ surTelephone?: boolean }} [options]  `false` : en mémoire seulement
 */
export function valeursGardees(nom, max, { surTelephone = true } = {}) {
  let valeurs = null
  const toutes = () => {
    if (!valeurs) {
      const gardees = surTelephone ? lireReserve(nom) : null
      valeurs = new Map(Array.isArray(gardees) ? gardees : [])
    }
    return valeurs
  }
  surOubli(() => { valeurs = new Map() })

  return {
    lire: (cle) => toutes().get(cle) ?? null,
    garder(cle, valeur) {
      const m = toutes()
      m.delete(cle)
      m.set(cle, valeur)
      while (m.size > max) m.delete(m.keys().next().value)
      if (surTelephone) garderReserve(nom, [...m])
    },
  }
}

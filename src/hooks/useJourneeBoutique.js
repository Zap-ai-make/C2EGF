import { useEffect, useState } from 'react'
import { suivreJourneeBoutique } from '../services/journeeBoutiqueService.js'
import { valeursGardees } from '../services/valeursGardees.js'
import { calculerJournee } from '../utils/journeeBoutique.js'

/**
 * La journée d'une boutique, en direct, sur la dernière connue.
 *
 * ⚠ LA JOURNÉE CALCULÉE SE GARDE, PAS SES OPÉRATIONS : quelques Ko, et aucun nom
 *   de plus que ceux de l'écran.
 * ⚠ UN CACHE PARTIEL NE REMPLACE PAS UNE JOURNÉE GARDÉE : elle vient d'une
 *   réponse complète du serveur, lui de ce que l'appareil a retenu.
 */
const gardees = valeursGardees('journees', 12)

/**
 * @param {string|null} storeId  `null` : rien à suivre
 * @param {string} jour
 * @param {number} essai  incrémenté par « Actualiser » et « Réessayer »
 * @returns {null | { journee: object|null, luA: number|null, enDirect: boolean,
 *   cacheVide: boolean, depuisCache: boolean, sansServeur: boolean, erreur: boolean }}
 *   `null` tant qu'il n'y a rien à montrer ; `journee: null` avec `erreur`.
 */
export function useJourneeBoutique(storeId, jour, essai) {
  const cle = storeId ? `${storeId}|${jour}` : null
  const [recue, setRecue] = useState(null)

  useEffect(() => {
    if (!cle) return undefined
    return suivreJourneeBoutique(storeId, jour, {
      onNext: ({ nonTerminees, historique, depuisServeur }) => {
        const duServeur = depuisServeur !== false
        if (!duServeur && gardees.lire(cle)) {
          setRecue((avant) => ({ ...(avant?.cle === cle ? avant : null), cle, enDirect: false, sansServeur: true, erreur: false }))
          return
        }
        const journee = calculerJournee({ nonTerminees, historique, jour })
        const luA = Date.now()
        if (duServeur) gardees.garder(cle, { journee, luA })
        setRecue({
          cle, journee, luA, enDirect: duServeur, depuisCache: !duServeur, sansServeur: false, erreur: false,
          cacheVide: !duServeur && nonTerminees.length + historique.length === 0,
        })
      },
      onError: () => setRecue((avant) => ({ ...(avant?.cle === cle ? avant : null), cle, enDirect: false, erreur: true })),
    })
  }, [cle, storeId, jour, essai])

  const courante = recue?.cle === cle ? recue : null
  const gardee = cle ? gardees.lire(cle) : null
  if (!courante && !gardee) return null
  return {
    journee: null, luA: null, enDirect: false, depuisCache: false, cacheVide: false, sansServeur: false, erreur: false,
    ...gardee,
    ...courante,
  }
}

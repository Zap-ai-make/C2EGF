import { useCallback, useEffect, useRef, useState } from 'react'
import { DUREE_RECHERCHE_MS, PRECISION_SUFFISANTE_M } from '../utils/positionBoutique.js'

/**
 * La position suivie en direct, comme le partage de position de WhatsApp
 * (spec 2026-12-11-position-boutique-design.md, « Carte et précision en
 * direct ») : `watchPosition`, la meilleure mesure gardée, l'arrêt seul à la
 * précision suffisante ou au bout du temps. Partagée par la carte du Profil
 * (PC) et la page du téléphone (spec 2026-12-13).
 *
 * `onMesure(mesure)` : chaque fois que la mesure s'améliore —
 *   `{ lat, lng, precisionM? }`, la première d'une recherche comprise.
 * `onErreur(code)` : `'indisponible'` (pas de géolocalisation), `'refusee'`
 *   (toujours dite), `'introuvable'` (rien mesuré : une erreur du navigateur
 *   ou le temps écoulé).
 *
 * ⚠ LE SUIVI S'ARRÊTE TOUJOURS : précision suffisante, temps écoulé, refus,
 *   `arreter()`, nouvelle recherche, démontage. Un suivi oublié garderait la
 *   géolocalisation en éveil.
 *
 * ⚠ LA MINUTERIE EST ARMÉE AVANT `watchPosition` (relecture, M-6) : un
 *   navigateur qui répond pendant l'appel, avant d'en rendre l'identifiant,
 *   doit pouvoir arrêter le suivi quand même.
 *
 * ⚠ LE TEMPS ÉCOULÉ SANS MESURE EST DIT (relecture, I-1) : le délai du
 *   navigateur ne court qu'après l'autorisation, la minuterie dès le clic.
 */

/** Le navigateur peut répondre 0 m ; le serveur veut une précision positive. */
const enMetres = (precision) => (Number.isFinite(precision) ? Math.max(1, Math.round(precision)) : undefined)

const couper = (encours) => {
  encours.arrete = true
  clearTimeout(encours.minuterie)
  if (encours.id !== null) encours.geolocalisation.clearWatch(encours.id)
}

export function useRechercheEnDirect({ dureeMs = DUREE_RECHERCHE_MS, onMesure, onErreur } = {}) {
  const [recherche, setRecherche] = useState(false)
  const suivi = useRef(null)
  const rappels = useRef({ onMesure, onErreur })

  useEffect(() => {
    rappels.current = { onMesure, onErreur }
  }, [onMesure, onErreur])

  const arreter = useCallback(() => {
    const encours = suivi.current
    if (!encours) return
    suivi.current = null
    couper(encours)
    setRecherche(false)
  }, [])

  // En quittant la page pendant la recherche.
  useEffect(() => () => {
    if (suivi.current) couper(suivi.current)
    suivi.current = null
  }, [])

  const trouver = useCallback(() => {
    const geolocalisation = typeof navigator === 'undefined' ? undefined : navigator.geolocation
    if (typeof geolocalisation?.watchPosition !== 'function') {
      rappels.current.onErreur?.('indisponible')
      return
    }
    arreter()
    setRecherche(true)
    const encours = { geolocalisation, id: null, minuterie: null, meilleure: null, arrete: false }
    suivi.current = encours
    const enCours = () => suivi.current === encours

    encours.minuterie = setTimeout(() => {
      if (!enCours()) return
      const rien = encours.meilleure === null
      arreter()
      if (rien) rappels.current.onErreur?.('introuvable')
    }, dureeMs)

    const id = geolocalisation.watchPosition(
      ({ coords }) => {
        if (!enCours()) return
        const precisionM = enMetres(coords.accuracy)
        const avant = encours.meilleure
        // La meilleure mesure reste : une mesure moins précise ne la remplace pas.
        if (avant && (avant.precisionM ?? Infinity) <= (precisionM ?? Infinity)) return
        const mesure = { lat: coords.latitude, lng: coords.longitude, ...(precisionM ? { precisionM } : {}) }
        encours.meilleure = mesure
        rappels.current.onMesure?.(mesure)
        if (precisionM && precisionM <= PRECISION_SUFFISANTE_M) arreter()
      },
      (erreur) => {
        if (!enCours()) return
        // Après une mesure, seule une autorisation retirée est dite : la meilleure mesure reste.
        if (erreur?.code !== 1 && encours.meilleure) return
        arreter()
        rappels.current.onErreur?.(erreur?.code === 1 ? 'refusee' : 'introuvable')
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: dureeMs },
    )
    if (encours.arrete) geolocalisation.clearWatch(id)
    else encours.id = id
  }, [arreter, dureeMs])

  return { recherche, trouver, arreter }
}

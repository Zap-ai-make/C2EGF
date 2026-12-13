import { useEffect, useId, useRef, useState } from 'react'
import { enregistrerPositionBoutique, lirePositionBoutique } from '../../services/positionBoutiqueService.js'
import { useEnLigne } from '../../hooks/useEnLigne.js'
import {
  DUREE_RECHERCHE_MS, PRECISION_SUFFISANTE_M, SEUIL_PRECISION_M, coordonneesCollees, horsBurkina, lienCarte,
} from '../../utils/positionBoutique.js'
import CartePosition from './CartePosition.jsx'

/**
 * La position de la boutique, dans son Profil
 * (docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * Décidé par l'utilisateur le 2026-12-11 : la boutique l'enregistre depuis son
 * PC. Puis, le 2026-12-13, comme sur WhatsApp : la précision qui s'affine sous
 * les yeux, une petite carte, et une épingle qu'on fait glisser sur la
 * boutique — un PC sans GPS se trompe souvent de cent mètres. Un lien Google
 * Maps ou des coordonnées collés restent possibles. L'app Oxygen s'en sert
 * pour montrer aux agents les boutiques les plus proches.
 *
 * ⚠ RIEN NE S'ENREGISTRE SANS LE BOUTON.
 *
 * ⚠ LA GÉOLOCALISATION EST OUVERTE À NOTRE ORIGINE SEULEMENT
 *   (`Permissions-Policy: geolocation=(self)`, vercel.json, TC-211). Fermée,
 *   le navigateur répond aussitôt « refusé » sans rien demander.
 *
 * ⚠ LE SUIVI S'ARRÊTE TOUJOURS : à la précision suffisante, au bout du temps,
 *   au bouton « Arrêter », à l'épingle déplacée, et en quittant la page. Un
 *   suivi oublié garderait le Wi-Fi du PC en éveil.
 */

const CHAMP = 'w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:bg-surface disabled:text-ink-muted'
const BOUTON = 'rounded-md border px-4 py-2 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted'

const SANS_GEOLOCALISATION = 'Ce PC ne donne pas sa position. Collez un lien Google Maps ou des coordonnées.'
const REFUSEE = 'Position refusée par le navigateur. Collez plutôt un lien Google Maps ou des coordonnées.'
const INTROUVABLE = 'Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.'
const IMPRECISE = 'Position peu précise : faites glisser l’épingle sur la boutique, ou collez un lien Google Maps pris sur place.'
const HORS_BURKINA = 'Ce point est hors du Burkina Faso : vérifiez-le sur la carte.'
const COLLE_ILLISIBLE = {
  lien_court: 'Ouvrez ce lien, puis copiez les coordonnées du point.',
  illisible: 'Coordonnées illisibles : collez un lien Google Maps ou « 12.3714, -1.5197 ».',
}

/** Le navigateur peut répondre 0 m ; le serveur veut une précision positive. */
const enMetres = (precision) => (Number.isFinite(precision) ? Math.max(1, Math.round(precision)) : undefined)

/** Deux liens peuvent se côtoyer (l'enregistrée et la trouvée) : chacun son nom. */
function LienCarte({ position, nom }) {
  return (
    <a
      href={lienCarte(position)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={nom}
      className="font-medium text-brand-600 underline hover:text-brand-500"
    >
      Voir sur la carte
    </a>
  )
}

/** Ce que dit la ligne du point : la mesure, l'épingle ou le texte collé. */
function texteDuPoint(point, recherche) {
  if (point.source === 'appareil') {
    if (!point.precisionM) return 'Position trouvée'
    return recherche ? `Précision : ${point.precisionM} m` : `Trouvée à environ ${point.precisionM} m près`
  }
  if (point.origine === 'carte') return 'Point placé à la main'
  return `Coordonnées lues : ${point.lat}, ${point.lng}`
}

/**
 * `sansCadre` : rendu dans la carte Configuration du Profil, qui porte déjà le cadre.
 * `dureeRechercheMs` : le temps de la recherche en direct (les tests l'abrègent).
 */
export default function PositionBoutique({ storeId, sansCadre = false, dureeRechercheMs = DUREE_RECHERCHE_MS }) {
  const enLigne = useEnLigne()
  const idColle = useId()
  const idErreurColle = useId()
  // `undefined` : en lecture ; `null` : illisible.
  const [lue, setLue] = useState(undefined)
  // Le point à enregistrer : `{ lat, lng, precisionM?, source, origine? }`.
  const [trouvee, setTrouvee] = useState(null)
  const [recherche, setRecherche] = useState(false)
  const [colle, setColle] = useState('')
  const [erreurColle, setErreurColle] = useState(null)
  const [quitte, setQuitte] = useState(false)
  const [envoi, setEnvoi] = useState(false)
  const [message, setMessage] = useState(null)
  // Le suivi en cours, lu par ses propres rappels : un état y serait périmé.
  const suivi = useRef(null)

  useEffect(() => {
    let actif = true
    lirePositionBoutique(storeId)
      .then((resultat) => { if (actif) setLue(resultat) })
      .catch(() => { if (actif) setLue(null) })
    return () => { actif = false }
  }, [storeId])

  const arreter = () => {
    const encours = suivi.current
    if (!encours) return
    suivi.current = null
    clearTimeout(encours.minuterie)
    encours.geolocalisation.clearWatch(encours.id)
    setRecherche(false)
  }

  // En quittant la page pendant la recherche.
  useEffect(() => () => {
    const encours = suivi.current
    if (!encours) return
    suivi.current = null
    clearTimeout(encours.minuterie)
    encours.geolocalisation.clearWatch(encours.id)
  }, [])

  const trouver = () => {
    setMessage(null)
    const geolocalisation = typeof navigator === 'undefined' ? undefined : navigator.geolocation
    if (typeof geolocalisation?.watchPosition !== 'function') {
      setMessage({ texte: SANS_GEOLOCALISATION, erreur: true })
      return
    }
    arreter()
    setTrouvee(null)
    setColle('')
    setErreurColle(null)
    setRecherche(true)
    const encours = { geolocalisation, id: null, minuterie: null, mesuree: false }
    suivi.current = encours
    encours.id = geolocalisation.watchPosition(
      ({ coords }) => {
        if (suivi.current !== encours) return
        encours.mesuree = true
        const precisionM = enMetres(coords.accuracy)
        const mesure = { lat: coords.latitude, lng: coords.longitude, ...(precisionM ? { precisionM } : {}), source: 'appareil' }
        // La meilleure mesure reste : une mesure moins précise ne la remplace pas.
        setTrouvee((avant) => (
          avant?.source === 'appareil' && (avant.precisionM ?? Infinity) <= (precisionM ?? Infinity) ? avant : mesure
        ))
        if (precisionM && precisionM <= PRECISION_SUFFISANTE_M) arreter()
      },
      (erreur) => {
        if (suivi.current !== encours) return
        // Une erreur après une mesure n'efface rien : la meilleure mesure reste.
        if (erreur?.code !== 1 && encours.mesuree) return
        arreter()
        setMessage({ texte: erreur?.code === 1 ? REFUSEE : INTROUVABLE, erreur: true })
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: dureeRechercheMs },
    )
    encours.minuterie = setTimeout(arreter, dureeRechercheMs)
  }

  /** L'épingle lâchée sur la boutique : un point saisi, sans précision. */
  const deplacer = (lat, lng) => {
    arreter()
    setColle('')
    setErreurColle(null)
    setMessage(null)
    setTrouvee({ lat, lng, source: 'saisie', origine: 'carte' })
  }

  const coller = (event) => {
    const texte = event.target.value
    setColle(texte)
    setQuitte(false)
    setMessage(null)
    const oublierLaSaisie = (actuelle) => (actuelle?.source === 'saisie' ? null : actuelle)
    if (!texte.trim()) {
      setErreurColle(null)
      setTrouvee(oublierLaSaisie)
      return
    }
    const lu = coordonneesCollees(texte)
    if (lu.erreur) {
      setErreurColle(lu.erreur)
      setTrouvee(oublierLaSaisie)
    } else {
      setErreurColle(null)
      setTrouvee({ lat: lu.lat, lng: lu.lng, source: 'saisie', origine: 'colle' })
    }
  }

  const enregistrer = async () => {
    arreter()
    setEnvoi(true)
    setMessage(null)
    const { lat, lng, precisionM, source } = trouvee
    const aEnvoyer = { lat, lng, ...(precisionM ? { precisionM } : {}), source }
    try {
      const { position, inchange } = await enregistrerPositionBoutique(aEnvoyer)
      // Inchangée, elle garde sa date : le serveur n'a rien écrit.
      setLue((avant) => (inchange && avant?.position ? avant : { position: position ?? aEnvoyer, positionLe: new Date() }))
      setTrouvee(null)
      setColle('')
      setMessage({ texte: inchange ? 'Déjà enregistrée.' : 'Enregistrée.', erreur: false })
    } catch (error) {
      setMessage({ texte: error?.message || 'Position non enregistrée.', erreur: true })
    } finally {
      setEnvoi(false)
    }
  }

  // Un lien court se voit d'un coup ; un texte illisible se tape peut-être
  // encore : on le dit en quittant le champ.
  const erreurVisible = erreurColle === 'lien_court' || (erreurColle !== null && quitte)

  // La carte montre le point en cours, sinon l'enregistré.
  const surLaCarte = trouvee ?? lue?.position ?? null
  const precisionSurLaCarte = trouvee ? trouvee.precisionM : lue?.position?.precisionM

  const Cadre = sansCadre ? 'section' : 'div'
  const Titre = sansCadre ? 'h3' : 'h2'
  return (
    <Cadre className={sansCadre ? '' : 'bg-white rounded-lg shadow-md p-6'}>
      <Titre className={`${sansCadre ? 'text-lg mb-4' : 'text-xl mb-6'} font-bold text-ink`}>Position de la boutique</Titre>
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">À faire depuis le PC de la boutique : les agents d’Oxygen verront ce point.</p>
        <p className="text-sm text-ink-muted">
          {lue === undefined && 'Lecture de la position…'}
          {lue === null && 'Position enregistrée illisible pour l’instant.'}
          {lue && !lue.position && 'Aucune position enregistrée.'}
          {lue?.position && (
            <>
              <span>{lue.positionLe ? `Enregistrée le ${lue.positionLe.toLocaleDateString('fr-FR')}` : 'Enregistrée'}</span>
              {' · '}
              <LienCarte position={lue.position} nom="Voir la position enregistrée sur la carte" />
            </>
          )}
        </p>

        {surLaCarte && (
          <div className="space-y-1">
            <CartePosition position={surLaCarte} precisionM={precisionSurLaCarte} onDeplacer={deplacer} />
            <p className="text-xs text-ink-muted">Faites glisser l’épingle sur la boutique si besoin.</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={trouver} disabled={recherche} className={`${BOUTON} border-brand-500 bg-surface text-brand-600 hover:bg-brand-50`}>
            {recherche ? 'Recherche…' : 'Trouver la position de ce PC'}
          </button>
          {recherche && (
            <button type="button" onClick={arreter} className={`${BOUTON} border-line bg-surface text-ink hover:bg-brand-50`}>
              Arrêter
            </button>
          )}
        </div>

        {recherche && !trouvee && (
          <p role="status" className="text-sm text-ink-muted">Recherche de la position…</p>
        )}

        <div>
          <label htmlFor={idColle} className="block text-sm font-medium text-gray-700 mb-2">
            ou collez un lien Google Maps ou des coordonnées
          </label>
          <input
            id={idColle}
            type="text"
            autoComplete="off"
            value={colle}
            onChange={coller}
            onBlur={() => setQuitte(true)}
            disabled={recherche}
            aria-invalid={erreurVisible ? 'true' : undefined}
            aria-describedby={erreurVisible ? idErreurColle : undefined}
            className={CHAMP}
          />
          {erreurVisible && (
            <p id={idErreurColle} role="alert" className="mt-1 text-sm font-medium text-danger">{COLLE_ILLISIBLE[erreurColle]}</p>
          )}
        </div>

        {trouvee && (
          <div className="space-y-2 rounded-md border border-line px-3 py-2">
            <p role="status" className="text-sm text-ink">
              <span>{texteDuPoint(trouvee, recherche)}</span>
              {' · '}
              <LienCarte position={trouvee} nom="Voir la position trouvée sur la carte" />
            </p>
            {trouvee.precisionM > SEUIL_PRECISION_M && (
              <p className="text-sm font-medium text-warn">{IMPRECISE}</p>
            )}
            {horsBurkina(trouvee) && (
              <p className="text-sm font-medium text-warn">{HORS_BURKINA}</p>
            )}
            <button
              type="button"
              onClick={enregistrer}
              disabled={!enLigne || envoi}
              className={`${BOUTON} border-brand-500 bg-brand-500 text-white hover:bg-brand-600`}
            >
              {envoi ? '…' : 'Enregistrer cette position'}
            </button>
          </div>
        )}

        {message && (
          <p role={message.erreur ? 'alert' : 'status'} className={`text-sm font-medium ${message.erreur ? 'text-danger' : 'text-success'}`}>
            {message.texte}
          </p>
        )}
      </div>
    </Cadre>
  )
}

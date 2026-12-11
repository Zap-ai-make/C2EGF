import { useEffect, useId, useState } from 'react'
import { enregistrerPositionBoutique, lirePositionBoutique } from '../../services/positionBoutiqueService.js'
import { useEnLigne } from '../../hooks/useEnLigne.js'
import { SEUIL_PRECISION_M, coordonneesCollees, lienCarte } from '../../utils/positionBoutique.js'

/**
 * La position de la boutique, dans son Profil
 * (docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * Décidé par l'utilisateur le 2026-12-11 : la boutique l'enregistre depuis son
 * PC. La position du PC d'abord, avec sa précision ; un lien Google Maps ou
 * des coordonnées collés si elle est mauvaise. L'app Oxygen s'en sert pour
 * montrer aux agents les boutiques les plus proches.
 *
 * ⚠ RIEN NE S'ENREGISTRE SANS LE BOUTON. Un PC mal situé par le navigateur
 *   placerait la boutique à plusieurs kilomètres : on la voit sur la carte
 *   avant d'enregistrer.
 */

const CHAMP = 'w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
const BOUTON = 'rounded-md border px-4 py-2 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted'

const SANS_GEOLOCALISATION = 'Ce PC ne donne pas sa position. Collez un lien Google Maps ou des coordonnées.'
const REFUSEE = 'Position refusée par le navigateur. Collez plutôt un lien Google Maps ou des coordonnées.'
const INTROUVABLE = 'Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.'
const IMPRECISE = 'Position peu précise : collez plutôt un lien Google Maps pris sur place.'
const COLLE_ILLISIBLE = {
  lien_court: 'Ouvrez ce lien, puis copiez les coordonnées du point.',
  illisible: 'Coordonnées illisibles : collez un lien Google Maps ou « 12.3714, -1.5197 ».',
}

/** Le navigateur peut répondre 0 m ; le serveur veut une précision positive. */
const enMetres = (precision) => (Number.isFinite(precision) ? Math.max(1, Math.round(precision)) : undefined)

function LienCarte({ position }) {
  return (
    <a href={lienCarte(position)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline hover:text-brand-600">
      Voir sur la carte
    </a>
  )
}

/** `sansCadre` : rendu dans la carte Configuration du Profil, qui porte déjà le cadre. */
export default function PositionBoutique({ storeId, sansCadre = false }) {
  const enLigne = useEnLigne()
  const idColle = useId()
  // `undefined` : en lecture ; `null` : illisible.
  const [lue, setLue] = useState(undefined)
  const [trouvee, setTrouvee] = useState(null)
  const [recherche, setRecherche] = useState(false)
  const [colle, setColle] = useState('')
  const [erreurColle, setErreurColle] = useState(null)
  const [envoi, setEnvoi] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    let actif = true
    lirePositionBoutique(storeId)
      .then((resultat) => { if (actif) setLue(resultat) })
      .catch(() => { if (actif) setLue(null) })
    return () => { actif = false }
  }, [storeId])

  const trouver = () => {
    setMessage(null)
    const geolocalisation = typeof navigator === 'undefined' ? undefined : navigator.geolocation
    if (typeof geolocalisation?.getCurrentPosition !== 'function') {
      setMessage({ texte: SANS_GEOLOCALISATION, erreur: true })
      return
    }
    setRecherche(true)
    geolocalisation.getCurrentPosition(
      ({ coords }) => {
        setRecherche(false)
        setColle('')
        setErreurColle(null)
        const precisionM = enMetres(coords.accuracy)
        setTrouvee({ lat: coords.latitude, lng: coords.longitude, ...(precisionM ? { precisionM } : {}), source: 'appareil' })
      },
      (erreur) => {
        setRecherche(false)
        setMessage({ texte: erreur?.code === 1 ? REFUSEE : INTROUVABLE, erreur: true })
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  const coller = (event) => {
    const texte = event.target.value
    setColle(texte)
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
      setTrouvee({ lat: lu.lat, lng: lu.lng, source: 'saisie' })
    }
  }

  const enregistrer = async () => {
    setEnvoi(true)
    setMessage(null)
    try {
      const { position } = await enregistrerPositionBoutique(trouvee)
      setLue({ position: position ?? trouvee, positionLe: new Date() })
      setTrouvee(null)
      setColle('')
      setMessage({ texte: 'Enregistrée.', erreur: false })
    } catch (error) {
      setMessage({ texte: error?.message || 'Position non enregistrée.', erreur: true })
    } finally {
      setEnvoi(false)
    }
  }

  const Cadre = sansCadre ? 'section' : 'div'
  const Titre = sansCadre ? 'h3' : 'h2'
  return (
    <Cadre className={sansCadre ? '' : 'bg-white rounded-lg shadow-md p-6'}>
      <Titre className={`${sansCadre ? 'text-lg mb-4' : 'text-xl mb-6'} font-bold text-ink`}>Position de la boutique</Titre>
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          {lue === undefined && 'Lecture de la position…'}
          {lue === null && 'Position enregistrée illisible pour l’instant.'}
          {lue && !lue.position && 'Aucune position enregistrée.'}
          {lue?.position && (
            <>
              <span>{lue.positionLe ? `Enregistrée le ${lue.positionLe.toLocaleDateString('fr-FR')}` : 'Enregistrée'}</span>
              {' · '}
              <LienCarte position={lue.position} />
            </>
          )}
        </p>

        <button type="button" onClick={trouver} disabled={recherche} className={`${BOUTON} border-brand-500 bg-surface text-brand-700 hover:bg-brand-50`}>
          {recherche ? 'Recherche…' : 'Trouver la position de ce PC'}
        </button>

        <div>
          <label htmlFor={idColle} className="block text-sm font-medium text-gray-700 mb-2">
            ou collez un lien Google Maps ou des coordonnées
          </label>
          <input id={idColle} type="text" autoComplete="off" value={colle} onChange={coller} className={CHAMP} />
          {erreurColle && (
            <p role="alert" className="mt-1 text-sm font-medium text-danger">{COLLE_ILLISIBLE[erreurColle]}</p>
          )}
        </div>

        {trouvee && (
          <div className="space-y-2 rounded-md border border-line px-3 py-2">
            <p className="text-sm text-ink">
              <span>
                {trouvee.source === 'appareil' && trouvee.precisionM
                  ? `Trouvée à environ ${trouvee.precisionM} m près`
                  : `Coordonnées lues : ${trouvee.lat}, ${trouvee.lng}`}
              </span>
              {' · '}
              <LienCarte position={trouvee} />
            </p>
            {trouvee.precisionM > SEUIL_PRECISION_M && (
              <p className="text-sm font-medium text-warn">{IMPRECISE}</p>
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

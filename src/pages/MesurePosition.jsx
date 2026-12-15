import { useCallback, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useRechercheEnDirect } from '../hooks/useRechercheEnDirect.js'
import { deposerMesureTelephone } from '../services/positionTelephoneService.js'

/**
 * La page du téléphone : `/position/:jeton`, ouverte en scannant le QR code du
 * PC, SANS COMPTE (spec docs/superpowers/specs/2026-12-13-position-par-telephone-design.md).
 *
 * Un PC n'a pas de GPS ; un téléphone si, à quelques mètres près. Le gérant se
 * place dans la boutique, regarde la précision s'affiner (la même recherche
 * que sur le PC, `useRechercheEnDirect`), et envoie le point. Il arrive sur
 * la carte du PC, où il s'enregistre : rien ne s'enregistre ici.
 */

const BOUTON = 'w-full rounded-md border px-4 py-3 text-base font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted'

const ERREURS_RECHERCHE = {
  indisponible: 'Ce téléphone ne donne pas sa position.',
  refusee: 'Localisation refusée. Autorisez-la pour ce site dans le navigateur, puis réessayez.',
  introuvable: 'Position introuvable. Sortez devant la boutique, puis réessayez.',
}

export default function MesurePosition() {
  const { jeton } = useParams()
  const [mesure, setMesure] = useState(null)
  const [envoi, setEnvoi] = useState(false)
  const [envoyee, setEnvoyee] = useState(false)
  const [message, setMessage] = useState(null)

  const surErreur = useCallback((code) => setMessage(ERREURS_RECHERCHE[code]), [])
  const { recherche, trouver, arreter } = useRechercheEnDirect({ onMesure: setMesure, onErreur: surErreur })

  const mesurer = () => {
    setMessage(null)
    trouver()
  }

  const envoyer = async () => {
    arreter()
    setEnvoi(true)
    setMessage(null)
    const { lat, lng, precisionM } = mesure
    try {
      await deposerMesureTelephone(jeton, { lat, lng, ...(precisionM ? { precisionM } : {}) })
      setEnvoyee(true)
    } catch (error) {
      setMessage(error?.message || 'Position non envoyée. Réessayez.')
    } finally {
      setEnvoi(false)
    }
  }

  const precision = mesure?.precisionM
  // Ce que la page dit en ce moment, dans une seule zone d'annonce.
  // ⚠ UNE ANNONCE PAR ÉTAPE, PAS PAR MESURE (audit du 14 décembre, UI-09,
  //   M-8) : la précision qui s'affine se lit à côté, pas dans la zone.
  let annonce = null
  if (envoyee) annonce = 'Position envoyée. Retournez au PC pour l’enregistrer.'
  else if (recherche) annonce = 'Recherche de la position…'
  else if (mesure) annonce = precision ? `Mesurée à environ ${precision} m près` : 'Position mesurée'

  return (
    <main className="min-h-screen bg-canvas px-4 py-8">
      <div className="mx-auto max-w-sm space-y-5 rounded-lg bg-surface p-6 shadow-md">
        <h1 className="text-xl font-bold text-ink">Position de la boutique</h1>

        {!envoyee && <p className="text-base text-ink">Placez-vous dans la boutique.</p>}

        {!envoyee && (
          <button
            type="button"
            onClick={mesurer}
            disabled={recherche || envoi}
            className={`${BOUTON} border-brand-500 bg-surface text-brand-600 hover:bg-brand-50`}
          >
            {recherche ? 'Mesure en cours…' : 'Mesurer ma position'}
          </button>
        )}

        {/* ⚠ LA ZONE D'ANNONCE EXISTE DÈS L'OUVERTURE (relecture finale, m-5) :
            montée avec son texte, « Position envoyée » n'était pas toujours lue. */}
        <p
          role="status"
          className={annonce
            ? `text-base ${envoyee ? 'font-medium text-success' : (mesure ? 'text-ink' : 'text-ink-muted')}`
            : 'sr-only'}
        >
          {annonce}
        </p>
        {recherche && precision && <p className="text-base text-ink">Précision : {precision} m</p>}

        {!envoyee && mesure && (
          <button
            type="button"
            onClick={envoyer}
            disabled={envoi}
            className={`${BOUTON} border-brand-500 bg-brand-500 text-white hover:bg-brand-600`}
          >
            {envoi ? 'Envoi…' : 'Envoyer cette position'}
          </button>
        )}

        {message && (
          <p role="alert" className="text-sm font-medium text-danger">{message}</p>
        )}
      </div>
    </main>
  )
}

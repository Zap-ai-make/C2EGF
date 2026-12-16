import { useCallback, useEffect, useId, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { enregistrerPositionBoutique, lirePositionBoutique } from '../../services/positionBoutiqueService.js'
import { ecouterMesureTelephone, fermerMesureTelephone, ouvrirMesureTelephone } from '../../services/positionTelephoneService.js'
import { useEnLigne } from '../../hooks/useEnLigne.js'
import { useRechercheEnDirect } from '../../hooks/useRechercheEnDirect.js'
import { DUREE_RECHERCHE_MS, SEUIL_PRECISION_M, coordonneesCollees, horsBurkina, lienCarte } from '../../utils/positionBoutique.js'
import { focusLaisse } from '../../utils/focusLaisse.js'
import CartePosition from './CartePosition.jsx'
import MessageProfil from './MessageProfil.jsx'

/**
 * La position de la boutique, dans son Profil
 * (docs/superpowers/specs/2026-12-11-position-boutique-design.md).
 *
 * Décidé par l'utilisateur le 2026-12-11 : la boutique l'enregistre depuis son
 * PC. Puis, le 2026-12-13, comme sur WhatsApp : la précision qui s'affine sous
 * les yeux (`useRechercheEnDirect`), une petite carte, et une épingle qu'on
 * fait glisser sur la boutique — un PC sans GPS se trompe souvent de cent
 * mètres. Un lien Google Maps ou des coordonnées collés restent possibles.
 * L'app Oxygen s'en sert pour montrer aux agents les boutiques les plus proches.
 *
 * ⚠ RIEN NE S'ENREGISTRE SANS LE BOUTON.
 *
 * ⚠ LA GÉOLOCALISATION EST OUVERTE À NOTRE ORIGINE SEULEMENT
 *   (`Permissions-Policy: geolocation=(self)`, vercel.json, TC-211). Fermée,
 *   le navigateur répond aussitôt « refusé » sans rien demander.
 *
 * ⚠ UNE RECHERCHE N'EFFACE RIEN AVANT SA PREMIÈRE MESURE (relecture, M-5) :
 *   un point collé ou glissé reste si elle échoue.
 *
 * LE TÉLÉPHONE (spec 2026-12-13-position-par-telephone-design.md) : un PC n'a
 * pas de GPS. « Mesurer avec mon téléphone » affiche un QR code — produit ici,
 * jamais par un service extérieur — qu'un téléphone scanne ; son point arrive
 * sur la carte. L'écoute s'arrête à la réception, à la fermeture, à
 * l'expiration et en quittant la page. Fermé à la main, ou la page quittée, le
 * jeton est fermé au serveur : le téléphone est refusé au lieu de s'entendre
 * dire « Retournez au PC » (relecture finale, m-7).
 */

const CHAMP = 'w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:bg-surface disabled:text-ink-muted'
const BOUTON = 'rounded-md border px-4 py-2 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-ink-muted'

const ERREURS_RECHERCHE = {
  indisponible: 'Ce PC ne donne pas sa position. Collez un lien Google Maps ou des coordonnées.',
  refusee: 'Position refusée par le navigateur. Collez plutôt un lien Google Maps ou des coordonnées.',
  introuvable: 'Position introuvable. Collez plutôt un lien Google Maps ou des coordonnées.',
}
const IMPRECISE = 'Position peu précise : faites glisser l’épingle sur la boutique, ou collez un lien Google Maps pris sur place.'
const HORS_BURKINA = 'Ce point est hors du Burkina Faso : vérifiez-le sur la carte.'
const COLLE_ILLISIBLE = {
  lien_court: 'Ouvrez ce lien, puis copiez les coordonnées du point.',
  illisible: 'Coordonnées illisibles : collez un lien Google Maps ou « 12.3714, -1.5197 ».',
}

// Au mieux : un jeton resté ouvert expire de lui-même en 10 minutes.
const fermerJeton = (jeton) => { fermerMesureTelephone(jeton).catch(() => {}) }

/**
 * Deux liens peuvent se côtoyer (l'enregistrée et la trouvée) : chacun son nom.
 *
 * ⚠ LE NOM COMMENCE PAR CE QU'ON VOIT (audit du 14 décembre, UI-09, M-6 ;
 *   WCAG 2.5.3). Un `aria-label` le remplaçait : « Voir sur la carte », dit
 *   à voix haute, ne trouvait pas le lien. Le complément est caché à l'œil.
 */
function LienCarte({ position, quoi }) {
  return (
    <a
      href={lienCarte(position)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-brand-600 underline hover:text-brand-500"
    >
      Voir sur la carte<span className="sr-only">, {quoi}</span>
    </a>
  )
}

/** Ce que dit la ligne du point : la mesure, l'épingle ou le texte collé. */
function texteDuPoint(point, recherche) {
  if (point.origine === 'telephone') {
    return point.precisionM ? `Mesurée par le téléphone à ${point.precisionM} m près` : 'Mesurée par le téléphone'
  }
  if (point.source === 'appareil') {
    if (!point.precisionM) return 'Position trouvée'
    return recherche ? `Précision : ${point.precisionM} m` : `Trouvée à environ ${point.precisionM} m près`
  }
  if (point.origine === 'carte') return 'Point placé à la main'
  return `Coordonnées lues : ${point.lat}, ${point.lng}`
}

/** Le point trouvé : sa ligne, son lien, et ses avertissements. */
function PointTrouve({ point, recherche }) {
  return (
    <>
      <p data-testid="ligne-du-point" className="text-sm text-ink">
        <span>{texteDuPoint(point, recherche)}</span>
        {' · '}
        <LienCarte position={point} quoi="la position trouvée" />
      </p>
      {point.precisionM > SEUIL_PRECISION_M && <p className="text-sm font-medium text-warn">{IMPRECISE}</p>}
      {horsBurkina(point) && <p className="text-sm font-medium text-warn">{HORS_BURKINA}</p>}
    </>
  )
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
  const [colle, setColle] = useState('')
  const [erreurColle, setErreurColle] = useState(null)
  const [quitte, setQuitte] = useState(false)
  const [envoi, setEnvoi] = useState(false)
  const [message, setMessage] = useState(null)
  // Le QR code du téléphone : `{ jeton, dureeMs, lien, image }`, ou `null`.
  const [qr, setQr] = useState(null)
  const [ouverture, setOuverture] = useState(false)
  const boutonTrouver = useRef(null)
  const focusSurArreter = useRef(false)
  const boutonTelephone = useRef(null)
  const boutonFermerQr = useRef(null)
  const focusDansQr = useRef(false)
  const jetonOuvert = useRef(null)

  const surMesure = useCallback((mesure) => {
    setColle('')
    setErreurColle(null)
    setTrouvee({ ...mesure, source: 'appareil' })
  }, [])
  const surErreur = useCallback((code) => setMessage({ texte: ERREURS_RECHERCHE[code], erreur: true }), [])
  const { recherche, trouver, arreter } = useRechercheEnDirect({ dureeMs: dureeRechercheMs, onMesure: surMesure, onErreur: surErreur })

  useEffect(() => {
    let actif = true
    lirePositionBoutique(storeId)
      .then((resultat) => { if (actif) setLue(resultat) })
      .catch(() => { if (actif) setLue(null) })
    return () => { actif = false }
  }, [storeId])

  // « Arrêter » disparaît avec la recherche : le focus revient au bouton qui
  // la relance, au lieu de tomber sur la page (relecture, M-7).
  useEffect(() => {
    if (recherche || !focusSurArreter.current) return
    focusSurArreter.current = false
    boutonTrouver.current?.focus()
  }, [recherche])

  // Le QR code ouvert : on écoute le point du téléphone jusqu'à l'expiration.
  // ⚠ UNE DURÉE COMPTÉE D'ICI, PAS L'HEURE DU SERVEUR (relecture finale, I-2) :
  //   comparée à l'horloge d'un PC mal réglé, elle fermait le QR code aussitôt.
  useEffect(() => {
    if (!qr) return undefined
    const arreterEcoute = ecouterMesureTelephone(qr.jeton, ({ lat, lng, precisionM }) => {
      arreter()
      setColle('')
      setErreurColle(null)
      setMessage(null)
      setTrouvee({ lat, lng, ...(precisionM ? { precisionM } : {}), source: 'appareil', origine: 'telephone' })
      setQr(null)
    }, () => {
      // Le PC n'entendrait plus le téléphone (relecture finale, m-2).
      fermerJeton(qr.jeton)
      setQr(null)
      setMessage({ texte: 'Le PC ne reçoit plus le téléphone. Recommencez.', erreur: true })
    })
    const expiration = setTimeout(() => {
      setQr(null)
      setMessage({ texte: 'Le QR code a expiré. Recommencez.', erreur: true })
    }, qr.dureeMs)
    return () => {
      arreterEcoute()
      clearTimeout(expiration)
    }
  }, [qr, arreter])

  // Le QR code ouvert, le focus va sur « Fermer le QR code » ; refermé, il
  // revient au bouton du téléphone au lieu de tomber sur la page (relecture
  // finale, m-5 ; même chose que M-7 pour « Arrêter »).
  useEffect(() => {
    jetonOuvert.current = qr?.jeton ?? null
    if (qr) {
      boutonFermerQr.current?.focus()
      return
    }
    if (!focusDansQr.current) return
    focusDansQr.current = false
    boutonTelephone.current?.focus()
  }, [qr])

  // La page quittée, QR code ouvert : le jeton est fermé. Le ref, pas l'état :
  // ce nettoyage ne court qu'une fois, au départ.
  useEffect(() => () => {
    if (jetonOuvert.current) fermerJeton(jetonOuvert.current)
  }, [])

  const lancer = () => {
    setMessage(null)
    trouver()
  }

  // Le bouton reste focalisable pendant la préparation ; un second clic n'ouvre
  // pas un second jeton, qui changerait le QR code sous les yeux (relecture finale, m-1).
  const mesurerAvecTelephone = async () => {
    if (ouverture) return
    setOuverture(true)
    setMessage(null)
    try {
      const { jeton, dureeMs } = await ouvrirMesureTelephone()
      const lien = `${window.location.origin}/position/${jeton}`
      const svg = await QRCode.toString(lien, { type: 'svg', margin: 1 })
      setQr({ jeton, dureeMs, lien, image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` })
    } catch (error) {
      setMessage({ texte: error?.message || 'QR code indisponible pour l’instant.', erreur: true })
    } finally {
      setOuverture(false)
    }
  }

  const fermerQr = () => {
    fermerJeton(qr.jeton)
    setQr(null)
  }

  /** L'épingle lâchée, ou un clic sur la carte : un point saisi, sans précision. */
  const deplacer = (lat, lng) => {
    arreter()
    setColle('')
    setErreurColle(null)
    setMessage(null)
    setTrouvee({ lat, lng, source: 'saisie', origine: 'carte' })
  }

  const annuler = () => {
    arreter()
    setTrouvee(null)
    setColle('')
    setErreurColle(null)
    setMessage(null)
    // « Annuler » part avec le point : le focus revient à « Trouver » (UI-09, I-2).
    boutonTrouver.current?.focus()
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
    const depart = document.activeElement
    arreter()
    setEnvoi(true)
    setMessage(null)
    const envoye = trouvee
    const { lat, lng, precisionM, source } = envoye
    const aEnvoyer = { lat, lng, ...(precisionM ? { precisionM } : {}), source }
    try {
      const { position, inchange } = await enregistrerPositionBoutique(aEnvoyer)
      // Inchangée, elle garde sa date : le serveur n'a rien écrit.
      setLue((avant) => (inchange && avant?.position ? avant : { position: position ?? aEnvoyer, positionLe: new Date() }))
      // Un point changé pendant l'envoi (épingle glissée) reste à enregistrer (relecture, M-1).
      setTrouvee((actuel) => (actuel === envoye ? null : actuel))
      setColle((texte) => (envoye.origine === 'colle' ? '' : texte))
      setMessage({ texte: inchange ? 'Déjà enregistrée.' : 'Enregistrée.', erreur: false })
      // « Enregistrer » part avec le point : le focus revient à « Trouver » (UI-09, I-2),
      // s'il n'est pas déjà ailleurs.
      if (focusLaisse(depart)) boutonTrouver.current?.focus()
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
              <LienCarte position={lue.position} quoi="la position enregistrée" />
            </>
          )}
        </p>

        {surLaCarte && (
          <div className="space-y-1">
            <CartePosition position={surLaCarte} precisionM={precisionSurLaCarte} onDeplacer={deplacer} onDebutDeplacement={arreter} />
            <p className="text-xs text-ink-muted">Faites glisser l’épingle sur la boutique, ou touchez la carte à sa place.</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            ref={boutonTrouver}
            type="button"
            // Pas `disabled` pendant la recherche : le bouton perdrait le focus
            // (audit du 14 décembre, UI-09, I-2). Le clic est ignoré.
            onClick={recherche ? undefined : lancer}
            aria-disabled={recherche || undefined}
            className={`${BOUTON} border-brand-500 bg-surface text-brand-600 hover:bg-brand-50`}
          >
            {recherche ? 'Recherche…' : 'Trouver la position de ce PC'}
          </button>
          {recherche && (
            <button
              type="button"
              onClick={arreter}
              onFocus={() => { focusSurArreter.current = true }}
              onBlur={() => { focusSurArreter.current = false }}
              className={`${BOUTON} border-line bg-surface text-ink hover:bg-brand-50`}
            >
              Arrêter
            </button>
          )}
          <button
            ref={boutonTelephone}
            type="button"
            onClick={mesurerAvecTelephone}
            disabled={!enLigne || qr !== null}
            aria-busy={ouverture || undefined}
            className={`${BOUTON} border-brand-500 bg-surface text-brand-600 hover:bg-brand-50`}
          >
            {ouverture ? 'Préparation du QR code…' : 'Mesurer avec mon téléphone'}
          </button>
        </div>

        {qr && (
          <div className="flex flex-wrap items-start gap-4 rounded-md border border-line px-3 py-3">
            <img src={qr.image} alt="QR code pour mesurer avec un téléphone" className="h-40 w-40 bg-white" />
            <div className="min-w-0 flex-1 space-y-2 text-sm">
              <p className="text-ink">Scannez ce QR code avec un téléphone, dans la boutique. Valable 10 minutes.</p>
              <p className="break-all">
                <a href={qr.lien} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 underline hover:text-brand-500">
                  {qr.lien}
                </a>
              </p>
              <p className="text-ink-muted">Le point s’affichera ici dès que le téléphone l’aura envoyé.</p>
              <button
                ref={boutonFermerQr}
                type="button"
                onClick={fermerQr}
                onFocus={() => { focusDansQr.current = true }}
                onBlur={() => { focusDansQr.current = false }}
                className={`${BOUTON} border-line bg-surface text-ink hover:bg-brand-50`}
              >
                Fermer le QR code
              </button>
            </div>
          </div>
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

        {/* ⚠ LA ZONE D'ANNONCE EXISTE TOUJOURS (relecture finale, m-5) : montée
            avec son texte, un lecteur d'écran ne la lit pas toujours.
            ⚠ UNE ANNONCE PAR ÉTAPE, PAS PAR MESURE (audit du 14 décembre,
            UI-09, M-8). Pendant la recherche, la précision s'affine à chaque
            mesure : la relire à chaque fois noyait le lecteur d'écran. La zone
            dit alors « Recherche… », et la ligne qui bouge vit à côté. La
            recherche finie, le point et ses avertissements y entrent, une fois. */}
        <div className={trouvee ? 'space-y-2 rounded-md border border-line px-3 py-2' : (recherche ? undefined : 'contents')}>
          <div role="status" data-testid="annonce-point" className={recherche || trouvee ? 'space-y-2' : 'sr-only'}>
            {recherche
              ? <p className="text-sm text-ink-muted">Recherche de la position…</p>
              : trouvee && <PointTrouve point={trouvee} recherche={false} />}
          </div>
          {recherche && trouvee && <PointTrouve point={trouvee} recherche />}
          {trouvee && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={enregistrer}
                  disabled={!enLigne || envoi}
                  className={`${BOUTON} border-brand-500 bg-brand-500 text-white hover:bg-brand-600`}
                >
                  {envoi ? 'Enregistrement…' : 'Enregistrer cette position'}
                </button>
                <button type="button" onClick={annuler} disabled={envoi} className={`${BOUTON} border-line bg-surface text-ink hover:bg-brand-50`}>
                  Annuler
                </button>
              </div>
            </>
          )}
        </div>

        <MessageProfil message={message} />
      </div>
    </Cadre>
  )
}

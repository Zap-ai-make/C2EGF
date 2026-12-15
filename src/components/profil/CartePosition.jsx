import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import iconeEpingle from 'leaflet/dist/images/marker-icon.png'
import iconeEpingle2x from 'leaflet/dist/images/marker-icon-2x.png'
import ombreEpingle from 'leaflet/dist/images/marker-shadow.png'

/**
 * La petite carte de la position de la boutique (spec
 * 2026-12-11-position-boutique-design.md, « Carte et précision en direct ») :
 * le point, le cercle de sa précision, et une épingle qu'on fait glisser sur
 * la boutique — ou un clic sur la carte, qui l'y pose. Un PC sans GPS se
 * trompe souvent de cent mètres.
 *
 * Leaflet et les tuiles d'OpenStreetMap : ni compte ni clé. La CSP ouvre
 * `img-src` à `https://tile.openstreetmap.org` seulement (vercel.json, TC-211).
 *
 * ⚠ LA CARTE N'EST CRÉÉE QU'UNE FOIS. Les mesures suivantes déplacent
 *   l'épingle et le cercle ; recréer la carte à chaque mesure la ferait
 *   clignoter et recharger ses tuiles.
 *
 * ⚠ AUCUNE ANIMATION. Leaflet 1.9 lève une erreur si la carte est fermée en
 *   plein zoom animé (une mesure, puis la page quittée aussitôt).
 *
 * ⚠ LES LIENS DE LA CARTE S'OUVRENT DANS UN NOUVEL ONGLET : dans le même, le
 *   point pas encore enregistré serait perdu.
 */

const TUILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const NOUVEL_ONGLET = 'target="_blank" rel="noopener noreferrer"'
const ATTRIBUTION = `© <a href="https://www.openstreetmap.org/copyright" ${NOUVEL_ONGLET}>OpenStreetMap</a>`
const PREFIXE = `<a href="https://leafletjs.com" ${NOUVEL_ONGLET}>Leaflet</a>`
const ZOOM = 17
const SANS_ANIMATION = { animate: false }

// Les images de l'épingle, servies par notre site : Leaflet les chercherait
// sinon à un chemin que Vite ne connaît pas.
const ICONE = L.icon({
  iconUrl: iconeEpingle,
  iconRetinaUrl: iconeEpingle2x,
  shadowUrl: ombreEpingle,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  shadowSize: [41, 41],
})

/**
 * @param {{ lat: number, lng: number }} position
 * @param {number} [precisionM]  le rayon du cercle ; sans lui, pas de cercle
 * @param {(lat: number, lng: number) => void} onDeplacer  l'épingle lâchée, ou posée d'un clic
 * @param {() => void} [onDebutDeplacement]  l'épingle saisie : la recherche en
 *   direct s'arrête avant de déplacer la carte sous le doigt (relecture, M-2)
 */
export default function CartePosition({ position, precisionM, onDeplacer, onDebutDeplacement }) {
  const conteneur = useRef(null)
  const objets = useRef(null)
  const rappels = useRef({ onDeplacer, onDebutDeplacement })

  useEffect(() => {
    rappels.current = { onDeplacer, onDebutDeplacement }
  }, [onDeplacer, onDebutDeplacement])

  // Créée une fois, sur le premier point ; détruite en quittant.
  useEffect(() => {
    const point = [position.lat, position.lng]
    const carte = L.map(conteneur.current, { scrollWheelZoom: false, zoomControl: false }).setView(point, ZOOM)
    L.control.zoom({ position: 'topleft', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(carte)
    carte.attributionControl?.setPrefix(PREFIXE)
    L.tileLayer(TUILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(carte)
    const marqueur = L.marker(point, {
      draggable: true, icon: ICONE, title: 'Épingle de la boutique', alt: 'Épingle de la boutique',
      // Hors de l'ordre de tabulation (audit du 14 décembre, UI-09, M-7) : Leaflet
      // en faisait un « bouton » sans action au clavier. La position se règle
      // aussi par « Trouver », le téléphone ou un point collé.
      keyboard: false,
    }).addTo(carte)
    marqueur.on('dragstart', () => rappels.current.onDebutDeplacement?.())
    marqueur.on('dragend', () => {
      const { lat, lng } = marqueur.getLatLng()
      rappels.current.onDeplacer?.(lat, lng)
    })
    // Un clic pose l'épingle : plus simple que le glisser, sur un pavé tactile.
    carte.on('click', ({ latlng }) => {
      marqueur.setLatLng([latlng.lat, latlng.lng])
      rappels.current.onDebutDeplacement?.()
      rappels.current.onDeplacer?.(latlng.lat, latlng.lng)
    })
    objets.current = { carte, marqueur, cercle: null }
    return () => {
      carte.remove()
      objets.current = null
    }
    // Le point de départ seulement : la suite passe par l'effet suivant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Chaque mesure : l'épingle, le cercle, et la vue qui les montre.
  useEffect(() => {
    const o = objets.current
    if (!o) return
    const point = [position.lat, position.lng]
    o.marqueur.setLatLng(point)
    if (precisionM > 0) {
      if (o.cercle) o.cercle.setLatLng(point).setRadius(precisionM)
      else o.cercle = L.circle(point, { radius: precisionM, weight: 1, fillOpacity: 0.15 }).addTo(o.carte)
      o.carte.fitBounds(o.cercle.getBounds(), { maxZoom: ZOOM, padding: [12, 12], ...SANS_ANIMATION })
    } else {
      if (o.cercle) {
        o.cercle.remove()
        o.cercle = null
      }
      o.carte.setView(point, o.carte.getZoom?.(), SANS_ANIMATION)
    }
  }, [position.lat, position.lng, precisionM])

  return (
    <div
      ref={conteneur}
      role="region"
      aria-label="Carte de la position"
      className="relative z-0 h-56 w-full overflow-hidden rounded-md border border-line"
    />
  )
}

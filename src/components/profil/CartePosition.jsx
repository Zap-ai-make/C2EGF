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
 * la boutique — un PC sans GPS se trompe souvent de cent mètres.
 *
 * Leaflet et les tuiles d'OpenStreetMap : ni compte ni clé. La CSP ouvre
 * `img-src` à `https://tile.openstreetmap.org` seulement (vercel.json, TC-211).
 *
 * ⚠ LA CARTE N'EST CRÉÉE QU'UNE FOIS. Les mesures suivantes déplacent
 *   l'épingle et le cercle ; recréer la carte à chaque mesure la ferait
 *   clignoter et recharger ses tuiles.
 */

const TUILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
const ZOOM = 17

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
 * @param {(lat: number, lng: number) => void} onDeplacer  l'épingle lâchée
 */
export default function CartePosition({ position, precisionM, onDeplacer }) {
  const conteneur = useRef(null)
  const objets = useRef(null)
  const rappel = useRef(onDeplacer)

  useEffect(() => {
    rappel.current = onDeplacer
  }, [onDeplacer])

  // Créée une fois, sur le premier point ; détruite en quittant.
  useEffect(() => {
    const point = [position.lat, position.lng]
    const carte = L.map(conteneur.current, { scrollWheelZoom: false }).setView(point, ZOOM)
    L.tileLayer(TUILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(carte)
    const marqueur = L.marker(point, { draggable: true, icon: ICONE, title: 'Épingle de la boutique', keyboard: true }).addTo(carte)
    marqueur.on('dragend', () => {
      const { lat, lng } = marqueur.getLatLng()
      rappel.current?.(lat, lng)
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
      o.carte.fitBounds(o.cercle.getBounds(), { maxZoom: ZOOM, padding: [12, 12] })
    } else {
      if (o.cercle) {
        o.cercle.remove()
        o.cercle = null
      }
      o.carte.setView(point)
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

import { doc, onSnapshot } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../config/firebase'

/**
 * La position de la boutique mesurée par un téléphone
 * (docs/superpowers/specs/2026-12-13-position-par-telephone-design.md) : le PC
 * ouvre un jeton et écoute son document ; le téléphone, sans compte, y dépose
 * le point mesuré au GPS. Les deux passent par la callable `positionParTelephone`.
 */

const appeler = (donnees) => httpsCallable(functions, 'positionParTelephone')(donnees)

/** Le PC : un jeton pour sa boutique, `{ jeton, expireLe }` (ms). */
export async function ouvrirMesureTelephone() {
  const { data } = await appeler({ action: 'ouvrir' })
  return data
}

/**
 * Le PC écoute le jeton : `rappel(position)` quand le téléphone a déposé son
 * point. Rend de quoi arrêter l'écoute. Une écoute qui échoue (réseau,
 * règle) se tait : le QR code expire de lui-même.
 */
export function ecouterMesureTelephone(jeton, rappel) {
  return onSnapshot(
    doc(db, 'jetonsPosition', jeton),
    (snap) => {
      const lu = snap.data()
      if (lu?.etat === 'deposee' && lu.position) rappel(lu.position)
    },
    () => {},
  )
}

/** Le téléphone : dépose `{ lat, lng, precisionM? }` sur le jeton. */
export async function deposerMesureTelephone(jeton, position) {
  await appeler({ action: 'deposer', jeton, position })
}

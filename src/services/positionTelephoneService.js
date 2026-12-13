import { doc, onSnapshot } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../config/firebase'

/**
 * La position de la boutique mesurée par un téléphone
 * (docs/superpowers/specs/2026-12-13-position-par-telephone-design.md) : le PC
 * ouvre un jeton et écoute son document ; le téléphone, sans compte, y dépose
 * le point mesuré au GPS. Les deux passent par la callable `positionParTelephone`.
 */

// Le statut 0 : la requête n'a pas abouti, et le SDK le dit « internal [0] ».
// Il ajoute aussi le statut HTTP à tout refus (« … [400] ») : c'est de la
// tuyauterie, pas une phrase pour le gérant (relecture finale, I-1).
const SANS_RESEAU = 'internal [0]'

async function appeler(donnees) {
  try {
    const { data } = await httpsCallable(functions, 'positionParTelephone')(donnees)
    return data
  } catch (error) {
    const erreur = new Error(error?.message === SANS_RESEAU
      ? 'Cette opération demande une connexion internet.'
      : String(error?.message || 'Le serveur n’a pas répondu. Réessayez.').replace(/\s*\[\d+\]$/, ''))
    erreur.code = error?.details?.code || error?.code || ''
    throw erreur
  }
}

/** Le PC : un jeton pour sa boutique, `{ jeton, dureeMs }`. */
export function ouvrirMesureTelephone() {
  return appeler({ action: 'ouvrir' })
}

/**
 * Le PC écoute le jeton : `rappel(position)` quand le téléphone a déposé son
 * point. `surErreur()` si l'écoute est refusée ou coupée : le PC ne recevrait
 * plus rien (relecture finale, m-2). Rend de quoi arrêter l'écoute.
 */
export function ecouterMesureTelephone(jeton, rappel, surErreur) {
  return onSnapshot(
    doc(db, 'jetonsPosition', jeton),
    (snap) => {
      const lu = snap.data()
      if (lu?.etat === 'deposee' && lu.position) rappel(lu.position)
    },
    () => surErreur?.(),
  )
}

/** Le PC ferme son QR code : le téléphone qui l'a scanné sera refusé. */
export async function fermerMesureTelephone(jeton) {
  await appeler({ action: 'fermer', jeton })
}

/** Le téléphone : dépose `{ lat, lng, precisionM? }` sur le jeton. */
export async function deposerMesureTelephone(jeton, position) {
  await appeler({ action: 'deposer', jeton, position })
}

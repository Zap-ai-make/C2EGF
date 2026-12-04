import { httpsCallable } from 'firebase/functions'
import { functions } from '../config/firebase'

/**
 * Les SIM d'une fiche : la callable `commandeSim` (spec 2026-12-04).
 *
 * La caisse l'appelle par la file d'envoi, qui porte le `commandeId` : un renvoi
 * après une réponse perdue est reconnu par le serveur. Le code d'un refus
 * (`SIM_DEJA_PRISE`, `RETRAIT_INTERDIT`…) remonte dans `.code`, pour que la
 * file le traite comme définitif et ne le renvoie pas.
 */

const SANS_RESEAU = 'internal [0]'

export async function executerCommandeSim(payload) {
  try {
    const result = await httpsCallable(functions, 'commandeSim')(payload)
    return result.data
  } catch (error) {
    const erreur = new Error(error?.message === SANS_RESEAU
      ? 'Cette opération demande une connexion internet.'
      : error?.message || 'La SIM n’a pas pu être enregistrée.')
    erreur.code = error?.details?.code || error?.code || ''
    throw erreur
  }
}

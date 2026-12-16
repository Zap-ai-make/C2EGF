import { httpsCallable } from 'firebase/functions'
import { functions } from '../config/firebase'
import { erreurCallable } from './erreurCallable.js'

/**
 * Les SIM d'une fiche : la callable `commandeSim` (spec 2026-12-04).
 *
 * La caisse l'appelle par la file d'envoi, qui porte le `commandeId` : un renvoi
 * après une réponse perdue est reconnu par le serveur. Le code d'un refus
 * (`SIM_DEJA_PRISE`, `RETRAIT_INTERDIT`…) remonte dans `.code`, pour que la
 * file le traite comme définitif et ne le renvoie pas.
 */

export async function executerCommandeSim(payload) {
  try {
    const result = await httpsCallable(functions, 'commandeSim')(payload)
    return result.data
  } catch (error) {
    throw erreurCallable(error, 'La SIM n’a pas pu être enregistrée.')
  }
}

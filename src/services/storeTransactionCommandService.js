import { httpsCallable } from 'firebase/functions'
import { functions } from '../config/firebase'
import { erreurCallable } from './erreurCallable.js'

// Sans réseau, les gestes hors de la file d'envoi (modifier, annuler,
// ravitailler) liraient « internal [0] » : `erreurCallable` le traduit.
const callableError = (error) => erreurCallable(error, "L'opération financière a échoué.")

export async function runStoreTransactionCommand(payload) {
  try {
    const result = await httpsCallable(functions, 'storeTransactionCommand')(payload)
    return result.data
  } catch (error) {
    throw callableError(error)
  }
}

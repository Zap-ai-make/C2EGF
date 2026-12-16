/**
 * validerClientId.js — l'identifiant d'une fiche, tel qu'un callable l'accepte.
 *
 * Il vivait dans `listClientHistory.js`, d'où `commandeSim`, `genererCodeLiaison`
 * et `creditsReseau` l'importaient. `listClientHistory.js` important lui-même
 * `creditsReseau.js`, les deux modules se tenaient l'un l'autre : un usage
 * ajouté au chargement de l'un aurait cassé selon l'ordre d'import. Ici, il ne
 * dépend que des erreurs. `listClientHistory.js` le réexporte pour ses lecteurs.
 */

import { DealerRequestError } from '../errors.js'

export function validerClientId(valeur) {
  if (typeof valeur !== 'string' || valeur.trim().length === 0 || valeur !== valeur.trim() || valeur.length > 128) {
    throw new DealerRequestError('INVALID_CLIENT_ID', 'Identifiant client invalide.')
  }
  return valeur
}

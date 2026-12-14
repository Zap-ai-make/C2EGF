import { describe, it, expect } from 'vitest'
import { classifyError, getUserFriendlyMessage, ERROR_TYPES } from '../../src/utils/errorHandler.js'

/**
 * TC-468 — `unavailable` est une erreur de réseau (audit du 14 décembre, BUG-14).
 *
 * Hors ligne, une lecture absente du cache échoue en `unavailable`. Rangée nulle
 * part, elle donnait « Une erreur inattendue s'est produite. » à la caissière.
 */

describe('TC-468 — le réseau', () => {
  it('[TC-468-01] `unavailable` : erreur de réseau, et le message le dit', () => {
    const erreur = Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' })
    expect(classifyError(erreur)).toBe(ERROR_TYPES.NETWORK)
    expect(getUserFriendlyMessage(erreur)).toBe('Problème de connexion réseau. Vérifiez votre connexion internet.')
  })

  it('[TC-468-02] le reste ne change pas', () => {
    expect(classifyError({ code: 'permission-denied' })).toBe(ERROR_TYPES.PERMISSION)
    expect(classifyError({ code: 'not-found' })).toBe(ERROR_TYPES.NOT_FOUND)
    expect(classifyError({ code: 'internal' })).toBe(ERROR_TYPES.UNKNOWN)
  })
})

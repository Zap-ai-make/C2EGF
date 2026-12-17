import { describe, it, expect, vi } from 'vitest'
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'

/**
 * TC-500 (navigateur) — Le groupe écrans garde son navigateur, ses matchers et le verrou.
 *
 * `tests/setup.js` ne charge jest-dom et le nettoyage de Testing Library que s'il y a un
 * `document` ; le verrou anti-production, lui, vaut partout. Pendant de
 * `tc-500-verrou-production.test.js`.
 */

describe('TC-500 — groupe écrans : navigateur, matchers et verrou', () => {
  it('[VP-03] un test d’écran a un document, et le service des crédits reste simulé', () => {
    expect(typeof document).toBe('object')
    expect(vi.isMockFunction(chargerCreditsReseau)).toBe(true)
  })

  it('[VP-04] les matchers jest-dom sont chargés', () => {
    expect(document.body).toBeInTheDocument()
  })
})

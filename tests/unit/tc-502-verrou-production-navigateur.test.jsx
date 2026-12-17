import { describe, it, expect, vi } from 'vitest'
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'

/**
 * TC-502 (navigateur) — Le groupe écrans garde son navigateur, ses matchers et le verrou.
 *
 * Le groupe écrans charge `tests/setup.js` (le verrou anti-production, commun aux deux
 * groupes) puis `tests/setup-ecrans.js` (jest-dom et le nettoyage de Testing Library,
 * d'emblée). Pendant de `tc-502-verrou-production.test.js`.
 */

describe('TC-502 — groupe écrans : navigateur, matchers et verrou', () => {
  it('[VP-03] un test d’écran a un document, et le service des crédits reste simulé', () => {
    expect(typeof document).toBe('object')
    expect(vi.isMockFunction(chargerCreditsReseau)).toBe(true)
  })

  it('[VP-04] les matchers jest-dom sont chargés', () => {
    expect(document.body).toBeInTheDocument()
  })
})

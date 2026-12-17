import { describe, it, expect, vi } from 'vitest'
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'

/**
 * TC-500 — Les tests de calcul tournent sans navigateur, verrou anti-production compris.
 *
 * Un `.js` de `tests/unit` tourne en environnement node (spec 2026-12-17-tests-rapides) :
 * c'est ce qui rend la suite rapide. Le `.env` du dossier principal vise la PRODUCTION ;
 * `tests/setup.js` simule donc `creditsReseauService` pour tous les tests, y compris ceux-ci.
 * Le pendant navigateur est `tc-500-verrou-production-navigateur.test.jsx`.
 */

describe('TC-500 — groupe calcul : sans navigateur, verrou actif', () => {
  it('[VP-01] un test de calcul tourne sans document', () => {
    expect(typeof document).toBe('undefined')
  })

  it('[VP-02] le service des crédits du réseau est simulé, jamais appelé pour de vrai', async () => {
    expect(vi.isMockFunction(chargerCreditsReseau)).toBe(true)
    await expect(chargerCreditsReseau({ clientId: 'x', codes: [] })).resolves.toEqual({ credits: [], total: 0 })
  })
})

import { afterEach } from 'vitest'

// Le groupe « calcul » tourne sans navigateur, et y charger Testing Library
// coûtait ~10 % du temps de la suite. Seuls les fichiers qui réclament jsdom
// (`// @vitest-environment jsdom` en tête) reçoivent les matchers et le nettoyage.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest')
  const { cleanup } = await import('@testing-library/react')

  afterEach(() => {
    cleanup()
  })
}

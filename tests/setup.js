import { afterEach, vi } from 'vitest'

// ⚠ AUCUN TEST NE PARLE À UN VRAI CALLABLE. Le formulaire de transaction
//   demande les crédits du réseau dès qu'un client est désigné : sans cette
//   simulation, chaque test qui saisit un client appellerait `listClientHistory`
//   — et le `.env` du dossier principal vise la production. Un test qui veut
//   des crédits pilote ce `vi.fn` (`vi.mocked(chargerCreditsReseau)`).
//   Vaut pour les deux groupes, avec ou sans navigateur (TC-500).
vi.mock('../src/services/creditsReseauService.js', () => ({
  chargerCreditsReseau: vi.fn(async () => ({ credits: [], total: 0 })),
}))

// Les matchers d'écran et le nettoyage de Testing Library seulement là où il y a
// un navigateur : le groupe « calcul » n'a pas de `document`, et y charger
// Testing Library coûtait ~14 % du temps de la suite.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest')
  const { cleanup } = await import('@testing-library/react')

  afterEach(() => {
    cleanup()
  })
}

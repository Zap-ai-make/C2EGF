import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// ⚠ AUCUN TEST NE PARLE À UN VRAI CALLABLE. Le formulaire de transaction
//   demande les crédits du réseau dès qu'un client est désigné : sans cette
//   simulation, chaque test qui saisit un client appellerait `listClientHistory`
//   — et le `.env` du dossier principal vise la production. Un test qui veut
//   des crédits pilote ce `vi.fn` (`vi.mocked(chargerCreditsReseau)`).
vi.mock('../src/services/creditsReseauService.js', () => ({
  chargerCreditsReseau: vi.fn(async () => ({ credits: [], total: 0 })),
}))

afterEach(() => {
  cleanup()
})

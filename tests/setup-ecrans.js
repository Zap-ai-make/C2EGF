import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Le groupe « écrans » : les matchers de jest-dom et le nettoyage de Testing
// Library, chargés d'emblée comme avant la séparation des groupes. Un chargement
// différé ici décalait assez la mise à jour des écrans pour faire échouer
// TC-456-28 dans la suite complète (spec 2026-12-17-tests-rapides).
afterEach(() => {
  cleanup()
})

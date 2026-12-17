import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Deux groupes (spec 2026-12-17-tests-rapides) : les `.js` de `tests/unit` tournent
// sans navigateur — créer jsdom pour chaque fichier coûtait les trois quarts du
// temps. Un `.js` qui a besoin du navigateur le dit en tête :
// `// @vitest-environment jsdom`. Les `.jsx` sont des écrans.
export default defineConfig({
  plugins: [react()],
  test: {
    setupFiles: ['./tests/setup.js'],
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'calcul',
          environment: 'node',
          include: ['tests/unit/**/*.test.js'],
        },
      },
      {
        extends: true,
        test: {
          name: 'ecrans',
          environment: 'jsdom',
          include: [
            'tests/unit/**/*.test.jsx',
            'tests/components/**/*.test.js',
            'tests/components/**/*.test.jsx',
            'tests/integration/**/*.test.js',
            'tests/integration/**/*.test.jsx',
          ],
        },
      },
    ],
  },
})

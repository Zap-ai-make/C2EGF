import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Deux groupes (spec 2026-12-17-tests-rapides) : les `.js` de `tests/unit` tournent
// sans navigateur — créer jsdom pour chaque fichier coûtait les trois quarts du
// temps. Un `.js` qui a besoin du navigateur le dit en tête :
// `// @vitest-environment jsdom`. Les `.jsx` sont des écrans.
// ⚠ Un module qui teste `typeof window/document` (conversations, appCheck,
//   cacheManager) prend en node sa branche « hors navigateur » SANS erreur : son
//   test porte l'annotation jsdom, même s'il passe sans.
export default defineConfig({
  plugins: [react()],
  test: {
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'calcul',
          environment: 'node',
          setupFiles: ['./tests/setup.js', './tests/setup-calcul.js'],
          include: ['tests/unit/**/*.test.js'],
        },
      },
      {
        extends: true,
        test: {
          name: 'ecrans',
          environment: 'jsdom',
          setupFiles: ['./tests/setup.js', './tests/setup-ecrans.js'],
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

const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/**
 * Les six derniers mois, du plus récent au plus ancien :
 * `[{ cle: '2026-12', label: 'Décembre 2026' }, …]`.
 *
 * ⚠ DÉRIVÉS DE `aujourdhui`, JAMAIS ÉCRITS EN DUR. Une liste figée au jour de
 *   l'écriture serait fausse dès le mois suivant — et resterait verte en test
 *   tout en mentant à l'écran.
 */
export const derniersMois = (aujourdhui = new Date()) => Array.from({ length: 6 }, (_, i) => {
  const d = new Date(Date.UTC(aujourdhui.getUTCFullYear(), aujourdhui.getUTCMonth() - i, 1))
  const m = d.getUTCMonth()
  return {
    cle: `${d.getUTCFullYear()}-${String(m + 1).padStart(2, '0')}`,
    label: `${MOIS_FR[m].charAt(0).toUpperCase()}${MOIS_FR[m].slice(1)} ${d.getUTCFullYear()}`,
  }
})

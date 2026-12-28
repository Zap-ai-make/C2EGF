/** Des statistiques de client plausibles — BANC D'ESSAI UNIQUEMENT. */
const MIN_BANC = 60_000
export const STATS_BANC = (() => {
  const t = (o = {}) => ({ tresBon: 0, bon: 0, moyen: 0, mauvais: 0, tresMauvais: 0, ...o })
  const vide = (modes) => ({ n: 0, moyenneMs: null, minMs: null, maxMs: null, tranches: t(), ...(modes ? { modes: {} } : {}) })
  return {
    badge: 'bon',
    periodes: {
      '7j': { depot: { n: 4, moyenneMs: 25 * MIN_BANC, minMs: 4 * MIN_BANC, maxMs: 70 * MIN_BANC, tranches: t({ tresBon: 3, moyen: 1 }), modes: { Cash: 40_000 } }, retrait: vide(false) },
      '30j': {
        depot: { n: 18, moyenneMs: 42 * MIN_BANC, minMs: 3 * MIN_BANC, maxMs: 310 * MIN_BANC, tranches: t({ tresBon: 9, bon: 5, moyen: 2, mauvais: 1, tresMauvais: 1 }), modes: { Cash: 1_260_000, 'Orange Money': 540_000, nonPrecise: 25_000 } },
        retrait: { n: 7, moyenneMs: 65 * MIN_BANC, minMs: 10 * MIN_BANC, maxMs: 240 * MIN_BANC, tranches: t({ tresBon: 2, bon: 1, moyen: 3, mauvais: 1 }) },
      },
      '12m': {
        depot: { n: 211, moyenneMs: 95 * MIN_BANC, minMs: 2 * MIN_BANC, maxMs: 3 * 24 * 60 * MIN_BANC, tranches: t({ tresBon: 90, bon: 60, moyen: 31, mauvais: 20, tresMauvais: 10 }), modes: { Cash: 9_000_000, 'Orange Money': 6_000_000 } },
        retrait: { n: 64, moyenneMs: 80 * MIN_BANC, minMs: 5 * MIN_BANC, maxMs: 9 * 60 * MIN_BANC, tranches: t({ tresBon: 20, bon: 20, moyen: 14, mauvais: 6, tresMauvais: 4 }) },
      },
    },
    rythme: {
      '7j': { operations: 11, parSemaine: 11 },
      '30j': { operations: 52, parSemaine: 12.1 },
      '12m': { operations: 402, parSemaine: 7.7 },
    },
  }
})()

/**
 * Le réseau en direct (`services/reseauEnDirect.js`), simulé pour les écrans.
 *
 * Deux façons de s'en servir :
 *   · `reseauDepuis({ caisses, dehors })` — les deux lectures que ces tests
 *     simulaient avant le direct deviennent son état, promesses en vol et échecs
 *     compris ;
 *   · `reseauPose()` — le test pose l'état lui-même, et le change quand il veut.
 *
 * Les règles du vrai module (cache, réserve, coupures, courses) sont tenues par
 * TC-583, jamais ici.
 */
export const RESEAU_VIDE = Object.freeze({
  caisses: null, caissesErreur: null, dehors: null, dehorsEnEchec: false,
  luA: null, misAJour: null, enDirect: false, sansServeur: false, echec: false,
})

function boite({ aLOuverture = () => {}, aLaFermeture = () => {}, relancer = () => {} } = {}) {
  const abonnes = new Set()
  const b = {
    etat: RESEAU_VIDE,
    lignes: null,
    poser(champs) {
      b.etat = { ...b.etat, ...champs }
      abonnes.forEach((rappel) => rappel())
    },
    /** `{ s1: [...] }`, ou `null` tant que le serveur n'a pas répondu. */
    poserLignes(lignes) {
      b.lignes = lignes
      b.poser({})
    },
    lecteurs: () => abonnes.size,
    module: {
      abonnerReseau(rappel) {
        abonnes.add(rappel)
        if (abonnes.size === 1) aLOuverture()
        return () => {
          if (abonnes.delete(rappel) && abonnes.size === 0) aLaFermeture()
        }
      },
      lireReseau: () => b.etat,
      nonTermineesDe: (storeId) => (b.lignes ? (b.lignes[storeId] ??= []) : null),
      toutesNonTerminees: () => (b.lignes ? Object.values(b.lignes).flat() : null),
      nonTermineesAJour: async () => null,
      relancerReseau: () => relancer(),
    },
  }
  return b
}

export function reseauPose({ relancer } = {}) {
  return boite({ relancer })
}

export function reseauDepuis({ caisses, dehors }) {
  let tour = 0
  const lire = () => {
    const mien = ++tour
    const poser = (champs) => { if (mien === tour) b.poser(champs) }
    b.etat = RESEAU_VIDE
    caisses().then(
      (r) => poser({ caisses: r, luA: Date.now() }),
      (err) => poser({ caissesErreur: err?.message || 'Erreur de chargement.' }),
    )
    dehors().then((r) => poser({ dehors: r }), () => poser({ dehorsEnEchec: true }))
  }
  const b = boite({
    aLOuverture: lire,
    aLaFermeture: () => { tour += 1; b.etat = RESEAU_VIDE },
    relancer: () => { lire(); b.poser({}) },
  })
  return b.module
}

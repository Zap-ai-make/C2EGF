/**
 * Doublure des boutiques actives — BANC D'ESSAI (`?espace=gerant`).
 * Même API que `src/services/boutiquesActives.js`, sans écoute Firestore.
 */
const NOMS = ['C2EGF OUAGA', 'C2EGF KOUPELA', 'C2EGF KAYA', 'C2EGF POUYTENGA', 'C2EGF BOBO-DIOULASSO',
  'C2EGF NIAOGHO', 'C2EGF TENKODOGO', 'C2EGF ZORGHO']

const docs = NOMS.map((name) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  data: () => ({ name, active: true }),
}))

export function lireBoutiquesActives() {
  return Promise.resolve(docs)
}

export function attendreBoutiqueActive() {
  return Promise.resolve(true)
}

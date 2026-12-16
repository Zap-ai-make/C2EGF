/**
 * compteurEchecs.mjs — un échec secondaire est dit et compté, jamais tu
 * (audit du 14 décembre, RES-04).
 *
 * `.catch(() => {})` laissait un script dire « OK » et sortir en 0 alors que le
 * profil n'était pas supprimé, ou que le journal d'audit n'était pas écrit. Le
 * script continue (ces échecs ne doivent pas l'arrêter au milieu), mais il le
 * dit, et sort en 1.
 *
 * Usage :
 *   const echecs = compteurEchecs()
 *   await db.doc(…).delete().catch(echecs.noter(`Profil users/${uid} non supprimé`))
 *   process.exitCode = echecs.codeDeSortie()
 */

export function compteurEchecs(dire = console.error) {
  let nombre = 0
  return {
    noter: (contexte) => (erreur) => {
      nombre += 1
      dire(`ÉCHEC — ${contexte} : ${erreur?.message ?? erreur}`)
    },
    nombre: () => nombre,
    codeDeSortie: () => (nombre > 0 ? 1 : 0),
  }
}

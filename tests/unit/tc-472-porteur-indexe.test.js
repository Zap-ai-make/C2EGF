import { describe, it, expect } from 'vitest'
import { porteurDe, simsDe } from '../../src/utils/simsFiche.js'
import { trouverFicheAgent } from '../../src/utils/agentFields.js'

/**
 * TC-472 — Le contrôle de doublon des SIM ne parcourt plus toute la base à
 * chaque frappe (audit du 14 décembre, PERF-06).
 *
 * `porteurDe` prenait ~33 ms sur 15 700 fiches, et « Modifier la fiche » avec
 * trois SIM ~230 ms par rendu. Un index « valeur → porteur » est construit une
 * fois par liste (la liste du contexte garde son identité tant qu'elle ne
 * change pas), et la réponse doit rester exactement celle du parcours.
 */

// Le parcours d'avant, tel quel : la référence.
const texte = (v) => String(v ?? '').trim()
const chiffres = (v) => texte(v).replace(/\D/g, '')
function parcours(fiches, valeur, exclu = null) {
  const cherchee = texte(valeur)
  if (!cherchee || !Array.isArray(fiches)) return null
  const enChiffres = chiffres(cherchee)
  const meme = (v) => texte(v) === cherchee || (enChiffres !== '' && chiffres(v) === enChiffres)
  for (const fiche of fiches) {
    if (!fiche || typeof fiche !== 'object') continue
    const sims = simsDe(fiche)
    const candidates = sims.filter((sim) => !(exclu && fiche.id === exclu.ficheId && sim.id === exclu.simId))
    if (candidates.length === 0) continue
    const sim = candidates.find((s) => meme(s.codeAgent) || meme(s.numeroAgent))
    if (sim) return { fiche, sim }
    if (meme(fiche.orange) && candidates.includes(sims[0])) return { fiche, sim: sims[0] }
  }
  return null
}
const resume = (r) => (r ? `${r.fiche.id}/${r.sim.id}` : null)

const sim = (id, codeAgent, numeroAgent = '') => ({ id, codeAgent, numeroAgent, localite: '', agentCommercial: '', registeredStoreId: 's', registeredStoreName: 'S', dateAjout: '01/12/2026' })
const FICHES = [
  null,
  'pas une fiche',
  { id: 'f1', nom: 'A', prenom: 'A', codeAgent: '4082157', numeroAgent: '07 12 34 56', orange: '4082157' },
  { id: 'f2', nom: 'B', prenom: 'B', orange: '3981120' },
  { id: 'f3', nom: 'C', prenom: 'C', sims: [sim('p', '5000001', '70112233'), sim('s2', '5000002'), sim('s3', '', '07123456')], codeAgent: '5000001', numeroAgent: '70112233', identifiantsAgent: [] },
  { id: 'f4', nom: 'D', prenom: 'D', codeAgent: '5000002', orange: '5000002' },
  { id: 'f5', nom: 'E', prenom: 'E', codeAgent: '', numeroAgent: '', orange: '07123456' },
]
const VALEURS = ['4082157', '07123456', '07 12 34 56', '0712 3456', '3981120', '5000002', '70112233', '70 11 22 33', '9999999', ' 5000001 ', '', 'abc']
const EXCLUS = [null, { ficheId: 'f1', simId: 'principale' }, { ficheId: 'f3', simId: 's2' }, { ficheId: 'f3', simId: 'p' }, { ficheId: 'f2', simId: 'principale' }]

describe('TC-472 — le porteur indexé', () => {
  it('[TC-472-01] la même réponse que le parcours, valeur par valeur, exclusion par exclusion', () => {
    for (const valeur of VALEURS) {
      for (const exclu of EXCLUS) {
        expect(resume(porteurDe(FICHES, valeur, exclu)), `${valeur} ${JSON.stringify(exclu)}`).toBe(resume(parcours(FICHES, valeur, exclu)))
      }
    }
  })

  it('[TC-472-02] la liste n’est lue qu’une fois : les recherches suivantes passent par l’index', () => {
    let lectures = 0
    const espionnee = FICHES.map((f) => (f && typeof f === 'object'
      ? new Proxy(f, { get: (cible, cle) => { lectures += 1; return Reflect.get(cible, cle) } })
      : f))
    porteurDe(espionnee, '4082157')
    const apresLaPremiere = lectures
    expect(apresLaPremiere).toBeGreaterThan(0)
    for (const valeur of VALEURS) porteurDe(espionnee, valeur)
    expect(lectures).toBe(apresLaPremiere)
  })

  it('[TC-472-03] `saufFiche` écarte toute une fiche, comme la liste filtrée d’avant', () => {
    for (const valeur of VALEURS) {
      for (const saufFiche of ['f1', 'f3', 'f5', null]) {
        const filtree = FICHES.filter((f) => !(f && typeof f === 'object' && f.id === saufFiche))
        expect(resume(porteurDe(FICHES, valeur, null, { saufFiche })), `${valeur} sauf ${saufFiche}`).toBe(resume(parcours(filtree, valeur)))
      }
    }
    expect(trouverFicheAgent(FICHES, '5000002', 'f3')?.id).toBe('f4')
  })
})

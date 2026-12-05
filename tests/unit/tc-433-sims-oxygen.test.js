import { describe, it, expect } from 'vitest'
import {
  clesVerrouDe,
  codeDeSim,
  codesDeFiche,
  memeNom,
  refusDeNom,
  simDeCode,
  simDeLigne,
} from '../../functions/src/oxygen/simsOxygen.js'

/**
 * TC-433 — Les SIM d'une fiche, vues par la liaison Oxygen v6 et les demandes
 * v11 (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « La part
 * CRM du contrat liaison-agent v6 »).
 *
 * Module pur : ce qu'Oxygen reçoit des SIM, les clés du verrou, la SIM d'un
 * code ou d'une ligne, et la règle « même nom » décidée par l'utilisateur.
 */

const MULTI = {
  nom: 'OUEDRAOGO',
  prenom: 'Awa',
  sims: [
    { id: 'principale', codeAgent: '1234567', numeroAgent: '70112233' },
    { id: 's2', codeAgent: '', numeroAgent: '76445566' },
    { id: 's3', codeAgent: '4082311', numeroAgent: '' },
  ],
}

describe('TC-433 — les SIM d\'une fiche pour Oxygen', () => {
  it('[TC-433-01] codesDeFiche : toutes les SIM, principale en premier, code ou numéro', () => {
    expect(codesDeFiche(MULTI)).toEqual([{ code: '1234567', numero: '70112233' }, { numero: '76445566' }, { code: '4082311' }])
  })

  it('[TC-433-02] une fiche ancienne, tout dans orange : un code, ou un numéro à 8 chiffres', () => {
    expect(codesDeFiche({ orange: '7654321' })).toEqual([{ code: '7654321' }])
    expect(codesDeFiche({ orange: '70 11 22 33' })).toEqual([{ numero: '70112233' }])
    expect(codesDeFiche({ codeAgent: '', numeroAgent: '' })).toEqual([])
  })

  it('[TC-433-03] clesVerrouDe : la fiche, puis chaque identifiant une fois', () => {
    expect(clesVerrouDe('f1', MULTI)).toEqual(['f1', '1234567', '70112233', '76445566', '4082311'])
    expect(clesVerrouDe('f2', { codeAgent: '123 4567', numeroAgent: '1234567' })).toEqual(['f2', '1234567'])
  })

  it('[TC-433-04] simDeCode : par code ou par numéro, en chiffres seuls ; sinon null', () => {
    expect(simDeCode(MULTI, '76445566').id).toBe('s2')
    expect(simDeCode(MULTI, '408 2311').id).toBe('s3')
    expect(simDeCode(MULTI, '9999999')).toBeNull()
    expect(simDeCode(MULTI, '')).toBeNull()
  })

  it('[TC-433-05] simDeLigne : un code qui n\'est à aucune SIM compte à la principale', () => {
    expect(simDeLigne(MULTI, '4082311').id).toBe('s3')
    expect(simDeLigne(MULTI, '5550000').id).toBe('principale')
    expect(simDeLigne(MULTI, '').id).toBe('principale')
    expect(simDeLigne(null, '1')).toBeNull()
  })

  it('[TC-433-06] codeDeSim : le code agent, à défaut le numéro', () => {
    expect(codeDeSim(MULTI.sims[0])).toBe('1234567')
    expect(codeDeSim(MULTI.sims[1])).toBe('76445566')
  })

  it('[TC-433-07] memeNom : casse et espaces ignorés, accents comptés, nom avec nom', () => {
    expect(memeNom({ nom: 'Ouedraogo ', prenom: 'awa' }, { nom: 'OUEDRAOGO', prenom: ' Awa' })).toBe(true)
    expect(memeNom({ nom: 'KABORE  Issa', prenom: 'Ali' }, { nom: 'kabore issa', prenom: 'ALI' })).toBe(true)
    expect(memeNom({ nom: 'TRAORÉ', prenom: 'Moussa' }, { nom: 'TRAORE', prenom: 'Moussa' })).toBe(false)
    expect(memeNom({ nom: 'Moussa', prenom: 'TRAORE' }, { nom: 'TRAORE', prenom: 'Moussa' })).toBe(false)
  })

  it('[TC-433-08] refusDeNom : autre_nom l\'emporte sur fiche_double ; aucune autre fiche, null', () => {
    const awa = { nom: 'OUEDRAOGO', prenom: 'Awa' }
    expect(refusDeNom(awa, [])).toBeNull()
    expect(refusDeNom(awa, [{ nom: 'ouedraogo', prenom: 'AWA' }])).toBe('fiche_double')
    expect(refusDeNom(awa, [{ nom: 'OUEDRAOGO', prenom: 'Awa' }, { nom: 'KABORE', prenom: 'Issa' }])).toBe('autre_nom')
  })
})

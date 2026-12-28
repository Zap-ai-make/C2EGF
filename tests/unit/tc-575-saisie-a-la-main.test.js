/**
 * TC-575 — La saisie à la main d'une CNIB usée : la forme reçue, puis le statut
 *   sur les DEUX jumeaux (l'écran et le serveur).
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 10, §13
 * (commit Oxygen 11ab527). Validé par l'utilisateur le 2026-12-27.
 */

import { describe, it, expect } from 'vitest'
import { lectureRecue } from '../../functions/src/oxygen/verificationOxygen.js'
import * as ecran from '../../src/utils/verificationCompte.js'
import * as serveur from '../../functions/src/clients/verificationCompte.js'

const BANDE = {
  nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: 1766480000000,
}
const SAISIE = { ...BANDE, controlesJustes: false, lignePleine: false, source: 'saisie' }

const recue = (lecture) => lectureRecue({ lecture, declare: {} })
const refusee = (resultat) => expect(resultat.ok).toBe(false)

describe('TC-575 — la forme d’une lecture et sa source (§13.2)', () => {
  it('[TC-575-01] sans source, c’est la bande : rendue telle quelle, sans source ajoutée', () => {
    expect(recue(BANDE)).toEqual({ ok: true, lecture: BANDE, declare: {} })
    expect(recue({ ...BANDE, source: 'bande' })).toEqual({ ok: true, lecture: { ...BANDE, source: 'bande' }, declare: {} })
  })

  it('[TC-575-02] une saisie conforme passe, telle quelle', () => {
    expect(recue(SAISIE)).toEqual({ ok: true, lecture: SAISIE, declare: {} })
    expect(recue({ ...SAISIE, prenoms: '' }).ok).toBe(true)
  })

  it('[TC-575-03] toute autre source : refusée', () => {
    for (const source of ['Saisie', 'scan', 'SAISIE', '', null, 1, true, {}]) refusee(recue({ ...SAISIE, source }))
  })

  it('[TC-575-04] une saisie ne prétend pas aux contrôles de la bande', () => {
    refusee(recue({ ...SAISIE, controlesJustes: true }))
    refusee(recue({ ...SAISIE, lignePleine: true }))
    refusee(recue({ ...SAISIE, controlesJustes: 'non' }))
    // La bande garde ses deux indicateurs, vrais ou faux.
    expect(recue({ ...BANDE, source: 'bande', controlesJustes: false, lignePleine: true }).ok).toBe(true)
  })

  it('[TC-575-05] une saisie porte sa date de naissance ; la bande peut s’en passer', () => {
    const { naissance: _n, ...sansNaissance } = SAISIE
    refusee(recue(sansNaissance))
    refusee(recue({ ...SAISIE, naissance: '1990-02-30' }))
    const { naissance: _b, ...bandeSansNaissance } = BANDE
    expect(recue(bandeSansNaissance).ok).toBe(true)
  })

  it('[TC-575-06] une saisie a les formes de la bande, déjà mises en forme par Oxygen', () => {
    expect(recue({ ...SAISIE, nom: 'KI ZERBO', prenoms: 'N DIAYE', numero: 'B12345678' }).ok).toBe(true)
    refusee(recue({ ...SAISIE, nom: 'KI-ZERBO' }))
    refusee(recue({ ...SAISIE, prenoms: 'N\'DIAYE' }))
    refusee(recue({ ...SAISIE, nom: 'Traoré' }))
    refusee(recue({ ...SAISIE, numero: 'B 1234-5678' }))
    refusee(recue({ ...SAISIE, numero: 'b12345678' }))
  })
})

const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '' } }
// La personne à prévenir concorde partout ici (v11 §14.4) : elle a ses propres
// cas dans TC-576, et ne doit pas masquer la raison que chaque test regarde.
const PREVENIR = { nom: 'ZONGO ADAMA', numero: '70556677' }
const fiche = (lecture = {}, o = {}) => ({
  id: 'f1', nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'b 1234-5678', codeAgent: '1234567', numeroAgent: '',
  personneAPrevenir: PREVENIR,
  oxygen: { lecture: { ...SAISIE, recuLe: 1, ...lecture }, declare: { prevenir: PREVENIR }, positions: { principale: POS } },
  ...o,
})
const NON = (raison) => ({ statut: 'nonVerifie', raison, base: 'pieceEtFiche' })
const OUI = { statut: 'verifie', base: 'pieceEtFiche' }

describe.each([['écran', ecran], ['serveur', serveur]])('TC-575 — le statut d’une saisie (%s, §13.3)', (_, m) => {
  const calc = (f, { lu = ['f1'], jour = '2026-12-27' } = {}) =>
    m.statutVerification({ fiche: f, porteursLu: lu, porteursFiche: null, aujourdhui: jour })

  it('[TC-575-10] une saisie qui concorde vérifie : controleFaux ne s’applique qu’à la bande', () => {
    expect(calc(fiche())).toEqual(OUI)
  })

  it('[TC-575-11] la bande, dite ou non, garde controleFaux ; une source inconnue aussi (fail closed)', () => {
    expect(calc(fiche({ source: 'bande' }))).toEqual(NON('controleFaux'))
    // Une lecture d'avant la v10 : pas de source, c'est la bande.
    const { source: _s, ...sansSource } = SAISIE
    expect(calc({ ...fiche(), oxygen: { lecture: { ...sansSource, recuLe: 1 }, positions: { principale: POS } } })).toEqual(NON('controleFaux'))
    expect(calc(fiche({ source: 'autre' }))).toEqual(NON('controleFaux'))
  })

  it('[TC-575-12] tout le reste s’applique à une saisie, dans le même ordre', () => {
    expect(calc(fiche(), { jour: '2030-01-02' })).toEqual(NON('pieceExpiree'))
    expect(calc(fiche(), { lu: ['f1', 'f2'] })).toEqual(NON('numeroSurAutreFiche'))
    expect(calc(fiche({}, { numeroIdentite: '' }), { lu: ['f1'] })).toEqual(NON('aucunNumeroSurFiche'))
    expect(calc(fiche({ numero: 'B99999999' }), { lu: [] })).toEqual(NON('numeroDifferent'))
    expect(calc(fiche({ nom: 'SAWADOGO' }))).toEqual(NON('nomDifferent'))
    expect(calc(fiche({}, { codeAgent: '7654321' }))).toEqual(NON('positionManquante'))
  })

  it('[TC-575-13] pas de ligne pleine : le dernier mot saisi n’a pas la tolérance de la bande', () => {
    expect(calc(fiche({ prenoms: 'AWA MARIA' }, { prenom: 'MARIAM' }))).toEqual(NON('nomDifferent'))
  })
})

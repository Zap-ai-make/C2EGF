/**
 * TC-564 — Le statut « Vérifié / Non vérifié » d'une fiche, sur les DEUX
 *   jumeaux : l'écran (`src/utils/verificationCompte.js`) et le serveur
 *   (`functions/src/clients/verificationCompte.js`). S'ils divergeaient, la
 *   caisse montrerait un badge que le serveur ne rend pas à Oxygen.
 *
 * Contrat : liaison-agent v8 §11.3 (dépôt Oxygen, commit 5af2477) ; spec
 * docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.2.
 */

import { describe, it, expect } from 'vitest'
import * as ecran from '../../src/utils/verificationCompte.js'
import * as serveur from '../../functions/src/clients/verificationCompte.js'

const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1,
}
const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '' } }
const POS_S2 = { ...POS, sim: { codeAgent: '7654321', numeroAgent: '' } }

const fiche = (o = {}, lecture = {}) => ({
  id: 'f1', nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'b 1234-5678',
  codeAgent: '1234567', numeroAgent: '',
  oxygen: { lecture: { ...LECTURE, ...lecture }, positions: { principale: POS } },
  ...o,
})

// La personne à prévenir concorde partout ici (v11 §14.4) : elle a ses propres
// cas dans TC-576, et ne doit pas masquer la raison que chaque test regarde.
const PREVENIR = { nom: 'ZONGO ADAMA', numero: '70556677' }
const avecPrevenir = (f) => ({
  ...f,
  personneAPrevenir: PREVENIR,
  ...(f.oxygen ? { oxygen: { ...f.oxygen, declare: { prevenir: PREVENIR } } } : {}),
})

const NON = (raison) => ({ statut: 'nonVerifie', raison, base: 'pieceEtFiche' })
const OUI = { statut: 'verifie', base: 'pieceEtFiche' }

describe.each([['écran', ecran], ['serveur', serveur]])('TC-564 — le statut (%s)', (_, m) => {
  const calc = (f, { lu = ['f1'], pf = null, jour = '2026-12-23' } = {}) =>
    m.statutVerification({ fiche: avecPrevenir(f), porteursLu: lu, porteursFiche: pf, aujourdhui: jour })

  it('[TC-564-01] tout concorde : vérifié, sans raison', () => {
    const statut = calc(fiche())
    expect(statut).toEqual(OUI)
    expect(statut).not.toHaveProperty('raison')
  })

  it('[TC-564-02] aucune lecture déposée', () => {
    expect(calc(fiche({ oxygen: undefined }))).toEqual(NON('aucuneLecture'))
    expect(calc(fiche({ oxygen: { positions: { principale: POS } } }))).toEqual(NON('aucuneLecture'))
  })

  it('[TC-564-03] chiffres de contrôle faux, avant une pièce expirée', () => {
    expect(calc(fiche({}, { controlesJustes: false }), { jour: '2031-01-01' })).toEqual(NON('controleFaux'))
  })

  it('[TC-564-04] la pièce vaut le jour de son expiration, plus le lendemain', () => {
    expect(calc(fiche(), { jour: '2030-01-01' })).toEqual(OUI)
    expect(calc(fiche(), { jour: '2030-01-02' })).toEqual(NON('pieceExpiree'))
  })

  it('[TC-564-05] le numéro lu est aussi sur une autre fiche', () => {
    expect(calc(fiche(), { lu: ['f1', 'f2'] })).toEqual(NON('numeroSurAutreFiche'))
    expect(calc(fiche({ numeroIdentite: '' }), { lu: ['f2'] })).toEqual(NON('numeroSurAutreFiche'))
  })

  it('[TC-564-06] porté par 3 fiches ou plus : du remplissage, pas une autre fiche', () => {
    expect(calc(fiche(), { lu: ['f1', 'f2', 'f3'] })).toEqual(NON('aucunNumeroSurFiche'))
  })

  it('[TC-564-07] la fiche n’a pas de numéro utilisable', () => {
    for (const numeroIdentite of ['', 'NEANT', '0000000', 'B12']) {
      expect(calc(fiche({ numeroIdentite }), { lu: [] })).toEqual(NON('aucunNumeroSurFiche'))
    }
    expect(calc(fiche({ numeroIdentite: undefined }), { lu: [] })).toEqual(NON('aucunNumeroSurFiche'))
  })

  it('[TC-564-08] égalité stricte : ni lettre manquante, ni O pour 0', () => {
    expect(calc(fiche({ numeroIdentite: '12345678' }), { lu: [] })).toEqual(NON('numeroDifferent'))
    expect(calc(fiche({ numeroIdentite: 'B1234567O' }, { numero: 'B12345670' }), { lu: [] }))
      .toEqual(NON('numeroDifferent'))
  })

  it('[TC-564-09] le numéro de la fiche, s’il est du remplissage, ne dit pas « différent »', () => {
    expect(calc(fiche({ numeroIdentite: 'B99999999' }), { lu: [], pf: ['f1', 'f4', 'f5'] }))
      .toEqual(NON('aucunNumeroSurFiche'))
    expect(calc(fiche({ numeroIdentite: 'B99999999' }), { lu: [], pf: ['f1'] })).toEqual(NON('numeroDifferent'))
    expect(calc(fiche({ numeroIdentite: 'B99999999' }), { lu: [], pf: null })).toEqual(NON('numeroDifferent'))
  })

  it('[TC-564-10] les exemples de nom du contrat (N = TRAORE, P = AWA MARIAM)', () => {
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'AWA' }))).toEqual(OUI)
    expect(calc(fiche({ nom: 'AWA', prenom: 'TRAORE' }))).toEqual(OUI)
    expect(calc(fiche({ nom: 'TRAORÉ', prenom: 'Mariam' }))).toEqual(OUI)
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'AWA PAS DE DEPOT' }))).toEqual(OUI)
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'ISSA' }))).toEqual(NON('nomDifferent'))
    expect(calc(fiche({ nom: 'SAWADOGO', prenom: 'AWA' }))).toEqual(NON('nomDifferent'))
    expect(calc(fiche({ nom: 'KABORE', prenom: 'AWA' }, { nom: 'KABORE ZONGO' }))).toEqual(NON('nomDifferent'))
  })

  it('[TC-564-11] sans prénoms lus, le nom seul ; sans nom lu, jamais', () => {
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'ISSA' }, { prenoms: '' }))).toEqual(OUI)
    expect(calc(fiche({}, { nom: 'A' }))).toEqual(NON('nomDifferent'))
  })

  it('[TC-564-12] ligne pleine : le dernier mot lu peut être tronqué', () => {
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'MARIAM' }, { prenoms: 'AWA MARIA', lignePleine: true }))).toEqual(OUI)
    expect(calc(fiche({ nom: 'TRAORE', prenom: 'MARIAM' }, { prenoms: 'MARIA', lignePleine: false })))
      .toEqual(NON('nomDifferent'))
  })

  it('[TC-564-13] chaque SIM actuelle a une position', () => {
    expect(calc(fiche({ oxygen: { lecture: LECTURE, positions: {} } }))).toEqual(NON('positionManquante'))
    expect(calc(fiche({ oxygen: { lecture: LECTURE } }))).toEqual(NON('positionManquante'))
    const nulle = { position: null, envoyeLe: 2, recuLe: 2 }
    expect(calc(fiche({ oxygen: { lecture: LECTURE, positions: { principale: nulle } } }))).toEqual(NON('positionManquante'))

    const sims = [
      { id: 'principale', codeAgent: '1234567', numeroAgent: '' },
      { id: 's2', codeAgent: '7654321', numeroAgent: '' },
    ]
    expect(calc(fiche({ sims }))).toEqual(NON('positionManquante'))
    expect(calc(fiche({ sims, oxygen: { lecture: LECTURE, positions: { principale: POS, s2: POS_S2 } } }))).toEqual(OUI)
    // La position de s2 a été déclarée pour un autre code : elle ne compte pas.
    expect(calc(fiche({ sims, oxygen: { lecture: LECTURE, positions: { principale: POS, s2: POS } } }))).toEqual(NON('positionManquante'))
    // Une SIM partie : sa position gardée ne compte plus.
    expect(calc(fiche({ oxygen: { lecture: LECTURE, positions: { principale: POS, partie: nulle } } }))).toEqual(OUI)
  })

  it('[TC-564-14] le jour en UTC, l’heure du Burkina', () => {
    expect(m.jourUTC(Date.UTC(2026, 11, 23, 23, 59))).toBe('2026-12-23')
    expect(m.jourUTC(Date.UTC(2026, 11, 24, 0, 0))).toBe('2026-12-24')
  })

  it('[TC-564-15] les raisons, dans l’ordre du contrat', () => {
    expect(m.RAISONS_VERIFICATION).toEqual([
      'aucuneLecture', 'controleFaux', 'pieceExpiree', 'numeroSurAutreFiche',
      'aucunNumeroSurFiche', 'numeroDifferent', 'nomDifferent',
      'prevenirAbsent', 'prevenirDifferent', 'commercialDifferent', 'positionManquante',
    ])
    expect(Object.isFrozen(m.RAISONS_VERIFICATION)).toBe(true)
    expect(m.SEUIL_REMPLISSAGE_IDENTITE).toBe(3)
  })

  it('[TC-564-17] sans le répertoire qui confirme la fiche, jamais vérifié (fail closed)', () => {
    // Le répertoire pas encore rempli, ou en retard d'une écriture : on ne sait
    // pas si une AUTRE fiche porte ce numéro. Ne pas conclure « vérifié ».
    expect(calc(fiche(), { lu: [] })).toEqual(NON('aucunNumeroSurFiche'))
    for (const porteursLu of [undefined, null, 'f1']) {
      expect(m.statutVerification({ fiche: fiche(), porteursLu, porteursFiche: null, aujourdhui: '2026-12-23' }))
        .toEqual(NON('aucunNumeroSurFiche'))
    }
  })

  it('[TC-564-18] une date du jour ou d’expiration illisible : pièce expirée (fail closed)', () => {
    for (const aujourdhui of [undefined, '', '23/12/2026', '2026-12-23T10:00']) {
      expect(m.statutVerification({ fiche: fiche(), porteursLu: ['f1'], porteursFiche: null, aujourdhui }))
        .toEqual(NON('pieceExpiree'))
    }
    expect(calc(fiche({}, { expiration: '2030-1-1' }))).toEqual(NON('pieceExpiree'))
    expect(calc(fiche({}, { expiration: undefined }))).toEqual(NON('pieceExpiree'))
  })

  it('[TC-564-19] une position ne vaut que pour les identifiants de la SIM qui l’a reçue', () => {
    // Le code ou le numéro de la SIM a changé depuis (une boutique l'a corrigé) :
    // la position est celle d'un autre code, Oxygen la renverra sous le nouveau.
    expect(calc(fiche({ codeAgent: '1234568' }))).toEqual(NON('positionManquante'))
    expect(calc(fiche({ numeroAgent: '70112233' }))).toEqual(NON('positionManquante'))
    // Une fiche d'avant la séparation : le code se lit dans `orange`, en chiffres.
    const ancienne = { id: 'f1', nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'B12345678', orange: '123 4567' }
    expect(calc({ ...ancienne, oxygen: { lecture: LECTURE, positions: { principale: POS } } })).toEqual(OUI)
    // Une position d'avant les identifiants : elle ne compte pas.
    const { sim: _sans, ...sansIdentifiants } = POS
    expect(calc(fiche({ oxygen: { lecture: LECTURE, positions: { principale: sansIdentifiants } } }))).toEqual(NON('positionManquante'))
  })

  it('[TC-564-16] la clé d’un numéro et les mots d’un nom', () => {
    expect(m.cleNumeroIdentite('b 1234-5678')).toBe('B12345678')
    expect(m.cleNumeroIdentite('NEANT')).toBe('')
    expect(m.motsDuNom('Traoré  Awa-Mariam d')).toEqual(['TRAORE', 'AWA', 'MARIAM'])
  })
})

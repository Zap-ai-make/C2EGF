/**
 * TC-565 (formes) — Ce qu'Oxygen envoie pour « Vérifier mon compte », tel que
 *   le CRM l'accepte ou le refuse, avant toute lecture en base.
 *
 * Contrat : liaison-agent v8 §11.2 et §11.4, avec les corrections C1 à C12
 * (dépôt Oxygen, commit 5af2477).
 */

import { describe, it, expect } from 'vitest'
import {
  lectureRecue, positionsRecues, verificationGerantRecue, memePositionSim,
} from '../../functions/src/oxygen/verificationOxygen.js'

const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: 1766480000000,
}
const DECLARE = { quartier: 'Tanghin', numeroPersonnel: '70112233', whatsapp: '+22670112233' }

const lecture = (l = {}, d = DECLARE) => lectureRecue({ lecture: { ...LECTURE, ...l }, declare: d })
const refusee = (resultat) => expect(resultat.ok).toBe(false)

describe('TC-565 — la lecture', () => {
  it('[TC-565-01a] une lecture conforme passe, telle quelle', () => {
    expect(lecture()).toEqual({ ok: true, lecture: LECTURE, declare: DECLARE })
    expect(lectureRecue({ lecture: LECTURE })).toEqual({ ok: true, lecture: LECTURE, declare: {} })
    const sansNaissance = { ...LECTURE }
    delete sansNaissance.naissance
    expect(lectureRecue({ lecture: sansNaissance, declare: {} }).ok).toBe(true)
    expect(lecture({ prenoms: '' }).ok).toBe(true)
  })

  it('[TC-565-01b] une clé de trop est refusée', () => {
    refusee(lecture({ sexe: 'F' }))
    refusee(lecture({}, { ...DECLARE, email: 'x' }))
    refusee(lectureRecue({ declare: DECLARE }))
    refusee(lectureRecue({ lecture: 'B12345678' }))
  })

  it('[TC-565-01c] les noms : majuscules sans accents, longueurs bornées', () => {
    refusee(lecture({ nom: '' }))
    refusee(lecture({ nom: 'A'.repeat(81) }))
    expect(lecture({ nom: 'A'.repeat(80) }).ok).toBe(true)
    refusee(lecture({ nom: 'TRAORÉ' }))
    refusee(lecture({ nom: 'Traore' }))
    refusee(lecture({ prenoms: 'A'.repeat(81) }))
  })

  it('[TC-565-01d] le numéro : A à Z et 0 à 9, de 5 à 20', () => {
    expect(lecture({ numero: 'B1234' }).ok).toBe(true)
    refusee(lecture({ numero: 'B123' }))
    refusee(lecture({ numero: 'b12345678' }))
    refusee(lecture({ numero: 'B1234 5678' }))
    refusee(lecture({ numero: 'B'.repeat(21) }))
  })

  it('[TC-565-01e] des dates réelles, AAAA-MM-JJ', () => {
    refusee(lecture({ expiration: '2030-02-30' }))
    refusee(lecture({ expiration: '30/01/2030' }))
    refusee(lecture({ expiration: undefined }))
    refusee(lecture({ naissance: '1990-13-01' }))
    expect(lecture({ expiration: '2028-02-29' }).ok).toBe(true)
  })

  it('[TC-565-01f] booléens et instant', () => {
    refusee(lecture({ controlesJustes: 'oui' }))
    refusee(lecture({ lignePleine: undefined }))
    refusee(lecture({ luLe: 0 }))
    refusee(lecture({ luLe: 1.5 }))
    refusee(lecture({ luLe: '1766480000000' }))
  })

  it('[TC-565-01g] ce que l’agent déclare', () => {
    refusee(lecture({}, { quartier: '' }))
    refusee(lecture({}, { quartier: 'Q'.repeat(61) }))
    expect(lecture({}, { quartier: 'Q'.repeat(60) }).ok).toBe(true)
    refusee(lecture({}, { whatsapp: '7011223' }))
    refusee(lecture({}, { whatsapp: '+226701122334455' }))
    refusee(lecture({}, { numeroPersonnel: '70 11 22 33' }))
    expect(lecture({}, { whatsapp: '70112233' }).ok).toBe(true)
    expect(lecture({}, { whatsapp: '+22670112233445' }).ok).toBe(true)
  })
})

const ENVOYE_LE = 1766480000000
const pos = (o = {}) => ({ lat: 12.37, lng: -1.52, accordLe: 1766470000000, ...o })
const positions = (liste, o = {}) => positionsRecues({ envoyeLe: ENVOYE_LE, positions: liste, ...o })

describe('TC-565 — les positions', () => {
  it('[TC-565-02a] un envoi conforme, position ou null', () => {
    expect(positions([{ code: '1234567', position: pos({ precisionM: 25 }) }, { code: '70112233', position: null }])).toEqual({
      ok: true,
      envoyeLe: ENVOYE_LE,
      positions: [{ code: '1234567', position: pos({ precisionM: 25 }) }, { code: '70112233', position: null }],
    })
  })

  it('[TC-565-02b] de 1 à 10 entrées, sans code en double', () => {
    refusee(positions([]))
    refusee(positions(Array.from({ length: 11 }, (_, i) => ({ code: `100000${i}`, position: null }))))
    expect(positions(Array.from({ length: 10 }, (_, i) => ({ code: `100000${i}`, position: null }))).ok).toBe(true)
    refusee(positions([{ code: '1234567', position: null }, { code: '1234567', position: pos() }]))
    refusee(positions([{ code: '12-34567', position: null }]))
    refusee(positions([{ code: '1234567', position: null, sim: 's2' }]))
  })

  it('[TC-565-02c] des coordonnées dans leurs bornes, jamais (0, 0)', () => {
    refusee(positions([{ code: '1234567', position: pos({ lat: 0, lng: 0 }) }]))
    refusee(positions([{ code: '1234567', position: pos({ lat: 91 }) }]))
    refusee(positions([{ code: '1234567', position: pos({ lat: '12.3' }) }]))
    refusee(positions([{ code: '1234567', position: pos({ accordLe: 0 }) }]))
    refusee(positions([{ code: '1234567', position: pos({ altitude: 300 }) }]))
  })

  it('[TC-565-02d] une précision entière de 1 à 10 000', () => {
    refusee(positions([{ code: '1234567', position: pos({ precisionM: 0 }) }]))
    refusee(positions([{ code: '1234567', position: pos({ precisionM: 10001 }) }]))
    refusee(positions([{ code: '1234567', position: pos({ precisionM: 12.5 }) }]))
    expect(positions([{ code: '1234567', position: pos({ precisionM: 10000 }) }]).ok).toBe(true)
  })

  it('[TC-565-02e] six décimales, arrondies plutôt que refusées', () => {
    const r = positions([{ code: '1234567', position: pos({ lat: 12.12345678, lng: -1.98765432 }) }])
    expect(r.positions[0].position).toMatchObject({ lat: 12.123457, lng: -1.987654 })
  })

  it('[TC-565-02f] un envoi daté, sans clé de trop', () => {
    refusee(positionsRecues({ positions: [{ code: '1234567', position: null }] }))
    refusee(positions([{ code: '1234567', position: null }], { envoyeLe: 1.5 }))
    refusee(positions([{ code: '1234567', position: null }], { positions: 'x' }))
  })
})

describe('TC-565 — le badge d’un gérant, et deux positions comparées', () => {
  it('[TC-565-03a] la seule forme permise : { statut, base: pieceSeule }', () => {
    expect(verificationGerantRecue({ statut: 'verifie', base: 'pieceSeule' }))
      .toEqual({ ok: true, verification: { statut: 'verifie', base: 'pieceSeule' } })
    expect(verificationGerantRecue({ statut: 'nonVerifie', base: 'pieceSeule' }).ok).toBe(true)
    refusee(verificationGerantRecue({ statut: 'verifie', base: 'pieceEtFiche' }))
    refusee(verificationGerantRecue({ statut: 'oui', base: 'pieceSeule' }))
    refusee(verificationGerantRecue({ statut: 'verifie', base: 'pieceSeule', raison: 'x' }))
    refusee(verificationGerantRecue('verifie'))
  })

  it('[TC-565-03b] deux positions sont les mêmes sur lat, lng, précision et accord', () => {
    expect(memePositionSim(pos(), pos())).toBe(true)
    expect(memePositionSim(null, null)).toBe(true)
    expect(memePositionSim(pos(), null)).toBe(false)
    expect(memePositionSim(pos(), pos({ precisionM: 5 }))).toBe(false)
    expect(memePositionSim(pos(), pos({ accordLe: 2 }))).toBe(false)
    expect(memePositionSim(undefined, null)).toBe(false)
  })
})

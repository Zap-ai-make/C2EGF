/**
 * TC-576 — La personne à prévenir et le commercial : la forme reçue, le statut
 *   sur les DEUX jumeaux, la saisie de la caissière, et ce qui ne sort jamais
 *   de la fiche.
 *
 * Contrat : C:\dev\oxygen\docs\contrats\liaison-agent.md, version 11, §14
 * (commit Oxygen a9e8e57). Validé par l'utilisateur le 2026-12-28.
 * Tous les noms et numéros sont fictifs.
 */

import { describe, it, expect } from 'vitest'
import { lectureRecue } from '../../functions/src/oxygen/verificationOxygen.js'
import { CHAMPS_ANNUAIRE } from '../../functions/src/clients/annuaireClients.js'
import * as serveur from '../../functions/src/clients/verificationCompte.js'
import * as ecran from '../../src/utils/verificationCompte.js'
import { lirePersonneAPrevenir } from '../../src/utils/personneAPrevenir.js'
import { phraseRaison } from '../../src/utils/phrasesVerification.js'
import { creerVerificationDe } from '../../src/utils/verificationsFiches.js'
import { lignesSim } from '../../src/utils/simsFiche.js'
import { reunirGroupe } from '../../scripts/lib/reunionFiches.mjs'

const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: 1766480000000,
}
const ZONGO = { nom: 'ZONGO ADAMA', numero: '70556677' }

describe('TC-576 — la forme de prevenir et de commercial (§14.2)', () => {
  const recue = (declare) => lectureRecue({ lecture: LECTURE, declare })
  const refusee = (declare) => expect(recue(declare).ok, JSON.stringify(declare)).toBe(false)

  it('[TC-576-01] les deux champs passent, tels quels ; ils restent facultatifs', () => {
    const declare = { quartier: 'Tanghin', prevenir: ZONGO, commercial: 'Kaboré Issa' }
    expect(recue(declare)).toEqual({ ok: true, lecture: LECTURE, declare })
    expect(recue({ prevenir: ZONGO }).ok).toBe(true)
    expect(recue({ commercial: 'Paul' }).ok).toBe(true)
    expect(recue({}).ok).toBe(true)
  })

  it('[TC-576-02] prevenir vient entier, sans clé de trop', () => {
    refusee({ prevenir: { nom: 'ZONGO ADAMA' } })
    refusee({ prevenir: { numero: '70556677' } })
    refusee({ prevenir: { ...ZONGO, lien: 'frere' } })
    for (const prevenir of [null, 'ZONGO', [], {}]) refusee({ prevenir })
  })

  it('[TC-576-03] prevenir.nom : A à Z et espaces, de 2 à 80 ; prevenir.numero : 8 chiffres', () => {
    for (const nom of ['Z', 'Zongo', 'ZONGÔ', 'KI-ZERBO', 'A'.repeat(81), 12]) refusee({ prevenir: { ...ZONGO, nom } })
    expect(recue({ prevenir: { ...ZONGO, nom: 'A'.repeat(80) } }).ok).toBe(true)
    for (const numero of ['7055667', '705566778', '+22670556677', '70 55 66 77', 70556677]) refusee({ prevenir: { ...ZONGO, numero } })
  })

  it('[TC-576-04] commercial : 1 à 60 caractères, espaces resserrés, ni contrôle ni chevron', () => {
    for (const commercial of ['P', 'Kaboré Issa', 'Ki-Zerbo (Bobo) 2', 'é'.repeat(60)]) expect(recue({ commercial }).ok).toBe(true)
    for (const commercial of ['', ' Paul', 'Paul ', 'Issa  Paul', 'P'.repeat(61), 'Paul\n', 'Pa\u0000ul', 'Pa\u007ful', '<b>Paul', 'Paul>', null, 12]) refusee({ commercial })
  })
})

const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '' } }
const NON = (raison) => ({ statut: 'nonVerifie', raison, base: 'pieceEtFiche' })
const OUI = { statut: 'verifie', base: 'pieceEtFiche' }

const fiche = (o = {}, declare = { prevenir: ZONGO }, lecture = {}) => ({
  id: 'f1', nom: 'TRAORE', prenom: 'AWA', numeroIdentite: 'b 1234-5678', codeAgent: '1234567', numeroAgent: '',
  personneAPrevenir: ZONGO,
  oxygen: { lecture: { ...LECTURE, recuLe: 1, ...lecture }, ...(declare ? { declare } : {}), positions: { principale: POS } },
  ...o,
})

describe.each([['écran', ecran], ['serveur', serveur]])('TC-576 — le statut (%s, §14.4)', (_, m) => {
  const calc = (f, { lu = ['f1'], jour = '2026-12-28' } = {}) =>
    m.statutVerification({ fiche: f, porteursLu: lu, porteursFiche: null, aujourdhui: jour })
  const avecPrevenir = (personneAPrevenir, prevenir = ZONGO) => calc(fiche({ personneAPrevenir }, { prevenir }))
  const avecCommercial = (commercial, agentCommercial) => calc(fiche({ agentCommercial }, { prevenir: ZONGO, commercial }))

  it('[TC-576-10] les exemples du contrat pour la personne à prévenir', () => {
    expect(avecPrevenir({ nom: 'Adama Zongo', numero: '+226 70 55 66 77' })).toEqual(OUI)
    expect(avecPrevenir({ nom: 'ZONGO ADAMA FRERE', numero: '70556677' })).toEqual(OUI)
    expect(avecPrevenir({ nom: 'ZONGO', numero: '70556677' })).toEqual(NON('prevenirDifferent'))
    expect(avecPrevenir({ nom: 'ZONGO ADAMA', numero: '70 55 66 71' })).toEqual(NON('prevenirDifferent'))
  })

  it('[TC-576-11] absente de la fiche : prevenirAbsent', () => {
    for (const p of [undefined, null, {}, { nom: '', numero: '' }, { nom: 'ZONGO', numero: '' }, { nom: '', numero: '70556677' }, { nom: 'Z', numero: '70556677' }, 'ZONGO']) {
      expect(avecPrevenir(p), JSON.stringify(p)).toEqual(NON('prevenirAbsent'))
    }
  })

  it('[TC-576-12] absente de ce qu’Oxygen a envoyé (une lecture d’avant la v11) : prevenirAbsent', () => {
    expect(calc(fiche({}, null))).toEqual(NON('prevenirAbsent'))
    expect(calc(fiche({}, { quartier: 'Tanghin' }))).toEqual(NON('prevenirAbsent'))
  })

  it('[TC-576-13] un nom lu sans aucun mot ne concorde avec rien', () => {
    expect(avecPrevenir(ZONGO, { nom: 'A B', numero: '70556677' })).toEqual(NON('prevenirDifferent'))
  })

  it('[TC-576-14] un numéro trop court ne concorde jamais, même pareil des deux côtés (fail closed)', () => {
    expect(avecPrevenir({ nom: 'ZONGO ADAMA', numero: '6677' }, { nom: 'ZONGO ADAMA', numero: '6677' })).toEqual(NON('prevenirDifferent'))
  })

  it('[TC-576-15] les exemples du contrat pour le commercial, dans les deux sens', () => {
    expect(avecCommercial('Ilboudo', 'ILBOUDO Paul')).toEqual(OUI)
    expect(avecCommercial('ILBOUDO PAUL', 'Paul')).toEqual(OUI)
    expect(avecCommercial('Kaboré Issa', 'KABORE ISSA')).toEqual(OUI)
    expect(avecCommercial('Sawadogo', 'ILBOUDO Paul')).toEqual(NON('commercialDifferent'))
  })

  it('[TC-576-16] vide d’un côté, ou sans aucun mot : rien n’est comparé', () => {
    expect(avecCommercial('Sawadogo', '')).toEqual(OUI)
    expect(avecCommercial('Sawadogo', undefined)).toEqual(OUI)
    expect(avecCommercial('Sawadogo', 'P 12')).toEqual(OUI)
    expect(avecCommercial('P', 'ILBOUDO Paul')).toEqual(OUI)
    expect(avecCommercial(undefined, 'ILBOUDO Paul')).toEqual(OUI)
  })

  it('[TC-576-17] plusieurs SIM : une seule qui concorde suffit ; une SIM sans commercial ne compte pas', () => {
    const sims = (a, b) => [
      { id: 'principale', codeAgent: '1234567', numeroAgent: '', agentCommercial: a },
      { id: 's2', codeAgent: '7654321', numeroAgent: '', agentCommercial: b },
    ]
    const deux = (a, b) => {
      const f = fiche({ sims: sims(a, b) }, { prevenir: ZONGO, commercial: 'Paul' })
      f.oxygen.positions.s2 = { ...POS, sim: { codeAgent: '7654321', numeroAgent: '' } }
      return calc(f)
    }
    expect(deux('SAWADOGO', 'ILBOUDO Paul')).toEqual(OUI)
    expect(deux('', 'SAWADOGO')).toEqual(NON('commercialDifferent'))
    // Des mots pris un peu partout ne font pas un commercial.
    expect(deux('', '')).toEqual(OUI)
  })

  it('[TC-576-18] l’ordre : après nomDifferent, avant positionManquante', () => {
    expect(m.RAISONS_VERIFICATION).toEqual([
      'aucuneLecture', 'controleFaux', 'pieceExpiree', 'numeroSurAutreFiche', 'aucunNumeroSurFiche', 'numeroDifferent',
      'nomDifferent', 'prevenirAbsent', 'prevenirDifferent', 'commercialDifferent', 'positionManquante',
    ])
    const tout = { personneAPrevenir: null, agentCommercial: 'ILBOUDO', codeAgent: '7654321' }
    const declare = { prevenir: ZONGO, commercial: 'Sawadogo' }
    expect(calc(fiche(tout, declare, { nom: 'SANOU' }))).toEqual(NON('nomDifferent'))
    expect(calc(fiche(tout, declare))).toEqual(NON('prevenirAbsent'))
    expect(calc(fiche({ ...tout, personneAPrevenir: { nom: 'KONE ALI', numero: '70556677' } }, declare))).toEqual(NON('prevenirDifferent'))
    expect(calc(fiche({ ...tout, personneAPrevenir: ZONGO }, declare))).toEqual(NON('commercialDifferent'))
    expect(calc(fiche({ ...tout, personneAPrevenir: ZONGO, agentCommercial: 'SAWADOGO' }, declare))).toEqual(NON('positionManquante'))
  })

  it('[TC-576-19] une saisie à la main suit les mêmes règles', () => {
    const saisie = { source: 'saisie', controlesJustes: false }
    expect(calc(fiche({}, { prevenir: ZONGO }, saisie))).toEqual(OUI)
    expect(calc(fiche({ personneAPrevenir: null }, { prevenir: ZONGO }, saisie))).toEqual(NON('prevenirAbsent'))
  })
})

describe('TC-576 — ce que la caissière tape', () => {
  it('[TC-576-30] le nom resserré, le numéro en 8 chiffres, indicatif 226 permis', () => {
    for (const numero of ['70556677', '70 55 66 77', '+226 70-55-66-77', '00226 70556677', '22670556677']) {
      expect(lirePersonneAPrevenir({ nom: '  Zongo   Adama ', numero })).toEqual({ personne: { nom: 'Zongo Adama', numero: '70556677' }, erreur: '' })
    }
  })

  it('[TC-576-31] rien de tapé : pas de personne, pas d’erreur', () => {
    for (const v of [undefined, null, {}, { nom: ' ', numero: '' }]) expect(lirePersonneAPrevenir(v)).toEqual({ personne: null, erreur: '' })
  })

  it('[TC-576-32] à moitié rempli, ou mal formé : une phrase courte', () => {
    expect(lirePersonneAPrevenir({ nom: 'ZONGO', numero: '' }).erreur).toBe('Personne à prévenir : le nom et le numéro, les deux.')
    expect(lirePersonneAPrevenir({ nom: '', numero: '70556677' }).erreur).toBe('Personne à prévenir : le nom et le numéro, les deux.')
    for (const numero of ['7055667', '705566778', '+33 6 12 34 56 78', '70 55 66 77 / 76', 'abc']) {
      expect(lirePersonneAPrevenir({ nom: 'ZONGO', numero }).erreur, numero).toBe('Personne à prévenir : le numéro doit avoir 8 chiffres.')
    }
    expect(lirePersonneAPrevenir({ nom: 'Z', numero: '70556677' }).erreur).toBe('Personne à prévenir : nom invalide.')
    expect(lirePersonneAPrevenir({ nom: 'Z'.repeat(81), numero: '70556677' }).erreur).toBe('Personne à prévenir : nom invalide.')
  })

  it('[TC-576-33] les phrases du bloc Oxygen', () => {
    expect(phraseRaison('prevenirAbsent')).toBe('La fiche n\'a pas de personne à prévenir : recopiez celle de la carte.')
    expect(phraseRaison('prevenirAbsent', { prevenirSurFiche: true })).toBe('La personne à prévenir n\'a pas été lue : il doit scanner la carte à nouveau.')
    expect(phraseRaison('prevenirDifferent')).toBe('La personne à prévenir ne correspond pas à la fiche.')
    expect(phraseRaison('commercialDifferent')).toBe('Le commercial donné par l\'agent n\'est sur aucune de ses SIM.')
  })
})

describe('TC-576 — où va la personne à prévenir', () => {
  it('[TC-576-40] dans l’annuaire : le badge de la caisse s’y calcule', () => {
    expect(CHAMPS_ANNUAIRE).toContain('personneAPrevenir')
  })

  it('[TC-576-41] jamais sur la ligne choisie à la saisie : elle devient le client de l’opération', () => {
    const [ligne] = lignesSim([fiche()])
    expect(JSON.stringify(ligne)).not.toMatch(/ZONGO|70556677/)
  })

  it('[TC-576-42] la réunion de fiches la garde : celle de la gardée, sinon celle d’une autre', () => {
    const base = { nom: 'TRAORE', prenom: 'AWA', numeroPersonnel: '70112233', registeredStoreId: 's', registeredStoreName: 'S' }
    const a = { ...base, id: 'a', codeAgent: '1234567', dateAjout: '01/01/2026' }
    const b = { ...base, id: 'b', codeAgent: '7654321', dateAjout: '02/01/2026' }
    let n = 0
    const reunir = (fa, fb) => reunirGroupe([fa, fb], 'a', { nouvelId: () => `n${n += 1}` }).gardee.personneAPrevenir
    const KONE = { nom: 'KONE ALI', numero: '76001122' }
    expect(reunir(a, { ...b, personneAPrevenir: ZONGO })).toEqual(ZONGO)
    expect(reunir({ ...a, personneAPrevenir: KONE }, { ...b, personneAPrevenir: ZONGO })).toEqual(KONE)
    expect(reunir({ ...a, personneAPrevenir: null }, { ...b, personneAPrevenir: ZONGO })).toEqual(ZONGO)
    expect(reunir(a, b)).toBeUndefined()
  })
})

describe('TC-576 — la mention « saisie » (décision du 2026-12-28)', () => {
  it('[TC-576-50] la table des statuts dit quand « Vérifié » vient d’une saisie, et seulement alors', () => {
    const saisie = { source: 'saisie', controlesJustes: false }
    const de = (f) => creerVerificationDe([f], '2026-12-28')('f1')
    expect(de(fiche({}, undefined, saisie))).toEqual({ ...OUI, saisie: true })
    expect(de(fiche())).toEqual(OUI)
    expect(de(fiche({ personneAPrevenir: null }, undefined, saisie))).toEqual(NON('prevenirAbsent'))
  })
})

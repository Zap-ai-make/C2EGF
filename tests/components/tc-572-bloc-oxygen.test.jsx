import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

/**
 * TC-572 (fiche) — Le bloc « Oxygen » de la fiche, le badge en tête, la raison
 *   pour la caissière, la position de chaque SIM.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.7 ;
 * décisions 10 et 13 (le bloc entre « La personne » et « Code Oxygen », toujours
 * présent ; la raison dans le bloc seulement).
 */

vi.mock('../../src/services/liaisonOxygenService.js', () => ({ LIAISON_OXYGEN_ACTIVE: true, genererCodeLiaison: vi.fn() }))
vi.mock('../../src/components/clients/CodeLiaisonOxygen', () => ({ default: ({ clientId }) => <div data-testid="code-liaison">{clientId}</div> }))

import DetailsFichePanel from '../../src/components/clients/DetailsFichePanel.jsx'
import { phraseRaison } from '../../src/utils/phrasesVerification.js'

const T = Date.UTC(2026, 11, 23, 10)
const LECTURE = {
  nom: 'TRAORE', prenoms: 'AWA MARIAM', numero: 'B12345678', naissance: '1990-05-14', expiration: '2030-01-01',
  controlesJustes: true, lignePleine: false, luLe: T, recuLe: T,
}
const DECLARE = { quartier: 'Tanghin', numeroPersonnel: '70112233', whatsapp: '+22670112233' }
const POS = { position: { lat: 12.371234, lng: -1.524321, accordLe: T }, envoyeLe: T, recuLe: T, sim: { codeAgent: '1234567', numeroAgent: '' } }
const AWA = {
  id: 'f1', nom: 'TRAORE', prenom: 'Awa', numeroIdentite: 'B12345678', codeAgent: '1234567', numeroAgent: '',
  registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '01/12/2026',
  oxygen: { lecture: LECTURE, declare: DECLARE, positions: { principale: POS } },
}
const OUI = { statut: 'verifie', base: 'pieceEtFiche' }
const NON = (raison, enPlus = {}) => ({ statut: 'nonVerifie', raison, base: 'pieceEtFiche', ...enPlus })

const monter = (fiche, verification) => render(<DetailsFichePanel fiche={fiche} verification={verification} onClose={vi.fn()} />)

describe('TC-572 — le bloc Oxygen', () => {
  it('[TC-572-10] jamais scannée : « Non vérifié » et la phrase, rien d’autre', () => {
    const { oxygen: _sans, ...jamais } = AWA
    monter(jamais, NON('aucuneLecture'))
    const bloc = screen.getByTestId('bloc-oxygen')
    expect(within(bloc).getByText('Non vérifié')).toBeTruthy()
    expect(within(bloc).getByText('L\'agent n\'a pas encore scanné sa CNIB dans Oxygen.')).toBeTruthy()
    expect(within(bloc).queryByText('Nom lu')).toBeNull()
  })

  it('[TC-572-11] une fiche lue : chaque valeur avec la pastille « Oxygen », la fiche à côté quand elle diffère', () => {
    monter({ ...AWA, numeroIdentite: 'B99999999' }, NON('numeroDifferent'))
    const bloc = screen.getByTestId('bloc-oxygen')
    for (const [libelle, valeur] of [
      ['Nom lu', 'TRAORE'], ['Prénoms lus', 'AWA MARIAM'], ['Numéro de la carte', 'B12345678'],
      ['Né(e) le', '14/05/1990'], ['Expire le', '01/01/2030'], ['Lue le', '23/12/2026'],
      ['Quartier', 'Tanghin'], ['Numéro personnel', '70112233'], ['WhatsApp', '+22670112233'],
    ]) {
      expect(within(bloc).getByText(libelle)).toBeTruthy()
      expect(within(bloc).getByText(valeur)).toBeTruthy()
    }
    expect(within(bloc).getAllByText('Oxygen', { selector: '[data-pastille-oxygen]' })).toHaveLength(9)
    expect(within(bloc).getByText('Fiche : B99999999')).toBeTruthy()
    expect(within(bloc).getByText('Le numéro de la carte ne correspond pas à la fiche.')).toBeTruthy()
  })

  it('[TC-572-11b] sans numéro sur la fiche : « Fiche : — » ; un nom qui diffère : la fiche à côté', () => {
    monter({ ...AWA, numeroIdentite: '', nom: 'SAWADOGO' }, NON('aucunNumeroSurFiche'))
    const bloc = screen.getByTestId('bloc-oxygen')
    expect(within(bloc).getByText('Fiche : —')).toBeTruthy()
    expect(within(bloc).getByText('Fiche : SAWADOGO Awa')).toBeTruthy()
  })

  it('[TC-572-12] chaque raison a sa phrase, mot pour mot', () => {
    expect(phraseRaison('aucuneLecture')).toBe('L\'agent n\'a pas encore scanné sa CNIB dans Oxygen.')
    expect(phraseRaison('controleFaux')).toBe('La lecture de la carte n\'est pas valable : il doit la scanner à nouveau.')
    expect(phraseRaison('pieceExpiree')).toBe('Sa CNIB est expirée.')
    expect(phraseRaison('numeroSurAutreFiche', { autreFiche: { nom: 'SANOU', prenom: 'Issa' } }))
      .toBe('Ce numéro de CNIB est déjà sur la fiche de « SANOU Issa ».')
    expect(phraseRaison('aucunNumeroSurFiche')).toBe('La fiche n\'a pas de numéro d\'identité : saisissez celui de la carte.')
    expect(phraseRaison('numeroDifferent')).toBe('Le numéro de la carte ne correspond pas à la fiche.')
    expect(phraseRaison('nomDifferent')).toBe('Le nom de la carte ne correspond pas à la fiche.')
    expect(phraseRaison('positionManquante', { codeSim: '7654321' })).toBe('La SIM 7654321 n\'a pas encore la position de son point de vente.')
    expect(phraseRaison(undefined)).toBe('')
  })

  it('[TC-572-12b] la raison nommée dans la fiche : l’autre fiche, la SIM sans position', () => {
    monter(AWA, NON('numeroSurAutreFiche', { autreFiche: { id: 'f3', nom: 'SANOU', prenom: 'Issa' } }))
    expect(screen.getByText('Ce numéro de CNIB est déjà sur la fiche de « SANOU Issa ».')).toBeTruthy()
  })

  it('[TC-572-13] la position de chaque SIM, avec le lien vers la carte', () => {
    const sims = [
      { id: 'principale', codeAgent: '1234567', numeroAgent: '', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '01/12/2026' },
      { id: 's2', codeAgent: '7654321', numeroAgent: '', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF OUAGA', dateAjout: '02/12/2026' },
    ]
    monter({ ...AWA, sims }, NON('positionManquante'))
    const [premiere, seconde] = screen.getAllByTestId('carte-sim')
    expect(within(premiere).getByText('Position du point de vente : le 23/12/2026')).toBeTruthy()
    const lien = within(premiere).getByRole('link', { name: /Voir sur la carte/ })
    expect(lien.getAttribute('href')).toBe('https://www.google.com/maps?q=12.371234,-1.524321')
    expect(lien.getAttribute('target')).toBe('_blank')
    expect(lien.getAttribute('rel')).toBe('noopener noreferrer')
    expect(within(seconde).getByText('Position : aucune')).toBeTruthy()
    expect(screen.getByText('La SIM 7654321 n\'a pas encore la position de son point de vente.')).toBeTruthy()
  })

  it('[TC-575-30] une CNIB saisie à la main : « Saisie à la main le », jamais « Lue le » (v10 §13.4)', () => {
    const saisie = { ...LECTURE, controlesJustes: false, source: 'saisie' }
    monter({ ...AWA, oxygen: { ...AWA.oxygen, lecture: saisie } }, OUI)
    const bloc = screen.getByTestId('bloc-oxygen')
    expect(within(bloc).getByText('Saisie à la main le')).toBeTruthy()
    expect(within(bloc).getByText('23/12/2026')).toBeTruthy()
    expect(within(bloc).queryByText('Lue le')).toBeNull()
    // Le nombre de valeurs venues d'Oxygen ne change pas.
    expect(within(bloc).getAllByText('Oxygen', { selector: '[data-pastille-oxygen]' })).toHaveLength(9)
  })

  it('[TC-575-31] scannée (source « bande » ou absente) : « Lue le », comme avant', () => {
    monter({ ...AWA, oxygen: { ...AWA.oxygen, lecture: { ...LECTURE, source: 'bande' } } }, OUI)
    const bloc = screen.getByTestId('bloc-oxygen')
    expect(within(bloc).getByText('Lue le')).toBeTruthy()
    expect(within(bloc).queryByText('Saisie à la main le')).toBeNull()
  })

  it('[TC-572-14] le badge en tête, puis la personne, Oxygen, le code, les SIM', () => {
    monter(AWA, OUI)
    const panneau = screen.getByTestId('details-fiche-panel')
    const ordre = [...panneau.querySelectorAll('[data-testid]')]
      .map((n) => n.getAttribute('data-testid'))
      .filter((id) => ['badge-verification', 'details-personne', 'bloc-oxygen', 'code-liaison', 'carte-sim'].includes(id))
    expect(ordre[0]).toBe('badge-verification')
    const sections = ordre.filter((id) => id !== 'badge-verification')
    expect(sections).toEqual(['details-personne', 'bloc-oxygen', 'code-liaison', 'carte-sim'])
  })
})

/**
 * TC-572 (liste et saisie) — Le badge « Vérifié / Non vérifié » dans la liste
 *   des clients et dans le formulaire de transaction.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.7 ;
 * décision 13 : une fiche jamais scannée affiche « Non vérifié » partout.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react'

import BadgeVerification from '../../src/components/clients/BadgeVerification.jsx'
import TableRow from '../../src/components/TableRow.jsx'
import ClientSearch from '../../src/components/transactions/ClientSearch.jsx'
import ClientInfoDisplay from '../../src/components/transactions/ClientInfoDisplay.jsx'
import ClientForm from '../../src/components/ClientForm.jsx'
import { ClientsContext } from '../../src/context/ClientsContext.jsx'
import { creerVerificationDe } from '../../src/utils/verificationsFiches.js'

const OUI = { statut: 'verifie', base: 'pieceEtFiche' }
const NON = { statut: 'nonVerifie', raison: 'aucuneLecture', base: 'pieceEtFiche' }

const LECTURE = { nom: 'TRAORE', prenoms: 'AWA', numero: 'B12345678', expiration: '2030-01-01', controlesJustes: true, lignePleine: false, luLe: 1, recuLe: 1 }
const POS = { position: { lat: 12.37, lng: -1.52, accordLe: 1 }, envoyeLe: 1, recuLe: 1, sim: { codeAgent: '1234567', numeroAgent: '' } }
const AWA = {
  id: 'f1', nom: 'TRAORE', prenom: 'Awa', numeroIdentite: 'B12345678', codeAgent: '1234567', numeroAgent: '',
  personneAPrevenir: { nom: 'ZONGO ADAMA', numero: '70556677' },
  oxygen: { lecture: LECTURE, declare: { prevenir: { nom: 'ZONGO ADAMA', numero: '70556677' } }, positions: { principale: POS } },
}

describe('TC-572 — le badge', () => {
  it('[TC-572-01] « Vérifié » ou « Non vérifié », l’icône muette', () => {
    const { container, rerender } = render(<BadgeVerification verification={OUI} />)
    expect(screen.getByText('Vérifié')).toBeTruthy()
    for (const svg of container.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden')).toBe('true')
    rerender(<BadgeVerification verification={NON} />)
    expect(screen.getByText('Non vérifié')).toBeTruthy()
    rerender(<BadgeVerification verification={null} />)
    expect(screen.queryByText(/vérifié/i)).toBeNull()
  })

  it('[TC-572-02] la liste : chaque ligne porte le badge de sa fiche', () => {
    const corps = (verification) => {
      cleanup()
      render(<table><tbody><TableRow client={{ ...AWA, simId: 'principale', nbSims: 1 }} index={0} verification={verification} /></tbody></table>)
    }
    corps(OUI)
    expect(screen.getByText('Vérifié')).toBeTruthy()
    corps(NON)
    expect(screen.getByText('Non vérifié')).toBeTruthy()
  })
})

describe('TC-572 — la table des statuts, sur l’annuaire en mémoire', () => {
  it('[TC-572-05] jamais scannée, vérifiée, numéro sur une autre fiche, remplissage, inconnue', () => {
    const JAMAIS = { id: 'f2', nom: 'KONE', prenom: 'Ali', numeroIdentite: 'B22222222', codeAgent: '7654321' }
    const DOUBLE = { id: 'f3', nom: 'SANOU', prenom: 'Issa', numeroIdentite: 'B12345678', codeAgent: '5550001' }
    const remplies = Array.from({ length: 300 }, (_, i) => ({
      id: `r${i}`, nom: 'X', prenom: 'Y', numeroIdentite: 'PASDECNIB', codeAgent: String(1000000 + i),
      oxygen: { lecture: { ...LECTURE, nom: 'X', prenoms: 'Y', numero: 'PASDECNIB' }, positions: {} },
    }))
    const jour = '2026-12-23'

    expect(creerVerificationDe([AWA, JAMAIS], jour)('f1')).toEqual(OUI)
    expect(creerVerificationDe([AWA, JAMAIS], jour)('f2')).toEqual(NON)
    expect(creerVerificationDe([AWA, JAMAIS], jour)('inconnue')).toBeNull()
    expect(creerVerificationDe([AWA, DOUBLE], jour)('f1')).toEqual({
      statut: 'nonVerifie', raison: 'numeroSurAutreFiche', base: 'pieceEtFiche', autreFiche: { id: 'f3', nom: 'SANOU', prenom: 'Issa' },
    })
    const verificationDe = creerVerificationDe([...remplies, AWA], jour)
    expect(verificationDe('r7')).toMatchObject({ raison: 'aucunNumeroSurFiche' })
    expect(verificationDe('f1')).toEqual(OUI)
  })
})

describe('TC-572 — le formulaire de transaction', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('[TC-572-03a] chaque proposition de la recherche porte le badge', () => {
    const verificationDe = (id) => (id === 'f1' ? OUI : NON)
    render(
      <ClientsContext.Provider value={{ verificationDe }}>
        <ClientSearch clients={[{ ...AWA, cle: 'f1:principale' }, { id: 'f2', cle: 'f2:principale', nom: 'TRAORE', prenom: 'Issa', codeAgent: '7654321' }]} onClientSelect={() => {}} selectedClient={null} />
      </ClientsContext.Provider>,
    )
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: 'traore' } })
    act(() => { vi.advanceTimersByTime(350) })
    const [premiere, seconde] = screen.getAllByRole('listitem')
    expect(within(premiere).getByText('Vérifié')).toBeTruthy()
    expect(within(seconde).getByText('Non vérifié')).toBeTruthy()
  })

  it('[TC-572-03b] sans fournisseur de clients, la recherche marche sans badge', () => {
    render(<ClientSearch clients={[{ ...AWA, cle: 'f1:principale' }]} onClientSelect={() => {}} selectedClient={null} />)
    fireEvent.change(screen.getByPlaceholderText(/code agent/i), { target: { value: 'traore' } })
    act(() => { vi.advanceTimersByTime(350) })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText(/vérifié/i)).toBeNull()
  })

  it('[TC-572-03c] le client choisi porte le badge', () => {
    render(<ClientInfoDisplay client={AWA} verification={OUI} />)
    expect(screen.getByText('Vérifié')).toBeTruthy()
  })
})

describe('TC-572 — modifier une fiche qui porte oxygen', () => {
  it('[TC-572-04] le formulaire n’envoie jamais le bloc oxygen', async () => {
    vi.useRealTimers()
    const onSubmit = vi.fn(async () => {})
    render(<ClientForm onSubmit={onSubmit} initialData={{ ...AWA, prenom: 'Awa', registeredStoreId: 's1', registeredStoreName: 'A' }} title="Modifier" />)
    fireEvent.change(screen.getByLabelText(/^Prénom/), { target: { value: 'Awa Mariam' } })
    await act(async () => { fireEvent.submit(screen.getByLabelText(/^Prénom/).closest('form')) })
    expect(onSubmit).toHaveBeenCalled()
    for (const [donnees] of onSubmit.mock.calls) expect(donnees).not.toHaveProperty('oxygen')
  })
})

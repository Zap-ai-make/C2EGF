import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import LigneDemandeAgent, { BandeauRemboursement } from '../../src/components/transactions/LigneDemandeAgent.jsx'
import { etiquetteDemandeur, ligneDeDemande } from '../../src/utils/demandesAgent.js'

/**
 * TC-438 — Qui a fait la demande, à côté du nom de l'agent (contrat
 * demande-operation v11 §12.3 ; décision de l'utilisateur du 2026-12-05) :
 * « Patron », ou « Awa Ouédraogo · Gérante ». Jamais le point de vente.
 */

const H = new Date(2026, 11, 5, 9, 0).getTime()

const donnees = (over = {}) => ({
  clientId: 'c3', agent: { nom: 'OUEDRAOGO', prenom: 'Issa', code: '76445566' },
  sens: 'depot', reseau: 'Orange', montant: 30000, creeLe: new Date(H), etat: 'en_attente',
  code: '76445566', pointDeVente: 'Tanghin 2',
  demandeur: { compte: 'ox-g1', personne: 'p-1', nom: 'Awa Ouédraogo', titre: 'Gérante' },
  ...over,
})

const ligne = (over = {}) => (
  render(
    <table>
      <tbody>
        <LigneDemandeAgent demande={ligneDeDemande('d1', donnees(over))} styles={{ textColor: '' }} maintenant={H + 60_000} onRepondre={vi.fn()} />
      </tbody>
    </table>,
  )
)

describe('TC-438 — l\'étiquette du demandeur', () => {
  it('[TC-438-01] « Patron », ou le nom puis le titre ; rien pour un titre inconnu ou un nom absent', () => {
    expect(etiquetteDemandeur({ nom: 'Awa Ouédraogo', titre: 'Gérante' })).toBe('Awa Ouédraogo · Gérante')
    expect(etiquetteDemandeur({ nom: 'Karim Sawadogo', titre: 'Gérant' })).toBe('Karim Sawadogo · Gérant')
    expect(etiquetteDemandeur({ nom: 'Issa Sanou', titre: 'Patron' })).toBe('Patron')
    expect(etiquetteDemandeur(undefined)).toBeNull()
    expect(etiquetteDemandeur({ nom: 'Awa', titre: 'Chef' })).toBeNull()
    expect(etiquetteDemandeur({ titre: 'Gérant' })).toBeNull()
  })

  it('[TC-438-02] la ligne d\'une demande garde le nom et le titre seulement, et le code de la SIM', () => {
    const rangee = ligneDeDemande('d1', donnees())
    expect(rangee.demandeur).toEqual({ nom: 'Awa Ouédraogo', titre: 'Gérante' })
    expect(rangee.code).toBe('76445566')
    expect(ligneDeDemande('d2', donnees({ demandeur: undefined }))).not.toHaveProperty('demandeur')
  })

  it('[TC-438-03] une demande de gérante : « Awa Ouédraogo · Gérante » à côté du nom de l\'agent, sans point de vente', () => {
    ligne()
    const rangee = screen.getByTestId('demande-agent-d1')
    expect(within(rangee).getByText('Awa Ouédraogo · Gérante')).toBeInTheDocument()
    expect(within(rangee).getByText(/OUEDRAOGO/)).toBeInTheDocument()
    expect(within(rangee).queryByText(/Tanghin/)).toBeNull()
  })

  it('[TC-438-04] une demande du patron : « Patron » ; une demande sans demandeur : rien de plus qu\'avant', () => {
    const { unmount } = ligne({ demandeur: { compte: 'ox-p', personne: 'p-0', nom: 'Issa Ouedraogo', titre: 'Patron' } })
    expect(within(screen.getByTestId('demande-agent-d1')).getByText('Patron')).toBeInTheDocument()
    unmount()
    ligne({ demandeur: undefined, pointDeVente: undefined })
    const rangee = screen.getByTestId('demande-agent-d1')
    expect(within(rangee).queryByText('Patron')).toBeNull()
    expect(within(rangee).queryByText(/·/)).toBeNull()
  })

  it('[TC-438-05] le bandeau d\'un remboursement porte la même étiquette', () => {
    render(
      <table>
        <tbody>
          <BandeauRemboursement cle="r1" nom="OUEDRAOGO Issa" demandeur={{ nom: 'Awa Ouédraogo', titre: 'Gérante' }} />
        </tbody>
      </table>,
    )
    expect(within(screen.getByTestId('bandeau-r1')).getByText('Awa Ouédraogo · Gérante')).toBeInTheDocument()
  })
})

describe('TC-438 — le badge de qui demande (vérifier mon compte, demandes v14 §15)', () => {
  const VERIFIE = { statut: 'verifie', base: 'pieceEtFiche' }
  const PATRON = { compte: 'ox-p', personne: 'p-0', nom: 'Issa Ouedraogo', titre: 'Patron' }

  it('[TC-438-20] la ligne garde le badge bien formé, et lui seul', () => {
    expect(ligneDeDemande('d1', donnees({ demandeur: { ...PATRON, verification: VERIFIE } })).demandeur)
      .toEqual({ nom: 'Issa Ouedraogo', titre: 'Patron', verification: VERIFIE })
    expect(ligneDeDemande('d1', donnees({ demandeur: { ...PATRON, verification: { statut: 'oui', base: 'pieceEtFiche' } } })).demandeur)
      .toEqual({ nom: 'Issa Ouedraogo', titre: 'Patron' })
  })

  it('[TC-438-21] vérifié, non vérifié, ou rien : l’icône et le texte lu, dans la pastille', () => {
    const marque = () => screen.getByTestId('demande-agent-d1').querySelector('[data-badge-demandeur]')

    const { unmount } = ligne({ demandeur: { ...PATRON, verification: VERIFIE } })
    expect(within(screen.getByTestId('demande-agent-d1')).getByText('Patron')).toBeInTheDocument()
    expect(marque().getAttribute('data-badge-demandeur')).toBe('verifie')
    expect(marque().textContent).toContain('vérifié')
    expect(marque().querySelector('svg').getAttribute('aria-hidden')).toBe('true')
    unmount()

    const second = ligne({ demandeur: { ...PATRON, verification: { statut: 'nonVerifie', base: 'pieceSeule' } } })
    expect(marque().getAttribute('data-badge-demandeur')).toBe('nonVerifie')
    expect(marque().textContent).toContain('non vérifié')
    second.unmount()

    ligne({ demandeur: PATRON })
    expect(marque()).toBeNull()
  })

  it('[TC-438-22] sur le bandeau d’un remboursement aussi', () => {
    render(<table><tbody><BandeauRemboursement cle="b" nom="OUEDRAOGO Issa" demandeur={{ nom: 'Issa', titre: 'Patron', verification: VERIFIE }} /></tbody></table>)
    expect(screen.getByTestId('bandeau-b').querySelector('[data-badge-demandeur="verifie"]')).not.toBeNull()
  })
})

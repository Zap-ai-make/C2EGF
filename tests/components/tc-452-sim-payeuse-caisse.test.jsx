import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import LigneDemandeAgent, { LigneRemboursementAgent } from '../../src/components/transactions/LigneDemandeAgent.jsx'
import { ligneDeDemande, NATURES_DEMANDE } from '../../src/utils/demandesAgent.js'

/**
 * TC-452 — La caissière voit quelle SIM paie un crédit (spec
 * 2026-12-06-fiche-multi-sim-ameliorations-design.md, « Une SIM paie le
 * crédit d'une autre (2026-12-10) »).
 *
 * Sous la ligne de crédit, la demande dit « Payé par la SIM … » quand une
 * autre SIM de la fiche paie : l'Orange Money arrivera de ce numéro. Rien en
 * Cash — les espèces ne viennent d'aucune SIM —, rien sans `payePar`.
 */

const T0 = Date.UTC(2026, 11, 10, 9, 0)
const donnees = (over = {}) => ({
  nature: NATURES_DEMANDE.REMBOURSEMENT, cibleId: 'op-s2', mode: 'Orange Money', sens: 'depot', clientId: 'c3',
  agent: { nom: 'OUEDRAOGO', prenom: 'Issa', code: '76445566' }, reseau: 'Orange', montant: 1000,
  creeLe: new Date(T0), ...over,
})

const afficher = (demande) => render(
  <table><tbody>
    <LigneRemboursementAgent demande={demande} maintenant={T0 + 60_000} enCours={null} onRepondre={() => {}} />
  </tbody></table>,
)

describe('TC-452 — « Payé par la SIM … » sous un remboursement', () => {
  it('[TC-452-01] ligneDeDemande garde payePar quand il est venu, et seulement alors', () => {
    expect(ligneDeDemande('r-1', donnees({ payePar: '70112233' }))).toMatchObject({ payePar: '70112233', code: '76445566' })
    expect(ligneDeDemande('r-2', donnees())).not.toHaveProperty('payePar')
  })

  it('[TC-452-02] Orange Money payé par une autre SIM : « Payé par la SIM 70112233 »', () => {
    afficher(ligneDeDemande('r-1', donnees({ payePar: '70112233' })))
    expect(screen.getByText('Payé par la SIM 70112233')).toBeInTheDocument()
  })

  it('[TC-452-03] rien en Cash, rien sans payePar', () => {
    const { unmount } = afficher(ligneDeDemande('r-1', donnees({ payePar: '70112233', mode: 'Cash' })))
    expect(screen.queryByText(/Payé par la SIM/)).not.toBeInTheDocument()
    unmount()
    afficher(ligneDeDemande('r-2', donnees()))
    expect(screen.queryByText(/Payé par la SIM/)).not.toBeInTheDocument()
  })

  it('[TC-452-04] un autre argent électronique qu’Orange Money : rien, `payePar` est une SIM Orange', () => {
    afficher(ligneDeDemande('r-1', donnees({ payePar: '70112233', mode: 'Moov Money' })))
    expect(screen.queryByText(/Payé par la SIM/)).not.toBeInTheDocument()
  })

  it('[TC-452-05] la ligne du crédit pas (encore) à l’écran : la demande seule le dit aussi, « Accepter » restant possible', () => {
    render(
      <table><tbody>
        <LigneDemandeAgent
          demande={ligneDeDemande('r-1', donnees({ payePar: '70112233' }))}
          styles={{ textColor: '' }} maintenant={T0 + 60_000} enCours={null} onRepondre={() => {}}
        />
      </tbody></table>,
    )
    expect(screen.getByText('Payé par la SIM 70112233')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accepter' })).toBeInTheDocument()
  })
})

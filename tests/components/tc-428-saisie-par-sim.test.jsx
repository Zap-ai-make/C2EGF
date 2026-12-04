import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * TC-428 — la recherche et la saisie choisissent une SIM
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « La recherche »,
 * « Le formulaire d'opération »).
 *
 * La caissière tape le code ou le numéro agent : c'est la SIM qui sort, et
 * l'opération porte SON code, la fiche restant le client. Un nom tapé montre
 * une entrée par SIM, chacune avec sa localité.
 */

import { appliquerGeste, lignesSim } from '../../src/utils/simsFiche.js'
import { reconnaitreClient, chercherClients } from '../../src/utils/rechercheClients.js'
import { preparerTransaction, evaluerTransaction } from '../../src/utils/preparationTransaction.js'
import ClientSearch from '../../src/components/transactions/ClientSearch.jsx'

const BOUTIQUE = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }
const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  numeroPersonnel: '70112233', autresNumerosPersonnels: ['76445566'],
  localite: 'Sankaryaré', agentCommercial: 'P', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const ajout = (simId, codeAgent, numeroAgent, localite) => ({ action: 'ajouter', simId, sim: { codeAgent, numeroAgent, localite, agentCommercial: 'P' }, dateAjout: '01/12/2026' })

const FICHE_TROIS_SIM = (() => {
  let fiche = MOUSSA
  fiche = appliquerGeste(fiche, ajout('s2', '4082311', '', 'Tanghin'), { boutique: BOUTIQUE }).fiche
  fiche = appliquerGeste(fiche, ajout('s3', '4090012', '06456789', 'Pissy'), { boutique: BOUTIQUE }).fiche
  return { id: 'f1', ...fiche }
})()

const LIGNES = lignesSim([FICHE_TROIS_SIM, { id: 'f2', nom: 'ZONGO', prenom: 'Awa', orange: '4100587', numeroPersonnel: '65000000' }])

describe('TC-428 — taper un code choisit la SIM', () => {
  it('[TC-428-01] le code d\'une SIM non principale la reconnaît seule, et l\'opération porte ce code', () => {
    const r = reconnaitreClient(LIGNES, '4090012')
    expect(r.client).toMatchObject({ id: 'f1', simId: 's3' })
    const p = preparerTransaction({ client: r.client, reseau: 'Orange', montant: '150000', type: 'Dépôt', statut: 'Validée' })
    expect(p.ok).toBe(true)
    expect(p.transactionData).toMatchObject({ clientId: 'f1', code: '4090012' })
    expect(p.transactionData.client).not.toHaveProperty('sims')
    expect(p.transactionData.client).not.toHaveProperty('identifiantsAgent')
  })

  it('[TC-428-02] le numéro agent d\'une SIM, écrit avec des espaces, la reconnaît aussi', () => {
    expect(reconnaitreClient(LIGNES, '06 45 67 89').client).toMatchObject({ id: 'f1', simId: 's3' })
  })

  it('[TC-428-03] le code exact sort en tête de la recherche, seul de sa fiche', () => {
    const { resultats } = chercherClients(LIGNES, '4082311')
    expect(resultats.map((l) => l.cle)).toEqual(['f1:s2'])
  })

  it('[TC-428-04] le numéro personnel commun aux trois SIM les rend ambiguës, avec le message des SIM', () => {
    const r = reconnaitreClient(LIGNES, '70112233')
    expect(r.ambigus.map((l) => l.simId)).toEqual(['principale', 's2', 's3'])
    const evaluation = evaluerTransaction({ client: null, ambigus: r.ambigus, montant: '1000', type: 'Dépôt', reseau: 'Orange', validateAmount: () => ({ isValid: true }), liquidite: 0 })
    expect(evaluation.networkValidation.message).toBe('Plusieurs SIM portent ce numéro (3) : choisissez la bonne dans la liste.')
  })

  it('[TC-428-05] un deuxième numéro personnel trouve la fiche', () => {
    expect(chercherClients(LIGNES, '76445566').resultats.map((l) => l.id)).toEqual(['f1', 'f1', 'f1'])
    expect(reconnaitreClient(LIGNES, '76 44 55 66').ambigus).toHaveLength(3)
  })
})

describe('TC-428 — le menu de la recherche', () => {
  it('[TC-428-10] taper le nom montre une entrée par SIM, avec sa localité', async () => {
    render(<ClientSearch clients={LIGNES} onClientSelect={vi.fn()} selectedClient={null} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Rechercher un client' }), { target: { value: 'traoré' } })
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(3))
    const entrees = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(entrees).toEqual([
      'TRAORÉ Moussa | Code 4082157 · N° 07123456 · Sankaryaré',
      'TRAORÉ Moussa | Code 4082311 · Tanghin',
      'TRAORÉ Moussa | Code 4090012 · N° 06456789 · Pissy',
    ])
  })

  it('[TC-428-11] choisir une entrée transmet la ligne de cette SIM', async () => {
    const choisir = vi.fn()
    render(<ClientSearch clients={LIGNES} onClientSelect={choisir} selectedClient={null} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Rechercher un client' }), { target: { value: 'traoré' } })
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(3))
    fireEvent.mouseDown(screen.getAllByRole('listitem')[1])
    expect(choisir).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1', simId: 's2', orange: '4082311' }))
  })
})

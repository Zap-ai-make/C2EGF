import { describe, it, expect, vi } from 'vitest'

/**
 * TC-432 — les chiffres et l'export comptent en SIM
 * (docs/superpowers/specs/2026-12-04-fiche-multi-sim-design.md, « Les chiffres et l'export »).
 *
 * Une SIM compte pour une SIM, avec SON commercial : sans cela, réunir les SIM
 * d'un agent sur une fiche ferait baisser le portefeuille des commerciaux. Une
 * opération revient à la SIM dont le code est le sien, comparé en chiffres seuls.
 */

vi.mock('xlsx', async () => {
  const lignes = []
  const valeur = (cellule) => (cellule !== null && typeof cellule === 'object' && 'v' in cellule ? cellule.v : cellule)
  return {
    utils: {
      aoa_to_sheet: (donnees) => {
        lignes.length = 0
        donnees.forEach((r) => lignes.push(Array.isArray(r) ? r.map(valeur) : r))
        return { '!cols': [] }
      },
      book_new: () => ({ SheetNames: [], Sheets: {} }),
      book_append_sheet: () => {},
    },
    writeFile: vi.fn(),
    __lignes: () => lignes,
  }
})

import { calculerCommerciaux, calculerCouverture, ligneDeOperation } from '../../src/utils/reseauStats.js'
import { exportClientsToXLSM } from '../../src/utils/excelUtils.js'
import { appliquerGeste, lignesSim } from '../../src/utils/simsFiche.js'

const MAINTENANT = new Date(2026, 11, 4, 12, 0)
const MOUSSA = {
  nom: 'TRAORÉ', prenom: 'Moussa', codeAgent: '4082157', numeroAgent: '07123456', orange: '4082157',
  numeroPersonnel: '70112233', autresNumerosPersonnels: ['76445566'],
  localite: 'Sankaryaré', agentCommercial: 'OUÉDRAOGO Paul', registeredStoreId: 'store-a', registeredStoreName: 'C2EGF SANKARIARE', dateAjout: '14/03/2026',
}
const FICHE = {
  id: 'f1',
  ...appliquerGeste(MOUSSA, {
    action: 'ajouter', simId: 's2', sim: { codeAgent: '4082311', numeroAgent: '06456789', localite: 'Tanghin', agentCommercial: 'SAWADOGO Inès' }, dateAjout: '02/06/2026',
  }, { boutique: { storeId: 'store-b', storeName: 'C2EGF 10YAAR' } }).fiche,
}
const AWA = { id: 'f2', nom: 'ZONGO', prenom: 'Awa', codeAgent: '4100587', numeroAgent: '', orange: '4100587', agentCommercial: 'OUÉDRAOGO Paul' }
const LIGNES = lignesSim([FICHE, AWA])
const PAR_FICHE = new Map([['f1', LIGNES.filter((l) => l.id === 'f1')], ['f2', LIGNES.filter((l) => l.id === 'f2')]])

const op = (clientId, code, montant = 100_000) => ({ clientId, code, montant, type: 'Dépôt', statut: 'Validée', date: '03/12/2026 10:00' })

describe('TC-432 — à quelle SIM revient une opération', () => {
  it('[TC-432-01] au code de la SIM, comparé en chiffres seuls', () => {
    expect(ligneDeOperation(op('f1', '4082311'), PAR_FICHE).simId).toBe('s2')
    expect(ligneDeOperation(op('f1', '06 45 67 89'), PAR_FICHE).simId).toBe('s2')
  })

  it('[TC-432-02] un code qui n\'est sur aucune SIM revient à la principale ; une fiche inconnue à personne', () => {
    expect(ligneDeOperation(op('f1', '9999999'), PAR_FICHE).simId).toBe('principale')
    expect(ligneDeOperation(op('f-inconnue', '4082157'), PAR_FICHE)).toBeNull()
  })
})

describe('TC-432 — les commerciaux et la couverture', () => {
  it('[TC-432-10] une fiche à deux SIM de deux commerciaux compte une SIM dans chaque portefeuille', () => {
    const parNom = Object.fromEntries(calculerCommerciaux(LIGNES, [], { maintenant: MAINTENANT }).map((c) => [c.nom, c]))
    expect(parNom['OUÉDRAOGO Paul'].portefeuille).toBe(2)
    expect(parNom['SAWADOGO Inès'].portefeuille).toBe(1)
  })

  it('[TC-432-11] une opération sur la SIM 2 compte pour le commercial de la SIM 2', () => {
    const parNom = Object.fromEntries(calculerCommerciaux(LIGNES, [op('f1', '4082311', 250_000)], { maintenant: MAINTENANT }).map((c) => [c.nom, c]))
    expect(parNom['SAWADOGO Inès']).toMatchObject({ actifs: 1, volume: 250_000 })
    expect(parNom['OUÉDRAOGO Paul']).toMatchObject({ actifs: 0, volume: 0 })

    const surLaPrincipale = Object.fromEntries(calculerCommerciaux(LIGNES, [op('f1', '4082157', 80_000)], { maintenant: MAINTENANT }).map((c) => [c.nom, c]))
    expect(surLaPrincipale['OUÉDRAOGO Paul']).toMatchObject({ actifs: 1, volume: 80_000 })
    expect(surLaPrincipale['SAWADOGO Inès']).toMatchObject({ actifs: 0, volume: 0 })
  })

  it('[TC-432-12] la couverture compte les SIM actives', () => {
    const couverture = calculerCouverture(LIGNES, [op('f1', '4082311'), op('f2', '4100587')], { maintenant: MAINTENANT })
    expect(couverture).toMatchObject({ totalAgents: 3, actifs: 2, visites: 2 })
  })

  it('[TC-432-13] des fiches à une SIM donnent les mêmes chiffres qu\'avant', () => {
    const fiches = [AWA, { id: 'f3', nom: 'B', prenom: 'C', codeAgent: '4111111', agentCommercial: 'KABORÉ Fatim' }]
    const ops = [op('f2', '4100587', 50_000), op('f3', '4111111', 70_000)]
    expect(calculerCommerciaux(lignesSim(fiches), ops, { maintenant: MAINTENANT })).toEqual([
      { nom: 'KABORÉ Fatim', portefeuille: 1, actifs: 1, tauxActivation: 1, volume: 70_000 },
      { nom: 'OUÉDRAOGO Paul', portefeuille: 1, actifs: 1, tauxActivation: 1, volume: 50_000 },
    ])
    expect(calculerCouverture(lignesSim(fiches), ops, { maintenant: MAINTENANT })).toMatchObject({ totalAgents: 2, actifs: 2 })
  })
})

describe('TC-432 — l\'export', () => {
  it('[TC-432-20] une ligne par SIM, les numéros personnels réunis par « / »', async () => {
    const XLSX = await import('xlsx')
    await exportClientsToXLSM(LIGNES.filter((l) => l.id === 'f1'), 'test', {})
    const [entetes, l1, l2] = XLSX.__lignes()
    const colonne = entetes.indexOf('Numéro personnel')
    const colonneCode = entetes.indexOf('Code agent')
    expect(l1[colonne]).toBe('70112233 / 76445566')
    expect(l2[colonne]).toBe('70112233 / 76445566')
    expect(l1[colonneCode]).toBe('4082157')
    expect(l2[colonneCode]).toBe('4082311')
  })
})

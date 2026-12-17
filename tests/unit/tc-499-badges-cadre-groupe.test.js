import { describe, it, expect } from 'vitest'
import { badgeCaisse } from '../../src/utils/caisse.js'
import { libelleDuGroupe } from '../../src/utils/regroupement.js'
import { bordureCadre, premiereLigneMesurable } from '../../src/utils/cadreGroupe.js'
import { TYPE_REMB_SIEGE } from '../../src/utils/rembSiege.js'
import { TYPE_TRANSFERT_ARGENT } from '../../src/utils/transfertArgent.js'

/**
 * TC-499 — Le badge d'une non terminée, le libellé et le cadre d'un groupe
 * ouvert (spec 2026-12-17-badges-credit-groupes-cadre-design.md).
 *
 * CE QUE CE FICHIER PROTÈGE
 * ─────────────────────────
 *   1. Le badge dit le sens pour la caisse : un dépôt non terminé est un
 *      CRÉDIT (l'agent doit l'argent), un retrait une CRÉANCE (la boutique
 *      doit payer). Rien d'autre n'en porte : un remboursement au siège ou un
 *      transfert d'argent n'est ni l'un ni l'autre.
 *   2. Le bandeau d'un groupe dit ce qu'il contient, accordé.
 *   3. ⚠ Le fenêtrage de l'historique mesure UNE rangée pour toutes. Mesurer
 *      l'espace de 12 px d'un cadre ferait sauter le défilement.
 */

describe('TC-499 — badgeCaisse', () => {
  it('[TC-499-1] un dépôt est un crédit, accentué ou non', () => {
    expect(badgeCaisse({ type: 'Dépôt' })).toBe('Crédit')
    expect(badgeCaisse({ type: 'Depot' })).toBe('Crédit')
  })

  it('[TC-499-2] un retrait est une créance', () => {
    expect(badgeCaisse({ type: 'Retrait' })).toBe('Créance')
  })

  it('[TC-499-3] un dépôt réglé en partie reste un crédit', () => {
    expect(badgeCaisse({ type: 'Dépôt', settlementStatus: 'partial', remainingAmount: 5000 })).toBe('Crédit')
  })

  it('[TC-499-4] rien pour ce qui n’est ni dépôt ni retrait d’un client', () => {
    expect(badgeCaisse({ type: 'Ravitaillement' })).toBeNull()
    expect(badgeCaisse({ type: TYPE_REMB_SIEGE })).toBeNull()
    expect(badgeCaisse({ type: TYPE_TRANSFERT_ARGENT, operation: 'retrait' })).toBeNull()
    expect(badgeCaisse({ type: TYPE_TRANSFERT_ARGENT, operation: 'envoi' })).toBeNull()
    expect(badgeCaisse(null)).toBeNull()
  })
})

describe('TC-499 — libelleDuGroupe', () => {
  it('[TC-499-5] dit le nombre et le type, au pluriel', () => {
    expect(libelleDuGroupe('Retrait', 3)).toBe('3 retraits')
    expect(libelleDuGroupe('Dépôt', 2)).toBe('2 dépôts')
  })

  it('[TC-499-6] au singulier pour un seul', () => {
    expect(libelleDuGroupe('Depot', 1)).toBe('1 dépôt')
  })

  it('[TC-499-7] accorde « non terminé »', () => {
    expect(libelleDuGroupe('Retrait', 3, { nonTerminees: true })).toBe('3 retraits non terminés')
    expect(libelleDuGroupe('Dépôt', 1, { nonTerminees: true })).toBe('1 dépôt non terminé')
    expect(libelleDuGroupe(TYPE_TRANSFERT_ARGENT, 2, { nonTerminees: true })).toBe('2 opérations non terminées')
  })

  it('[TC-499-8] les autres types sont des « opérations »', () => {
    expect(libelleDuGroupe(TYPE_REMB_SIEGE, 2)).toBe('2 opérations')
  })
})

describe('TC-499 — bordureCadre', () => {
  it('[TC-499-9] chaque bord a sa classe, et une cellule du milieu aucune', () => {
    expect(bordureCadre({ premiere: true })).toContain('border-l-brand-500')
    expect(bordureCadre({ derniere: true })).toContain('border-r-brand-500')
    expect(bordureCadre({ fin: true })).toContain('border-b-brand-500')
    expect(bordureCadre({})).toBe('')
  })

  it('[TC-499-10] la dernière cellule de la dernière ligne ferme deux bords', () => {
    const classes = bordureCadre({ derniere: true, fin: true })
    expect(classes).toContain('border-r-brand-500')
    expect(classes).toContain('border-b-brand-500')
    expect(classes).not.toContain('border-l-brand-500')
  })
})

describe('TC-499 — premiereLigneMesurable', () => {
  it('[TC-499-11] saute l’espace et le bandeau d’un cadre', () => {
    expect(premiereLigneMesurable([{ espace: 'avant-c-1::depot' }, { bandeau: {} }, { seule: {} }])).toBe(2)
  })

  it('[TC-499-12] saute l’en-tête d’un groupe fermé', () => {
    expect(premiereLigneMesurable([{ entete: {} }, { seule: {} }])).toBe(1)
  })

  it('[TC-499-13] −1 quand aucune ligne ordinaire n’est visible', () => {
    expect(premiereLigneMesurable([{ espace: 'apres-c-1::depot' }])).toBe(-1)
    expect(premiereLigneMesurable([])).toBe(-1)
  })
})

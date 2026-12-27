/**
 * TC-424 — Le modèle d'une fiche à plusieurs SIM.
 *
 * Comportement protégé :
 *   lecture   : une fiche sans `sims` se lit comme une SIM « principale », une
 *               fiche d'avant la séparation comprise ;
 *   gestes    : ajouter, modifier, retirer — miroirs de la principale,
 *               `identifiantsAgent` en chiffres seuls, quatorze SIM au plus, la
 *               dernière SIM retirée supprime la fiche ;
 *   lignes    : une ligne par SIM, `id` = la fiche, sans la liste des SIM ;
 *   porteur   : la SIM qui porte déjà un identifiant, en clair ou en chiffres ;
 *   jumelles  : le module du navigateur et celui du serveur rendent la même
 *               chose sur les mêmes cas (spec 2026-12-04, « Qui écrit quoi »).
 */

import { describe, it, expect } from 'vitest'
import * as nav from '../../src/utils/simsFiche.js'
import * as serveur from '../../functions/src/clients/simsFiche.js'
import { trouverFicheAgent } from '../../src/utils/agentFields.js'
import { MAX_CODES } from '../../functions/src/clients/creditsReseau.js'
import { clesVerrouDe } from '../../functions/src/oxygen/simsOxygen.js'

const BOUTIQUE = { storeId: 'store-b', storeName: 'C2EGF 10YAAR' }

const UNE_SIM = Object.freeze({
  nom: 'TRAORÉ',
  prenom: 'Moussa',
  codeAgent: '4082157',
  numeroAgent: '07123456',
  orange: '4082157',
  localite: 'Sankaryaré',
  agentCommercial: 'OUÉDRAOGO Paul',
  registeredStoreId: 'store-a',
  registeredStoreName: 'C2EGF SANKARIARE',
  dateAjout: '14/03/2026',
})

const AJOUT_S2 = Object.freeze({
  action: 'ajouter',
  simId: 's2',
  sim: { codeAgent: '4082311', numeroAgent: '', localite: 'Tanghin', agentCommercial: 'OUÉDRAOGO Paul' },
  dateAjout: '02/06/2026',
})

const AJOUT_S3 = Object.freeze({
  action: 'ajouter',
  simId: 's3',
  sim: { codeAgent: '4090012', numeroAgent: '06456789', localite: 'Pissy', agentCommercial: 'SAWADOGO Inès' },
  dateAjout: '12/11/2026',
})

const appliquer = (module, fiche, geste) => module.appliquerGeste(fiche, geste, { boutique: BOUTIQUE })

/** TRAORÉ Moussa avec ses trois SIM, telle que le serveur l'écrirait. */
const troisSim = () => appliquer(nav, appliquer(nav, UNE_SIM, AJOUT_S2).fiche, AJOUT_S3).fiche

/** Une fiche pleine (`MAX_SIMS` SIM), pour la limite. */
const pleine = () => {
  let fiche = UNE_SIM
  for (let n = 2; n <= nav.MAX_SIMS; n += 1) {
    fiche = appliquer(nav, fiche, {
      action: 'ajouter',
      simId: `s${n}`,
      sim: { codeAgent: `40900${String(n).padStart(2, '0')}`, numeroAgent: '', localite: '', agentCommercial: '' },
      dateAjout: '01/12/2026',
    }).fiche
  }
  return fiche
}

const codeDe = (fn) => {
  try {
    fn()
  } catch (erreur) {
    return erreur.code
  }
  return null
}

describe('TC-424 — lecture d\'une fiche', () => {
  it('une fiche sans sims se lit comme une SIM principale', () => {
    expect(nav.simsDe(UNE_SIM)).toEqual([{
      id: 'principale',
      codeAgent: '4082157',
      numeroAgent: '07123456',
      localite: 'Sankaryaré',
      agentCommercial: 'OUÉDRAOGO Paul',
      registeredStoreId: 'store-a',
      registeredStoreName: 'C2EGF SANKARIARE',
      dateAjout: '14/03/2026',
    }])
    expect(nav.estMultiSim(UNE_SIM)).toBe(false)
  })

  it('une fiche d\'avant la séparation (orange seul, 8 chiffres) donne un numéro agent', () => {
    expect(nav.simsDe({ orange: '07123456' })[0]).toMatchObject({ codeAgent: '', numeroAgent: '07123456' })
    expect(nav.simsDe({ orange: '4082157' })[0]).toMatchObject({ codeAgent: '4082157', numeroAgent: '' })
  })

  it('une fiche à plusieurs SIM se lit par sa liste', () => {
    const fiche = troisSim()
    expect(nav.estMultiSim(fiche)).toBe(true)
    expect(nav.simsDe(fiche).map((s) => s.id)).toEqual(['principale', 's2', 's3'])
  })

  it('numerosPersonnelsDe réunit les trois numéros, sans vides', () => {
    expect(nav.numerosPersonnelsDe({ numeroPersonnel: '70112233', autresNumerosPersonnels: ['76445566', '', '65000000'] }))
      .toEqual(['70112233', '76445566', '65000000'])
    expect(nav.numerosPersonnelsDe({ numeroPersonnel: '' })).toEqual([])
  })
})

describe('TC-424 — gestes', () => {
  it('ajouter une deuxième SIM écrit sims, la principale d\'abord, et les miroirs', () => {
    const { fiche, avant, apres } = appliquer(nav, UNE_SIM, AJOUT_S2)
    expect(avant).toBeNull()
    expect(apres).toEqual({
      id: 's2',
      codeAgent: '4082311',
      numeroAgent: '',
      localite: 'Tanghin',
      agentCommercial: 'OUÉDRAOGO Paul',
      registeredStoreId: 'store-b',
      registeredStoreName: 'C2EGF 10YAAR',
      dateAjout: '02/06/2026',
    })
    expect(fiche.sims.map((s) => s.id)).toEqual(['principale', 's2'])
    expect(fiche.sims[0].registeredStoreId).toBe('store-a')
    expect(fiche.codeAgent).toBe('4082157')
    expect(fiche.orange).toBe('4082157')
    expect(fiche.localite).toBe('Sankaryaré')
    expect(fiche.identifiantsAgent).toEqual(['4082157', '07123456', '4082311'])
    expect(fiche.registeredStoreId).toBe('store-a')
    expect(fiche.nom).toBe('TRAORÉ')
  })

  it('une quinzième SIM est refusée', () => {
    const fiche = pleine()
    expect(nav.simsDe(fiche)).toHaveLength(nav.MAX_SIMS)
    expect(codeDe(() => appliquer(nav, fiche, { ...AJOUT_S2, simId: `s${nav.MAX_SIMS + 1}` }))).toBe('TROP_DE_SIM')
  })

  // Décision de l'utilisateur du 27 décembre : la limite passe de 10 à 14, le
  // plus haut que tiennent les requêtes que Firestore borne à 30 termes.
  it('quatorze SIM au plus : une fiche pleine tient dans les requêtes bornées à 30 termes', () => {
    expect(nav.MAX_SIMS).toBe(14)
    const avecNumeros = pleine()
    const sims = nav.simsDe(avecNumeros).map((sim, i) => ({ ...sim, numeroAgent: `0709${String(i).padStart(4, '0')}` }))
    const fiche = { ...avecNumeros, sims }
    // Le verrou Oxygen : la fiche et chaque code et numéro, en un `array-contains-any`.
    expect(clesVerrouDe('f1', fiche).length).toBeLessThanOrEqual(30)
    // Les crédits : chaque code et numéro, plus l'ancien `orange`, à côté de `clientId`.
    expect(2 * nav.MAX_SIMS + 1).toBeLessThanOrEqual(MAX_CODES)
  })

  it('modifier une SIM change ses champs, et les miroirs si c\'est la principale', () => {
    const { fiche, avant, apres } = appliquer(nav, troisSim(), {
      action: 'modifier', simId: 'principale', sim: { localite: 'Kossodo' },
    })
    expect(avant.localite).toBe('Sankaryaré')
    expect(apres.localite).toBe('Kossodo')
    expect(fiche.localite).toBe('Kossodo')
    expect(fiche.sims[0].codeAgent).toBe('4082157')
  })

  it('modifier une SIM non principale laisse les miroirs', () => {
    const { fiche } = appliquer(nav, troisSim(), { action: 'modifier', simId: 's3', sim: { codeAgent: '4090099' } })
    expect(fiche.codeAgent).toBe('4082157')
    expect(fiche.sims[2].codeAgent).toBe('4090099')
    expect(fiche.identifiantsAgent).toContain('4090099')
    expect(fiche.identifiantsAgent).not.toContain('4090012')
  })

  it('modifier une SIM inconnue lève SIM_INCONNUE', () => {
    expect(codeDe(() => appliquer(nav, troisSim(), { action: 'modifier', simId: 'nulle-part', sim: {} }))).toBe('SIM_INCONNUE')
  })

  it('modifier une fiche sans sims écrit les champs du haut, sans créer sims', () => {
    const { fiche } = appliquer(nav, UNE_SIM, {
      action: 'modifier', simId: 'principale', sim: { codeAgent: '4082158', agentCommercial: 'KABORÉ Fatim' },
    })
    expect(fiche).not.toHaveProperty('sims')
    expect(fiche).not.toHaveProperty('identifiantsAgent')
    expect(fiche).toMatchObject({ codeAgent: '4082158', orange: '4082158', agentCommercial: 'KABORÉ Fatim', numeroAgent: '07123456' })
  })

  it('une SIM sans code ni numéro lève SIM_SANS_IDENTIFIANT', () => {
    expect(codeDe(() => appliquer(nav, UNE_SIM, {
      ...AJOUT_S2, sim: { codeAgent: ' ', numeroAgent: '', localite: '', agentCommercial: '' },
    }))).toBe('SIM_SANS_IDENTIFIANT')
  })

  it('un code avec des lettres, ou une localité trop longue, lève SIM_INVALIDE', () => {
    expect(codeDe(() => appliquer(nav, UNE_SIM, { ...AJOUT_S2, sim: { ...AJOUT_S2.sim, codeAgent: '40A2311' } }))).toBe('SIM_INVALIDE')
    expect(codeDe(() => appliquer(nav, UNE_SIM, { ...AJOUT_S2, sim: { ...AJOUT_S2.sim, localite: 'x'.repeat(101) } }))).toBe('SIM_INVALIDE')
  })

  it('un code ou un numéro tapé avec des espaces est rangé en chiffres seuls', () => {
    const { apres } = appliquer(nav, UNE_SIM, { ...AJOUT_S2, sim: { ...AJOUT_S2.sim, codeAgent: '4082 311', numeroAgent: '06 45 67 89' } })
    expect(apres).toMatchObject({ codeAgent: '4082311', numeroAgent: '06456789' })
  })

  it('retirer la principale fait de la suivante la principale', () => {
    const { fiche, avant, apres } = appliquer(nav, troisSim(), { action: 'retirer', simId: 'principale' })
    expect(avant.id).toBe('principale')
    expect(apres).toBeNull()
    expect(fiche.sims.map((s) => s.id)).toEqual(['s2', 's3'])
    expect(fiche.codeAgent).toBe('4082311')
    expect(fiche.localite).toBe('Tanghin')
    expect(fiche.identifiantsAgent).toEqual(['4082311', '4090012', '06456789'])
    expect(fiche.registeredStoreId).toBe('store-a')
  })

  it('une fiche revenue à une SIM garde sa liste', () => {
    const deux = appliquer(nav, UNE_SIM, AJOUT_S2).fiche
    const { fiche } = appliquer(nav, deux, { action: 'retirer', simId: 'principale' })
    expect(fiche.sims.map((s) => s.id)).toEqual(['s2'])
    expect(fiche.sims[0].registeredStoreId).toBe('store-b')
  })

  it('retirer la dernière SIM rend fiche null', () => {
    const { fiche, avant } = appliquer(nav, UNE_SIM, { action: 'retirer', simId: 'principale' })
    expect(fiche).toBeNull()
    expect(avant.codeAgent).toBe('4082157')
  })

  it('retirer une SIM inconnue lève SIM_INCONNUE', () => {
    expect(codeDe(() => appliquer(nav, UNE_SIM, { action: 'retirer', simId: 's9' }))).toBe('SIM_INCONNUE')
  })
})

describe('TC-424 — lignes et porteur', () => {
  it('lignesSim donne une ligne par SIM, id = la fiche, sans sims ni identifiantsAgent', () => {
    const lignes = nav.lignesSim([{ id: 'f1', ...troisSim() }])
    expect(lignes).toHaveLength(3)
    const [, l2] = lignes
    expect(l2).toMatchObject({
      id: 'f1', simId: 's2', nbSims: 3, cle: 'f1:s2', nom: 'TRAORÉ',
      codeAgent: '4082311', numeroAgent: '', orange: '4082311', localite: 'Tanghin',
      registeredStoreId: 'store-b', registeredStoreName: 'C2EGF 10YAAR', dateAjout: '02/06/2026',
    })
    expect(l2).not.toHaveProperty('sims')
    expect(l2).not.toHaveProperty('identifiantsAgent')
  })

  it('[TC-424-OX] lignesSim ne recopie jamais le bloc oxygen : la ligne choisie devient le client de l’opération', () => {
    const oxygen = { lecture: { numero: 'B12345678', naissance: '1990-05-14' }, positions: {} }
    for (const ligne of nav.lignesSim([{ id: 'f1', ...troisSim(), oxygen }, { id: 'f2', nom: 'KONE', orange: '7654321', oxygen }])) {
      expect(ligne).not.toHaveProperty('oxygen')
    }
  })

  it('chaque ligne porte la boutique de sa fiche ; la dernière SIM se retire par elle', () => {
    const deux = appliquer(nav, UNE_SIM, AJOUT_S2).fiche
    const lignes = nav.lignesSim([{ id: 'f1', ...deux }])
    expect(lignes.map((l) => l.ficheStoreId)).toEqual(['store-a', 'store-a'])
    expect(lignes.map(nav.boutiqueQuiRetire)).toEqual(['store-a', 'store-b'])

    const seuleS2 = appliquer(nav, deux, { action: 'retirer', simId: 'principale' }).fiche
    const [derniere] = nav.lignesSim([{ id: 'f1', ...seuleS2 }])
    expect(derniere.registeredStoreId).toBe('store-b')
    expect(nav.boutiqueQuiRetire(derniere)).toBe('store-a')
  })

  it('une fiche sans sims donne une ligne qui garde son orange d\'origine', () => {
    const [ligne] = nav.lignesSim([{ id: 'f9', nom: 'ZONGO', prenom: 'Awa', orange: '07 33 21 09' }])
    expect(ligne).toMatchObject({ id: 'f9', simId: 'principale', nbSims: 1, cle: 'f9:principale', orange: '07 33 21 09', numeroAgent: '07 33 21 09' })
  })

  it('porteurDe trouve une SIM non principale, et l\'écarte quand elle est exclue', () => {
    const fiches = [{ id: 'f1', ...troisSim() }, { id: 'f2', ...UNE_SIM, codeAgent: '3981120', numeroAgent: '', orange: '3981120' }]
    expect(nav.porteurDe(fiches, '4090012')).toMatchObject({ fiche: { id: 'f1' }, sim: { id: 's3' } })
    expect(nav.porteurDe(fiches, '4090012', { ficheId: 'f1', simId: 's3' })).toBeNull()
    expect(nav.porteurDe(fiches, '4082311', { ficheId: 'f1', simId: 's3' })).toMatchObject({ sim: { id: 's2' } })
    expect(nav.porteurDe(fiches, '3981120')).toMatchObject({ fiche: { id: 'f2' }, sim: { id: 'principale' } })
    expect(nav.porteurDe(fiches, '')).toBeNull()
  })

  it('porteurDe compare aussi en chiffres seuls via identifiantsAgent', () => {
    const fiches = [{ id: 'f1', ...troisSim() }]
    expect(nav.porteurDe(fiches, '0645 6789')).toMatchObject({ fiche: { id: 'f1' } })
  })

  it('porteurDe lit le vieux champ orange d\'une fiche simple', () => {
    const fiches = [{ id: 'f7', nom: 'A', prenom: 'B', codeAgent: '', numeroAgent: '', orange: '4111111' }]
    expect(nav.porteurDe(fiches, '4111111')).toMatchObject({ fiche: { id: 'f7' } })
  })

  it('porteurDe compare en chiffres seuls sur une fiche simple aussi (sans identifiantsAgent)', () => {
    const fiches = [
      { id: 'f7', nom: 'A', prenom: 'B', codeAgent: '4082157', numeroAgent: '' },
      { id: 'f8', nom: 'C', prenom: 'D', orange: '07 33 21 09' },
    ]
    expect(nav.porteurDe(fiches, '4082 157')).toMatchObject({ fiche: { id: 'f7' } })
    expect(nav.porteurDe(fiches, '07332109')).toMatchObject({ fiche: { id: 'f8' } })
  })

  it('trouverFicheAgent trouve une fiche par le code de sa deuxième SIM, sauf la fiche exclue', () => {
    const fiches = [{ id: 'f1', ...troisSim() }]
    expect(trouverFicheAgent(fiches, '4082311')?.id).toBe('f1')
    expect(trouverFicheAgent(fiches, '4082311', 'f1')).toBeNull()
  })

  it('nouvelIdSim tire des identifiants distincts', () => {
    expect(nav.nouvelIdSim()).not.toBe(nav.nouvelIdSim())
  })
})

const CAS_COMMUNS = [
  ['ajouter sur une fiche simple', () => UNE_SIM, AJOUT_S2],
  ['ajouter au-delà de la limite', pleine, { ...AJOUT_S2, simId: 's99' }],
  ['modifier la principale', troisSim, { action: 'modifier', simId: 'principale', sim: { localite: 'Kossodo', codeAgent: '4082160' } }],
  ['modifier une fiche simple', () => UNE_SIM, { action: 'modifier', simId: 'principale', sim: { numeroAgent: '' } }],
  ['modifier une SIM inconnue', troisSim, { action: 'modifier', simId: 'x', sim: {} }],
  ['retirer la principale', troisSim, { action: 'retirer', simId: 'principale' }],
  ['retirer la dernière', () => UNE_SIM, { action: 'retirer', simId: 'principale' }],
  ['SIM sans identifiant', () => UNE_SIM, { ...AJOUT_S2, sim: { codeAgent: '', numeroAgent: '' } }],
  ['SIM invalide', () => UNE_SIM, { ...AJOUT_S2, sim: { codeAgent: '12-34' } }],
  ['fiche d\'avant la séparation', () => ({ nom: 'X', prenom: 'Y', orange: '07123456', registeredStoreId: 'a', registeredStoreName: 'A' }), AJOUT_S2],
]

describe('TC-424 — le serveur et le navigateur rendent la même chose', () => {
  it.each(CAS_COMMUNS)('%s', (_nom, fiche, geste) => {
    const essai = (module) => {
      try {
        return appliquer(module, fiche(), geste)
      } catch (erreur) {
        return { code: erreur.code }
      }
    }
    expect(essai(serveur)).toEqual(essai(nav))
  })

  it('les constantes sont les mêmes', () => {
    expect(serveur.MAX_SIMS).toBe(nav.MAX_SIMS)
    expect(serveur.ID_SIM_PRINCIPALE).toBe(nav.ID_SIM_PRINCIPALE)
    expect(serveur.identifiantsAgentDe(nav.simsDe(troisSim()))).toEqual(nav.identifiantsAgentDe(nav.simsDe(troisSim())))
  })
})

// Le déplacement (spec 2026-12-06) : les deux modules rendent la même chose.
const ALI = Object.freeze({ nom: 'KONÉ', prenom: 'Ali', codeAgent: '3981120', numeroAgent: '', orange: '3981120', registeredStoreId: 'store-b', registeredStoreName: 'B' })
const DEPLACEMENTS = [
  ['déplacer la SIM 2 vers une fiche simple', troisSim, () => ALI, { simId: 'n1', sourceSimId: 's2', sim: {}, dateAjout: '06/12/2026' }],
  ['déplacer la seule SIM d’une fiche d’avant la séparation', () => ({ nom: 'X', prenom: 'Y', orange: '07123456' }), () => ALI, { simId: 'n1', sourceSimId: 'principale', sim: { localite: 'Pissy' }, dateAjout: '06/12/2026' }],
  ['déplacer vers une fiche pleine', troisSim, pleine, { simId: 'n1', sourceSimId: 's2', sim: {}, dateAjout: '06/12/2026' }],
  ['déplacer une SIM absente de la source', troisSim, () => ALI, { simId: 'n1', sourceSimId: 'x', sim: {}, dateAjout: '06/12/2026' }],
  ['déplacer une vieille SIM écrite avec des tirets', () => ({ nom: 'X', prenom: 'Y', orange: '70-12-34-56' }), () => ALI, { simId: 'n1', sourceSimId: 'principale', sim: {}, dateAjout: '06/12/2026' }],
]

describe('TC-424 — deplacerSim : le serveur et le navigateur rendent la même chose', () => {
  it.each(DEPLACEMENTS)('%s', (_nom, source, cible, geste) => {
    const essai = (module) => {
      try {
        return module.deplacerSim(source(), cible(), geste, { boutique: BOUTIQUE })
      } catch (erreur) {
        return { code: erreur.code }
      }
    }
    expect(essai(serveur)).toEqual(essai(nav))
  })
})

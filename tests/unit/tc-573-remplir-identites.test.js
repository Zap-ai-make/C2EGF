/**
 * TC-573 — Le remplissage du répertoire des numéros d'identité
 *   (`scripts/remplirIdentitesClients.mjs`), partie sans base.
 *
 * Spec : docs/superpowers/specs/2026-12-23-verifier-mon-compte-design.md §6.6,
 * §6.10 : lancé une fois par l'utilisateur, après le déploiement du
 * déclencheur, AVANT de prévenir Oxygen. Il lit l'annuaire (64 lectures) et
 * n'écrit qu'en `arrayUnion` : il n'écrase jamais ce que le déclencheur a écrit.
 */

import { describe, it, expect } from 'vitest'
import { compterBlocsOxygen, ecrireIdentites, rapportIdentites, repertoireDepuisTranches } from '../../scripts/lib/identitesClients.mjs'

const tranche = (entrees) => ({ entrees })

const TRANCHES = [
  tranche({
    f1: { nom: 'A', numeroIdentite: 'b 1234-5678' },
    f2: { nom: 'B', numeroIdentite: 'NEANT' },
    f3: { nom: 'C', numeroIdentite: 'PAS DE CNIB' },
  }),
  tranche({
    f4: { nom: 'D', numeroIdentite: 'B12345678', oxygen: { lecture: { numero: 'B12345678' } } },
    f5: { nom: 'E', numeroIdentite: 'pas-de-cnib' },
    f6: { nom: 'F', numeroIdentite: 'PASDECNIB' },
    f7: { nom: 'G' },
  }),
]

describe('TC-573 — le répertoire, depuis l’annuaire', () => {
  it('[TC-573-01] les numéros normalisés et leurs fiches ; le remplissage évident n’est pas gardé', () => {
    const repertoire = repertoireDepuisTranches(TRANCHES)
    expect(Object.fromEntries(repertoire)).toEqual({
      B12345678: ['f1', 'f4'],
      PASDECNIB: ['f3', 'f5', 'f6'],
    })
  })

  it('[TC-573-02] le rapport : numéros, écritures, remplissage', () => {
    expect(rapportIdentites(repertoireDepuisTranches(TRANCHES), TRANCHES)).toEqual({
      fiches: 7,
      numeros: 2,
      ecritures: 2,
      remplissage: [{ cle: 'PASDECNIB', fiches: 3 }],
    })
  })

  it('[TC-573-04] les blocs oxygen se comptent sur les FICHES, pas sur l’annuaire', async () => {
    const requetes = []
    const db = {
      collection: (nom) => ({
        orderBy: (champ) => ({
          limit: (n) => ({ get: async () => { requetes.push({ nom, champ, n }); return { size: 2 } } }),
        }),
      }),
    }
    expect(await compterBlocsOxygen(db)).toBe(2)
    expect(requetes).toEqual([{ nom: 'globalClients', champ: 'oxygen', n: 1000 }])
  })

  it('[TC-573-03] l’écriture : la marque « complet » effacée d’abord, posée en dernier ; arrayUnion seulement, par lots de 400', async () => {
    const appels = []
    const lots = []
    const marques = []
    const db = {
      doc: (chemin) => ({
        chemin,
        delete: async () => { marques.push(['effacee', chemin, lots.length]) },
        set: async (donnees) => { marques.push(['posee', chemin, lots.length, donnees.complet]) },
      }),
      batch: () => {
        const lot = []
        lots.push(lot)
        return {
          set: (ref, donnees, options) => { lot.push(ref.chemin); appels.push({ chemin: ref.chemin, donnees, options }) },
          commit: async () => {},
        }
      },
    }
    const FieldValue = { arrayUnion: (...ids) => ({ union: ids }) }
    const repertoire = new Map(Array.from({ length: 850 }, (_, i) => [`B${String(i).padStart(8, '0')}`, [`f${i}`]]))
    expect(await ecrireIdentites(db, FieldValue, repertoire)).toBe(850)
    expect(lots.map((l) => l.length)).toEqual([400, 400, 50])
    expect(appels[0]).toEqual({ chemin: 'identitesClients/B00000000', donnees: { fiches: { union: ['f0'] } }, options: { merge: true } })
    // Effacée avant le premier lot, posée après le dernier : un remplissage
    // interrompu laisse le répertoire marqué incomplet, et personne vérifié.
    expect(marques).toEqual([['effacee', 'identitesClients/_etat', 0], ['posee', 'identitesClients/_etat', 3, true]])
  })
})

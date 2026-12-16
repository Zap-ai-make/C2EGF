/**
 * TC-473 — `deposer` est borné en volume, avant toute lecture
 * (audit du 14 décembre, SEC-20).
 *
 * La page du téléphone est publique (décision du 13 décembre) : chaque jeton
 * bien formé coûtait une lecture, et `maxInstances: 1` ne bornait que les
 * appels simultanés. Une seule instance, donc un compteur en mémoire suffit :
 * au-delà de la limite, le refus tombe sans lire la base.
 *
 * Une base simulée compte les transactions : au-delà de la limite, aucune ne part.
 */

import { describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { creerLimiteurDepots, positionParTelephoneHandler } from '../../functions/src/boutiques/positionParTelephone.js'

const JETON = 'AAAAAAAAAAAAAAAAAAAAAA'
const ICI = { lat: 12.371431, lng: -1.519712, precisionM: 8 }

function monter(limiteur) {
  let transactions = 0
  let ms = Date.UTC(2026, 11, 15, 9, 0)
  const db = { doc: () => ({}), runTransaction: async () => { transactions += 1; return { ok: true } } }
  const deposer = (jeton = JETON) => positionParTelephoneHandler(
    { auth: null, data: { action: 'deposer', jeton, position: ICI } },
    { db, Timestamp, maintenant: () => ms, limiteur },
  ).then(() => 'ok', (e) => e.code)
  return { deposer, transactions: () => transactions, avancer: (n) => { ms += n } }
}

describe('TC-473 — le volume de `deposer`', () => {
  it('[TC-473-01] au-delà de la limite, refus sans lire la base ; une minute plus tard, ça repasse', async () => {
    const { deposer, transactions, avancer } = monter(creerLimiteurDepots(3, 60_000))
    for (let i = 0; i < 3; i += 1) expect(await deposer()).toBe('ok')
    expect(await deposer()).toBe('TROP_DE_DEPOTS')
    expect(transactions()).toBe(3)

    avancer(60_001)
    expect(await deposer()).toBe('ok')
    expect(transactions()).toBe(4)
  })

  it('[TC-473-02] un jeton mal formé est refusé avant, et ne compte pas', async () => {
    const { deposer, transactions } = monter(creerLimiteurDepots(1, 60_000))
    expect(await deposer('pas-un-jeton')).toBe('JETON_INVALIDE')
    expect(await deposer()).toBe('ok')
    expect(transactions()).toBe(1)
  })

  // Relecture du lot E4, mineur 8 : TC-458 a maintenant son propre limiteur ;
  // le branchement de celui du module se vérifie ici.
  it('[TC-473-03] sans limiteur donné, le handler applique celui du module : 30 dépôts par minute', async () => {
    const { deposer, transactions } = monter(undefined)
    for (let i = 0; i < 30; i += 1) expect(await deposer()).toBe('ok')
    expect(await deposer()).toBe('TROP_DE_DEPOTS')
    expect(transactions()).toBe(30)
  })
})

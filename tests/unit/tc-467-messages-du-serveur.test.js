import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * TC-467 — Un refus du serveur s'affiche sans « [400] », à la source
 * (audit du 14 décembre, UI-05).
 *
 * Le SDK Firebase ajoute le statut HTTP au message de toute erreur d'une
 * callable : la caissière lisait « Numéro dealer Orange : 8 chiffres. [400] ».
 * Le suffixe n'était retiré qu'en aval, par la file d'envoi. Les enveloppes le
 * retirent maintenant elles-mêmes, et gardent le code, dont la file a besoin.
 */

const appel = vi.fn()
vi.mock('firebase/functions', () => ({ httpsCallable: () => appel }))
vi.mock('../../src/config/firebase', () => ({ functions: {} }))

const { messageServeur, erreurCallable } = await import('../../src/services/erreurCallable.js')
const { runStoreTransactionCommand } = await import('../../src/services/storeTransactionCommandService.js')
const { executerCommandeSim } = await import('../../src/services/simService.js')
const { addTransactionPayment, addTransactionRefund } = await import('../../src/services/settlementService.js')

beforeEach(() => appel.mockReset())

const refus = (message, details) => Object.assign(new Error(message), { code: 'functions/failed-precondition', ...(details ? { details } : {}) })

describe('TC-467 — le message', () => {
  it('[TC-467-01] le statut HTTP en fin de message disparaît', () => {
    expect(messageServeur(refus('Numéro dealer Orange : 8 chiffres. [400]'), 'Repli.')).toBe('Numéro dealer Orange : 8 chiffres.')
    expect(messageServeur(refus('Cette demande a déjà été acceptée. [409]'), 'Repli.')).toBe('Cette demande a déjà été acceptée.')
  })

  it('[TC-467-02] sans réseau, la phrase de la caisse ; un délai dépassé, en français', () => {
    expect(messageServeur(Object.assign(new Error('internal [0]'), { code: 'functions/internal' }), 'Repli.')).toBe('Cette opération demande une connexion internet.')
    expect(messageServeur(Object.assign(new Error('deadline-exceeded'), { code: 'functions/deadline-exceeded' }), 'Repli.'))
      .toBe('Le serveur n’a pas répondu à temps. Réessayez.')
  })

  it('[TC-467-03] sans message, le repli ; un crochet au milieu reste', () => {
    expect(messageServeur({}, 'Repli.')).toBe('Repli.')
    expect(messageServeur(refus('Code [A] refusé.'), 'Repli.')).toBe('Code [A] refusé.')
  })

  it('[TC-467-04] l’erreur garde le code métier, à défaut celui du SDK', () => {
    expect(erreurCallable(refus('Non. [400]', { code: 'SIM_DEJA_PRISE' }), 'Repli.')).toMatchObject({ message: 'Non.', code: 'SIM_DEJA_PRISE' })
    expect(erreurCallable(Object.assign(new Error('internal [0]'), { code: 'functions/internal' }), 'Repli.').code).toBe('functions/internal')
  })
})

describe('TC-467 — les enveloppes', () => {
  it('[TC-467-05] storeTransactionCommand, commandeSim, et les deux règlements', async () => {
    const refusDuServeur = () => refus('Stock insuffisant. [400]', { code: 'INSUFFICIENT_STORE_BALANCE' })
    const attendu = { message: 'Stock insuffisant.', code: 'INSUFFICIENT_STORE_BALANCE' }

    appel.mockRejectedValueOnce(refusDuServeur())
    await expect(runStoreTransactionCommand({ action: 'add' })).rejects.toMatchObject(attendu)
    appel.mockRejectedValueOnce(refusDuServeur())
    await expect(executerCommandeSim({ action: 'ajouter' })).rejects.toMatchObject(attendu)
    appel.mockRejectedValueOnce(refusDuServeur())
    await expect(addTransactionPayment({ draftId: 'd', amount: 1, paymentMethod: 'Cash', idempotencyKey: 'k' })).rejects.toMatchObject(attendu)
    appel.mockRejectedValueOnce(refusDuServeur())
    await expect(addTransactionRefund({ draftId: 'd', amount: 1, paymentMethod: 'Cash', idempotencyKey: 'k' })).rejects.toMatchObject(attendu)
  })

  it('[TC-467-06] une panne des règlements reste une panne pour la file : son code ne change pas', async () => {
    appel.mockRejectedValueOnce(Object.assign(new Error('internal [0]'), { code: 'functions/internal' }))
    await expect(addTransactionPayment({ draftId: 'd', amount: 1, paymentMethod: 'Cash', idempotencyKey: 'k' }))
      .rejects.toMatchObject({ code: 'functions/internal', message: 'Cette opération demande une connexion internet.' })
  })
})

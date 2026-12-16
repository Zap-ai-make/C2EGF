import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * TC-462 — Un règlement parti en retard garde le jour où il a eu lieu
 * (audit du 14 décembre, BUG-13 ; décision G4 n° 3).
 *
 * La file passe `ageMs` au service, et le serveur l'accepte
 * (`instantDeLaCaisse`). Le service le perdait en route : TC-353 simulait le
 * service, il voyait `ageMs` arriver, jamais sa perte. Ici, rien n'est simulé
 * entre le service et `httpsCallable`.
 */

const appel = vi.fn()
// Un tableau, pas un `vi.fn` : les callables sont nommées à l'import, et la
// configuration efface les appels enregistrés avant chaque test.
const nommees = []
vi.mock('firebase/functions', () => ({ httpsCallable: (_f, nom) => { nommees.push(nom); return (...a) => appel(nom, ...a) } }))
vi.mock('../../src/config/firebase', () => ({ functions: {} }))

const { addTransactionPayment } = await import('../../src/services/settlementService.js')

const BASE = { draftId: 'd1', amount: 5000, paymentMethod: 'Cash', idempotencyKey: 'k1' }

beforeEach(() => {
  appel.mockReset().mockResolvedValue({ data: { success: true } })
})

describe('TC-462 — l’âge d’un règlement', () => {
  it('[TC-462-01] l’âge donné par la file part avec le règlement', async () => {
    await addTransactionPayment({ ...BASE, ageMs: 14 * 3_600_000 })
    expect(nommees).toContain('addTransactionPayment')
    expect(appel).toHaveBeenCalledWith('addTransactionPayment', { ...BASE, ageMs: 14 * 3_600_000 })
  })

  it('[TC-462-02] sans âge, ou un âge qui n’est pas un entier sûr, rien n’est envoyé (le serveur refuse une clé vide)', async () => {
    for (const ageMs of [undefined, null, 1.5, Number.NaN, '3600000']) {
      appel.mockClear()
      await addTransactionPayment({ ...BASE, ageMs })
      expect(appel).toHaveBeenCalledWith('addTransactionPayment', BASE)
    }
  })
})

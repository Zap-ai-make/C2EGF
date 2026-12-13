import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * TC-460 — Le service de la mesure par téléphone (spec 2026-12-13,
 * relecture finale I-1, m-2, m-7).
 *
 * Le téléphone et le PC affichent le message de l'erreur tel quel : sans
 * réseau, le SDK dit « internal [0] », et il ajoute le statut HTTP à tout
 * refus (« … [400] »). Ce n'est pas une phrase pour un gérant.
 */

const appel = vi.fn()
const nommee = vi.fn()
vi.mock('firebase/functions', () => ({ httpsCallable: (_f, nom) => { nommee(nom); return appel } }))
let ecoute
vi.mock('firebase/firestore', () => ({
  doc: (_db, ...chemin) => chemin.join('/'),
  onSnapshot: (ref, surDonnees, surErreur) => { ecoute = { ref, surDonnees, surErreur }; return () => {} },
}))
vi.mock('../../src/config/firebase', () => ({ db: {}, functions: {} }))

const {
  ouvrirMesureTelephone, deposerMesureTelephone, fermerMesureTelephone, ecouterMesureTelephone,
} = await import('../../src/services/positionTelephoneService.js')

const JETON = 'MDEyMzQ1Njc4OWFiY2RlZg'

beforeEach(() => {
  appel.mockReset()
  nommee.mockReset()
  ecoute = null
})

describe('TC-460 — le service de la mesure par téléphone', () => {
  it('[TC-460-01] sans réseau : une phrase, pas « internal [0] » ; le code reste', async () => {
    appel.mockRejectedValue(Object.assign(new Error('internal [0]'), { code: 'functions/internal' }))
    await expect(deposerMesureTelephone(JETON, { lat: 12.37, lng: -1.52 })).rejects.toMatchObject({
      message: 'Cette opération demande une connexion internet.',
      code: 'functions/internal',
    })
    await expect(ouvrirMesureTelephone()).rejects.toMatchObject({ message: 'Cette opération demande une connexion internet.' })
  })

  it('[TC-460-02] un refus du serveur garde sa phrase, sans le statut HTTP', async () => {
    appel.mockRejectedValue(Object.assign(
      new Error('Ce QR code n’est plus valable. Recommencez depuis le PC. [400]'),
      { code: 'functions/failed-precondition', details: { code: 'JETON_INVALIDE' } },
    ))
    await expect(deposerMesureTelephone(JETON, { lat: 12.37, lng: -1.52 })).rejects.toMatchObject({
      message: 'Ce QR code n’est plus valable. Recommencez depuis le PC.',
      code: 'JETON_INVALIDE',
    })
  })

  it('[TC-460-03] fermer : l’action « fermer » sur le jeton', async () => {
    appel.mockResolvedValue({ data: { ok: true } })
    await fermerMesureTelephone(JETON)
    expect(nommee).toHaveBeenCalledWith('positionParTelephone')
    expect(appel).toHaveBeenCalledWith({ action: 'fermer', jeton: JETON })
  })

  it('[TC-460-04] l’écoute du jeton : le point déposé, puis une écoute refusée le dit', () => {
    const rappel = vi.fn()
    const surErreur = vi.fn()
    ecouterMesureTelephone(JETON, rappel, surErreur)
    expect(ecoute.ref).toBe(`jetonsPosition/${JETON}`)
    ecoute.surDonnees({ data: () => ({ etat: 'attente' }) })
    expect(rappel).not.toHaveBeenCalled()
    ecoute.surDonnees({ data: () => ({ etat: 'deposee', position: { lat: 12.37, lng: -1.52 } }) })
    expect(rappel).toHaveBeenCalledWith({ lat: 12.37, lng: -1.52 })
    ecoute.surErreur(new Error('permission-denied'))
    expect(surErreur).toHaveBeenCalledTimes(1)
  })
})

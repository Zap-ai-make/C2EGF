// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { demandeDeCredits } from '../../src/utils/creditsReseau.js'
// Simulé pour toute la suite dans `tests/setup.js` : aucun test ne parle à un vrai callable.
import { chargerCreditsReseau } from '../../src/services/creditsReseauService.js'
import { useCreditsReseau, oublierCreditsReseau } from '../../src/hooks/useCreditsReseau.js'

/**
 * TC-496 — La demande de crédits que l'écran envoie au serveur.
 *
 * La recherche passe PAR LA FICHE (spec 2026-12-15-credits-reseau) : toutes les
 * SIM d'une personne y sont, donc un crédit pris avec la SIM A remonte quand
 * elle se présente avec la SIM B. Le formulaire reçoit une ligne par SIM
 * (`lignesSim`) : les codes de la fiche sont ceux de toutes ses lignes.
 */

const LIGNES = [
  { id: 'f1', cle: 'f1:principale', nom: 'TRAORE', prenom: 'Moussa', codeAgent: '4082311', numeroAgent: '70112233', orange: '4082311' },
  { id: 'f1', cle: 'f1:s2', nom: 'TRAORE', prenom: 'Moussa', codeAgent: '5123456', numeroAgent: ' 76 00 11 22 ', orange: '5123456' },
  { id: 'f2', cle: 'f2:principale', nom: 'OUEDRAOGO', prenom: 'Salif', codeAgent: '6000000', numeroAgent: '', orange: '6000000' },
]

describe('TC-496 — la demande de crédits', () => {
  it('[TC-496-01] une fiche à deux SIM : la fiche et les codes de toutes ses SIM, quelle que soit la ligne choisie', () => {
    const parLaPremiere = demandeDeCredits({ client: LIGNES[0], lignes: LIGNES })
    const parLaSeconde = demandeDeCredits({ client: LIGNES[1], lignes: LIGNES })

    expect(parLaPremiere).toEqual({
      cle: expect.any(String),
      clientId: 'f1',
      // « 76 00 11 22 » part aussi en chiffres seuls : une non terminée prise
      // sans fiche a pu l'écrire sans espaces.
      codes: ['4082311', '5123456', '70112233', '76 00 11 22', '76001122'],
    })
    expect(parLaSeconde).toEqual(parLaPremiere)
  })

  it('[TC-496-06] un code tapé avec des espaces part aussi en chiffres seuls', () => {
    expect(demandeDeCredits({ client: { isManual: true, orange: '4082 311' }, lignes: LIGNES }).codes)
      .toEqual(['4082 311', '4082311'])
  })

  it('[TC-496-07] au-delà de 29, les codes tels qu’écrits passent avant leurs variantes', () => {
    const espaces = Array.from({ length: 15 }, (_, i) => ({
      id: 'f8', codeAgent: `40 ${String(10000 + i)}`, numeroAgent: `70 ${String(100000 + i)}`, orange: '',
    }))
    const demande = demandeDeCredits({ client: espaces[0], lignes: espaces })

    expect(demande.codes).toHaveLength(29)
    // Les 30 codes écrits ne tiennent pas tous : ce sont eux qui remplissent
    // la demande, aucune variante n'y entre.
    expect(demande.codes.every((code) => code.includes(' '))).toBe(true)
  })

  it('[TC-496-02] un code tapé sans fiche : ce code seul, sans fiche', () => {
    expect(demandeDeCredits({ client: { isManual: true, orange: '4082311' }, lignes: LIGNES })).toEqual({
      cle: expect.any(String),
      codes: ['4082311'],
    })
  })

  it('[TC-496-03] rien à demander : pas de client, code trop court, nom tapé', () => {
    expect(demandeDeCredits({ client: null, lignes: LIGNES })).toBeNull()
    expect(demandeDeCredits({ client: { isManual: true, orange: '408231' }, lignes: LIGNES })).toBeNull()
    expect(demandeDeCredits({ client: { isManual: true, orange: 'traore' }, lignes: LIGNES })).toBeNull()
  })

  it('[TC-496-04] jamais plus de 29 codes, et jamais un code que le serveur refuserait', () => {
    const beaucoup = Array.from({ length: 20 }, (_, i) => ({
      id: 'f9', codeAgent: String(4000000 + i), numeroAgent: String(70000000 + i), orange: String(4000000 + i),
    }))
    beaucoup.push({ id: 'f9', codeAgent: 'ABC', numeroAgent: '', orange: '' })

    const demande = demandeDeCredits({ client: beaucoup[0], lignes: beaucoup })
    expect(demande.codes).toHaveLength(29)
    expect(demande.codes).not.toContain('ABC')
  })

  it('[TC-496-05] deux demandes différentes n’ont pas la même clé', () => {
    const f1 = demandeDeCredits({ client: LIGNES[0], lignes: LIGNES })
    const f2 = demandeDeCredits({ client: LIGNES[2], lignes: LIGNES })
    const manuel = demandeDeCredits({ client: { isManual: true, orange: '6000000' }, lignes: LIGNES })
    expect(new Set([f1.cle, f2.cle, manuel.cle]).size).toBe(3)
  })
})

/**
 * Le hook : la demande part en fond, une fois la saisie posée, et sa réponse
 * est gardée une minute. Il ne bloque rien ; il dit seulement ce qu'il sait.
 */
describe('TC-496 — le hook useCreditsReseau', () => {
  const F1 = { cle: 'f1|4082311', clientId: 'f1', codes: ['4082311'] }
  const F2 = { cle: 'f2|6000000', clientId: 'f2', codes: ['6000000'] }
  const CREDITS = [{ storeId: 'b', storeName: 'Tanghin', reste: 25000, nombre: 1, ici: false }]
  let enLigne = true

  beforeEach(() => {
    enLigne = true
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => enLigne })
    oublierCreditsReseau()
    vi.mocked(chargerCreditsReseau).mockReset()
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0 })
  })

  afterEach(() => { enLigne = true })

  it('[TC-496-10] pas de demande : rien, et aucun appel', async () => {
    const { result } = renderHook(() => useCreditsReseau(null))
    expect(result.current.etat).toBe('rien')
    await new Promise((r) => setTimeout(r, 450))
    expect(chargerCreditsReseau).not.toHaveBeenCalled()
  })

  it('[TC-496-11] des crédits : la fiche et ses codes partent, sans la clé', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: CREDITS, total: 25000 })
    const { result } = renderHook(() => useCreditsReseau(F1))

    await waitFor(() => expect(result.current.etat).toBe('credits'))
    expect(result.current.credits).toEqual(CREDITS)
    expect(result.current.total).toBe(25000)
    expect(chargerCreditsReseau).toHaveBeenCalledWith({ clientId: 'f1', codes: ['4082311'] })
  })

  it('[TC-496-12] une réponse vide : rien à dire', async () => {
    const { result } = renderHook(() => useCreditsReseau(F1))
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.etat).toBe('rien'))
  })

  // Décision de l'utilisateur (2026-12-16) : hors ligne, l'écran reste comme
  // avant, sans alerte ni message.
  it('[TC-496-13] hors ligne : rien, aucun appel ; le réseau revenu, l’appel part', async () => {
    enLigne = false
    const { result } = renderHook(() => useCreditsReseau(F1))
    // `badge` : le badge de remboursement du jour (spec 2026-12-18-statistiques-client), aucun ici.
    expect(result.current).toEqual({ etat: 'rien', credits: [], total: 0, badge: null })
    await new Promise((r) => setTimeout(r, 450))
    expect(result.current.etat).toBe('rien')
    expect(chargerCreditsReseau).not.toHaveBeenCalled()

    enLigne = true
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
  })

  it('[TC-496-14] un échec du serveur : non vérifié', async () => {
    vi.mocked(chargerCreditsReseau).mockRejectedValue(new Error('Données invalides.'))
    const { result } = renderHook(() => useCreditsReseau(F1))
    await waitFor(() => expect(result.current.etat).toBe('non-verifie'))
  })

  it('[TC-496-20] hors ligne, un crédit appris il y a moins d’une minute reste affiché', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: CREDITS, total: 25000 })
    const premier = renderHook(() => useCreditsReseau(F1))
    await waitFor(() => expect(premier.result.current.etat).toBe('credits'))
    premier.unmount()

    enLigne = false
    const second = renderHook(() => useCreditsReseau({ ...F1 }))
    expect(second.result.current).toMatchObject({ etat: 'credits', total: 25000 })
  })

  it('[TC-496-21] une réponse de plus d’une minute ne s’affiche plus : un nouvel appel part', async () => {
    const debut = Date.now()
    const horloge = vi.spyOn(Date, 'now').mockReturnValue(debut)
    try {
      vi.mocked(chargerCreditsReseau).mockResolvedValueOnce({ credits: CREDITS, total: 25000 })
      const premier = renderHook(() => useCreditsReseau(F1))
      await waitFor(() => expect(premier.result.current.etat).toBe('credits'))
      premier.unmount()

      horloge.mockReturnValue(debut + 61_000)
      vi.mocked(chargerCreditsReseau).mockImplementation(() => new Promise(() => {}))
      const second = renderHook(() => useCreditsReseau({ ...F1 }))
      expect(second.result.current.etat).not.toBe('credits')
      await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(2))
    } finally {
      horloge.mockRestore()
    }
  })

  it('[TC-496-22] entre un échec et une réponse plus récente du même client, la plus récente gagne', async () => {
    vi.mocked(chargerCreditsReseau).mockRejectedValueOnce(new Error('Service temporairement indisponible.'))
    const caisse = renderHook(({ demande }) => useCreditsReseau(demande), { initialProps: { demande: F1 } })
    await waitFor(() => expect(caisse.result.current.etat).toBe('non-verifie'))

    // Un autre formulaire du même poste obtient la réponse juste après.
    vi.mocked(chargerCreditsReseau).mockResolvedValueOnce({ credits: CREDITS, total: 25000 })
    const autre = renderHook(() => useCreditsReseau({ ...F1 }))
    await waitFor(() => expect(autre.result.current.etat).toBe('credits'))

    caisse.rerender({ demande: { ...F1 } })
    expect(caisse.result.current.etat).toBe('credits')
  })

  it('[TC-496-15] le même client dans la minute : un seul appel', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: CREDITS, total: 25000 })
    const premier = renderHook(() => useCreditsReseau(F1))
    await waitFor(() => expect(premier.result.current.etat).toBe('credits'))
    premier.unmount()

    const second = renderHook(() => useCreditsReseau({ ...F1 }))
    await waitFor(() => expect(second.result.current.etat).toBe('credits'))
    expect(chargerCreditsReseau).toHaveBeenCalledTimes(1)
  })

  it('[TC-496-16] une réponse arrivée pour le client d’avant est jetée', async () => {
    let rendreF1
    vi.mocked(chargerCreditsReseau).mockImplementation(({ clientId }) => (clientId === 'f1'
      ? new Promise((resolve) => { rendreF1 = resolve })
      : Promise.resolve({ credits: [], total: 0 })))

    const { result, rerender } = renderHook(({ demande }) => useCreditsReseau(demande), { initialProps: { demande: F1 } })
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    rerender({ demande: F2 })
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.etat).toBe('rien'))

    await act(async () => { rendreF1({ credits: CREDITS, total: 25000 }) })
    expect(result.current.etat).toBe('rien')
  })

  it('[TC-496-17] une saisie qui change dans les 400 ms ne fait partir que la dernière', async () => {
    const { rerender } = renderHook(({ demande }) => useCreditsReseau(demande), { initialProps: { demande: F1 } })
    rerender({ demande: F2 })
    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 450))
    expect(chargerCreditsReseau).toHaveBeenCalledTimes(1)
    expect(chargerCreditsReseau).toHaveBeenCalledWith({ clientId: 'f2', codes: ['6000000'] })
  })
})

/**
 * Pendant la vérification, l'écran ne se tait pas longtemps : au-delà d'une
 * seconde et demie, il dit qu'il vérifie. Un silence se lirait « aucun
 * crédit » (relecture de la branche, point important n° 2). En deçà, rien :
 * une ligne qui clignote à chaque client serait du bruit.
 */
describe('TC-496 — la vérification qui tarde', () => {
  const F1 = { cle: 'f1|4082311', clientId: 'f1', codes: ['4082311'] }
  const CREDITS = [{ storeId: 'b', storeName: 'Tanghin', reste: 25000, nombre: 1, ici: false }]

  beforeEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true })
    oublierCreditsReseau()
    vi.mocked(chargerCreditsReseau).mockReset()
  })

  it('[TC-496-18] une réponse rapide ne montre jamais « vérification »', async () => {
    vi.mocked(chargerCreditsReseau).mockResolvedValue({ credits: [], total: 0 })
    const { result } = renderHook(() => useCreditsReseau(F1))
    const etats = new Set()
    await waitFor(() => {
      etats.add(result.current.etat)
      expect(chargerCreditsReseau).toHaveBeenCalledTimes(1)
    })
    await new Promise((r) => setTimeout(r, 1700))
    etats.add(result.current.etat)
    expect(etats.has('verification')).toBe(false)
  })

  it('[TC-496-19] une réponse qui tarde : « vérification » après 1,5 s, puis la réponse', async () => {
    let rendre
    vi.mocked(chargerCreditsReseau).mockImplementation(() => new Promise((resolve) => { rendre = resolve }))
    const { result } = renderHook(() => useCreditsReseau(F1))

    await waitFor(() => expect(chargerCreditsReseau).toHaveBeenCalledTimes(1))
    expect(result.current.etat).toBe('rien')
    await waitFor(() => expect(result.current.etat).toBe('verification'), { timeout: 2500 })

    await act(async () => { rendre({ credits: CREDITS, total: 25000 }) })
    expect(result.current.etat).toBe('credits')
  })
})

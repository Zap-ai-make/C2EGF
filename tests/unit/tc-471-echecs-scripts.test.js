import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { compteurEchecs } from '../../scripts/lib/compteurEchecs.mjs'

/**
 * TC-471 — Les scripts d'administration ne taisent plus leurs échecs
 * (audit du 14 décembre, RES-04).
 *
 * `deleteExistingAccounts.mjs` et `restoreDeletedAccount.mjs` avalaient la
 * suppression ratée d'un profil et l'écriture ratée de leur journal d'audit :
 * le script disait « OK » et sortait en 0.
 */

describe('TC-471 — le compteur d’échecs', () => {
  it('[TC-471-01] un échec est dit, compté, et ne lève pas', async () => {
    const dire = vi.fn()
    const echecs = compteurEchecs(dire)
    await Promise.reject(new Error('PERMISSION_DENIED')).catch(echecs.noter('Profil users/u1 non supprimé'))
    expect(dire).toHaveBeenCalledWith('ÉCHEC — Profil users/u1 non supprimé : PERMISSION_DENIED')
    expect(echecs.nombre()).toBe(1)
  })

  it('[TC-471-02] sans échec, le code de sortie reste 0 ; avec, il vaut 1', () => {
    const sans = compteurEchecs(vi.fn())
    expect(sans.codeDeSortie()).toBe(0)
    const avec = compteurEchecs(vi.fn())
    avec.noter('Journal d’audit non écrit')(new Error('x'))
    expect(avec.codeDeSortie()).toBe(1)
  })

  it('[TC-471-03] les deux scripts n’avalent plus rien en silence', () => {
    for (const script of ['scripts/deleteExistingAccounts.mjs', 'scripts/restoreDeletedAccount.mjs']) {
      const source = readFileSync(script, 'utf8')
      expect(source, script).not.toMatch(/\.catch\(\(\)\s*=>\s*\{\s*\}\)/)
      expect(source, script).toContain('compteurEchecs')
    }
  })
})

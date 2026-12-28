import { useLayoutEffect } from 'react'

/**
 * Les réglages d'écran de l'espace du patron, tant qu'il est ouvert (spec
 * 2026-12-28-patron-instantane §4) : tirer vers le bas ne recharge plus la page,
 * et la coquille va jusqu'aux bords, marges comprises (`.espace-patron`,
 * index.css).
 *
 * ⚠ POSÉS ET RENDUS, PAS ÉCRITS DANS `index.html` : la connexion, les boutiques
 *   et le dealer n'ont pas ces marges ; leur contenu passerait sous l'encoche.
 */
export function useEcranDuTelephone() {
  useLayoutEffect(() => {
    const racine = document.documentElement
    const vue = document.querySelector('meta[name="viewport"]')
    const avant = vue?.content
    racine.classList.add('espace-patron')
    if (vue) vue.content = `${avant}, viewport-fit=cover`
    return () => {
      racine.classList.remove('espace-patron')
      if (vue) vue.content = avant
    }
  }, [])
}

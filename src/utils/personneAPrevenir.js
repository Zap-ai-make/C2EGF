/**
 * personneAPrevenir.js — la personne à prévenir en cas de besoin, telle que la
 * caissière la recopie du dos de la CNIB (contrat Oxygen v11 §14.3).
 *
 * Sur la fiche : `personneAPrevenir: { nom, numero }`, le numéro en 8 chiffres,
 * ou rien. Les règles Firestore (`validPersonneAPrevenir`) tiennent la même forme.
 *
 * ⚠ LE NOM ET LE NUMÉRO, OU AUCUN DES DEUX : à moitié remplie, elle ne vérifie
 *   rien et laisserait croire que c'est fait.
 *
 * PUR : aucun React, aucun Firebase.
 */

import { motsDuNom } from './verificationCompte.js'

export const NOM_A_PREVENIR_MAX = 80

/** Chiffres et séparateurs seulement ; l'indicatif du Burkina, permis, s'en va. */
const FORMAT_SAISI = /^\+?[\d\s\-()./]+$/
const INDICATIF = /^(?:00)?226(?=\d{8}$)/

const huitChiffres = (saisi) => {
  if (!FORMAT_SAISI.test(saisi)) return ''
  const chiffres = saisi.replace(/\D/g, '').replace(INDICATIF, '')
  return chiffres.length === 8 ? chiffres : ''
}

/**
 * @param {{nom?: string, numero?: string}|null|undefined} saisie
 * @returns {{personne: {nom: string, numero: string}|null, erreur: string}}
 *   `personne` à null sans erreur : rien n'est tapé
 */
export function lirePersonneAPrevenir(saisie) {
  const nom = String(saisie?.nom ?? '').replace(/\s+/g, ' ').trim()
  const numero = String(saisie?.numero ?? '').trim()
  const refus = (message) => ({ personne: null, erreur: `Personne à prévenir : ${message}` })
  if (!nom && !numero) return { personne: null, erreur: '' }
  if (!nom || !numero) return refus('le nom et le numéro, les deux.')
  if (nom.length > NOM_A_PREVENIR_MAX || motsDuNom(nom).length === 0) return refus('nom invalide.')
  const chiffres = huitChiffres(numero)
  if (!chiffres) return refus('le numéro doit avoir 8 chiffres.')
  return { personne: { nom, numero: chiffres }, erreur: '' }
}

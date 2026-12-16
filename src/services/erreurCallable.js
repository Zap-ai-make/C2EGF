/**
 * Le refus d'une callable, en phrase pour la caisse (audit du 14 décembre, UI-05).
 *
 * Le SDK Firebase ajoute le statut HTTP à tout message (« … [400] ») : c'est de
 * la tuyauterie. Sans réseau, il dit « internal [0] » ; un délai dépassé, il le
 * dit en anglais. Le code, lui, reste celui du serveur, ou à défaut celui du
 * SDK : la file d'envoi s'en sert pour retenter ou renoncer.
 */

// Le statut 0 : la requête n'a pas abouti.
const SANS_RESEAU = 'internal [0]'

export function messageServeur(error, repli) {
  if (error?.message === SANS_RESEAU) return 'Cette opération demande une connexion internet.'
  if (error?.code === 'functions/deadline-exceeded') return 'Le serveur n’a pas répondu à temps. Réessayez.'
  return String(error?.message || repli).replace(/\s*\[\d+\]$/, '')
}

export function erreurCallable(error, repli) {
  return Object.assign(new Error(messageServeur(error, repli)), { code: error?.details?.code || error?.code || '' })
}

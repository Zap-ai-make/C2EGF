/**
 * Le signal à Oxygen quand une demande se ferme (contrat demande-operation v9,
 * §10). Le CRM prévient le serveur Oxygen, qui réveille le téléphone de
 * l'agent ; le signal ne porte que l'identifiant, l'app relit l'état chez nous
 * par `etatDemande`, qui seul fait foi.
 *
 * L'identité est celle du compte de service sous lequel tourne la function :
 * un jeton d'identité Google pris au serveur de métadonnées, avec l'URL même
 * pour audience. C'est ce que fait `getIdTokenClient` de google-auth-library,
 * sans dépendre d'une librairie que seul firebase-admin apporte.
 */

export const URL_SIGNAL = 'https://flwbscqezuhmshjnrakr.supabase.co/functions/v1/liaison'
export const DELAI_SIGNAL_MS = 3000

/**
 * Le code d'un échec du réseau (`fetch failed` porte `cause.code` :
 * ECONNREFUSED, ENOTFOUND…), pour le journal d'un signal qui n'est pas parti
 * (audit du 14 décembre, RES-02). Seul un code de cette forme passe : jamais
 * le message, qui peut porter une adresse.
 */
export function causeReseau(error) {
  const code = error?.cause?.code
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? { cause: code } : {}
}

const METADONNEES = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity'

function echec(etape, status) {
  return Object.assign(new Error(`Signal Oxygen : ${etape} ${status}`), { statut: status })
}

/**
 * Un seul appel, jamais rejoué, `delaiMs` en tout, jeton compris. Lève quand
 * le jeton ou l'envoi échoue ; c'est à l'appelant de ne pas en souffrir.
 * Sur un projet `demo-*` (émulateurs, tests), rien ne part.
 */
export function signalerDemandeFermee(demandeId, options) {
  return envoyerSignal({ action: 'signal', demande: demandeId }, options)
}

/**
 * Un signal quelconque sur le même canal, avec la même identité : celui d'une
 * demande, ou les SIM d'une liaison (`simsPoussees.js`, contrat liaison-agent
 * §10.6.5). Mêmes règles que `signalerDemandeFermee`.
 */
export async function envoyerSignal(corps, { fetch = globalThis.fetch, projet = process.env.GCLOUD_PROJECT, delaiMs = DELAI_SIGNAL_MS } = {}) {
  if (String(projet || '').startsWith('demo-')) return
  const signal = AbortSignal.timeout(delaiMs)

  const reponseJeton = await fetch(`${METADONNEES}?format=full&audience=${encodeURIComponent(URL_SIGNAL)}`, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal,
  })
  if (!reponseJeton.ok) throw echec('jeton', reponseJeton.status)
  const jeton = await reponseJeton.text()

  const reponse = await fetch(URL_SIGNAL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
    signal,
  })
  if (!reponse.ok) throw echec('envoi', reponse.status)
}

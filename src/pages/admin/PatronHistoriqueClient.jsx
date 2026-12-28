import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, Send } from 'lucide-react'
import { firestoreService } from '../../services/firestore.js'
import { ficheEnMemoire } from '../../services/annuairePatron.js'
import { useHistoriqueClient } from '../../hooks/useHistoriqueClient.js'
import Fraicheur from '../../components/patron/Fraicheur.jsx'
import { champsAgent } from '../../utils/agentFields.js'
import { texteFiche, lienWhatsApp } from '../../utils/ficheWhatsApp.js'
import LigneHistorique from '../../components/clients/LigneHistorique.jsx'
import StatistiquesClient from '../../components/clients/StatistiquesClient.jsx'
import ErrorState from '../../components/ui/ErrorState.jsx'
import LoadMoreButton from '../../components/ui/LoadMoreButton.jsx'

/**
 * L'historique d'un client, toutes boutiques — la page que le patron ouvre
 * pendant l'appel.
 *
 * ⚠ LA FICHE VIENT DE L'ABONNEMENT, PAS DE L'URL NI DE L'ÉTAT DE NAVIGATION.
 *   L'adresse ne porte qu'un identifiant. Passer l'objet par `state` du routeur
 *   le perdrait au rechargement.
 *
 * ⚠ UNE FICHE ÉCOUTÉE, PAS LA BASE (docs/rester-dans-le-quota-gratuit.md
 *   §A2). Cette page s'abonnait aux ~15 700 fiches du réseau pour en afficher
 *   une : 15 679 lectures facturées à chaque ouverture faite après 30 minutes.
 *   `subscribeToClient` écoute le seul document : une lecture, plus une par
 *   modification — et la fiche suit toujours en direct une correction ou une
 *   suppression faite par une boutique (TC-269-18, TC-269-19).
 *
 * ⚠ LA RÉPONSE EST RANGÉE AVEC L'IDENTIFIANT QU'ELLE CONCERNE. Si l'adresse
 *   change sans démonter la page, `ficheRecue` repasse à faux jusqu'à la
 *   réponse pour le nouvel identifiant : l'ancienne fiche ne s'affiche jamais
 *   sous la nouvelle adresse.
 *
 * ⚠ L'ABONNEMENT PERD SES ERREURS SI ON LUI PASSE UNE FONCTION NUE. Il passe
 *   par `normalizeSubscriptionObserver`, qui cherche `callback.onError` — sans
 *   lui, un `permission-denied` ou une coupure finit dans `console.error` et
 *   rien n'atteint l'écran (même piège que `ClientsContext.jsx` et
 *   `PatronClients.jsx`). « Avoir une réponse » et « avoir échoué » restent
 *   donc deux états distincts : les confondre referait le bug que
 *   `PatronClients` a déjà dû corriger — un écran bloqué sur « Chargement… »
 *   pour toujours.
 */
function PatronHistoriqueClient() {
  const { clientId } = useParams()
  const [reponse, setReponse] = useState({ id: null, client: null, erreur: null })

  useEffect(() => {
    const onFiche = (fiche) => setReponse({ id: clientId, client: fiche, erreur: null })
    onFiche.onError = (err) => setReponse({
      id: clientId,
      client: null,
      erreur: err?.message || 'Erreur de chargement.',
    })
    return firestoreService.subscribeToClient(clientId, onFiche)
  }, [clientId])

  // La liste d'où vient le patron tient déjà la fiche : elle s'affiche en
  // attendant la réponse, qui a le dernier mot (corrigée, supprimée, refusée).
  const enMemoire = reponse.id === clientId ? null : ficheEnMemoire(clientId)
  const ficheRecue = reponse.id === clientId || enMemoire !== null
  const ficheErreur = reponse.id === clientId ? reponse.erreur : null
  const client = reponse.id === clientId ? reponse.client : enMemoire

  const { lignes, totaux, statistiques, etat, erreur, encore, gardee, chargerPlus, reessayer } = useHistoriqueClient(clientId, { garder: true })

  const agent = client ? champsAgent(client) : null

  /**
   * ⚠ RONDE DE CORRECTION 1 (R22) — LE LIEN PREND LA MÊME EXPRESSION QUE LE
   *   BLOC DES STATISTIQUES CI-DESSOUS, PAS SA PROPRE CONDITION. Avant ce correctif,
   *   le lien se rendait dès que `client` existait, sans regarder `etat` : en
   *   `inactif`/`chargement`, le message partait en disant « Jamais mesuré —
   *   aucune opération chargée » sur un agent qui en a peut-être 300 ; en
   *   `erreur`, il en envoyait un alors que la lecture a échoué ; et le pire
   *   cas — une `erreur` survenue APRÈS une première page, où le `catch` du
   *   hook ne vide pas `lignes` (`useHistoriqueClient.js:73-83`) — faisait
   *   partir un chiffre que l'écran, lui, ne montre plus du tout. Un bouton qui
   *   apparaît quand la donnée arrive est normal ; un message qui parle quand
   *   l'écran se tait ne l'est pas.
   * ⚠ PAS DE REPLI `'#'` : un lien qui ne mène nulle part se tape, deux fois
   *   parfois (M-7 de cette même ronde). Hors de ces deux états, rien n'est
   *   rendu — voir le JSX plus bas.
   */
  const peutEnvoyerFiche = Boolean(client) && (etat === 'pret' || etat === 'chargementPage')
  const lienFiche = useMemo(
    () => (peutEnvoyerFiche ? lienWhatsApp(texteFiche({ client, lignes, statistiques })) : null),
    [peutEnvoyerFiche, client, lignes, statistiques],
  )

  return (
    <div data-testid="patron-historique-client" className="flex h-full min-h-0 flex-col">
      {ficheErreur ? (
        <div className="px-4 py-6">
          <ErrorState message={ficheErreur} />
          <Link
            to="/admin"
            className="mt-4 inline-flex min-h-11 items-center text-brand-400 underline"
          >
            Retour au tableau
          </Link>
        </div>
      ) : !ficheRecue ? (
        <p className="px-6 py-12 text-center text-ink-muted">Chargement…</p>
      ) : !client ? (
        // ⚠ `ficheRecue` D'ABORD, `client` ENSUITE. Le premier dit « a-t-on une
        //   réponse », le second « la fiche existe-t-elle ». Sans cet ordre,
        //   l'attente de la première réponse se lirait « fiche introuvable »
        //   (TC-269-06).
        <div className="px-6 py-12 text-center">
          <p className="mb-4 font-semibold text-ink">Fiche introuvable.</p>
          <p className="mb-6 text-sm text-ink-muted">
            Cette fiche n'existe plus, ou l'adresse est erronée.
          </p>
          <Link
            to="/admin"
            className="inline-flex min-h-11 items-center text-brand-400 underline"
          >
            Retour au tableau
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-none items-center gap-3 bg-brand-500 px-3 py-3 ordi:grid ordi:grid-cols-[minmax(0,1fr)_auto] ordi:gap-y-1 ordi:bg-canvas ordi:px-(--marge-page)">
            <Link
              to="/admin"
              aria-label="Retour au tableau"
              /* `text-surface`, pas `text-white` : ce lien n'est un rond plein qu'au
                 téléphone. Sur ordinateur, son mot s'écrit sur le fond de la page. */
              className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-white/15 text-surface hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ordi:col-span-2 ordi:flex ordi:w-auto ordi:items-center ordi:gap-1 ordi:justify-self-start ordi:bg-transparent ordi:pr-2 ordi:font-semibold ordi:text-brand-400 ordi:hover:underline ordi:hover:underline-offset-4 ordi:focus-visible:ring-brand-400"
            >
              <ChevronLeft className="h-6 w-6 ordi:h-5 ordi:w-5" aria-hidden="true" />
              <span className="hidden ordi:inline">Retour au tableau</span>
            </Link>
            <div className="min-w-0 ordi:flex ordi:items-baseline ordi:gap-[21px]">
              <p className="truncate font-bold text-white ordi:text-2xl ordi:text-ink">
                {`${client.nom ?? ''} ${client.prenom ?? ''}`.trim() || 'Client'}
              </p>
              <p className="truncate text-xs text-brand-200 tabular-nums ordi:flex-none ordi:text-ink-muted">
                {agent?.codeAgent ? `Code ${agent.codeAgent}` : 'Sans code agent'}
              </p>
            </div>
            {lienFiche && (
              <a
                href={lienFiche}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Envoyer la fiche par WhatsApp"
                className="ml-auto flex h-11 flex-none items-center gap-1.5 rounded-xl bg-success px-3 text-sm font-bold text-white hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ordi:h-12 ordi:px-[21px] ordi:text-base"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Envoyer
              </a>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 ordi:grid ordi:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] ordi:content-start ordi:items-start ordi:gap-x-[21px] ordi:px-(--marge-page) ordi:pb-[34px]">
            {gardee && (
              <div className="mb-2 ordi:col-span-2">
                <Fraicheur enDirect={false} misAJour={gardee.luA} echec={gardee.echec} onReessayer={reessayer} />
              </div>
            )}
            {/* ⚠ RONDE DE CORRECTION 1 (I-1) — PAS DE VERDICT AVANT D'AVOIR
                DEMANDÉ, MÊME MOTIF QUE `HistoriqueClientPanel.jsx:144-150`. Le
                hook démarre à `inactif` puis `chargement`, avec `lignes ===
                []` : une condition qui ne regarderait que `lignes` afficherait
                « Jamais mesuré — Aucune opération chargée » sur un agent qui en
                a peut-être 300, le temps que la première page arrive.
             ⚠ RONDE DE CORRECTION 2 (R17) — `'chargementPage'` EST ADMIS, ET
                CE N'EST PAS LE MÊME CAS. Cet état n'est atteignable qu'APRÈS
                qu'une première page a répondu : il exige un curseur
                (`useHistoriqueClient.js:55`, posé par `charger(id, curseur)`
                lors d'un « Charger plus »). La garantie d'I-1 — ne jamais
                afficher un verdict avant la réponse du serveur — tient donc
                encore : on A une réponse, et le chiffre affiché reste celui de
                cette réponse-là. Le démonter pendant que la page suivante
                arrive ferait clignoter un chiffre déjà valide pour rien.
             ⚠ CETTE CONDITION EST AUSSI CELLE DU LIEN « ENVOYER » CI-DESSUS
                (`peutEnvoyerFiche`, ronde de correction 1, R22) : le message
                ne doit jamais parler quand ce bloc se tait. */}
            {/* ⚠ LES STATISTIQUES PORTENT SUR TOUT L'HISTORIQUE (spec
                2026-12-18-statistiques-client). Elles remplacent « Temps mis
                avant remboursement », qui ne voyait que la page de 50 lignes
                chargée et changeait à chaque « Charger plus ». */}
            {(etat === 'pret' || etat === 'chargementPage') && (
              <StatistiquesClient statistiques={statistiques} parBoutique={totaux?.parBoutique} />
            )}

            {/* Les opérations : à gauche des statistiques sur ordinateur, en dessous
                au téléphone. */}
            <div className="min-w-0">
              {(etat === 'inactif' || etat === 'chargement') && (
                <p className="px-1 py-6 text-center text-ink-muted">Chargement de l'historique…</p>
              )}

              {/* ⚠ RONDE DE CORRECTION 1 (M-5) — `ErrorState` REMPLACE LE BANDEAU
                  MAISON. Deux widgets d'erreur pour la même panne (un bandeau
                  écrit à la main ici, `ErrorState` importé mais utilisé seulement
                  plus haut) n'avaient aucune raison de différer — et `ErrorState`
                  porte déjà son `role="alert"` et son bouton Réessayer. */}
              {etat === 'erreur' && (
                <div className="mb-3">
                  <ErrorState message={erreur} onRetry={reessayer} />
                </div>
              )}

              {/* ⚠ RONDE DE CORRECTION 1 (M-4) — DES `<div>`, PAS UN `<ul>`. Un
                  `<ul>` dont les enfants directs sont des `<div>` (la racine de
                  `LigneHistorique`) n'est, pour un lecteur d'écran, une liste
                  d'AUCUN élément — les `<li>` manquants ne comptent pas comme du
                  contenu de liste. Même choix que `HistoriqueClientPanel.jsx`. */}
              <div className="flex flex-col gap-2 ordi:gap-0 ordi:overflow-hidden ordi:rounded-2xl ordi:bg-surface">
                {lignes.map((ligne) => (
                  <LigneHistorique key={ligne.id} ligne={ligne} />
                ))}
              </div>

              {/* ⚠ RONDE DE CORRECTION 1 (M-5) — `LoadMoreButton` REMPLACE LE
                  BOUTON MAISON. Le bouton écrit à la main n'avait ni `loading` ni
                  `disabled` : le patron pouvait le taper deux fois sans retour
                  visible pendant que la page suivante arrivait déjà.
                  `LoadMoreButton` (`src/components/ui/LoadMoreButton.jsx`) porte
                  les deux, et c'est déjà celui que `HistoriqueClientPanel.jsx`
                  utilise pour le même geste. */}
              {encore && etat !== 'erreur' && (
                <LoadMoreButton loading={etat === 'chargementPage'} onClick={chargerPlus} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default PatronHistoriqueClient

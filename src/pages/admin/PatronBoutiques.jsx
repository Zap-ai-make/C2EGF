import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Phone, Search } from 'lucide-react'
import { listNetworkCaisses, listArgentDehors } from '../../services/dealerService.js'
import { TRI_DEFAUT, trierCaisses, filtrerCaisses } from '../../utils/caissesReseau.js'
import { formatCurrency } from '../../utils/formatCurrency.js'
import { DEALER_NETWORK } from '../../constants/dealerConstants.js'
import ErrorState from '../../components/ui/ErrorState.jsx'
import NouvelleBoutique from '../../components/patron/NouvelleBoutique.jsx'
import BilanReseau from '../../components/patron/BilanReseau.jsx'
import FenetreEnAttente from '../../components/patron/FenetreEnAttente.jsx'
import { aTravaille, bilanDesActives, rienDepuis } from '../../utils/activiteBoutiques.js'

/**
 * L'onglet Boutiques — l'écran d'ouverture du patron (spec
 * 2026-12-21-disposition-patron, maquette validée) : le « Bilan du réseau »,
 * puis la recherche et « Nouvelle boutique » sur une ligne, puis une carte par
 * boutique, toujours par nom. Le patron est âgé et sur téléphone : peu
 * d'éléments, de grands textes, les mots du métier.
 *
 * L'état des 84 boutiques — quatre chiffres par carte, et rien de plus.
 *
 * ⚠ LES DEUX SOURCES SONT INDÉPENDANTES, MAIS PAS SYMÉTRIQUES.
 *   Les caisses (stock, espèces) sont la source PRINCIPALE : sans elles, il n'y
 *   a plus rien d'honnête à montrer — écran d'erreur, bouton Réessayer. Le
 *   crédit et le retrait viennent d'un SECOND appel (la callable d'argent
 *   dehors) : si lui seul échoue, les soldes restent affichés et les deux
 *   cases disent « — ». Un écran à moitié chargé vaut mieux qu'un écran blanc
 *   quand la moitié qui reste est de l'argent.
 *
 * ⚠ UNE LECTURE QUI ÉCHOUE NE DIT JAMAIS « LE RÉSEAU N'A RIEN ».
 *   Ce chantier a déjà corrigé plusieurs fois le même défaut : replier un échec
 *   de lecture sur des zéros (`{ caisses: [], total: 0, ... }`) affiche
 *   « Caisses · 0 FCFA sur 0 » et aucune ligne — le patron lit que ses 84
 *   boutiques ne détiennent rien, alors que la lecture a simplement échoué.
 *   D'où TROIS états pour les caisses, pas deux : chargement, erreur (écran
 *   `ErrorState` avec Réessayer), prêt. Et TROIS états pour l'argent dehors
 *   aussi (ronde de correction 1, I1) — « en vol » (la callable n'a pas encore
 *   répondu) n'est PAS la même chose qu'« en échec » (elle a répondu un refus).
 *   Les confondre affirme une panne pendant les quelques secondes où Cloud Run
 *   se réveille simplement — le défaut inverse de celui du paragraphe
 *   précédent, mais le même principe : ne jamais se prononcer avant d'avoir
 *   fini de demander.
 *
 * ⚠ 84 LIGNES, DONC TRI ET FILTRE — RÉUTILISÉS, PAS RÉÉCRITS.
 *   `caissesReseau.js` les porte déjà pour l'accueil dealer.
 */

/**
 * ⚠ DEUX SÉMANTIQUES OPPOSÉES, SUR LA MÊME LIGNE — NE PAS LES UNIFORMISER.
 *   Stock et espèces viennent du document `networkBalances` d'UNE boutique :
 *   s'il n'existe pas, `listNetworkCaisses` rend `null` (jamais 0) — on ne
 *   SAIT PAS, ce n'est pas une caisse vide. Crédit et retrait viennent de
 *   `parBoutique`, où le serveur ne pousse QUE les boutiques qui ont quelque
 *   chose dehors (`listOutstandingDrafts.js`, `if (row.depots > 0 ||
 *   row.retraits > 0)`) : une boutique absente de cette liste n'a donc RIEN
 *   dehors, un vrai 0. Afficher « Inconnu » sur une absence de crédit cacherait
 *   les boutiques qui ne doivent rien ; afficher « 0 » sur une caisse non lue
 *   ferait croire à une caisse vide qui ne l'est peut-être pas.
 */
const montantCaisse = (v) => (v === null || v === undefined ? 'Inconnu' : formatCurrency(v))

/**
 * Les numéros de la boutique, sous son nom : « Flotte 70 11 22 33 · Dealer
 * 76 44 55 66 » — sans date ni nom de réseau (décision de l'utilisateur,
 * 2026-12-21 : « dealer est suffisant »).
 *
 * ⚠ UN CHANGEMENT RÉCENT RESSORT, PREMIÈRE SAISIE COMPRISE. Le numéro dealer est
 *   celui où les agents envoient leurs unités ; Oxygen retient le premier sans
 *   vérification, et bloque le retrait quand il change jusqu'à ce que le patron
 *   débloque. C'est ici qu'il voit quoi vérifier (constat SEC-14, audit du 18
 *   novembre 2026). La date a quitté l'écran ; l'étiquette « Nouveau numéro »,
 *   sept jours durant, garde l'alerte — un mot, pas la couleur seule (audit du
 *   14 décembre, UI-09, M-11).
 */
const RECENT_MS = 7 * 24 * 3_600_000
const enPaires = (numero) => numero.replace(/(\d{2})(?=\d)/g, '$1 ')
// Le format du serveur (`functions/src/boutiques/numeros.js`) : 8 chiffres.
// Un numéro retouché à la main ne se compose pas — on appellerait un inconnu.
const FORMAT_NUMERO = /^\d{8}$/

/**
 * ⚠ L'APPEL EST UN LIEN `tel:`, PAS UNE ACTION DE L'APPLICATION (spec
 *   2026-12-21-credit-et-tableau-patron §1) : le téléphone ouvre son composeur
 *   et l'application reste ouverte derrière. Le texte des numéros ne change
 *   pas : le rond n'a qu'un nom pour le lecteur d'écran.
 */
function NumerosBoutique({ storeId, numeros }) {
  const { flotte, dealer, modifiesLe } = numeros ?? {}
  if (!flotte && !dealer) {
    return <p data-testid={`numeros-${storeId}`} className="mt-1 text-sm text-ink-muted">Numéros non saisis</p>
  }
  const recent = modifiesLe instanceof Date && Date.now() - modifiesLe.getTime() < RECENT_MS
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <p data-testid={`numeros-${storeId}`} className="flex flex-wrap items-center gap-x-1.5 text-sm tabular-nums text-ink-muted">
        {flotte && <span>{`Flotte ${enPaires(flotte)}`}</span>}
        {flotte && FORMAT_NUMERO.test(flotte) && (
          <a
            href={`tel:${flotte}`}
            aria-label={`Appeler la flotte ${enPaires(flotte)}`}
            data-testid={`appeler-${storeId}`}
            className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-full bg-success-soft text-success focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            <Phone className="h-5 w-5" aria-hidden="true" />
          </a>
        )}
        {dealer && <span>{`${flotte ? ' · ' : ''}Dealer ${enPaires(dealer)}`}</span>}
      </p>
      {recent && (
        <span data-testid={`numero-nouveau-${storeId}`} className="inline-flex rounded-full bg-warn-soft px-2.5 py-0.5 text-[13px] font-bold text-warn">
          Nouveau numéro
        </span>
      )}
    </div>
  )
}

/**
 * Une case d'une carte : la pastille et le mot, puis le montant (maquette validée).
 *
 * Avec `onOuvrir`, toute la case se touche (« › ») : le bouton s'étend sur elle,
 * posé dans le `dd` pour garder un `dl` valide ; il porte un nom entier
 * (« Voir le crédit de C2EGF OUAGA ») et ne change pas le texte du montant.
 */
function Case({ libelle, pastille, children, testId, onOuvrir, nomOuvrir, testIdOuvrir, attenue = false }) {
  return (
    <div className={`relative rounded-xl px-2.5 py-2 ${attenue ? 'bg-surface' : 'bg-canvas'}`}>
      <dt className="flex items-center gap-1.5 text-[13px] text-ink-muted">
        <span className={`h-2 w-2 shrink-0 rounded-full ${pastille}`} aria-hidden="true" />
        {libelle}
        {onOuvrir && <span aria-hidden="true" className="ml-auto text-base font-bold leading-none text-brand-400">›</span>}
      </dt>
      <dd data-testid={testId} className={`mt-0.5 whitespace-nowrap text-base font-extrabold tabular-nums ${attenue ? 'text-ink-muted' : 'text-ink'}`}>
        {children}
        {onOuvrir && (
          <button
            type="button"
            onClick={onOuvrir}
            aria-label={nomOuvrir}
            data-testid={testIdOuvrir}
            className="absolute inset-0 rounded-xl active:bg-brand-100/50 focus-visible:outline-2 focus-visible:outline-brand-400"
          />
        )}
      </dd>
    </div>
  )
}

/**
 * La carte d'une boutique. Avec `rienDepuis`, elle est SANS MOUVEMENT depuis
 * 24 h : bordure pointillée, montants en gris, et l'étiquette qui dit depuis
 * quand (maquette du chantier 6). Ses cases s'ouvrent toujours.
 */
function CarteBoutique({ c, parBoutique, dehorsEnVol, dehorsEnEchec, ouvrir, rienDepuis = null }) {
  const inactive = rienDepuis !== null
  const nom = c.name ?? c.storeId
  const d = parBoutique.get(c.storeId)
  // ⚠ UNE BOUTIQUE ABSENTE DE `parBoutique` DOIT RÉELLEMENT 0, PAS « INCONNU »
  //   (voir `montantCaisse` plus haut) — sauf si la source est en vol ou en
  //   échec : « … » puis « — ».
  const dehorsDe = (cle) => (dehorsEnEchec ? '—' : dehorsEnVol ? '…' : formatCurrency(d?.[cle] ?? 0))
  return (
    <li
      data-testid={`boutique-${c.storeId}`}
      className={`rounded-2xl border px-3.5 py-3 ${inactive ? 'border-dashed border-line bg-canvas' : 'border-line bg-surface'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={`min-w-0 text-[17px] font-extrabold ${inactive ? 'text-ink-muted' : 'text-ink'}`}>{nom}</p>
        {inactive && (
          <span className="inline-flex flex-none whitespace-nowrap rounded-full bg-warn-soft px-2.5 py-0.5 text-[13px] font-bold text-warn">
            {rienDepuis}
          </span>
        )}
      </div>
      <NumerosBoutique storeId={c.storeId} numeros={c.numeros} />
      {/* ⚠ CORRECTION 4 DU BRIEF — PASTILLE, PAS BORDURE, ET TOUJOURS DOUBLÉE
          DU NOM DE L'OPÉRATEUR (index.css:30).
          ⚠ RONDE DE CORRECTION 1 (I3) — LES MONTANTS RESTENT À L'ENCRE : un
          crédit ou un retrait non terminé n'est ni un seuil bas, ni un échec ;
          la pastille n'est qu'un repère. */}
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <Case libelle={`Stock ${DEALER_NETWORK}`} pastille="bg-net-orange" attenue={inactive}>{montantCaisse(c.stock)}</Case>
        <Case libelle="Espèces" pastille="bg-inflow" attenue={inactive}>{montantCaisse(c.liquidite)}</Case>
        {/* Ouvrables même en « … » ou « — » : la fenêtre lit de son côté. */}
        <Case
          libelle="Crédit"
          pastille="bg-brand-400"
          testId={`credit-${c.storeId}`}
          onOuvrir={() => ouvrir(c, 'depot')}
          nomOuvrir={`Voir le crédit de ${nom}`}
          testIdOuvrir={`ouvrir-credit-${c.storeId}`}
          attenue={inactive}
        >
          {dehorsDe('depots')}
        </Case>
        <Case
          libelle="Retraits non payés"
          pastille="bg-outflow"
          testId={`retrait-${c.storeId}`}
          onOuvrir={() => ouvrir(c, 'retrait')}
          nomOuvrir={`Voir les retraits non payés de ${nom}`}
          testIdOuvrir={`ouvrir-retrait-${c.storeId}`}
          attenue={inactive}
        >
          {dehorsDe('retraits')}
        </Case>
      </dl>
    </li>
  )
}

function PatronBoutiques() {
  const [caisses, setCaisses] = useState(null)
  const [caissesErreur, setCaissesErreur] = useState(null)
  const [dehors, setDehors] = useState(null)
  const [dehorsEnEchec, setDehorsEnEchec] = useState(false)
  const [filtre, setFiltre] = useState('')
  // La fenêtre « Crédit » ou « Retraits non payés » ouverte, ou `null`.
  const [fenetre, setFenetre] = useState(null)
  // L'instant où les caisses sont arrivées : la référence des « 24 h ».
  const [luA, setLuA] = useState(null)

  // ⚠ RONDE DE CORRECTION 1 (C2) — UNE RÉFÉRENCE DE MONTAGE PARTAGÉE, PAS UN
  //   DRAPEAU FERMÉ PAR TENTATIVE. La version précédente rouvrait l'effet via
  //   un compteur `tentative`, et le `catch` de l'argent dehors ne faisait que
  //   `setDehorsEnEchec(true)` — rien, nulle part, ne le repassait à `false`.
  //   Après une coupure initiale puis un Réessayer réussi, l'écran continuait
  //   d'afficher « indisponible » et « — » dans les 168 cases crédit/retrait,
  //   alors que `dehors` portait les vrais montants en mémoire : un appel
  //   facturé pour un résultat que l'écran refusait de montrer.
  //   `charger()` est maintenant LE seul endroit qui remet `caissesErreur`,
  //   `dehors` ET `dehorsEnEchec` à zéro avant de relire — le bug disparaît par
  //   construction. `vivantRef` (plutôt qu'un `let vivant` local à l'effet)
  //   parce que Réessayer appelle `charger()` directement, hors de l'effet : un
  //   drapeau fermé sur le seul mandat de l'effet de montage ne protégerait pas
  //   ce second appel contre un démontage pendant que la requête est en vol.
  //   ⚠ RONDE DE CORRECTION 2 (R42) — LE CORPS DE L'EFFET REMET `true`, ET CE
  //     N'EST PAS REDONDANT AVEC LA VALEUR INITIALE DU `useRef`. L'application
  //     monte sous `StrictMode` (`src/main.jsx:7`), et React 18+ y monte,
  //     démonte puis REMONTE chaque composant en développement. Sans cette
  //     ligne, le nettoyage du premier cycle pose `false` et rien ne le relève :
  //     toutes les gardes ci-dessous échouent, et l'écran reste sur
  //     « Chargement… » POUR TOUJOURS — en développement seulement, donc
  //     invisible en test tant qu'aucun test ne monte sous `StrictMode`
  //     (TC-271-21 le fait, lui).
  const vivantRef = useRef(true)
  useEffect(() => {
    vivantRef.current = true
    return () => { vivantRef.current = false }
  }, [])

  // ⚠ RONDE DE CORRECTION 2 (R44) — C2 RÉINCARNÉ DANS UNE FENÊTRE DE COURSE.
  //   `vivantRef` seul distingue « monté » de « démonté », pas « cette tentative »
  //   de « la précédente, encore en vol ». Scénario réel : les caisses échouent
  //   vite (Réessayer apparaît), l'agrégat de CETTE tentative reste en vol
  //   (Cloud Run froid). Le patron retente avant la réponse ; la tentative 2
  //   réussit. Puis la réponse PÉRIMÉE de la tentative 1 se règle enfin — en
  //   échec — et écrirait `setDehorsEnEchec(true)` PAR-DESSUS un `dehors` déjà
  //   valide : l'écran annoncerait « indisponible » alors que le bon montant
  //   est en mémoire. Le composant est toujours monté, donc `vivantRef.current`
  //   ne voit rien venir.
  //   `generationRef` incrémenté à CHAQUE appel de `charger()` et capturé dans
  //   la fermeture ; une réponse n'écrit que si sa génération est encore la
  //   COURANTE. On ne revient PAS au `let vivant` fermé par tentative de
  //   l'ancienne version : c'est lui qui dispersait la remise à zéro entre
  //   plusieurs endroits et qui avait causé C2. Le point unique de remise à
  //   zéro reste ; l'isolation entre tentatives est rétablie explicitement, en
  //   plus de lui — pas à sa place.
  const generationRef = useRef(0)

  const charger = useCallback(() => {
    const generation = ++generationRef.current
    const recevable = () => vivantRef.current && generationRef.current === generation

    setCaissesErreur(null)
    setDehors(null)
    setDehorsEnEchec(false)
    listNetworkCaisses()
      .then((r) => {
        if (!recevable()) return
        setCaisses(r)
        setLuA(Date.now())
      })
      .catch((err) => { if (recevable()) setCaissesErreur(err?.message || 'Erreur de chargement.') })
    listArgentDehors()
      .then((r) => { if (recevable()) setDehors(r) })
      .catch(() => { if (recevable()) setDehorsEnEchec(true) })
  }, [])

  useEffect(() => { charger() }, [charger])

  const parBoutique = useMemo(() => {
    const index = new Map()
    for (const l of dehors?.parBoutique ?? []) index.set(l.storeId, l)
    return index
  }, [dehors])

  // Toujours par nom : le choix du tri a quitté l'écran (décision de
  // l'utilisateur, 2026-12-21 — « supprime le champ de A à Z »).
  const vues = useMemo(
    () => trierCaisses(filtrerCaisses(caisses?.caisses ?? [], filtre), TRI_DEFAUT),
    [caisses, filtre],
  )

  // Trois états, jamais deux (voir le commentaire d'en-tête, I1) : « en vol »
  // tant que `dehors` est encore `null` et qu'aucun échec n'est constaté ;
  // « en échec » une fois le refus reçu ; sinon prêt, avec de vrais montants.
  const dehorsEnVol = !dehors && !dehorsEnEchec

  // ⚠ SEULES COMPTENT LES BOUTIQUES QUI ONT TRAVAILLÉ CES DERNIÈRES 24 H (spec
  //   2026-12-22-boutiques-actives) : le bilan n'en prend qu'elles, et la liste
  //   range les autres en bas. L'heure de référence est celle de la lecture
  //   (`luA`) : une boutique ne change pas de groupe sous les yeux du patron.
  // ⚠ SAUF SUR DES SOLDES DU CACHE (relecture finale, I-1) : hors connexion, ils
  //   peuvent dater de plusieurs jours ; jugés contre l'heure qu'il est, ils
  //   feraient « 0/84 boutiques · 0 FCFA ». Toutes comptent alors, et le bilan
  //   le dit.
  const horsConnexion = caisses?.depuisCache === true
  const bilan = useMemo(
    () => (caisses && luA !== null ? bilanDesActives(caisses.caisses, dehors, luA, { toutes: horsConnexion }) : null),
    [caisses, dehors, luA, horsConnexion],
  )
  const [actives, inactives] = useMemo(() => {
    const oui = []
    const non = []
    for (const c of vues) (horsConnexion || aTravaille(c, luA) ? oui : non).push(c)
    return [oui, non]
  }, [vues, luA, horsConnexion])

  const propsCarte = {
    parBoutique,
    dehorsEnVol,
    dehorsEnEchec,
    ouvrir: (c, sens) => setFenetre({ boutique: { storeId: c.storeId, nom: c.name ?? c.storeId }, sens }),
  }

  return (
    <div data-testid="patron-boutiques" className="flex h-full min-h-0 flex-col">
      {/* Titre muet : la page n'a pas de bandeau visuel (téléphone d'abord, le
          strict nécessaire), mais un lecteur d'écran arrivant ici doit pouvoir
          nommer l'écran, erreur et chargement compris. */}
      <h2 className="sr-only">Les boutiques et leurs soldes</h2>

      {/* Une seule zone qui défile, du bilan à la dernière carte : un patron âgé
          ne doit pas chercher laquelle des deux zones fait défiler l'écran. */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4 pt-3">
        {/* ⚠ LE BILAN PORTE SUR LE RÉSEAU, PAS SUR LA VUE : il ne bouge pas quand
            la recherche réduit la liste (TC-271-09, TC-556-02). Absent quand les
            caisses n'ont pas pu être lues : l'écran d'erreur dit pourquoi. */}
        {!caissesErreur && (
          <BilanReseau bilan={bilan} horsConnexion={horsConnexion} dehors={dehors} dehorsEnVol={dehorsEnVol} dehorsEnEchec={dehorsEnEchec} />
        )}

        {/* Hors de la branche chargement/erreur/prêt des caisses : créer une
            boutique ne dépend pas de la lecture des soldes. Une fois la boutique
            arrivée dans l'écoute, la liste est relue par le même `charger()`. */}
        {/* ⚠ COLLÉE EN HAUT QUAND LA LISTE DÉFILE (relecture finale, I-3) : 84
            cartes, c'est ~27 écrans ; sans elle, chercher une boutique depuis le
            bas obligeait à tout remonter. Le bilan, lui, défile. */}
        {/* `-top-3` : la zone qui défile a 12 px de marge en haut ; collée à
            `top-0`, la ligne laissait voir un liseré de la carte d'au-dessus. */}
        <div data-testid="ligne-recherche" className="sticky -top-3 z-10 -mx-3 flex items-start gap-2 bg-canvas px-3 py-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input
              type="search"
              value={filtre}
              onChange={(e) => setFiltre(e.target.value)}
              aria-label="Filtrer les boutiques"
              placeholder="Chercher"
              className="min-h-13 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-base text-ink placeholder:text-ink-muted"
            />
          </div>
          <NouvelleBoutique onCreee={charger} />
        </div>

        {caissesErreur ? (
          <ErrorState message={caissesErreur} onRetry={charger} />
        ) : !caisses ? (
          <p className="px-3 py-10 text-center text-base text-ink-muted">Chargement…</p>
        ) : (
          <>
            <p role="status" className="sr-only">
              {`${vues.length} boutique${vues.length > 1 ? 's' : ''} affichée${vues.length > 1 ? 's' : ''}, par nom.`}
            </p>

            {/* ⚠ RONDE DE CORRECTION 1 (I6) — LES DEUX VIDES NE SE CONFONDENT
                PAS, MÊME DISTINCTION QUE `CaissesReseau.jsx:390-405` : un
                réseau sans boutique active n'est pas la même situation qu'un
                filtre qui ne trouve personne — le premier n'a rien à voir avec
                ce que le patron vient de taper. */}
            {caisses.caisses.length === 0 ? (
              <div className="px-1 py-10 text-center">
                <p className="text-base font-medium text-ink">Aucune boutique active</p>
                <p className="mt-1 text-sm text-ink-muted">
                  Le réseau ne compte aucune boutique en service pour l'instant.
                </p>
              </div>
            ) : vues.length === 0 ? (
              <div className="px-1 py-10 text-center">
                <p className="text-base font-medium text-ink">Aucune boutique ne correspond</p>
                <p className="mt-1 text-sm text-ink-muted">
                  « {filtre} » ne correspond à aucune des {caisses.caisses.length} boutiques du réseau.
                </p>
              </div>
            ) : actives.length > 0 && (
              // ⚠ RONDE DE CORRECTION 1 (M5) — UN VRAI `<ul>`, PAS UNE PILE DE
              //   `<div>`. `CaissesReseau.jsx:407-411` rend ses 84 lignes de la
              //   même façon ; chaque carte est un `<li>` direct.
              <ul className="flex flex-col gap-2.5">
                {actives.map((c) => (
                  <CarteBoutique key={c.storeId} c={c} {...propsCarte} />
                ))}
              </ul>
            )}
            {/* Les boutiques sans mouvement depuis 24 h : en bas, grisées,
                hors du bilan (spec 2026-12-22-boutiques-actives, maquette). */}
            {inactives.length > 0 && (
              <section aria-labelledby="titre-sans-mouvement" className="space-y-2.5 pt-1">
                <h3 id="titre-sans-mouvement" className="flex items-center gap-2 px-1 text-sm font-extrabold uppercase tracking-wide text-warn">
                  <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-full bg-warn" />
                  {`Sans mouvement depuis 24 h (${inactives.length})`}
                </h3>
                <ul className="flex flex-col gap-2.5">
                  {inactives.map((c) => (
                    <CarteBoutique key={c.storeId} c={c} {...propsCarte} rienDepuis={rienDepuis(c.derniereActivite, luA)} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>

      {/* ⚠ MONTÉE SEULEMENT OUVERTE (relecture finale, I-1) : toujours montée,
          elle gardait sa lecture précédente, et rouvrir la même case montrait
          l'ancienne liste comme la réponse de la nouvelle lecture. */}
      {fenetre && <FenetreEnAttente boutique={fenetre.boutique} sens={fenetre.sens} onClose={() => setFenetre(null)} />}
    </div>
  )
}

export default PatronBoutiques

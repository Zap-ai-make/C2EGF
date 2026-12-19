import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { chiffresReseau } from '../../services/tableauReseauService.js'
import { classerBoutiques, detailPassages, resumerReseau } from '../../utils/tableauReseau.js'
import { ecrireMemoire, lireMemoire } from '../../utils/memoireTableauReseau.js'
import { BUSINESS_TIME_ZONE, businessDateKey, businessTimeParts } from '../../utils/businessDate.js'
import { dureeLisible } from '../../utils/dureeLisible.js'
import { BANQUE_ACTIVE } from '../../utils/banque.js'
import BadgeRemboursement from '../clients/BadgeRemboursement.jsx'
import { LIBELLES_BADGE } from '../../utils/badgeRemboursement.js'

/**
 * La carte « Boutiques » du tableau de bord du patron : pour chaque boutique et
 * pour tout le réseau, la moyenne des paiements de retrait et les passages à la
 * banque, sur la période de la page (spec 2026-12-19-tableau-reseau ; maquette
 * validée au format téléphone). Chaque boutique ouvre toujours sa journée.
 *
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À UN ZÉRO. « … » pendant la lecture,
 *   « Indisponible » quand elle a échoué, « Incomplet » pour le réseau qui en
 *   dépend : « 0 » et « — » sont réservés aux vraies valeurs.
 * ⚠ LE QUOTA : une période déjà lue vient de la mémoire du téléphone, seules les
 *   boutiques qui y manquent sont lues ; « Actualiser » relit tout.
 * ⚠ UNE RÉPONSE EN RETARD D'UNE AUTRE PÉRIODE est ignorée : elle n'écrit jamais
 *   dans les lignes de la période affichée.
 */
const enLigne = () => typeof navigator === 'undefined' || navigator.onLine !== false
const sansAccent = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const JOUR_COURT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: BUSINESS_TIME_ZONE })

/**
 * « à 14 h 20 » pour une lecture du jour ; « le 11 déc. à 16 h 31 » sinon : un
 * mois lu il y a une semaine ne doit pas passer pour frais (relecture finale, I-3).
 */
const quandDe = (instant) => {
  const date = new Date(instant)
  const { hour, minute } = businessTimeParts(date)
  const heure = `à ${hour} h ${String(minute).padStart(2, '0')}`
  return businessDateKey(date) === businessDateKey() ? heure : `le ${JOUR_COURT.format(date)} ${heure}`
}

// Sans la banque au profil, la moyenne prend toute la largeur (relecture finale, M-7).
const colonnes = (banque) => `grid ${banque ? 'grid-cols-[minmax(0,1fr)_9rem]' : 'grid-cols-1'} items-start gap-3`
const CHIFFRE = 'font-extrabold tabular-nums text-ink'

// ⚠ CE QUI SE VOIT ET CE QUI S'ENTEND (relecture finale, M-3) : chaque cellule
//   porte une phrase entière pour le lecteur d'écran (« Banque : 4 passages… »),
//   et ses chiffres visibles lui sont cachés — sinon il lirait « 4 » sans dire
//   de quelle colonne.
function Paiement({ chiffres, grand = false }) {
  const taille = grand ? 'text-xl' : 'text-lg'
  const { moyenneMs, badge } = chiffres.paiement
  if (moyenneMs === null) {
    return (
      <span>
        <span aria-hidden="true" className={`${taille} font-extrabold text-ink-muted`}>—</span>
        <span className="sr-only">Aucun retrait mesuré</span>
      </span>
    )
  }
  const duree = dureeLisible(moyenneMs)
  return (
    <span>
      <span aria-hidden="true" className="flex flex-wrap items-center gap-2">
        <span className={`${taille} ${CHIFFRE}`}>{duree}</span>
        <BadgeRemboursement badge={badge} />
      </span>
      <span className="sr-only">{`Moyenne des paiements de retrait : ${duree}, ${LIBELLES_BADGE[badge] ?? ''}`}</span>
    </span>
  )
}

function Banque({ banque, grand = false }) {
  const taille = grand ? 'text-xl' : 'text-lg'
  const detail = detailPassages(banque.depots, banque.retraits)
  const phrase = banque.passages
    ? `Banque : ${banque.passages} passage${banque.passages > 1 ? 's' : ''}, ${detail}`
    : 'Banque : aucun passage'
  return (
    <span className="text-right">
      <span aria-hidden="true" className="flex flex-col items-end">
        <span className={`${taille} font-extrabold tabular-nums ${banque.passages ? 'text-ink' : 'text-ink-muted'}`}>{banque.passages}</span>
        {banque.passages > 0 && <span className="text-xs text-ink-muted">{detail}</span>}
      </span>
      <span className="sr-only">{phrase}</span>
    </span>
  )
}

/** Les deux colonnes d'une ligne, selon son état. */
function Chiffres({ chiffres, banque, grand = false, illisible = 'Indisponible' }) {
  // Des `span` seulement : la ligne d'une boutique vit dans un lien.
  if (chiffres === undefined || chiffres === 'lecture') {
    return (
      <span className={colonnes(banque)}>
        <span aria-hidden="true" className="text-lg font-extrabold text-ink-muted">…</span>
        {banque && <span aria-hidden="true" className="text-right text-lg font-extrabold text-ink-muted">…</span>}
        <span className="sr-only">Lecture en cours</span>
      </span>
    )
  }
  if (!chiffres.ok) return <span className="block text-sm font-semibold text-ink-muted">{illisible}</span>
  return (
    <span className={colonnes(banque)}>
      <Paiement chiffres={chiffres} grand={grand} />
      {banque && chiffres.banque && <Banque banque={chiffres.banque} grand={grand} />}
    </span>
  )
}

function BoutiquesReseau({ boutiques, filtre = '', periode, libellePeriode }) {
  const banque = BANQUE_ACTIVE
  const [tri, setTri] = useState('nom')
  const [horsLigne, setHorsLigne] = useState(() => !enLigne())
  // `pourClasser` : les chiffres qui ordonnent les lignes. Figés pendant une
  // lecture, ils ne suivent `chiffres` qu'à la fin : une ligne ne saute pas sous
  // le doigt du patron à chaque boutique qui arrive (relecture finale, M-6).
  const [lecture, setLecture] = useState(() => ({ cle: null, luLe: null, chiffres: {}, pourClasser: {} }))
  const [essai, setEssai] = useState(0)
  const [enLecture, setEnLecture] = useState(false)
  const toutRelire = useRef(false)
  const ids = useMemo(() => boutiques.map((b) => b.id), [boutiques])
  const cleIds = ids.join('|')

  useEffect(() => {
    const suivre = () => setHorsLigne(!enLigne())
    window.addEventListener('online', suivre)
    window.addEventListener('offline', suivre)
    return () => {
      window.removeEventListener('online', suivre)
      window.removeEventListener('offline', suivre)
    }
  }, [])

  useEffect(() => {
    let vivant = true
    const forcer = toutRelire.current
    toutRelire.current = false
    const memoire = lireMemoire(periode.cle)
    const connus = memoire?.chiffres ?? {}
    const debut = Date.now()
    const affiches = forcer ? {} : connus
    setLecture({ cle: periode.cle, luLe: memoire?.luLe ?? null, chiffres: affiches, pourClasser: affiches })
    const aLire = forcer ? ids : ids.filter((id) => !connus[id])
    if (horsLigne || aLire.length === 0) {
      setEnLecture(false)
      return () => { vivant = false }
    }

    // ⚠ LA MÉMOIRE SE COMPLÈTE BOUTIQUE PAR BOUTIQUE : une lecture abandonnée
    //   (autre période, onglet quitté) garde ce qu'elle a déjà payé. Une
    //   boutique illisible ne remplace jamais ses chiffres connus, et l'heure de
    //   lecture n'avance que si TOUT a été relu (relecture finale, I-1 et I-4).
    const lus = { ...connus }
    const luLeEnCours = memoire?.luLe ?? debut
    let echec = false
    setEnLecture(true)
    chiffresReseau(aLire, periode, {
      banque,
      estVivant: () => vivant,
      surBoutique: (id, chiffres) => {
        if (!vivant) return
        if (chiffres?.ok) {
          lus[id] = chiffres
          ecrireMemoire(periode.cle, { luLe: luLeEnCours, chiffres: lus }, businessDateKey())
        } else {
          echec = true
        }
        setLecture((avant) => (avant.cle === periode.cle ? { ...avant, chiffres: { ...avant.chiffres, [id]: chiffres } } : avant))
      },
    }).then(() => {
      if (!vivant) return
      const luLe = !memoire || (forcer && !echec) ? debut : memoire.luLe
      ecrireMemoire(periode.cle, { luLe, chiffres: lus }, businessDateKey())
      setLecture((avant) => (avant.cle === periode.cle ? { ...avant, luLe, pourClasser: avant.chiffres } : avant))
      setEnLecture(false)
    }, () => {})
    return () => { vivant = false }
    // `periode` est désignée par sa clé et son type ; `ids` par `cleIds`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periode.type, periode.cle, cleIds, horsLigne, essai, banque])

  const actuelle = lecture.cle === periode.cle ? lecture : { luLe: null, chiffres: {}, pourClasser: {} }
  const sansRien = horsLigne && Object.keys(actuelle.chiffres).length === 0
  const triEffectif = !banque && tri === 'banque' ? 'nom' : tri

  const lignes = useMemo(() => {
    const motif = sansAccent(filtre.trim())
    const visibles = boutiques
      .filter((b) => sansAccent(b.nom).includes(motif))
      .map((b) => ({ ...b, chiffres: actuelle.pourClasser[b.id] ?? null }))
    return classerBoutiques(visibles, triEffectif).map((b) => ({ ...b, chiffres: actuelle.chiffres[b.id] ?? null }))
  }, [boutiques, filtre, actuelle.chiffres, actuelle.pourClasser, triEffectif])

  // Hors connexion, une boutique absente de la mémoire ne sera pas lue : elle
  // rend le réseau « Incomplet », pas « … » pour toujours (relecture finale, M-1).
  const resume = resumerReseau(ids.map((id) => actuelle.chiffres[id] ?? (horsLigne ? { ok: false } : null)), { banque })
  // Entier, en lecture, ou incomplet — jamais une moyenne de quelques boutiques.
  let chiffresDuReseau = 'lecture'
  if (resume.paiement === null) chiffresDuReseau = { ok: false }
  else if (resume.complet) chiffresDuReseau = { ok: true, paiement: resume.paiement, banque: resume.banque }

  const choix = [['nom', 'Nom'], ['paiement', 'Paiement'], ...(banque ? [['banque', 'Banque']] : [])]
  const enTete = actuelle.luLe ? `${libellePeriode} · ${quandDe(actuelle.luLe)}` : libellePeriode

  return (
    <section aria-label="Boutiques du réseau" aria-busy={enLecture} className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-ink">Boutiques</h3>
          <p className="text-xs text-ink-muted">{enTete}</p>
        </div>
        <button
          type="button"
          onClick={() => { toutRelire.current = true; setEssai((n) => n + 1) }}
          disabled={horsLigne || enLecture}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-brand-500 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Actualiser
        </button>
      </div>

      <div role="group" aria-label="Classer les boutiques" className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
        <span className="mr-0.5 text-[13px] text-ink-muted">Classer</span>
        {choix.map(([cle, libelle]) => (
          <button
            key={cle}
            type="button"
            data-testid={`classer-${cle}`}
            aria-pressed={triEffectif === cle}
            onClick={() => setTri(cle)}
            className={`min-h-11 rounded-lg border px-3 text-[13px] font-bold focus-visible:outline-2 focus-visible:outline-brand-400 ${
              triEffectif === cle ? 'border-brand-500 bg-brand-500 text-white' : 'border-line bg-surface text-ink'
            }`}
          >
            {libelle}
          </button>
        ))}
      </div>

      {sansRien ? (
        <p className="border-t border-line px-4 py-3 text-sm text-ink-muted">Hors connexion : les chiffres reviendront avec le réseau.</p>
      ) : (
        <>
          <div aria-hidden="true" className={`${colonnes(banque)} bg-brand-100 px-4 py-2 text-xs font-bold leading-snug text-ink-muted`}>
            <span>Moyenne des paiements de retrait</span>
            {banque && <span data-testid="entete-banque" className="text-right">Banque</span>}
          </div>
          <div data-testid="ligne-reseau" className="border-b border-line bg-brand-50 px-4 py-3">
            <p className="text-[13px] font-extrabold uppercase text-brand-500">Tout le réseau</p>
            <div className="mt-1">
              <Chiffres chiffres={chiffresDuReseau} banque={banque} grand illisible="Incomplet" />
            </div>
          </div>
        </>
      )}

      {lignes.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-muted">{`« ${filtre} » ne correspond à aucune boutique.`}</p>
      ) : (
        <ul>
          {lignes.map((b) => (
            <li key={b.id} className="border-t border-line first:border-t-0">
              <Link
                to={`/admin/tableau-de-bord/${b.id}`}
                className="block px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-ink">{b.nom}</span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 flex-none text-ink-muted" />
                </span>
                {!sansRien && (
                  <span className="mt-1 block">
                    <Chiffres chiffres={b.chiffres ?? (horsLigne ? { ok: false } : 'lecture')} banque={banque} />
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default BoutiquesReseau

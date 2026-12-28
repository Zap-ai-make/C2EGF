import { useEffect, useState } from 'react'
import { chiffresBoutique } from '../../services/tableauReseauService.js'
import { valeursGardees } from '../../services/valeursGardees.js'
import { detailPassages } from '../../utils/tableauReseau.js'
import { dureeLisible } from '../../utils/dureeLisible.js'
import { BANQUE_ACTIVE } from '../../utils/banque.js'
import { LIBELLES_BADGE } from '../../utils/badgeRemboursement.js'
import BadgeRemboursement from '../clients/BadgeRemboursement.jsx'
import Fraicheur from './Fraicheur.jsx'

/**
 * La carte « Paiement des retraits et banque » de la page d'une boutique, côté
 * patron : aujourd'hui, la moyenne des paiements de retrait et les passages à
 * la banque de CETTE boutique (spec 2026-12-21-credit-et-tableau-patron §3 ;
 * maquette validée). Elle a quitté le tableau de bord, où elle coûtait ≈ 500
 * lectures pour 84 boutiques ; ici, 1 à 3 agrégations (`chiffresBoutique`).
 *
 * ⚠ AUCUN ÉTAT NE RESSEMBLE À UN ZÉRO. « … » pendant la lecture,
 *   « Indisponible » quand elle a échoué, « Hors connexion » sans réseau :
 *   « 0 » et « — » sont réservés aux vraies valeurs.
 * ⚠ CE QUI SE VOIT ET CE QUI S'ENTEND : chaque ligne porte une phrase entière
 *   pour le lecteur d'écran, et ses chiffres visibles lui sont cachés — sinon il
 *   lirait « 3 » sans dire de quoi (relecture du chantier 3, M-3).
 * ⚠ UNE RÉPONSE EN RETARD NE S'ÉCRIT PAS : « Actualiser » (`essai`) relance, et
 *   la lecture précédente, abandonnée, se tait.
 *
 * @param {string} storeId
 * @param {string} jour  'YYYY-MM-DD', journée d'exploitation
 * @param {number} [essai]  incrémenté par « Actualiser » de la page
 * @param {boolean} [banque]  la banque est-elle active au profil
 */
// La dernière valeur de chaque boutique, affichée pendant la suivante.
const gardees = valeursGardees('paiements', 12)

const enLigne = () => typeof navigator === 'undefined' || navigator.onLine !== false

function Ligne({ libelle, children, phrase }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:mt-2.5 last:pb-0 ordi:block ordi:py-[13px]">
      <span aria-hidden="true" className="text-[15px] text-ink ordi:block ordi:text-sm ordi:text-ink-muted">{libelle}</span>
      <span aria-hidden="true" className="flex flex-none flex-col items-end gap-1 text-right ordi:flex-row ordi:flex-wrap ordi:items-center ordi:gap-[13px]">{children}</span>
      {phrase && <span className="sr-only">{phrase}</span>}
    </div>
  )
}

const CHIFFRE = 'text-xl font-extrabold tabular-nums'

function PaiementBanqueBoutique({ storeId, jour, essai = 0, banque = BANQUE_ACTIVE }) {
  const [lecture, setLecture] = useState(null)
  const [relance, setRelance] = useState(0)
  const [horsLigne, setHorsLigne] = useState(() => !enLigne())
  const cle = `${storeId}|${jour}|${essai}|${relance}|${banque}`
  const cleGardee = `${storeId}|${jour}|${banque}`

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
    if (horsLigne) return undefined
    let vivant = true
    chiffresBoutique(storeId, { type: 'jour', cle: jour }, { banque })
      .catch(() => ({ ok: false }))
      .then((chiffres) => {
        if (!vivant) return
        if (chiffres.ok) gardees.garder(cleGardee, { chiffres, luA: Date.now() })
        setLecture({ cle, chiffres })
      })
    return () => { vivant = false }
  }, [cle, cleGardee, storeId, jour, banque, horsLigne])

  const titre = banque ? 'Paiement des retraits et banque' : 'Paiement des retraits'
  const lus = lecture?.cle === cle ? lecture.chiffres : null
  // Rien de lu cette fois : la dernière valeur, avec son heure.
  const gardee = lus ? null : gardees.lire(cleGardee)
  const chiffres = lus ?? gardee?.chiffres ?? null

  let corps
  if (horsLigne && !chiffres) {
    corps = <p className="mt-2 text-sm text-ink-muted">Hors connexion</p>
  } else if (chiffres && !chiffres.ok) {
    corps = (
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <p className="text-base font-semibold text-ink">Indisponible</p>
        <button
          type="button"
          onClick={() => setRelance((n) => n + 1)}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold text-brand-500 focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          Réessayer
        </button>
      </div>
    )
  } else {
    const enVol = !chiffres
    const { moyenneMs, badge } = chiffres?.paiement ?? {}
    const duree = moyenneMs === null || moyenneMs === undefined ? null : dureeLisible(moyenneMs)
    const passages = chiffres?.banque
    let phraseBanque = 'Lecture en cours'
    if (passages) {
      phraseBanque = passages.passages
        ? `Banque : ${passages.passages} passage${passages.passages > 1 ? 's' : ''}, ${detailPassages(passages.depots, passages.retraits)}`
        : 'Banque : aucun passage'
    }
    corps = (
      <div>
        <Ligne
          libelle="Moyenne des paiements de retrait"
          phrase={enVol ? 'Lecture en cours' : duree ? `Moyenne des paiements de retrait : ${duree}, ${LIBELLES_BADGE[badge] ?? ''}` : 'Aucun retrait mesuré'}
        >
          {enVol && <span className={`${CHIFFRE} text-ink-muted`}>…</span>}
          {!enVol && !duree && <span className={`${CHIFFRE} text-ink-muted`}>—</span>}
          {duree && (
            <>
              <span className={`${CHIFFRE} whitespace-nowrap text-ink`}>{duree}</span>
              <BadgeRemboursement badge={badge} />
            </>
          )}
        </Ligne>
        {banque && (
          <Ligne libelle="Passages à la banque" phrase={phraseBanque}>
            {enVol && <span className={`${CHIFFRE} text-ink-muted`}>…</span>}
            {passages && (
              <>
                <span className={`${CHIFFRE} ${passages.passages ? 'text-ink' : 'text-ink-muted'}`}>{passages.passages}</span>
                {passages.passages > 0 && <span className="text-sm text-ink-muted">{detailPassages(passages.depots, passages.retraits)}</span>}
              </>
            )}
          </Ligne>
        )}
      </div>
    )
  }

  return (
    <section aria-label={titre} aria-busy={!horsLigne && !lus} className="rounded-xl border-2 border-brand-400 bg-surface p-4 ordi:order-1 ordi:rounded-2xl ordi:border-transparent ordi:p-[19px]">
      <h2 className="text-lg font-extrabold text-brand-500 ordi:text-ink">{titre}</h2>
      {gardee && <Fraicheur enDirect={false} misAJour={gardee.luA} />}
      {corps}
    </section>
  )
}

export default PaiementBanqueBoutique

import BadgeVerification from './BadgeVerification.jsx'
import { phraseRaison } from '../../utils/phrasesVerification.js'
import {
  cleNumeroIdentite, comparerCommercial, jourUTC, nomConcorde, personneAPrevenirRemplie, positionValable, prevenirConcorde,
} from '../../utils/verificationCompte.js'
import { simsDe } from '../../utils/simsFiche.js'

/** `AAAA-MM-JJ` → `JJ/MM/AAAA` ; `''` pour autre chose. */
export const dateFr = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : '')

/** Un instant (ms) → `JJ/MM/AAAA`, le jour en UTC — l'heure du Burkina. */
export const dateFrDe = (ms) => (Number.isFinite(ms) && ms > 0 ? dateFr(jourUTC(ms)) : '')

/** « ZONGO ADAMA · 70556677 », ou ce qu'il y en a. */
const personneEnLigne = (personne) => [personne?.nom, personne?.numero].map((v) => String(v ?? '').trim()).filter(Boolean).join(' · ')

/** La provenance d'une valeur : Oxygen l'a envoyée, la boutique ne l'a pas saisie. */
const Pastille = () => (
  <span data-pastille-oxygen className="ml-1.5 inline-flex rounded-full bg-brand-100 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-brand-500 ordi:text-sm ordi:normal-case ordi:tracking-normal">
    Oxygen
  </span>
)

const Valeur = ({ libelle, valeur, fiche = null }) => (
  <div>
    <p className="text-xs text-ink-muted">{libelle}</p>
    <p className="mt-0.5 text-base text-ink">
      <span className="tabular-nums">{valeur}</span>
      <Pastille />
    </p>
    {fiche !== null && <p className="mt-0.5 text-xs text-ink-muted">{`Fiche : ${fiche || '—'}`}</p>}
  </div>
)

/**
 * Le bloc « Oxygen » de la fiche (vérifier mon compte, spec 2026-12-23 §6.7),
 * entre « La personne » et « Code Oxygen ».
 *
 * ⚠ TOUJOURS LÀ, MÊME SANS LECTURE (décision 13) : le badge et sa phrase disent
 *   alors que l'agent n'a pas encore scanné sa CNIB.
 * ⚠ LES VALEURS D'OXYGEN NE REMPLACENT RIEN : la fiche garde les siennes. Quand
 *   le numéro ou le nom de la fiche diffère de la carte — ou manque —, une ligne
 *   discrète le montre à côté : c'est ce que la caissière corrige.
 */
function BlocOxygen({ fiche, verification }) {
  const lecture = fiche?.oxygen?.lecture
  const declare = fiche?.oxygen?.declare ?? {}
  const positions = fiche?.oxygen?.positions ?? {}
  const sims = simsDe(fiche)
  const simSansPosition = sims.find((sim) => !positionValable(positions[sim.id], sim))
  const phrase = verification?.statut === 'nonVerifie'
    ? phraseRaison(verification.raison, {
      autreFiche: verification.autreFiche,
      prevenirSurFiche: personneAPrevenirRemplie(fiche?.personneAPrevenir),
      codeSim: simSansPosition ? (simSansPosition.codeAgent || simSansPosition.numeroAgent) : '',
    })
    : ''

  const numeroFiche = String(fiche?.numeroIdentite ?? '').trim()
  const commerciaux = [...new Set(sims.map((sim) => sim.agentCommercial).filter(Boolean))].join(', ')
  const nomFiche = `${fiche?.nom ?? ''} ${fiche?.prenom ?? ''}`.trim()

  return (
    <section data-testid="bloc-oxygen" className="mt-5 border-b border-line pb-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-muted ordi:text-base ordi:font-semibold ordi:normal-case ordi:tracking-normal ordi:text-ink">Oxygen</h3>
        <BadgeVerification verification={verification} />
      </div>
      {phrase && <p className="mb-3 text-sm font-medium text-ink">{phrase}</p>}

      {lecture && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          <Valeur libelle="Nom lu" valeur={lecture.nom} fiche={nomConcorde(lecture, fiche) ? null : nomFiche} />
          <Valeur libelle="Prénoms lus" valeur={lecture.prenoms} />
          <Valeur
            libelle="Numéro de la carte"
            valeur={lecture.numero}
            fiche={cleNumeroIdentite(numeroFiche) === cleNumeroIdentite(lecture.numero) ? null : numeroFiche}
          />
          {lecture.naissance && <Valeur libelle="Né(e) le" valeur={dateFr(lecture.naissance)} />}
          <Valeur libelle="Expire le" valeur={dateFr(lecture.expiration)} />
          {/* v10 §13.4 : la caissière sait que la carte n'a pas été scannée. */}
          <Valeur libelle={lecture.source === 'saisie' ? 'Saisie à la main le' : 'Lue le'} valeur={dateFrDe(lecture.luLe)} />
          {declare.quartier && <Valeur libelle="Quartier" valeur={declare.quartier} />}
          {declare.numeroPersonnel && <Valeur libelle="Numéro personnel" valeur={declare.numeroPersonnel} />}
          {declare.whatsapp && <Valeur libelle="WhatsApp" valeur={declare.whatsapp} />}
          {declare.prevenir && (
            <Valeur
              libelle="Personne à prévenir"
              valeur={personneEnLigne(declare.prevenir)}
              fiche={prevenirConcorde(declare.prevenir, fiche?.personneAPrevenir) ? null : personneEnLigne(fiche?.personneAPrevenir)}
            />
          )}
          {declare.commercial && (
            <Valeur
              libelle="Commercial"
              valeur={declare.commercial}
              fiche={comparerCommercial(declare.commercial, sims) === 'concorde' ? null : commerciaux}
            />
          )}
        </div>
      )}
    </section>
  )
}

export default BlocOxygen

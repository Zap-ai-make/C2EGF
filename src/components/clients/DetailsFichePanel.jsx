import Dialog from '../ui/Dialog'
import CodeLiaisonOxygen from './CodeLiaisonOxygen'
import { LIAISON_OXYGEN_ACTIVE } from '../../services/liaisonOxygenService.js'
import { MAX_SIMS, numerosPersonnelsDe, simsDe } from '../../utils/simsFiche.js'
import { positionValable } from '../../utils/verificationCompte.js'
import BadgeVerification from './BadgeVerification.jsx'
import BlocOxygen, { dateFrDe } from './BlocOxygen.jsx'

/**
 * Détails : la personne, puis toutes ses SIM (spec 2026-12-04, maquette validée).
 *
 * ⚠ ON MONTRE LA FICHE, PAS LA LIGNE. Le tableau a une ligne par SIM ; Détails
 *   reçoit la fiche entière (prise dans `clients` par son identifiant), pour que
 *   chaque SIM s'affiche avec SA localité, SON commercial, SA boutique.
 *
 * ⚠ LE NUMÉRO D'IDENTITÉ ET LES NUMÉROS PERSONNELS VIVENT ICI. Ils ont quitté
 *   le tableau : ils appartiennent à la personne, pas à une SIM.
 *
 * @param {object} props
 * @param {object|null} props.fiche
 * @param {() => void} props.onClose
 * @param {(focus: string|null) => void} [props.onModifier]  `simId` ou `null` (la fiche) ;
 *   absent : écran en lecture (patron), ni « Modifier » ni « Modifier la fiche »
 * @param {() => void} [props.onAjouterSim]  ouvre la fenêtre « Ajouter une SIM »
 *   (spec 2026-12-06) ; absent : pas de bouton « Ajouter une SIM »
 * @param {(sim: object) => void} [props.onRetirer]
 * @param {(sim: object) => boolean} [props.peutRetirer]
 * @param {string} [props.annonce]  ce qui vient d'arriver à la fiche (« SIM … supprimée. ») :
 *   le toast de la page est derrière le panneau, inerte, et ne se lit pas (UI-09).
 * @param {object|null} [props.verification]  le statut « Vérifié » de la fiche (spec
 *   2026-12-23) : le badge en tête et le bloc Oxygen ; absent, ni l'un ni l'autre.
 * @param {boolean} [props.codeLiaison]  faux : pas de « Code de liaison Oxygen ».
 *   `genererCodeLiaison` refuse le patron : le bouton ne pouvait qu'échouer
 *   (audit du 14 décembre, UI-08).
 */

const Champ = ({ libelle, children }) => (
  <div>
    <p className="text-xs text-ink-muted">{libelle}</p>
    <div className="mt-0.5 text-base text-ink">{children || '—'}</div>
  </div>
)

function DetailsFichePanel({ fiche, onClose, onModifier, onAjouterSim, onRetirer, peutRetirer = () => false, codeLiaison = true, annonce = '', verification = null }) {
  if (!fiche) return null

  const sims = simsDe(fiche)
  const numeros = numerosPersonnelsDe(fiche)
  const nom = `${fiche.nom ?? ''} ${fiche.prenom ?? ''}`.trim() || 'Fiche sans nom'
  const aIdentifiant = sims.some((sim) => sim.codeAgent || sim.numeroAgent)
  const positions = fiche.oxygen?.positions ?? {}

  return (
    <Dialog
      open
      cote
      onClose={onClose}
      title={nom}
      description={`${sims.length} SIM`}
      largeur="max-w-2xl"
      testId="details-fiche-panel"
    >
      {/* Le badge en tête de la fiche (décision 10). */}
      {verification && (
        <div className="mb-4">
          <BadgeVerification verification={verification} avecSaisie />
        </div>
      )}

      <section data-testid="details-personne" className="border-b border-line pb-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-muted ordi:text-base ordi:font-semibold ordi:normal-case ordi:tracking-normal ordi:text-ink">La personne</h3>
          {onModifier && (
            <button
              type="button"
              onClick={() => onModifier(null)}
              className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              Modifier la fiche
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          <Champ libelle="Nom">{fiche.nom}</Champ>
          <Champ libelle="Prénom">{fiche.prenom}</Champ>
          <Champ libelle="Numéro d'identité"><span className="tabular-nums">{fiche.numeroIdentite}</span></Champ>
          <Champ libelle="Numéros personnels (3 au plus)">
            {numeros.length > 0 && numeros.map((numero) => <p key={numero} className="tabular-nums">{numero}</p>)}
          </Champ>
          <Champ libelle="Personne à prévenir">
            {fiche.personneAPrevenir && (
              <>
                <p>{fiche.personneAPrevenir.nom}</p>
                <p className="tabular-nums">{fiche.personneAPrevenir.numero}</p>
              </>
            )}
          </Champ>
        </div>
      </section>

      {verification && <BlocOxygen fiche={fiche} verification={verification} />}

      {LIAISON_OXYGEN_ACTIVE && codeLiaison && (
        <section className="mt-4">
          <CodeLiaisonOxygen key={fiche.id} clientId={fiche.id} aIdentifiant={aIdentifiant} />
          {sims.length > 1 && (
            <p className="mt-1 text-sm text-ink-muted">Ce code ouvre les {sims.length} SIM de cette fiche.</p>
          )}
        </section>
      )}

      <section className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-muted ordi:text-base ordi:font-semibold ordi:normal-case ordi:tracking-normal ordi:text-ink">Ses SIM ({sims.length})</h3>
          <p role="status" className={annonce ? 'w-full text-sm font-medium text-success' : 'sr-only'}>{annonce}</p>
          {onAjouterSim && (
            <button
              type="button"
              onClick={() => onAjouterSim()}
              disabled={sims.length >= MAX_SIMS}
              className="rounded border border-brand-500 px-4 py-2 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:border-line disabled:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <span aria-hidden="true">+ </span>Ajouter une SIM
            </button>
          )}
          {/* La raison, lisible : un `title` sur un bouton grisé n'est atteint ni
              au clavier ni au lecteur d'écran (audit du 14 décembre, UI-09, M-12). */}
          {onAjouterSim && sims.length >= MAX_SIMS && <p className="w-full text-xs text-ink-muted">{MAX_SIMS} SIM au plus par fiche.</p>}
        </div>

        <div className="space-y-3">
          {sims.map((sim, index) => {
            const retirable = peutRetirer(sim)
            // Le numéro de la SIM dans le nom des boutons : sans lui, « Modifier »
            // et « Supprimer » se répètent d'une carte à l'autre (UI-09, M-12).
            const numero = <>{' '}<span className="sr-only">la SIM {sim.codeAgent || sim.numeroAgent}</span></>
            return (
              <article key={sim.id} data-testid="carte-sim" className="rounded-lg border border-line p-4 ordi:rounded-xl ordi:border-0 ordi:bg-surface-2">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="text-base font-semibold tabular-nums text-ink">SIM {sim.codeAgent || sim.numeroAgent || '—'}</p>
                  {sim.codeAgent && sim.numeroAgent && (
                    <p className="text-sm tabular-nums text-ink-muted">{sim.numeroAgent}</p>
                  )}
                  {index === 0 && (
                    <span className="inline-flex rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-semibold text-brand-500">principale</span>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                  <Champ libelle="Localité">{sim.localite}</Champ>
                  <Champ libelle="Agent commercial">{sim.agentCommercial}</Champ>
                  <Champ libelle="Enregistrée par">{sim.registeredStoreName}</Champ>
                  <Champ libelle="Le"><span className="tabular-nums">{sim.dateAjout}</span></Champ>
                </div>
                {/* La position déclarée par le point de vente qui la tient chez
                    Oxygen (spec 2026-12-23) : seulement pour ses identifiants
                    d'aujourd'hui (`positionValable`). */}
                {verification && (positionValable(positions[sim.id], sim) ? (
                  <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
                    <span>{`Position du point de vente : le ${dateFrDe(positions[sim.id].position.accordLe)}`}</span>
                    <a
                      href={`https://www.google.com/maps?q=${positions[sim.id].position.lat},${positions[sim.id].position.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-brand-500 underline underline-offset-2 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      Voir sur la carte<span className="sr-only"> (nouvel onglet)</span>
                    </a>
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-ink-muted">Position : aucune</p>
                ))}
                {(onModifier || onRetirer) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {onModifier && (
                      <button
                        type="button"
                        onClick={() => onModifier(sim.id)}
                        className="min-h-10 rounded bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                      >
                        Modifier{numero}
                      </button>
                    )}
                    {onRetirer && (
                      <button
                        type="button"
                        onClick={() => onRetirer(sim)}
                        disabled={!retirable}
                        className={retirable
                          ? 'min-h-10 rounded border border-danger px-3 text-sm font-medium text-danger hover:bg-danger-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-12 ordi:rounded-xl ordi:bg-surface ordi:px-[21px] ordi:text-base'
                          : 'min-h-10 cursor-not-allowed rounded bg-gray-200 px-3 text-sm font-medium text-gray-500'}
                      >
                        Supprimer{numero}
                      </button>
                    )}
                    {onRetirer && !retirable && (
                      <p className="w-full text-xs text-ink-muted">Seule la boutique qui a enregistré cette SIM, ou le patron de C2EGF, peut la supprimer.</p>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </section>
    </Dialog>
  )
}

export default DetailsFichePanel

import { useEffect, useRef, useState } from 'react'
import Dialog from '../ui/Dialog'
import DeplacerSim, { SimDeplacee, nomDeFiche } from './DeplacerSim'
import { useClients } from '../../hooks/useClients'
import { appliquerGeste, porteurAilleurs, porteurDe } from '../../utils/simsFiche.js'

/**
 * Ajouter une SIM depuis Détails (spec 2026-12-06) : cette SIM seulement, pas
 * toute la fiche.
 *
 * ⚠ MÊMES CONTRÔLES QUE « MODIFIER LA FICHE ». Le geste est essayé avec la
 *   jumelle du serveur, et le doublon se voit pendant la saisie. Quand la SIM
 *   est sur la fiche d'une autre personne, elle peut s'y déplacer
 *   (`DeplacerSim`) ; « Ajouter » reste bloqué.
 *
 * @param {{fiche: object|null, onFermer: () => void}} props  `fiche: null` ferme la fenêtre
 */

const CHAMPS = Object.freeze([
  ['codeAgent', 'Code agent'],
  ['numeroAgent', 'Numéro agent'],
  ['localite', 'Localité'],
  ['agentCommercial', 'Agent commercial'],
])
const VIDE = Object.freeze({ codeAgent: '', numeroAgent: '', localite: '', agentCommercial: '' })

// Le temps de voir la SIM arriver, mouvement ou pas : rien n'attend l'animation.
const FERMETURE_MS = 600

function AjouterSimDialog({ fiche, onFermer }) {
  const { clients, commandeSim } = useClients()
  const [valeurs, setValeurs] = useState(VIDE)
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)
  const [deplacee, setDeplacee] = useState(null)

  // Le dernier `onFermer` reçu : le minuteur ne repart pas à chaque rendu du parent.
  const fermer = useRef(onFermer)
  useEffect(() => { fermer.current = onFermer })
  useEffect(() => {
    if (!deplacee) return undefined
    const minuteur = setTimeout(() => fermer.current(), FERMETURE_MS)
    return () => clearTimeout(minuteur)
  }, [deplacee])

  if (!fiche) return null

  const tape = Object.values(valeurs).some((v) => v.trim())
  let doublon = null
  for (const valeur of [valeurs.codeAgent, valeurs.numeroAgent]) {
    const porteur = porteurDe(clients ?? [], valeur)
    if (porteur) {
      doublon = `Cette SIM est déjà sur la fiche de ${nomDeFiche(porteur.fiche)}.`
      break
    }
  }
  const ailleurs = doublon ? porteurAilleurs(clients ?? [], valeurs, fiche.id) : null

  let erreurSaisie = null
  if (tape && !doublon) {
    try {
      appliquerGeste(fiche, { action: 'ajouter', simId: 'essai', sim: valeurs, dateAjout: '' }, { boutique: {} })
    } catch (e) {
      erreurSaisie = e?.message || 'SIM invalide.'
    }
  }

  const bloque = enCours || !tape || Boolean(doublon) || Boolean(erreurSaisie) || Boolean(deplacee)

  const ajouter = async () => {
    if (bloque) return
    setEnCours(true)
    setErreur(null)
    try {
      await commandeSim({ action: 'ajouter', clientId: fiche.id, sim: valeurs })
      onFermer()
    } catch (e) {
      setErreur(e?.message || 'La SIM n’a pas pu être ajoutée.')
      setEnCours(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onFermer}
      title="Ajouter une SIM"
      description={nomDeFiche(fiche)}
      testId="ajouter-sim-dialog"
      footer={(
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onFermer}
            className="rounded border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={ajouter}
            disabled={bloque}
            className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            {enCours ? 'Ajout…' : 'Ajouter'}
          </button>
        </div>
      )}
    >
      {deplacee ? (
        <SimDeplacee code={deplacee.code} nom={deplacee.nom} />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CHAMPS.map(([cle, libelle]) => (
              <div key={cle}>
                <label htmlFor={`ajout-${cle}`} className="mb-1 block text-sm font-medium text-gray-700">{libelle}</label>
                <input
                  id={`ajout-${cle}`}
                  type="text"
                  inputMode={cle === 'codeAgent' || cle === 'numeroAgent' ? 'numeric' : undefined}
                  value={valeurs[cle]}
                  // L'alerte, reliée aux champs qu'elle vise (audit du 14 décembre, UI-09, M-3).
                  aria-invalid={(doublon || erreurSaisie) && (cle === 'codeAgent' || cle === 'numeroAgent') ? true : undefined}
                  aria-describedby={(doublon || erreurSaisie) && (cle === 'codeAgent' || cle === 'numeroAgent') ? 'ajout-alerte' : undefined}
                  onChange={(e) => setValeurs((v) => ({ ...v, [cle]: e.target.value }))}
                  className={`w-full rounded px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                    doublon && (cle === 'codeAgent' || cle === 'numeroAgent') ? 'border-2 border-danger' : 'border border-line'
                  }`}
                />
              </div>
            ))}
          </div>
          {(doublon || erreurSaisie) && <p id="ajout-alerte" role="alert" className="text-sm font-medium text-danger">{doublon || erreurSaisie}</p>}
          {ailleurs && (
            // `key` : un autre porteur, un autre bouton — le refus du premier ne reste pas sous le second.
            <DeplacerSim key={`${ailleurs.fiche.id}:${ailleurs.sim.id}`} porteur={ailleurs} ficheId={fiche.id} sim={valeurs} onDeplacee={setDeplacee} />
          )}
          {erreur && <p role="alert" className="text-sm font-medium text-danger">{erreur}</p>}
        </div>
      )}
    </Dialog>
  )
}

export default AjouterSimDialog

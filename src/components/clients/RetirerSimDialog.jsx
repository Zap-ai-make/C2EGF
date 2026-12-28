import { useState } from 'react'
import Dialog from '../ui/Dialog'

/**
 * « Supprimer la SIM 4082311 de TRAORÉ Moussa ? » (spec 2026-12-04).
 *
 * ⚠ SUPPRIMER RETIRE UNE SIM, PAS UNE FICHE. Une ligne de la liste est une SIM :
 *   la supprimer laisse les autres SIM de la personne. Seule la dernière
 *   emporte la fiche, et le dialogue le dit avant qu'on confirme — c'est le
 *   seul cas où quelque chose disparaît de plus que ce qui est sous les yeux.
 *
 * @param {{ligne: object|null, onConfirmer: (ligne: object) => Promise<void>, onClose: () => void}} props
 *   `ligne` : une ligne de `lignesSim` (`simId`, `nbSims`) ; `null` ferme le dialogue.
 */
function RetirerSimDialog({ ligne, onConfirmer, onClose }) {
  if (!ligne) return null
  // Une SIM, une fenêtre neuve : l'erreur d'une autre SIM ne reste pas affichée
  // (audit du 14 décembre, UI-09).
  return <FenetreRetrait key={`${ligne.id}:${ligne.simId}`} ligne={ligne} onConfirmer={onConfirmer} onClose={onClose} />
}

function FenetreRetrait({ ligne, onConfirmer, onClose }) {
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)

  const code = ligne.codeAgent || ligne.numeroAgent
  const nom = `${ligne.nom ?? ''} ${ligne.prenom ?? ''}`.trim()
  const derniere = (ligne.nbSims ?? 1) <= 1

  const confirmer = async () => {
    setEnCours(true)
    setErreur(null)
    try {
      await onConfirmer(ligne)
      onClose()
    } catch (e) {
      setErreur(e?.message || 'La SIM n’a pas pu être supprimée.')
    } finally {
      setEnCours(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Supprimer la SIM ${code || ''} de ${nom || 'cette fiche'} ?`.replace(/\s+/g, ' ')}
      description={derniere ? 'La fiche sera supprimée.' : undefined}
      testId="retirer-sim-dialog"
      footer={(
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-12 ordi:rounded-xl ordi:px-[21px] ordi:text-base"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={confirmer}
            disabled={enCours}
            className="rounded bg-danger px-4 py-2 text-sm font-medium text-white disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ordi:min-h-12 ordi:rounded-xl ordi:px-[21px] ordi:text-base"
          >
            {enCours ? 'Suppression…' : 'Supprimer'}
          </button>
        </div>
      )}
    >
      {erreur && <p role="alert" className="text-sm text-danger">{erreur}</p>}
    </Dialog>
  )
}

export default RetirerSimDialog

import { useId, useRef, useState } from 'react'
import { libelleBanque, montantEncaissementPropose, verifierEncaissementBanque } from '../../utils/banque.js'

/**
 * Le menu « Encaisser » d'une opération en banque
 * (docs/superpowers/specs/2026-12-19-banque-formulaire-design.md) : ce qui
 * arrive de la banque — du stock pour un dépôt, des espèces pour un retrait.
 *
 * Sans choix de mode : ce qui arrive est fixé par la nature. Le montant est
 * pré-rempli avec tout le reste ; la banque peut n'en verser qu'une partie.
 * Frère de `TrancheTransfertMenu`, qu'il laisse intact.
 */

const fcfa = (montant) => `${(Number(montant) || 0).toLocaleString('fr-FR')} FCFA`

export default function EncaissementBanqueMenu({ ligne, onValider }) {
  const reste = Number(ligne?.resteATraiter) || 0
  const idMontant = useId()
  const idErreur = useId()
  const [montant, setMontant] = useState(() => montantEncaissementPropose(ligne))
  const [erreur, setErreur] = useState('')
  const [enCours, setEnCours] = useState(false)
  // ⚠ VERROU SYNCHRONE : deux clics dans le même instant seraient deux
  //   encaissements, chacun avec son identifiant de file.
  const verrou = useRef(false)

  const valider = async () => {
    if (verrou.current) return
    const verification = verifierEncaissementBanque({ ligne, montant })
    if (!verification.ok) {
      setErreur(verification.raison)
      return
    }
    verrou.current = true
    setEnCours(true)
    try {
      await onValider(verification.valeur)
    } finally {
      verrou.current = false
      setEnCours(false)
    }
  }

  return (
    <>
      <div className="bg-gray-100 px-4 py-2 rounded-t-lg border-b border-gray-200">
        <p className="text-sm font-medium text-gray-700">Encaisser</p>
      </div>
      <div className="px-4 pt-2 pb-1 border-b border-gray-100 space-y-0.5">
        <p className="text-xs text-gray-700 font-medium truncate">Banque · {libelleBanque(ligne)}</p>
        <p className="text-[11px] font-medium tabular-nums text-warn">Reste : {fcfa(reste)}</p>
      </div>
      <div className="px-4 py-3">
        <label htmlFor={idMontant} className="mb-2 block text-xs text-gray-500">Montant (FCFA)</label>
        <input
          id={idMontant}
          type="number"
          min="1"
          value={montant}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={erreur ? idErreur : undefined}
          onChange={(e) => {
            setMontant(e.target.value)
            setErreur('')
          }}
          className="w-full rounded border border-line px-2 py-1 text-center text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        />
        {erreur && <p id={idErreur} className="mt-1 text-xs text-danger">{erreur}</p>}
        <button
          type="button"
          onClick={valider}
          disabled={enCours}
          className="mt-3 w-full rounded bg-brand-500 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          {enCours ? 'Envoi…' : 'Confirmer l’encaissement'}
        </button>
      </div>
    </>
  )
}

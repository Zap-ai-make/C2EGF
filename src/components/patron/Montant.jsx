import { useOrdinateurDuPatron } from '../../hooks/useOrdinateurDuPatron.js'

/**
 * Un montant déjà écrit (« 125 000 FCFA »), dont l'unité passe en petit sur
 * ordinateur : sur une carte, c'est le nombre qu'on cherche. Au téléphone, et pour
 * « Inconnu », « … » ou « — », le texte est rendu tel quel, d'un seul morceau.
 *
 * @param {{ children: string }} props
 */
function Montant({ children }) {
  const ordinateur = useOrdinateurDuPatron()
  const [, nombre, unite] = (ordinateur && /^(.*\d)(\sFCFA)$/.exec(children)) || []
  if (!nombre) return children
  return <>{nombre}<span className="text-sm font-normal text-ink-muted">{unite}</span></>
}

export default Montant

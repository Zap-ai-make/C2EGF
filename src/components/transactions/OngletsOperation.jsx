import { Fragment } from 'react'

/**
 * La rangée d'onglets de la fenêtre « Enregistrer une transaction » : Agent,
 * les transferts d'argent si la boutique les fait, Banque si le profil la
 * propose. Ses propres fichier et nom pour que le banc d'essai (`preview.jsx`,
 * `?espace=banque`) montre la vraie rangée, pas une copie.
 *
 * @param {object} p
 * @param {Array<[string, string]>} p.onglets  [clé, libellé], dans l'ordre
 * @param {string} p.affiche                  la clé de l'onglet ouvert
 * @param {boolean} [p.verrouille]            en modification : les autres onglets sont gris
 * @param {(cle: string) => void} p.onChoisir
 */
// À 390 px, « Western Union · Ria · MoneyGram » passe sur deux lignes : chaque
// « · » reste collé au mot qui le précède, pour qu'aucune ligne n'en commence par un.
// Le nom accessible, lui, est porté par `aria-label` : les morceaux le hacheraient.
const libelleCoupable = (libelle) => {
  const morceaux = libelle.split(' · ')
  return morceaux.map((morceau, i) => (i < morceaux.length - 1
    ? <Fragment key={i}><span className="whitespace-nowrap">{`${morceau} ·`}</span>{' '}</Fragment>
    : morceau))
}

function OngletsOperation({ onglets, affiche, verrouille = false, onChoisir }) {
  const classe = (actif) =>
    `rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 ${
      actif ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
    }`

  return (
    <div role="tablist" aria-label="Client de l’opération" className="mb-4 inline-flex gap-1 rounded-lg bg-brand-50 p-1">
      {onglets.map(([cle, libelle]) => (
        <button
          key={cle}
          type="button"
          role="tab"
          aria-label={libelle}
          aria-selected={affiche === cle}
          disabled={verrouille && affiche !== cle}
          onClick={() => onChoisir(cle)}
          className={classe(affiche === cle)}
        >
          {libelleCoupable(libelle)}
        </button>
      ))}
    </div>
  )
}

export default OngletsOperation

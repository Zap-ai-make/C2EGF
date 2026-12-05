import { useEffect, useRef, useState } from 'react'
import PageHeader from '../ui/PageHeader'
import { useClients } from '../../hooks/useClients'
import { MAX_SIMS, porteurDe, simsDe } from '../../utils/simsFiche.js'

/**
 * Modifier ouvre la fiche entière : la personne, puis ses SIM (spec 2026-12-04,
 * maquette validée).
 *
 * ⚠ DEUX CHEMINS D'ÉCRITURE, ET C'EST VOULU. La personne (nom, prénom,
 *   identité, trois numéros) s'écrit directement, comme aujourd'hui. Les SIM
 *   partent par `commandeSim` — la file d'envoi, puis le serveur, seul à écrire
 *   la liste des SIM (les règles refusent tout le reste). L'écriture de la
 *   personne ne porte donc AUCUN champ de SIM.
 *
 * ⚠ SEULS LES CHAMPS CHANGÉS PARTENT, SIM COMME PERSONNE, ET LA RÉFÉRENCE EST
 *   FIGÉE À L'OUVERTURE. La fiche suit l'annuaire en direct ; comparer à elle
 *   ferait renvoyer, comme une modification d'ici, l'ancienne valeur d'un champ
 *   qu'une autre caisse vient de corriger — et la défaire (revue finale, I1).
 *
 * ⚠ LE DOUBLON SE VOIT PENDANT LA SAISIE, comme dans le formulaire de
 *   création : la liste est en mémoire, la caissière apprend tout de suite que
 *   la SIM est déjà quelque part, et chez qui.
 */

const NUMERO_VALIDE = /^[0-9+\-\s()/]{8,120}$/
const CHAMPS_SIM = Object.freeze(['codeAgent', 'numeroAgent', 'localite', 'agentCommercial'])
const SIM_VIDE = Object.freeze({ codeAgent: '', numeroAgent: '', localite: '', agentCommercial: '' })
const LIBELLES = Object.freeze({ codeAgent: 'Code agent', numeroAgent: 'Numéro agent', localite: 'Localité', agentCommercial: 'Agent commercial' })

const champ = 'w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
const champEnDoublon = 'w-full rounded border-2 border-outflow px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'

const personneDe = (fiche) => {
  const autres = Array.isArray(fiche.autresNumerosPersonnels) ? fiche.autresNumerosPersonnels : []
  return {
    nom: fiche.nom ?? '',
    prenom: fiche.prenom ?? '',
    numeroIdentite: fiche.numeroIdentite ?? '',
    numeros: [fiche.numeroPersonnel ?? '', autres[0] ?? '', autres[1] ?? ''],
  }
}

/** Les champs de la personne qui ont changé depuis l'ouverture, et eux seuls. */
function personneChangee(personne, depart) {
  const changes = {}
  for (const cle of ['nom', 'prenom', 'numeroIdentite']) {
    if (personne[cle] !== depart[cle]) changes[cle] = personne[cle]
  }
  // Les trois numéros vont ensemble : un numéro déplacé d'une case à l'autre
  // est une seule modification.
  if (personne.numeros.some((n, i) => n.trim() !== depart.numeros[i].trim())) {
    const [premier, ...autres] = personne.numeros.map((n) => n.trim())
    changes.numeroPersonnel = premier
    changes.autresNumerosPersonnels = autres.filter(Boolean)
  }
  return changes
}

const champsDeSim = (sim) => Object.fromEntries(CHAMPS_SIM.map((c) => [c, sim[c] ?? '']))

let numeroGroupe = 0

function ModifierFiche({ fiche, focus = null, onFermer }) {
  const { clients, editClient, commandeSim } = useClients()

  // Figées à l'ouverture : voir l'en-tête.
  const [depart] = useState(() => personneDe(fiche))
  const [simsDepart] = useState(() => simsDe(fiche))

  const [personne, setPersonne] = useState(depart)
  const [sims, setSims] = useState(() => simsDepart.map((sim) => ({ id: sim.id, ...champsDeSim(sim) })))
  const [nouvelles, setNouvelles] = useState(() => (focus === 'nouvelle' ? [{ cle: `n${++numeroGroupe}`, ...SIM_VIDE }] : []))
  const [erreur, setErreur] = useState(null)
  const [enCours, setEnCours] = useState(false)

  const groupesRef = useRef(new Map())
  useEffect(() => {
    const cible = focus === 'nouvelle' ? [...groupesRef.current.values()].at(-1) : groupesRef.current.get(focus)
    cible?.scrollIntoView?.({ block: 'center' })
    // Au montage seulement : la caissière arrive sur la SIM qu'elle a choisie.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const nomDe = (f) => `${f?.nom ?? ''} ${f?.prenom ?? ''}`.trim() || 'une fiche sans nom'

  /** Le message de doublon d'un groupe, ou null. */
  const doublonDe = (valeurs, exclu) => {
    for (const valeur of [valeurs.codeAgent, valeurs.numeroAgent]) {
      const porteur = porteurDe(clients ?? [], valeur, exclu)
      if (porteur) return `Cette SIM est déjà sur la fiche de ${nomDe(porteur.fiche)}.`
    }
    return null
  }

  const doublons = new Map()
  for (const sim of sims) {
    const message = doublonDe(sim, { ficheId: fiche.id, simId: sim.id })
    if (message) doublons.set(sim.id, message)
  }
  for (const nouvelle of nouvelles) {
    const message = doublonDe(nouvelle, null)
    if (message) doublons.set(nouvelle.cle, message)
  }

  const numerosInvalides = personne.numeros.map((n) => n.trim() !== '' && !NUMERO_VALIDE.test(n.trim()))
  const bloque = enCours || doublons.size > 0 || numerosInvalides.some(Boolean)
  const pleine = sims.length + nouvelles.length >= MAX_SIMS

  const changerPersonne = (cle, valeur) => setPersonne((p) => ({ ...p, [cle]: valeur }))
  const changerNumero = (index, valeur) => setPersonne((p) => ({ ...p, numeros: p.numeros.map((n, i) => (i === index ? valeur : n)) }))
  const changerSim = (id, cle, valeur) => setSims((liste) => liste.map((s) => (s.id === id ? { ...s, [cle]: valeur } : s)))
  const changerNouvelle = (cle, champSim, valeur) => setNouvelles((liste) => liste.map((s) => (s.cle === cle ? { ...s, [champSim]: valeur } : s)))

  const enregistrer = async (e) => {
    e.preventDefault()
    if (bloque) return
    // Les règles de `validClient`, comme dans le formulaire de création.
    if (personne.nom.length < 2 || personne.nom.length > 50 || personne.prenom.length < 2 || personne.prenom.length > 50) {
      setErreur('Le nom et le prénom doivent comporter de 2 à 50 caractères.')
      return
    }

    setEnCours(true)
    setErreur(null)
    try {
      const changes = personneChangee(personne, depart)
      if (Object.keys(changes).length > 0) await editClient(fiche.id, changes)
      for (const sim of sims) {
        const avant = simsDepart.find((s) => s.id === sim.id) ?? {}
        const changes = Object.fromEntries(CHAMPS_SIM.filter((c) => sim[c] !== (avant[c] ?? '')).map((c) => [c, sim[c]]))
        if (Object.keys(changes).length > 0) {
          await commandeSim({ action: 'modifier', clientId: fiche.id, simId: sim.id, sim: changes })
        }
      }
      for (const nouvelle of nouvelles) {
        if (!nouvelle.codeAgent.trim() && !nouvelle.numeroAgent.trim()) continue
        await commandeSim({ action: 'ajouter', clientId: fiche.id, sim: champsDeSim(nouvelle) })
      }
      onFermer()
    } catch (err) {
      setErreur(err?.message || 'La fiche n’a pas pu être enregistrée.')
    } finally {
      setEnCours(false)
    }
  }

  const groupe = ({ cle, titre, valeurs, onChange }) => (
    <fieldset
      key={cle}
      ref={(el) => { if (el) groupesRef.current.set(cle, el); else groupesRef.current.delete(cle) }}
      data-testid="groupe-sim"
      className={`rounded-lg border p-4 ${doublons.has(cle) ? 'border-outflow' : 'border-line'}`}
    >
      <legend className="px-1 text-sm font-semibold text-ink">{titre}</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {CHAMPS_SIM.map((c) => (
          <div key={c}>
            <label htmlFor={`${cle}-${c}`} className="mb-1 block text-sm font-medium text-gray-700">{LIBELLES[c]}</label>
            <input
              id={`${cle}-${c}`}
              type="text"
              inputMode={c === 'codeAgent' || c === 'numeroAgent' ? 'numeric' : undefined}
              value={valeurs[c]}
              onChange={(e) => onChange(c, e.target.value)}
              className={doublons.has(cle) && (c === 'codeAgent' || c === 'numeroAgent') ? champEnDoublon : champ}
            />
          </div>
        ))}
      </div>
      {doublons.has(cle) && <p role="alert" className="mt-2 text-sm font-medium text-outflow">{doublons.get(cle)}</p>}
    </fieldset>
  )

  return (
    <div className="w-full rounded-lg bg-white p-6 shadow-md">
      <PageHeader title="Modifier la fiche" />
      <form onSubmit={enregistrer} className="space-y-6">
        <fieldset className="space-y-4 border-b border-line pb-6">
          <legend className="pb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">La personne</legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fiche-nom" className="mb-1 block text-sm font-medium text-gray-700">Nom</label>
              <input id="fiche-nom" type="text" value={personne.nom} onChange={(e) => changerPersonne('nom', e.target.value)} className={champ} required />
            </div>
            <div>
              <label htmlFor="fiche-prenom" className="mb-1 block text-sm font-medium text-gray-700">Prénom</label>
              <input id="fiche-prenom" type="text" value={personne.prenom} onChange={(e) => changerPersonne('prenom', e.target.value)} className={champ} required />
            </div>
          </div>
          <div>
            <label htmlFor="fiche-identite" className="mb-1 block text-sm font-medium text-gray-700">Numéro d&apos;identité</label>
            <input id="fiche-identite" type="text" value={personne.numeroIdentite} onChange={(e) => changerPersonne('numeroIdentite', e.target.value)} className={champ} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {personne.numeros.map((numero, index) => (
              <div key={index}>
                <label htmlFor={`fiche-numero-${index}`} className="mb-1 block text-sm font-medium text-gray-700">
                  {index === 0 ? 'Numéro personnel' : `Numéro personnel ${index + 1}`}
                </label>
                <input
                  id={`fiche-numero-${index}`}
                  type="tel"
                  value={numero}
                  onChange={(e) => changerNumero(index, e.target.value)}
                  placeholder={index === 2 ? 'facultatif' : undefined}
                  className={numerosInvalides[index] ? champEnDoublon : champ}
                  aria-invalid={numerosInvalides[index] || undefined}
                />
                {numerosInvalides[index] && <p className="mt-1 text-sm text-outflow">Numéro personnel invalide.</p>}
              </div>
            ))}
          </div>
        </fieldset>

        <div className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Ses SIM</h2>
          {sims.map((sim, index) => groupe({
            cle: sim.id,
            titre: index === 0 ? 'SIM principale' : `SIM ${index + 1}`,
            valeurs: sim,
            onChange: (c, v) => changerSim(sim.id, c, v),
          }))}
          {nouvelles.map((nouvelle) => groupe({
            cle: nouvelle.cle,
            titre: 'Nouvelle SIM',
            valeurs: nouvelle,
            onChange: (c, v) => changerNouvelle(nouvelle.cle, c, v),
          }))}
          <button
            type="button"
            disabled={pleine}
            onClick={() => setNouvelles((liste) => [...liste, { cle: `n${++numeroGroupe}`, ...SIM_VIDE }])}
            title={pleine ? `${MAX_SIMS} SIM au plus par fiche` : undefined}
            className="rounded border border-dashed border-brand-500 px-4 py-2 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            + Ajouter une SIM
          </button>
        </div>

        {erreur && <p role="alert" className="text-sm font-medium text-outflow">{erreur}</p>}

        <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-5">
          <button
            type="button"
            onClick={onFermer}
            className="rounded border border-line bg-surface px-6 py-2 font-medium text-ink hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={bloque}
            className="rounded bg-brand-500 px-6 py-2 font-medium text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:bg-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default ModifierFiche

import { useEffect, useMemo, useRef, useState } from 'react'
import PageHeader from '../ui/PageHeader'
import { useClients } from '../../hooks/useClients'
import { MAX_SIMS, appliquerGeste, estMultiSim, porteurAilleurs, porteurDe, simsDe } from '../../utils/simsFiche.js'
import DeplacerSim, { SimDeplacee } from './DeplacerSim'
import {
  cleNumeroIdentite, clesNumerosPersonnels, messageNumeroIdentitePris, messageNumeroPersonnelPris, porteurNumeroIdentite, porteurNumeroPersonnel,
} from '../../utils/agentFields.js'

import { lirePersonneAPrevenir } from '../../utils/personneAPrevenir.js'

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
 *
 * ⚠ UNE SIM AJOUTÉE QUI EST AILLEURS PEUT S'Y DÉPLACER (spec 2026-12-06) :
 *   `DeplacerSim` part tout de suite, sans attendre « Enregistrer ». Une SIM
 *   existante modifiée vers un code pris garde l'alerte seule : y déplacer
 *   remplacerait une SIM par une autre.
 */

const NUMERO_VALIDE = /^[0-9+\-\s()/]{8,120}$/
const CHAMPS_SIM = Object.freeze(['codeAgent', 'numeroAgent', 'localite', 'agentCommercial'])
const SIM_VIDE = Object.freeze({ codeAgent: '', numeroAgent: '', localite: '', agentCommercial: '' })
const LIBELLES = Object.freeze({ codeAgent: 'Code agent', numeroAgent: 'Numéro agent', localite: 'Localité', agentCommercial: 'Agent commercial' })

const champ = 'w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
const champEnDoublon = 'w-full rounded border-2 border-danger px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'

const personneDe = (fiche) => {
  const autres = Array.isArray(fiche.autresNumerosPersonnels) ? fiche.autresNumerosPersonnels : []
  return {
    nom: fiche.nom ?? '',
    prenom: fiche.prenom ?? '',
    numeroIdentite: fiche.numeroIdentite ?? '',
    numeros: [fiche.numeroPersonnel ?? '', autres[0] ?? '', autres[1] ?? ''],
    prevenir: { nom: fiche.personneAPrevenir?.nom ?? '', numero: fiche.personneAPrevenir?.numero ?? '' },
  }
}

/** La personne à prévenir a-t-elle été touchée depuis l'ouverture ? */
const prevenirChange = (personne, depart) => ['nom', 'numero'].some((c) => personne.prevenir[c].trim() !== depart.prevenir[c].trim())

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
  // Le nom et le numéro vont ensemble ; vidés tous les deux, `null` la retire.
  if (prevenirChange(personne, depart)) changes.personneAPrevenir = lirePersonneAPrevenir(personne.prevenir).personne
  return changes
}

const champsDeSim = (sim) => Object.fromEntries(CHAMPS_SIM.map((c) => [c, sim[c] ?? '']))

let numeroGroupe = 0

function ModifierFiche({ fiche, focus = null, onFermer }) {
  const { clients, editClient, commandeSim } = useClients()

  // Figées à l'ouverture : voir l'en-tête.
  const [depart] = useState(() => personneDe(fiche))
  const [simsDepart, setSimsDepart] = useState(() => simsDe(fiche))
  // ⚠ LA CARTE D'UNE FICHE SANS CODE NI NUMÉRO N'EST PAS UNE SIM (plan 7). La
  //   remplir AJOUTE la première SIM de la fiche ; « modifier principale »
  //   serait refusé dès qu'une SIM a été déplacée ici entre-temps, la fiche
  //   n'ayant plus de « principale » (relecture du plan 7, M-2).
  const [ficheSansSim, setFicheSansSim] = useState(() => (
    !estMultiSim(fiche) && simsDepart.length === 1 && !simsDepart[0].codeAgent && !simsDepart[0].numeroAgent
  ))

  const [personne, setPersonne] = useState(depart)
  const [sims, setSims] = useState(() => simsDepart.map((sim) => ({ id: sim.id, ...champsDeSim(sim) })))
  const [nouvelles, setNouvelles] = useState(() => (focus === 'nouvelle' ? [{ cle: `n${++numeroGroupe}`, ...SIM_VIDE }] : []))
  const [erreur, setErreur] = useState(null)
  const [enCours, setEnCours] = useState(false)
  // Les SIM ajoutées ici puis déplacées depuis une autre fiche : leur groupe
  // laisse la place à la ligne « SIM … déplacée … ».
  const [deplacees, setDeplacees] = useState([])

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

  /** Les champs d'une SIM changés depuis l'ouverture, et eux seuls. */
  const changesDe = (sim) => {
    const avant = simsDepart.find((s) => s.id === sim.id) ?? {}
    return Object.fromEntries(CHAMPS_SIM.filter((c) => sim[c] !== (avant[c] ?? '')).map((c) => [c, sim[c]]))
  }

  /** Le geste d'une SIM de la fiche, ou null si elle n'a pas changé. */
  const gesteDe = (sim) => {
    const changes = changesDe(sim)
    if (Object.keys(changes).length === 0) return null
    return ficheSansSim
      ? { action: 'ajouter', clientId: fiche.id, sim: champsDeSim(sim) }
      : { action: 'modifier', clientId: fiche.id, simId: sim.id, sim: changes }
  }

  // ⚠ CHAQUE GESTE EST ESSAYÉ ICI AVEC LA JUMELLE DU SERVEUR (revue finale,
  //   I3) : ce qu'il refuserait est dit sous le groupe, et bloque Enregistrer,
  //   au lieu de partir en file pour être refusé une fois le formulaire fermé.
  //   Une SIM n'est essayée que sur ce qui a changé : un vieux code écrit
  //   autrement, qu'on ne touche pas, ne bloque rien.
  const erreurDe = (geste) => {
    try {
      appliquerGeste(fiche, geste, { boutique: {} })
      return null
    } catch (err) {
      return err?.message || 'SIM invalide.'
    }
  }
  const erreursSaisie = new Map()
  for (const sim of sims) {
    const geste = gesteDe(sim)
    if (!geste) continue
    const message = erreurDe(geste.action === 'ajouter' ? { ...geste, simId: `essai-${sim.id}`, dateAjout: '' } : geste)
    if (message) erreursSaisie.set(sim.id, message)
  }
  for (const nouvelle of nouvelles) {
    if (CHAMPS_SIM.every((c) => !nouvelle[c].trim())) continue
    const message = erreurDe({ action: 'ajouter', simId: `essai-${nouvelle.cle}`, sim: champsDeSim(nouvelle), dateAjout: '' })
    if (message) erreursSaisie.set(nouvelle.cle, message)
  }

  const numerosInvalides = personne.numeros.map((n) => n.trim() !== '' && !NUMERO_VALIDE.test(n.trim()))
  // ⚠ LES NUMÉROS PERSONNELS NE SE RÉPÈTENT PAS d'une fiche à l'autre (retours
  //   de l'essai du 2026-12-09). Seuls ceux tapés ou changés ici sont
  //   contrôlés : un doublon d'avant ne bloque pas la fiche qu'on corrige.
  //   ⚠ MÉMORISÉS (relecture du plan 9, M-5) : chacun parcourt toute la base,
  //   et la fiche se redessine à chaque frappe de n'importe quel champ.
  const { numeros: numerosSaisis, numeroIdentite: identiteSaisie } = personne
  const numerosPris = useMemo(() => {
    const numerosDeDepart = new Set(depart.numeros.flatMap(clesNumerosPersonnels))
    return numerosSaisis.map((n) => {
      const cles = clesNumerosPersonnels(n)
      return cles.length > 0 && cles.every((cle) => numerosDeDepart.has(cle)) ? null : porteurNumeroPersonnel(clients ?? [], n, fiche.id)
    })
  }, [numerosSaisis, depart, clients, fiche.id])
  // Le numéro d'identité non plus (plan 9), s'il a changé.
  const identitePrise = useMemo(() => (
    cleNumeroIdentite(identiteSaisie) !== cleNumeroIdentite(depart.numeroIdentite)
      ? porteurNumeroIdentite(clients ?? [], identiteSaisie, fiche.id)
      : null
  ), [identiteSaisie, depart, clients, fiche.id])
  const bloque = enCours || doublons.size > 0 || erreursSaisie.size > 0 || numerosInvalides.some(Boolean)
    || numerosPris.some(Boolean) || Boolean(identitePrise)
  // Les SIM déplacées ici comptent : elles sont déjà sur la fiche.
  const pleine = sims.length + nouvelles.length + deplacees.length >= MAX_SIMS

  const changerPersonne = (cle, valeur) => setPersonne((p) => ({ ...p, [cle]: valeur }))
  const changerNumero = (index, valeur) => setPersonne((p) => ({ ...p, numeros: p.numeros.map((n, i) => (i === index ? valeur : n)) }))
  const changerPrevenir = (cle, valeur) => setPersonne((p) => ({ ...p, prevenir: { ...p.prevenir, [cle]: valeur } }))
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
    // Avant les SIM : une personne à prévenir mal remplie n'en laisse partir aucune.
    const erreurPrevenir = prevenirChange(personne, depart) ? lirePersonneAPrevenir(personne.prevenir).erreur : ''
    if (erreurPrevenir) {
      setErreur(erreurPrevenir)
      return
    }

    setEnCours(true)
    setErreur(null)
    // ⚠ LES SIM D'ABORD, LA PERSONNE ENSUITE (audit du 14 décembre, BUG-14).
    //   Les SIM partent par la file, sans attendre le réseau ; la personne
    //   s'écrit en direct, et l'attendre d'abord bloquait tout hors ligne.
    //   Chaque SIM partie est notée au fil de l'envoi, et prise en compte même
    //   si la suite échoue : un second « Enregistrer » ne la renvoie pas.
    const parties = []
    const deja = (message) => (parties.length > 0 ? `SIM enregistrées. ${message}` : message)
    try {
      for (const sim of sims) {
        const geste = gesteDe(sim)
        if (!geste) continue
        const { simId } = (await commandeSim(geste)) ?? {}
        parties.push({ id: sim.id, simId: geste.action === 'ajouter' && simId ? simId : sim.id, valeurs: champsDeSim(sim) })
      }
      for (const nouvelle of nouvelles) {
        if (CHAMPS_SIM.every((c) => !nouvelle[c].trim())) continue
        const { simId } = (await commandeSim({ action: 'ajouter', clientId: fiche.id, sim: champsDeSim(nouvelle) })) ?? {}
        parties.push({ cle: nouvelle.cle, simId: simId ?? nouvelle.cle, valeurs: champsDeSim(nouvelle) })
      }

      const changes = personneChangee(personne, depart)
      if (Object.keys(changes).length > 0) {
        if (!navigator.onLine) {
          setErreur(deja('Nom et numéros : connexion nécessaire.'))
          return
        }
        await editClient(fiche.id, changes)
      }
      onFermer()
    } catch (err) {
      setErreur(deja(err?.message || 'La fiche n’a pas pu être enregistrée.'))
    } finally {
      prendreEnCompte(parties)
      setEnCours(false)
    }
  }

  /**
   * Les SIM parties deviennent celles de la fenêtre, sous l'identifiant que la
   * file leur a donné (relecture du lot E3, I-1). La liste en mémoire applique
   * déjà le geste en attente : une carte restée sous son ancien identifiant se
   * croyait en doublon d'elle-même, et une carte de fiche sans SIM, corrigée,
   * repartait en second « ajouter ». Une SIM ajoutée reste à l'écran.
   */
  const prendreEnCompte = (parties) => {
    if (parties.length === 0) return
    const cartes = new Map(parties.filter((p) => p.id).map((p) => [p.id, p]))
    const ajoutees = parties.filter((p) => p.cle)
    const cles = new Set(ajoutees.map((p) => p.cle))
    setSims((liste) => [
      ...liste.map((sim) => (cartes.has(sim.id) ? { ...sim, id: cartes.get(sim.id).simId } : sim)),
      ...ajoutees.map((p) => ({ id: p.simId, ...p.valeurs })),
    ])
    setNouvelles((liste) => liste.filter((n) => !cles.has(n.cle)))
    setSimsDepart((liste) => [
      ...liste.filter((sim) => !cartes.has(sim.id)),
      ...parties.map((p) => ({ ...(liste.find((sim) => sim.id === p.id) ?? {}), ...p.valeurs, id: p.simId })),
    ])
    if (parties.some((p) => p.id && p.simId !== p.id)) setFicheSansSim(false)
  }

  const deplacee = (cle) => (d) => {
    setNouvelles((liste) => liste.filter((n) => n.cle !== cle))
    setDeplacees((liste) => [...liste, { cle, ...d }])
  }

  const groupe = ({ cle, titre, valeurs, onChange, nouvelle = false }) => {
    const alerte = erreursSaisie.get(cle) ?? doublons.get(cle)
    const ailleurs = nouvelle && doublons.has(cle) ? porteurAilleurs(clients ?? [], valeurs, fiche.id) : null
    return (
    <fieldset
      key={cle}
      ref={(el) => { if (el) groupesRef.current.set(cle, el); else groupesRef.current.delete(cle) }}
      data-testid="groupe-sim"
      className={`rounded-lg border p-4 ${alerte ? 'border-danger' : 'border-line'}`}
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
              // L'alerte du groupe, reliée au code et au numéro (audit du 14 décembre, UI-09, M-3).
              aria-invalid={alerte && (c === 'codeAgent' || c === 'numeroAgent') ? true : undefined}
              aria-describedby={alerte && (c === 'codeAgent' || c === 'numeroAgent') ? `${cle}-alerte` : undefined}
              onChange={(e) => onChange(c, e.target.value)}
              className={alerte && (c === 'codeAgent' || c === 'numeroAgent') ? champEnDoublon : champ}
            />
          </div>
        ))}
      </div>
      {alerte && <p id={`${cle}-alerte`} role="alert" className="mt-2 text-sm font-medium text-danger">{alerte}</p>}
      {ailleurs && <DeplacerSim key={`${ailleurs.fiche.id}:${ailleurs.sim.id}`} porteur={ailleurs} ficheId={fiche.id} sim={valeurs} onDeplacee={deplacee(cle)} />}
    </fieldset>
    )
  }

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
            <input
              id="fiche-identite"
              type="text"
              value={personne.numeroIdentite}
              onChange={(e) => changerPersonne('numeroIdentite', e.target.value)}
              className={identitePrise ? champEnDoublon : champ}
              aria-invalid={Boolean(identitePrise) || undefined}
              aria-describedby={identitePrise ? 'fiche-identite-prise' : undefined}
            />
            {identitePrise && (
              <p id="fiche-identite-prise" role="alert" className="mt-1 text-sm text-danger">{messageNumeroIdentitePris(identitePrise)}</p>
            )}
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
                  className={numerosInvalides[index] || numerosPris[index] ? champEnDoublon : champ}
                  aria-invalid={numerosInvalides[index] || Boolean(numerosPris[index]) || undefined}
                  aria-describedby={!numerosInvalides[index] && numerosPris[index] ? `fiche-numero-${index}-pris` : undefined}
                />
                {numerosInvalides[index] && <p className="mt-1 text-sm text-danger">Numéro personnel invalide.</p>}
                {!numerosInvalides[index] && numerosPris[index] && (
                  <p id={`fiche-numero-${index}-pris`} role="alert" className="mt-1 text-sm text-danger">{messageNumeroPersonnelPris(numerosPris[index])}</p>
                )}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fiche-prevenir-nom" className="mb-1 block text-sm font-medium text-gray-700">Personne à prévenir</label>
              <input id="fiche-prevenir-nom" type="text" value={personne.prevenir.nom} onChange={(e) => changerPrevenir('nom', e.target.value)} placeholder="au dos de la CNIB" className={champ} />
            </div>
            <div>
              <label htmlFor="fiche-prevenir-numero" className="mb-1 block text-sm font-medium text-gray-700">Numéro de la personne à prévenir</label>
              <input id="fiche-prevenir-numero" type="tel" value={personne.prevenir.numero} onChange={(e) => changerPrevenir('numero', e.target.value)} placeholder="8 chiffres" className={champ} />
            </div>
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
            nouvelle: true,
          }))}
          {deplacees.map((d) => <div key={d.cle}><SimDeplacee code={d.code} nom={d.nom} /></div>)}
          <button
            type="button"
            disabled={pleine}
            onClick={() => setNouvelles((liste) => [...liste, { cle: `n${++numeroGroupe}`, ...SIM_VIDE }])}
            title={pleine ? `${MAX_SIMS} SIM au plus par fiche` : undefined}
            className="rounded border border-dashed border-brand-500 px-4 py-2 text-sm font-medium text-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <span aria-hidden="true">+ </span>Ajouter une SIM
          </button>
        </div>

        {erreur && <p role="alert" className="text-sm font-medium text-danger">{erreur}</p>}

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

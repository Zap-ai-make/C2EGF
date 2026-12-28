import { useState, useEffect, useId, useLayoutEffect, useMemo, useContext, useRef } from 'react'
import PageHeader from './ui/PageHeader'
import { useToast } from '../hooks/useToast'
import { getStorageKey } from '../config/clientIsolation'
import {
  champsAgent, cleNumeroIdentite, clesNumerosPersonnels, libelleAgent, messageFicheExistante, messageNumeroIdentitePris,
  messageNumeroPersonnelPris, porteurNumeroIdentite, porteurNumeroPersonnel,
} from '../utils/agentFields.js'
import { porteurDe, simsDe } from '../utils/simsFiche.js'
import { lirePersonneAPrevenir } from '../utils/personneAPrevenir.js'
import { ClientsContext } from '../context/ClientsContext.jsx'
import { AuthContext } from '../context/AuthContext'
import Toast from './Toast'
import { SimDeplacee, aLaFicheDe, nomDeFiche } from './clients/DeplacerSim.jsx'

/**
 * « Nouvelle SIM pour X » (plan 9). ⚠ IL PREND LE FOCUS, comme `SimDeplacee`
 * (relecture du plan 9, I-2) : le bouton cliqué a disparu avec les champs de la
 * personne, et sans cela le focus tomberait sur la page. `role="status"`
 * annonce le changement de mode aux lecteurs d'écran.
 */
function TitreNouvelleSim({ fiche }) {
  const ref = useRef(null)
  useLayoutEffect(() => { ref.current?.focus() }, [])
  return (
    <p ref={ref} role="status" tabIndex={-1} className="rounded text-sm font-semibold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
      Nouvelle SIM pour {nomDeFiche(fiche)}
    </p>
  )
}

const chiffresDe = (valeur) => String(valeur ?? '').replace(/\D/g, '')

const EMPTY_CLIENT_FORM = {
  nom: '',
  prenom: '',
  numeroIdentite: '',
  numeroPersonnel: '',
  // Jusqu'à trois numéros personnels (spec 2026-12-04) : le premier, et deux
  // autres. Une case vide ne part pas.
  autresNumerosPersonnels: ['', ''],
  // Recopiée du dos de la CNIB (contrat Oxygen v11 §14.3). Vide, elle ne part pas.
  personneAPrevenir: { nom: '', numero: '' },
  // Deux champs distincts depuis la séparation. `orange` n'est plus saisi : il
  // reste lu sur les fiches d'avant, et jamais réécrit.
  codeAgent: '',
  numeroAgent: '',
  moov: '',
  telecel: '',
  coris: '',
  sank: '',
  localite: '',
  agentCommercial: ''
}

const LEGACY_CLIENT_FORM_DRAFT_KEY = getStorageKey('client_form_draft')

/** Le format de `numeroPersonnel` dans `validClient` (firestore.rules). */
const NUMERO_PERSONNEL_VALIDE = /^[0-9+\-\s()/]{8,120}$/

/**
 * La localité et le commercial que la prise avait remplis s'en vont avec elle,
 * sauf s'ils ont été retouchés depuis (relecture du plan 8, M-9).
 */
const sansLaPrise = (donnees, prise) => ({
  ...donnees,
  ...(prise.rempli.localite && donnees.localite === prise.rempli.localite ? { localite: '' } : {}),
  ...(prise.rempli.agentCommercial && donnees.agentCommercial === prise.rempli.agentCommercial ? { agentCommercial: '' } : {}),
})

/**
 * @param {object} [valeursDeDepart] — champs pré-remplis d'une CRÉATION (le code
 *   tapé dans la transaction). À ne pas confondre avec `initialData`, qui fait
 *   passer le formulaire en modification d'une fiche existante.
 * @param {(fiche: object, sim?: object) => void} [onOuvrirFiche] — reçoit aussi
 *   la SIM trouvée : une transaction la prend, et non la principale.
 * @param {boolean} [pourUneTransaction] — ouvrir la fiche d'une personne déjà
 *   connue y choisirait sa SIM principale, pas la SIM tapée : seul « C'est
 *   elle : ajouter la SIM à sa fiche » est proposé.
 * @param {(mode: 'client'|'sim') => void} [onModeChange] — « sim » quand le
 *   formulaire ajoute une SIM à la fiche d'une personne déjà connue : l'écran
 *   qui l'ouvre peut changer son titre.
 */
function ClientForm({ onSubmit, initialData = null, title = 'Ajouter un client', embedded = false, onOuvrirFiche = null, valeursDeDepart = null, pourUneTransaction = false, onModeChange = null }) {
  const { toasts, showToast, removeToast } = useToast()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formData, setFormData] = useState(() => {
    const depart = Object.fromEntries(
      Object.entries(valeursDeDepart ?? {}).filter(([cle, valeur]) => cle in EMPTY_CLIENT_FORM && typeof valeur === 'string'),
    )
    return { ...EMPTY_CLIENT_FORM, ...depart }
  })

  // ⚠ LES CONTEXTES SONT LUS SANS LEUR HOOK, DÉLIBÉRÉMENT. `useClients()` lève
  //   quand le fournisseur manque — ce qui est juste pour un écran qui ne peut
  //   pas vivre sans la liste, et faux ici : le contrôle de doublon est un
  //   confort de saisie, pas une condition d'existence du formulaire. Sans
  //   fournisseur (un test de rendu isolé), il s'efface au lieu de tout casser.
  //   Le serveur, lui, refuse dans tous les cas — voir `_refuserDoublonAgent`.
  const clientsContext = useContext(ClientsContext)
  const authContext = useContext(AuthContext)
  const clientsConnus = clientsContext?.clients
  const storeIdCourant = authContext?.userProfile?.storeId ?? null

  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_CLIENT_FORM_DRAFT_KEY)
    } catch {
      // Le stockage peut être indisponible ; le formulaire reste en mémoire uniquement.
    }
  }, [])

  // Charger les données initiales si on modifie
  useEffect(() => {
    if (initialData) {
      setFormData({
        nom: initialData.nom || '',
        prenom: initialData.prenom || '',
        numeroIdentite: initialData.numeroIdentite || '',
        numeroPersonnel: initialData.numeroPersonnel || '',
        autresNumerosPersonnels: [0, 1].map((i) => initialData.autresNumerosPersonnels?.[i] || ''),
        personneAPrevenir: { nom: initialData.personneAPrevenir?.nom || '', numero: initialData.personneAPrevenir?.numero || '' },
        // Une fiche d'avant la séparation arrive avec son seul `orange` : on la
        // PRÉ-RÉPARTIT ici, pour que la modifier suffise à la ranger pour de bon.
        ...champsAgent(initialData),
        moov: initialData.moov || '',
        telecel: initialData.telecel || '',
        coris: initialData.coris || '',
        sank: initialData.sank || '',
        localite: initialData.localite || '',
        agentCommercial: initialData.agentCommercial || ''
      })
    }
  }, [initialData])

  /**
   * La SIM prise à une autre fiche (« Déplacer la SIM dans cette fiche »,
   * retours de l'essai du 2026-12-09) : elle part avec la fiche, à
   * l'enregistrement. Fermer le formulaire sans enregistrer ne déplace rien.
   */
  const [simPrise, setSimPrise] = useState(null)

  const handleChange = (e) => {
    const { name, value } = e.target
    // Un autre code ou numéro tapé : ce n'est plus la SIM prise.
    const annulee = (name === 'codeAgent' || name === 'numeroAgent') ? simPrise : null
    if (annulee) setSimPrise(null)
    setFormData(prev => ({
      ...(annulee ? sansLaPrise(prev, annulee) : prev),
      [name]: value
    }))
  }

  const changerAutreNumero = (index, value) => {
    setFormData(prev => ({
      ...prev,
      autresNumerosPersonnels: prev.autresNumerosPersonnels.map((n, i) => (i === index ? value : n)),
    }))
  }

  const changerPersonneAPrevenir = (cle, value) => {
    setFormData(prev => ({ ...prev, personneAPrevenir: { ...prev.personneAPrevenir, [cle]: value } }))
  }

  /**
   * La fiche qui porte déjà le code ou le numéro en train d'être tapé.
   *
   * ⚠ LE CONTRÔLE SE FAIT PENDANT LA SAISIE, PAS À L'ENREGISTREMENT. Le serveur
   *   refusait déjà un doublon, mais à la fin : on remplissait quinze champs
   *   pour apprendre que la fiche existait. Ici la liste des clients est déjà en
   *   mémoire — aucune requête réseau —, donc le signal peut arriver au moment
   *   où l'information devient utile, c'est-à-dire tout de suite.
   *
   *   On cherche les DEUX champs, et chacun dans les deux colonnes : la boutique
   *   qui tape un numéro agent dans la case code agent doit être arrêtée aussi.
   *
   *   Avec la SIM trouvée (`porteurDe`, la règle même du serveur) : le message
   *   dit si c'est son code ou son numéro agent, et la ligne d'identité la
   *   montre elle, pas la principale (retours de l'essai du 2026-12-09).
   */
  const codeAgentSaisi = formData.codeAgent
  const numeroAgentSaisi = formData.numeroAgent

  const doublonAgent = useMemo(() => {
    for (const [champ, saisieBrute] of [['codeAgent', codeAgentSaisi], ['numeroAgent', numeroAgentSaisi]]) {
      const saisie = String(saisieBrute ?? '').trim()
      if (!saisie) continue
      // La liste entière et la fiche à écarter : l'index de la liste sert (PERF-06).
      const trouve = porteurDe(clientsConnus ?? [], saisie, null, { saufFiche: initialData?.id ?? null })
      if (!trouve) continue
      const numero = chiffresDe(trouve.sim.numeroAgent)
      const sorte = numero !== '' && numero === chiffresDe(saisie) ? 'numéro agent' : 'code agent'
      return { champ, saisie, existant: trouve.fiche, sim: trouve.sim, sorte }
    }
    return null
  }, [codeAgentSaisi, numeroAgentSaisi, clientsConnus, initialData?.id])

  // La SIM prise n'est plus un doublon : elle part avec cette fiche.
  // ⚠ PAS PENDANT L'ENVOI (relecture du plan 8, M-2) : la fiche en cours de
  //   création arrive dans la liste avant que l'envoi ne rende la main, et
  //   serait prise pour « une autre » fiche.
  const doublonBloquant = !isSubmitting && doublonAgent && !(simPrise && doublonAgent.existant.id === simPrise.fiche.id)
    ? doublonAgent
    : null

  /**
   * « Déplacer la SIM dans cette fiche » : la SIM tapée est sur la fiche d'une
   * autre personne. En création seulement — une fiche ouverte en modification
   * garde l'alerte seule.
   */
  const porteur = !initialData && doublonAgent
    ? { fiche: doublonAgent.existant, sim: doublonAgent.sim, derniere: simsDe(doublonAgent.existant).length === 1 }
    : null

  /** La SIM entière remplit ses cases ; la localité et le commercial, s'ils sont vides. */
  const prendreLaSim = () => {
    if (!porteur) return
    const { fiche, sim, derniere } = porteur
    const rempli = {
      localite: formData.localite ? null : (sim.localite || null),
      agentCommercial: formData.agentCommercial ? null : (sim.agentCommercial || null),
    }
    setFormData((prev) => ({
      ...prev,
      codeAgent: sim.codeAgent ?? '',
      numeroAgent: sim.numeroAgent ?? '',
      localite: prev.localite || sim.localite || '',
      agentCommercial: prev.agentCommercial || sim.agentCommercial || '',
    }))
    setSimPrise({ fiche, sim, derniere, rempli, code: sim.codeAgent || sim.numeroAgent, nom: nomDeFiche(fiche) })
  }

  /**
   * Un numéro personnel tapé qui est déjà celui d'une autre fiche (retours de
   * l'essai du 2026-12-09). En modification, un numéro que la fiche portait
   * déjà n'est pas contrôlé : un doublon d'avant ne bloque pas la fiche.
   *
   * ⚠ MÉMORISÉ (relecture du plan 8, M-3) : chaque numéro parcourt toute la
   *   base, et le formulaire se redessine à chaque frappe de n'importe quel
   *   champ. Pas pendant l'envoi : voir `doublonBloquant`.
   */
  const { numeroPersonnel: premierNumero, autresNumerosPersonnels: autresNumeros } = formData
  const numeroPris = useMemo(() => {
    if (isSubmitting) return null
    const depart = new Set([initialData?.numeroPersonnel, ...(initialData?.autresNumerosPersonnels ?? [])].flatMap(clesNumerosPersonnels))
    for (const [index, numero] of [premierNumero, ...autresNumeros].entries()) {
      const cles = clesNumerosPersonnels(numero)
      if (cles.length > 0 && cles.every((cle) => depart.has(cle))) continue
      const fiche = porteurNumeroPersonnel(clientsConnus ?? [], numero, initialData?.id ?? null)
      if (fiche) return { index, fiche }
    }
    return null
  }, [isSubmitting, premierNumero, autresNumeros, clientsConnus, initialData])

  /** Le numéro d'identité tapé qui est déjà celui d'une autre fiche (plan 9). */
  const identiteSaisie = formData.numeroIdentite
  const identitePrise = useMemo(() => {
    if (isSubmitting) return null
    const cle = cleNumeroIdentite(identiteSaisie)
    if (!cle || cle === cleNumeroIdentite(initialData?.numeroIdentite)) return null
    return porteurNumeroIdentite(clientsConnus ?? [], identiteSaisie, initialData?.id ?? null)
  }, [isSubmitting, identiteSaisie, clientsConnus, initialData])

  // La personne déjà connue : par sa pièce d'identité d'abord, puis par ses
  // numéros personnels — jamais par son nom (décision de l'utilisateur, plan 9).
  // ⚠ DEUX FICHES DÉSIGNÉES (l'identité l'une, un numéro l'autre) : on ne sait
  //   pas laquelle est la personne. Les deux sont dites, et rien n'est
  //   proposé à la place de la caissière (relecture du plan 9, M-4).
  const personneConnue = !identitePrise && !numeroPris ? null : (() => {
    const deuxFiches = Boolean(identitePrise && numeroPris && numeroPris.fiche.id !== identitePrise.id)
    return {
      fiche: identitePrise ?? numeroPris.fiche,
      messages: [
        ...(identitePrise ? [messageNumeroIdentitePris(identitePrise)] : []),
        ...(numeroPris && (!identitePrise || deuxFiches) ? [messageNumeroPersonnelPris(numeroPris.fiche)] : []),
      ],
      deuxFiches,
    }
  })()

  /**
   * « C'est elle : ajouter la SIM à sa fiche » (plan 9) : le formulaire ne crée
   * plus de fiche, il ajoute la SIM à la sienne. Une SIM prise à cette même
   * fiche n'a rien à y faire : la prise est annulée, l'alerte le dira.
   */
  const [ficheCible, setFicheCible] = useState(null)
  const cestElleRef = useRef(null)
  const [focusSurCestElle, setFocusSurCestElle] = useState(false)
  const choisirLaPersonne = (fiche) => {
    if (simPrise?.fiche.id === fiche.id) {
      setFormData((prev) => sansLaPrise(prev, simPrise))
      setSimPrise(null)
    }
    setFicheCible(fiche)
  }
  // « Annuler » : le focus revient au bouton qui revient (relecture du plan 9, I-2).
  const revenirALaCreation = () => {
    setFicheCible(null)
    setFocusSurCestElle(true)
  }
  useLayoutEffect(() => {
    if (!focusSurCestElle || ficheCible) return
    cestElleRef.current?.focus()
    setFocusSurCestElle(false)
  }, [focusSurCestElle, ficheCible])

  // L'écran qui ouvre le formulaire suit son mode (son titre, relecture du plan 9, M-10).
  useEffect(() => {
    onModeChange?.(ficheCible ? 'sim' : 'client')
  }, [ficheCible, onModeChange])

  // ⚠ LA FICHE CHOISIE EST RELUE (relecture du plan 9, M-1) : supprimée
  //   entre-temps (sa dernière SIM retirée ailleurs), le formulaire revient à
  //   la création au lieu de buter sur « Fiche introuvable. ».
  useEffect(() => {
    if (!ficheCible || !Array.isArray(clientsConnus)) return
    if (clientsConnus.some((fiche) => fiche?.id === ficheCible.id)) return
    showToast(`La fiche de ${nomDeFiche(ficheCible)} n’existe plus.`, 'error')
    setFicheCible(null)
  }, [ficheCible, clientsConnus, showToast])

  /** Les données à envoyer, ou `null` après avoir dit ce qui ne va pas. */
  const donneesAEnvoyer = () => {
    // Validation alignée sur validClient() de firestore.rules (nom/prenom : 2-50 caractères)
    if (!formData.nom || !formData.prenom) {
      showToast('Le nom et le prénom sont obligatoires', 'error')
      return null
    }
    if (formData.nom.length < 2) {
      showToast('Le nom doit comporter au moins 2 caractères', 'error')
      return null
    }
    if (formData.nom.length > 50) {
      showToast('Le nom ne peut pas dépasser 50 caractères', 'error')
      return null
    }
    if (formData.prenom.length < 2) {
      showToast('Le prénom doit comporter au moins 2 caractères', 'error')
      return null
    }
    if (formData.prenom.length > 50) {
      showToast('Le prénom ne peut pas dépasser 50 caractères', 'error')
      return null
    }

    // Les autres numéros, au format de `numeroPersonnel` (règle `validAutresNumeros`) :
    // refusés ici, pas après l'envoi par les règles (revue finale, I4).
    const malForme = formData.autresNumerosPersonnels
      .findIndex((numero) => numero.trim() !== '' && !NUMERO_PERSONNEL_VALIDE.test(numero.trim()))
    if (malForme >= 0) {
      showToast(`Numéro personnel ${malForme + 2} invalide.`, 'error')
      return null
    }

    const prevenir = lirePersonneAPrevenir(formData.personneAPrevenir)
    if (prevenir.erreur) {
      showToast(prevenir.erreur, 'error')
      return null
    }

    // Les autres numéros : seulement ceux qui sont remplis, et la clé absente
    // s'il n'y en a aucun — une fiche sans eux reste exactement celle d'avant.
    // La personne à prévenir de même ; vidée sur une fiche qui en avait une,
    // `null` la retire.
    const { autresNumerosPersonnels, personneAPrevenir: _saisie, ...donnees } = formData
    const autres = autresNumerosPersonnels.map((n) => n.trim()).filter(Boolean)
    return {
      ...donnees,
      ...(autres.length > 0 ? { autresNumerosPersonnels: autres } : {}),
      ...(prevenir.personne || initialData?.personneAPrevenir ? { personneAPrevenir: prevenir.personne } : {}),
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    // ⚠ LE BLOCAGE EST ICI AUSSI, et pas seulement sur le bouton désactivé. Un
    //   formulaire se soumet aussi par la touche Entrée, et un bouton grisé ne
    //   l'en empêche pas dans tous les navigateurs.
    if (doublonBloquant) {
      showToast(messageFicheExistante(doublonBloquant.existant, storeIdCourant, doublonBloquant.sorte), 'error')
      return
    }

    // La SIM seule, ajoutée à la fiche de la personne — ou déplacée vers elle.
    if (ficheCible) {
      const { codeAgent, numeroAgent, localite, agentCommercial } = formData
      if (!codeAgent.trim() && !numeroAgent.trim()) {
        showToast('Une SIM a besoin d’un code ou d’un numéro agent.', 'error')
        return
      }
      try {
        setIsSubmitting(true)
        await onSubmit({ codeAgent, numeroAgent, localite, agentCommercial }, {
          dansLaFiche: ficheCible.id,
          ...(simPrise ? { simDe: { sourceId: simPrise.fiche.id, sourceSimId: simPrise.sim.id } } : {}),
        })
        showToast(`SIM ajoutée ${aLaFicheDe(ficheCible)}`, 'success')
        setFormData(EMPTY_CLIENT_FORM)
        setSimPrise(null)
        setFicheCible(null)
      } catch (error) {
        console.error('Erreur formulaire client:', error)
        if (simPrise) {
          setFormData((prev) => sansLaPrise(prev, simPrise))
          setSimPrise(null)
        }
        showToast(error.message || 'La SIM n’a pas pu être ajoutée.', 'error')
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    if (personneConnue) {
      showToast(personneConnue.messages[0], 'error')
      return
    }

    const aEnvoyer = donneesAEnvoyer()
    if (!aEnvoyer) return

    try {
      setIsSubmitting(true)
      // La SIM prise part avec la fiche : la fiche sans code, puis le
      // déplacement vers elle (`addClient`, option `simDe`).
      if (simPrise) await onSubmit(aEnvoyer, { simDe: { sourceId: simPrise.fiche.id, sourceSimId: simPrise.sim.id } })
      else await onSubmit(aEnvoyer)
      showToast(initialData ? 'Client modifié avec succès' : 'Client enregistré avec succès', 'success')

      // Reset du formulaire seulement si on n'est pas en mode modification
      if (!initialData) {
        setFormData(EMPTY_CLIENT_FORM)
        setSimPrise(null)
      }
    } catch (error) {
      console.error('Erreur formulaire client:', error)
      // Refusée, la prise est annulée : l'alerte redit où est la SIM, au lieu
      // d'un « déplacée » resté à côté du refus (relecture du plan 8, M-1).
      if (simPrise) {
        setFormData((prev) => sansLaPrise(prev, simPrise))
        setSimPrise(null)
      }
      showToast(error.message || 'Impossible d’enregistrer le client', 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClasses = "w-full rounded border border-line px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
  const inputEnDoublon = "w-full rounded border-2 border-warn/60 bg-warn-soft px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-warn"

  /**
   * « OUEDRAOGO SALIF · Code 0123456 · N° 01234567 · POUYTENGA » — de quoi
   * reconnaître la fiche, par la SIM trouvée quand il y en a une.
   */
  const ligneIdentite = (fiche, sim = null) => [
    `${fiche?.nom ?? ''} ${fiche?.prenom ?? ''}`.trim() || '(sans nom)',
    libelleAgent(sim ?? fiche),
    sim?.localite || fiche?.localite,
  ].filter(Boolean).join(' · ')

  // Déplacer la SIM n'a de sens que depuis une AUTRE fiche que celle de la
  // personne choisie : déjà sur la sienne, il n'y a rien à déplacer.
  const deplacable = Boolean(porteur) && porteur.fiche.id !== ficheCible?.id

  /**
   * ⚠ LA DERNIÈRE SIM DE L'AUTRE FICHE SE PREND APRÈS CONFIRMATION (réponse 4
   *   de l'utilisateur, 15 décembre) : la fiche disparaîtra à l'enregistrement.
   *   La même règle que « Déplacer vers cette fiche » (décision n° 1 du 14
   *   décembre) : « Annuler le déplacement » d'abord, avec le focus ; Échap
   *   l'annule sans fermer la fenêtre. La question vaut pour CE porteur : un
   *   code changé la retire.
   */
  const clePorteur = porteur ? `${porteur.fiche.id}:${porteur.sim.id}` : null
  const [confirmerPour, setConfirmerPour] = useState(null)
  // Un code changé ferme la question pour de bon : retapé, il ne la rouvre pas
  // en pleine frappe (relecture du lot E4, mineur 3).
  useEffect(() => { setConfirmerPour(null) }, [clePorteur])
  const confirmationOuverte = confirmerPour !== null && confirmerPour === clePorteur
  const idQuestionPrise = useId()
  const annulerPriseRef = useRef(null)
  const boutonPriseRef = useRef(null)
  const retourAuBoutonPrise = useRef(false)
  useLayoutEffect(() => {
    if (confirmationOuverte) annulerPriseRef.current?.focus()
    else if (retourAuBoutonPrise.current) {
      retourAuBoutonPrise.current = false
      boutonPriseRef.current?.focus()
    }
  }, [confirmationOuverte])
  const demanderPrise = () => (porteur?.derniere ? setConfirmerPour(clePorteur) : prendreLaSim())
  const annulerPrise = () => {
    retourAuBoutonPrise.current = true
    setConfirmerPour(null)
  }
  const confirmerPrise = () => {
    setConfirmerPour(null)
    prendreLaSim()
  }

  /** Le numéro personnel déjà pris ailleurs se voit dans sa case. */
  const champNumero = (index) => (numeroPris?.index === index
    ? { className: inputEnDoublon, 'aria-invalid': true, 'aria-describedby': 'client-doublon-numero' }
    : { className: inputClasses })

  const formContent = (
    <>
      <form onSubmit={handleSubmit} className={embedded ? 'grid grid-cols-1 gap-x-7 gap-y-5 md:grid-cols-2' : 'space-y-4'}>
        {/* Une personne déjà connue (plan 9) : seule la SIM se remplit, elle ira sur sa fiche. */}
        {ficheCible && (
          <div className={`${embedded ? 'md:col-span-2' : ''} flex flex-wrap items-center justify-between gap-2 rounded border border-brand-500/40 bg-brand-50 p-3`}>
            <div>
              <TitreNouvelleSim fiche={ficheCible} />
              <p className="mt-1 text-sm text-gray-700">{ligneIdentite(ficheCible)}</p>
            </div>
            <button
              type="button"
              onClick={revenirALaCreation}
              className="rounded border border-line px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              Annuler
            </button>
          </div>
        )}

        {!ficheCible && (
        <>
        <div>
          <label htmlFor="client-nom" className="block text-sm font-medium text-gray-700 mb-1">
            Nom <span className="text-danger" aria-hidden="true">*</span>
          </label>
          <input
            id="client-nom"
            type="text"
            name="nom"
            value={formData.nom}
            onChange={handleChange}
            className={inputClasses}
            required
          />
        </div>

        <div>
          <label htmlFor="client-prenom" className="block text-sm font-medium text-gray-700 mb-1">
            Prénom <span className="text-danger" aria-hidden="true">*</span>
          </label>
          <input
            id="client-prenom"
            type="text"
            name="prenom"
            value={formData.prenom}
            onChange={handleChange}
            className={inputClasses}
            required
          />
        </div>

        <div>
          <label htmlFor="client-identite" className="block text-sm font-medium text-gray-700 mb-1">
            Numéro d'identité
          </label>
          <input
            id="client-identite"
            type="text"
            name="numeroIdentite"
            value={formData.numeroIdentite}
            onChange={handleChange}
            className={identitePrise ? inputEnDoublon : inputClasses}
            aria-invalid={Boolean(identitePrise) || undefined}
            aria-describedby={identitePrise ? 'client-doublon-numero' : undefined}
          />
        </div>

        <div>
          <label htmlFor="client-telephone" className="block text-sm font-medium text-gray-700 mb-1">
            Numéro personnel
          </label>
          <input
            id="client-telephone"
            type="text"
            name="numeroPersonnel"
            value={formData.numeroPersonnel}
            onChange={handleChange}
            {...champNumero(0)}
          />
        </div>

        {[0, 1].map((index) => (
          <div key={index}>
            <label htmlFor={`client-telephone-${index + 2}`} className="block text-sm font-medium text-gray-700 mb-1">
              {`Numéro personnel ${index + 2}`}
            </label>
            <input
              id={`client-telephone-${index + 2}`}
              type="text"
              value={formData.autresNumerosPersonnels[index]}
              onChange={(e) => changerAutreNumero(index, e.target.value)}
              placeholder="facultatif"
              {...champNumero(index + 1)}
            />
          </div>
        ))}

        {/* Pas dans la création depuis une transaction, qui doit rester courte
            (décision du 2026-12-28) : la fiche se complète ensuite. */}
        {!pourUneTransaction && (
          <>
            <div>
              <label htmlFor="client-prevenir-nom" className="block text-sm font-medium text-gray-700 mb-1">
                Personne à prévenir
              </label>
              <input
                id="client-prevenir-nom"
                type="text"
                value={formData.personneAPrevenir.nom}
                onChange={(e) => changerPersonneAPrevenir('nom', e.target.value)}
                placeholder="au dos de la CNIB"
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="client-prevenir-numero" className="block text-sm font-medium text-gray-700 mb-1">
                Numéro de la personne à prévenir
              </label>
              <input
                id="client-prevenir-numero"
                type="tel"
                value={formData.personneAPrevenir.numero}
                onChange={(e) => changerPersonneAPrevenir('numero', e.target.value)}
                placeholder="8 chiffres"
                className={inputClasses}
              />
            </div>
          </>
        )}

        {/* Les nom, prénom, localité et commercial peuvent se répéter, pas les
            numéros personnels ni d'identité (retours de l'essai du 2026-12-09) :
            ils reconnaissent une personne qui a déjà sa fiche (plan 9). */}
        {personneConnue && (
          <div
            id="client-doublon-numero"
            role="alert"
            className={`${embedded ? 'md:col-span-2' : ''} rounded border border-warn/40 bg-warn-soft p-3`}
          >
            {personneConnue.messages.map((message) => (
              <p key={message} className="text-sm font-semibold text-gray-900">{message}</p>
            ))}
            <p className="mt-1 text-sm text-gray-700">{ligneIdentite(personneConnue.fiche)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {!initialData && !personneConnue.deuxFiches && (
                <button
                  ref={cestElleRef}
                  type="button"
                  onClick={() => choisirLaPersonne(personneConnue.fiche)}
                  className="rounded bg-brand-500 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  C’est elle : ajouter la SIM à sa fiche
                </button>
              )}
              {/* ⚠ DANS UNE TRANSACTION, PAS D'« OUVRIR » (relecture du plan 8, I-1) :
                  choisir sa fiche y prendrait sa SIM principale, et la SIM tapée,
                  qui n'est pas sur sa fiche, serait perdue. */}
              {pourUneTransaction ? null : onOuvrirFiche ? (
                <button
                  type="button"
                  onClick={() => onOuvrirFiche(personneConnue.fiche)}
                  className="rounded border border-brand-500 px-4 py-1.5 text-sm font-medium text-brand-500 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  Ouvrir sa fiche pour la modifier
                </button>
              ) : (
                <p className="text-sm text-gray-700">Ouvrir sa fiche depuis la liste des clients pour la modifier.</p>
              )}
            </div>
          </div>
        )}
        </>
        )}

        <div>
          <label htmlFor="client-code-agent" className="block text-sm font-medium text-gray-700 mb-1">
            Code agent
          </label>
          <input
            id="client-code-agent"
            type="text"
            name="codeAgent"
            inputMode="numeric"
            value={formData.codeAgent}
            onChange={handleChange}
            className={doublonBloquant?.champ === 'codeAgent' ? inputEnDoublon : inputClasses}
            aria-invalid={doublonBloquant?.champ === 'codeAgent' || undefined}
            aria-describedby={doublonBloquant ? 'client-doublon-agent' : undefined}
          />
        </div>

        <div>
          <label htmlFor="client-numero-agent" className="block text-sm font-medium text-gray-700 mb-1">
            Numéro agent
          </label>
          <input
            id="client-numero-agent"
            type="text"
            name="numeroAgent"
            inputMode="numeric"
            value={formData.numeroAgent}
            onChange={handleChange}
            className={doublonBloquant?.champ === 'numeroAgent' ? inputEnDoublon : inputClasses}
            aria-invalid={doublonBloquant?.champ === 'numeroAgent' || undefined}
            aria-describedby={doublonBloquant ? 'client-doublon-agent' : undefined}
          />
        </div>

        {/* ⚠ L'AVERTISSEMENT OCCUPE LES DEUX COLONNES, juste sous les deux champs
            qu'il concerne. Relégué en bas près du bouton, il arrive après que le
            reste du formulaire a été rempli — c'est-à-dire trop tard pour servir. */}
        {/* La SIM prise à l'autre fiche remplace l'alerte : elle partira avec cette fiche. */}
        {simPrise && !doublonBloquant ? (
          <div className={embedded ? 'md:col-span-2' : ''}>
            <SimDeplacee code={simPrise.code} nom={simPrise.nom} />
            {simPrise.derniere && (
              <p className="mt-1 text-sm text-gray-700">La fiche de {simPrise.nom} sera supprimée à l’enregistrement.</p>
            )}
          </div>
        ) : doublonBloquant && (
          <div className={`${embedded ? 'md:col-span-2' : ''} rounded border border-warn/40 bg-warn-soft p-3`}>
            {/* La question est hors de l'alerte : dedans, elle serait relue avec
                toute l'alerte, puis encore avec le focus (relecture du lot E4). */}
            <div id="client-doublon-agent" role="alert">
              <p className="text-sm font-semibold text-gray-900">
                {messageFicheExistante(doublonBloquant.existant, storeIdCourant, doublonBloquant.sorte, { creation: !ficheCible })}
              </p>
              <p className="mt-1 text-sm text-gray-700">
                {ligneIdentite(doublonBloquant.existant, doublonBloquant.sim)}
              </p>
              {/* Seulement quand le déplacement est proposé (relecture du plan 9, I-1) :
                  sur la fiche de la personne choisie, rien ne serait supprimé. */}
              {deplacable && porteur.derniere && !confirmationOuverte && (
                <p className="mt-1 text-sm text-gray-700">La fiche de {nomDeFiche(porteur.fiche)} sera supprimée.</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {onOuvrirFiche ? (
                  <button
                    type="button"
                    onClick={() => onOuvrirFiche(doublonBloquant.existant, doublonBloquant.sim)}
                    className="rounded bg-brand-500 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Ouvrir sa fiche pour la modifier
                  </button>
                ) : (
                  <p className="text-sm text-gray-700">
                    Ouvrir sa fiche depuis la liste des clients pour la modifier.
                  </p>
                )}
                {deplacable && !confirmationOuverte && (
                  <button
                    ref={boutonPriseRef}
                    type="button"
                    onClick={demanderPrise}
                    className="rounded border border-brand-500 px-4 py-1.5 text-sm font-medium text-brand-500 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Déplacer la SIM dans cette fiche
                  </button>
                )}
              </div>
            </div>
            {deplacable && confirmationOuverte && (
              <div
                role="group"
                aria-label="Confirmer le déplacement"
                aria-describedby={idQuestionPrise}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  e.stopPropagation()
                  annulerPrise()
                }}
                className="mt-2 space-y-2"
              >
                <p id={idQuestionPrise} className="text-sm font-medium text-gray-900">La fiche de {nomDeFiche(porteur.fiche)} sera supprimée. Déplacer quand même ?</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    ref={annulerPriseRef}
                    type="button"
                    onClick={annulerPrise}
                    className="rounded border border-line bg-surface px-4 py-1.5 text-sm font-medium text-ink hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Annuler le déplacement
                  </button>
                  <button
                    type="button"
                    onClick={confirmerPrise}
                    className="rounded bg-danger px-4 py-1.5 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Déplacer et supprimer la fiche
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div>
          <label htmlFor="client-localite" className="block text-sm font-medium text-gray-700 mb-1">
            Localité
          </label>
          <input
            id="client-localite"
            type="text"
            name="localite"
            value={formData.localite}
            onChange={handleChange}
            className={inputClasses}
          />
        </div>

        <div>
          <label htmlFor="client-commercial" className="block text-sm font-medium text-gray-700 mb-1">
            Nom de l'agent commercial
          </label>
          <input
            id="client-commercial"
            type="text"
            name="agentCommercial"
            value={formData.agentCommercial}
            onChange={handleChange}
            className={inputClasses}
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting || Boolean(doublonBloquant) || (!ficheCible && Boolean(personneConnue))}
          className={`${embedded ? 'md:col-span-2 md:justify-self-end' : 'mt-6'} rounded bg-brand-500 px-6 py-2 font-medium text-white transition-colors hover:bg-brand-600 disabled:bg-gray-300 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400`}
        >
          {isSubmitting ? 'Enregistrement...' : ficheCible ? 'Ajouter la SIM' : initialData ? 'Modifier' : 'Enregistrer'}
        </button>
      </form>

      {/* Toasts */}
      <div className="fixed top-0 right-0 z-50 space-y-2 p-4">
        {toasts.map(toast => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>
    </>
  )

  if (embedded) {
    return formContent
  }

  return (
    <div className="bg-white rounded-lg shadow-md p-6 w-full">
      <PageHeader title={title} />
      {formContent}
    </div>
  )
}

export default ClientForm

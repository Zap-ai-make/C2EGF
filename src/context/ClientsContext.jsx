import { useState, useEffect, useContext, createContext, useMemo } from 'react'
import { STORAGE_KEYS } from '../constants'
import { firestoreService, normaliserChampsAgent } from '../services/firestore'
import { parsefrenchDate } from '../utils/helpers.js'
import {
  messageDoublonAgent, messageNumeroIdentitePris, messageNumeroPersonnelPris, porteurNumeroIdentite, porteurNumeroPersonnel, trouverFicheAgent,
} from '../utils/agentFields.js'
import { CLIENT, SIM } from '../services/fileEnvoi.js'
import { executerCommandeSim } from '../services/simService.js'
import { AuthContext } from './AuthContext'
import { EnvoisContext } from './envoisContexte.js'
import { appliquerSimsEnAttente, clientsEnAttente } from '../utils/envoisEnAttente.js'
import { appliquerGeste, deplacerSim, lignesSim, nouvelIdSim, porteurDe, simsDe } from '../utils/simsFiche.js'
import { creerVerificationDe } from '../utils/verificationsFiches.js'
import { jourUTC } from '../utils/verificationCompte.js'

export const ClientsContext = createContext()

/**
 * Horodatage (ms) d'enregistrement d'un client, pour le tri décroissant
 * (le dernier enregistré en haut). Priorité au Timestamp Firestore `createdAt` ;
 * repli sur `dateAjout` (format FR "JJ/MM/AAAA"). L'abonnement temps réel
 * (`subscribeToClients`) ne pose pas d'`orderBy` → on trie côté client, sans
 * dépendre d'un index ni exclure les anciens documents sans `createdAt`.
 */
const clientTimestamp = (c) => {
  if (c?.createdAt?.toMillis) return c.createdAt.toMillis()
  if (c?.createdAt) {
    const t = new Date(c.createdAt).getTime()
    if (!Number.isNaN(t)) return t
  }
  const parsed = parsefrenchDate(c?.dateAjout)
  return parsed ? parsed.getTime() : 0
}

/** Tri décroissant par date d'enregistrement. Exporté pour test. */
export const sortClientsByRegistrationDesc = (list) =>
  [...list].sort((a, b) => clientTimestamp(b) - clientTimestamp(a))

export function ClientsProvider({ children }) {
  const { currentUser: user, userProfile, activeStore, loading: authLoading } = useContext(AuthContext)
  const envois = useContext(EnvoisContext)
  const [clients, setClients] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Synchronisation temps réel avec Firestore - seulement si l'utilisateur est authentifié
  useEffect(() => {
    // Ne pas initialiser si l'auth est encore en cours de chargement
    if (authLoading) {
      return
    }

    // Si pas d'utilisateur connecté, ne pas essayer de charger depuis Firestore
    if (!user || !userProfile?.storeId || activeStore?.id !== userProfile.storeId) {
      setClients([])
      setLoading(false)
      return
    }

    let isMounted = true
    let unsubscribe
    let loadingTimeout

    const initializeClients = async () => {
      try {
        setLoading(true)
        setError(null)

        // Vérifier s'il y a des données localStorage à migrer
        const localStorageClients = localStorage.getItem(STORAGE_KEYS.CLIENTS)
        if (localStorageClients) {
          const parsedClients = JSON.parse(localStorageClients)
          if (parsedClients.length > 0) {
            await firestoreService.migrateLocalStorageData({ clients: parsedClients })
            localStorage.removeItem(STORAGE_KEYS.CLIENTS)
          }
        }

        // Timeout pour éviter le loading infini
        loadingTimeout = setTimeout(() => {
          if (isMounted) {
            setLoading(false)
          }
        }, 5000) // 5 secondes maximum

        // Écouter les changements en temps réel - PRIORITÉ À FIRESTORE
        const onClients = (clientsData) => {
            if (!isMounted) return
            clearTimeout(loadingTimeout)

            // Tri décroissant : le dernier client enregistré apparaît en haut.
            setClients(sortClientsByRegistrationDesc(clientsData))
            setLoading(false)
            setError(null)
        }
        onClients.onError = (subscriptionError) => {
          if (!isMounted) return
          clearTimeout(loadingTimeout)
          setError(subscriptionError.message)
          setLoading(false)
        }
        unsubscribe = firestoreService.subscribeToClients(onClients)

      } catch (error) {
        console.error('Clients initialization error:', error)
        if (isMounted) {
          setError(error.message)
          setLoading(false)
          // Seulement utiliser le fallback en cas d'erreur critique
          setClients([])
        }
      }
    }

    initializeClients()

    return () => {
      isMounted = false
      if (unsubscribe && typeof unsubscribe === 'function') {
        unsubscribe()
      }
      // Nettoyer le timeout si le composant se démonte
      if (loadingTimeout) {
        clearTimeout(loadingTimeout)
      }
    }
  }, [user, userProfile?.storeId, activeStore?.id, authLoading])


  // Les fiches ajoutées sans réseau (lot G3c) : en tête, comme la dernière
  // enregistrée, tant que l'annuaire ne les a pas reçues. Elles comptent aussi
  // pour le contrôle de doublon : deux fiches hors ligne au même code seraient
  // refusées l'une après l'autre au retour du réseau.
  //
  // Les gestes sur les SIM en attente s'y appliquent aussi : une SIM ajoutée
  // hors ligne est là tout de suite, dans la liste comme dans la recherche.
  const operationsEnAttente = envois?.operations
  const clientsAffiches = useMemo(() => {
    const operations = operationsEnAttente ?? []
    const enAttente = clientsEnAttente(operations)
    const connus = new Set(clients.map((c) => c.id))
    const toutes = enAttente.length === 0 ? clients : [...enAttente.filter((c) => !connus.has(c.id)), ...clients]
    return appliquerSimsEnAttente(toutes, operations)
  }, [clients, operationsEnAttente])

  // Une ligne par SIM : ce que la liste, la recherche et la saisie manipulent.
  // `clients` reste la liste des FICHES (Détails, Modifier, statistiques).
  const lignes = useMemo(() => lignesSim(clientsAffiches), [clientsAffiches])

  // Le badge « Vérifié » de chaque fiche (spec 2026-12-23), sur l'annuaire en
  // mémoire : une table par version de la liste, aucune lecture.
  const verificationDe = useMemo(() => creerVerificationDe(clientsAffiches, jourUTC(Date.now())), [clientsAffiches])

  /**
   * CRÉER AVEC LA SIM D'UNE AUTRE FICHE (spec 2026-12-06, ajout du 2026-12-07) :
   * `simDe` désigne la SIM tapée là où elle est. La fiche part sans code ni
   * numéro, puis la SIM entière y est déplacée — deux envois, dans cet ordre.
   *
   * ⚠ LE DÉPLACEMENT EST ESSAYÉ AVANT D'ENVOYER LA FICHE. Refusé sur
   *   l'appareil, rien ne part : une fiche sans SIM laissée derrière un refus
   *   serait un doublon de personne à nettoyer à la main.
   *
   * UNE PERSONNE DÉJÀ CONNUE (plan 9) : avec `dansLaFiche`, aucune fiche n'est
   * créée et la personne n'est pas modifiée. La SIM tapée est ajoutée à SA
   * fiche — ou y est déplacée, si elle a été prise à une autre (`simDe`) — et
   * la ligne de cette SIM est rendue : une transaction la prend.
   *
   * @param {object} newClient
   * @param {{simDe?: {sourceId: string, sourceSimId: string}, dansLaFiche?: string}} [options]
   */
  const addClient = async (newClient, { simDe, dansLaFiche } = {}) => {
    try {
      setError(null)
      if (dansLaFiche) {
        // Une SIM prise à cette même fiche n'a nulle part où aller : refusée
        // ici, pas par le serveur une fois en file (relecture du plan 9, I-3).
        if (simDe?.sourceId === dansLaFiche) {
          throw Object.assign(new Error('Cette SIM est déjà sur sa fiche.'), { code: 'SIM_DEJA_SUR_LA_FICHE' })
        }
        const champ = (cle) => String(newClient?.[cle] ?? '')
        const geste = simDe
          ? {
            action: 'deplacer', clientId: dansLaFiche, sourceId: simDe.sourceId, sourceSimId: simDe.sourceSimId,
            sim: { localite: champ('localite'), agentCommercial: champ('agentCommercial') },
          }
          : {
            action: 'ajouter', clientId: dansLaFiche,
            sim: { codeAgent: champ('codeAgent'), numeroAgent: champ('numeroAgent'), localite: champ('localite'), agentCommercial: champ('agentCommercial') },
          }
        const preparation = preparerSim(geste, clientsAffiches)
        await envoyerSim(preparation)
        return lignesSim([preparation.cible]).find((ligne) => ligne.simId === preparation.commande.simId)
      }

      const donnees = {
        ...newClient,
        ...(simDe ? { codeAgent: '', numeroAgent: '' } : {}),
        registeredBy: user?.uid,
        registeredByEmail: user?.email,
        registeredStoreId: userProfile?.storeId,
        registeredStoreName: activeStore?.name || userProfile?.storeName
      }
      // Les numéros personnels ne se répètent pas (retours de l'essai du
      // 2026-12-09) : refusés ici, sur la liste en mémoire, avant tout envoi.
      for (const numero of [donnees.numeroPersonnel, ...(donnees.autresNumerosPersonnels ?? [])]) {
        const autre = porteurNumeroPersonnel(clientsAffiches, numero)
        if (autre) throw Object.assign(new Error(messageNumeroPersonnelPris(autre)), { code: 'NUMERO_PERSONNEL_PRIS' })
      }
      // Le numéro d'identité non plus (plan 9).
      const autreIdentite = porteurNumeroIdentite(clientsAffiches, donnees.numeroIdentite)
      if (autreIdentite) {
        throw Object.assign(new Error(messageNumeroIdentitePris(autreIdentite)), { code: 'NUMERO_IDENTITE_PRIS' })
      }
      const deplacementVers = (fiche) => ({
        action: 'deplacer',
        clientId: fiche.id,
        sourceId: simDe.sourceId,
        sourceSimId: simDe.sourceSimId,
        sim: { localite: donnees.localite ?? '', agentCommercial: donnees.agentCommercial ?? '' },
      })
      // ⚠ AVEC LA SIM, LA FICHE RENDUE EST UNE LIGNE (`lignesSim`), comme celles
      //   que la saisie choisit : la transaction la recopie telle quelle, et la
      //   liste des SIM n'a rien à y faire (relecture du plan 7, M-1).
      const enLigne = (fiche) => lignesSim([fiche])[0]
      // La liste se met à jour par onSnapshot ; la fiche RENDUE sert à qui doit
      // la reprendre tout de suite (la transaction qui vient de la créer).
      if (envois?.disponible !== true) {
        // Sans file, l'identifiant vient du serveur : le déplacement s'essaie
        // d'abord sur une fiche d'essai — ses refus ne dépendent pas de
        // l'identifiant —, puis pour de bon sur la fiche créée.
        if (simDe) {
          const essai = { ...donnees, id: 'fiche-a-creer' }
          preparerSim(deplacementVers(essai), [essai, ...clientsAffiches])
        }
        const cree = await firestoreService.addClient(donnees)
        if (!simDe) return cree
        const deplacement = preparerSim(deplacementVers(cree), [cree, ...clientsAffiches])
        await envoyerSim(deplacement)
        return enLigne(deplacement.cible)
      }

      // Par la file d'envoi (lot G3b). Hors ligne, le serveur ne peut pas dire
      // si le code agent est déjà pris : la copie de l'annuaire le peut, avec
      // la règle même du serveur (`trouverFicheAgent`). Le serveur refera le
      // contrôle à l'envoi, pour une fiche créée ailleurs entre-temps.
      const normalise = normaliserChampsAgent(donnees)
      for (const valeur of [normalise.codeAgent, normalise.numeroAgent].filter(Boolean)) {
        const autre = trouverFicheAgent(clientsAffiches, valeur)
        if (autre) throw Object.assign(new Error(messageDoublonAgent(autre, userProfile?.storeId)), { code: 'CLIENT_DOUBLON' })
      }
      const id = firestoreService.nouvelIdClient()
      const charge = { donnees: { ...donnees, dateAjout: new Date().toLocaleDateString('fr-FR') } }
      // Avant même son envoi, la fiche existe sous son identifiant : la transaction
      // qui l'a créée peut la prendre, et partira après elle.
      const nouvelle = { id, ...charge.donnees, ...normalise, enAttente: true }
      const deplacement = simDe ? preparerSim(deplacementVers(nouvelle), [nouvelle, ...clientsAffiches]) : null
      await envois.soumettre(CLIENT, charge, { id })
      if (!deplacement) return nouvelle
      await envoyerSim(deplacement)
      return { ...enLigne(deplacement.cible), enAttente: true }
    } catch (error) {
      console.error('Client creation error:', error)
      setError(error.message)
      throw error
    }
  }

  const deleteClient = async (clientId) => {
    try {
      setError(null)
      await firestoreService.deleteClient(clientId)
      // La mise à jour de l'état se fera automatiquement via onSnapshot
    } catch (error) {
      console.error('Client deletion error:', error)
      setError(error.message)
      throw error
    }
  }

  const editClient = async (clientId, updatedClient) => {
    try {
      setError(null)
      await firestoreService.updateClient(clientId, updatedClient)
      // La mise à jour de l'état se fera automatiquement via onSnapshot
    } catch (error) {
      console.error('Client update error:', error)
      setError(error.message)
      throw error
    }
  }

  /**
   * Ajouter, modifier ou retirer une SIM d'une fiche (spec 2026-12-04).
   *
   * ⚠ LE DOUBLON EST ARRÊTÉ ICI, SUR L'APPAREIL, AVANT LA FILE. La liste en
   *   mémoire voit au moins ce que le serveur refuserait (`porteurDe`) : un
   *   geste parti en file pour être refusé plus tard laisserait la caissière
   *   croire que la SIM est enregistrée. Le serveur refait le contrôle à
   *   l'envoi, pour une SIM ajoutée ailleurs entre-temps.
   *
   * ⚠ L'IDENTIFIANT D'UNE SIM AJOUTÉE EST TIRÉ ICI, réseau ou pas : la SIM
   *   s'affiche sous cet identifiant avant l'envoi, et le serveur l'écrit sous
   *   le même.
   *
   * DÉPLACER (spec 2026-12-06) : `clientId` est la fiche qui reçoit la SIM,
   * `sourceId`/`sourceSimId` la SIM là où elle est. Elle arrive sous un
   * identifiant tiré ici, comme une SIM ajoutée.
   *
   * @param {{action: 'ajouter'|'modifier'|'retirer'|'deplacer', clientId: string, simId?: string, sim?: object, dateAjout?: string, sourceId?: string, sourceSimId?: string}} geste
   * @returns {Promise<{simId: string}>}
   */
  const commandeSim = async (geste) => {
    setError(null)
    const preparation = preparerSim(geste, clientsAffiches)
    await envoyerSim(preparation)
    return { simId: preparation.commande.simId }
  }

  /**
   * Le geste essayé sur l'appareil, parmi `fiches` : la commande, de quoi le
   * décrire dans la liste des envois, et la fiche visée telle qu'elle devient.
   * Lève le refus du serveur, avant toute file.
   */
  function preparerSim({ action, clientId, simId, sim, dateAjout, sourceId, sourceSimId }, fiches) {
    const arrive = action === 'ajouter' || action === 'deplacer'
    const commande = { action, clientId, simId: arrive ? nouvelIdSim() : simId }
    if (action !== 'retirer') commande.sim = action === 'deplacer' ? (sim ?? {}) : sim
    if (arrive) commande.dateAjout = dateAjout || new Date().toLocaleDateString('fr-FR')
    if (action === 'deplacer') Object.assign(commande, { sourceId, sourceSimId })

    const fiche = fiches.find((c) => c.id === clientId)
    if (!fiche) throw Object.assign(new Error('Fiche introuvable.'), { code: 'CLIENT_NOT_FOUND' })
    const boutique = { storeId: userProfile?.storeId, storeName: activeStore?.name || userProfile?.storeName }

    const refuserSiPortee = (valeurs, exclu) => {
      for (const valeur of valeurs) {
        const porteur = porteurDe(fiches, valeur, exclu)
        if (porteur) {
          throw Object.assign(new Error(messageDoublonAgent(porteur.fiche, userProfile?.storeId)), { code: 'SIM_DEJA_PRISE' })
        }
      }
    }

    // ⚠ LE GESTE EST ESSAYÉ ICI, AVEC LA JUMELLE DU SERVEUR (revue finale, I3).
    //   Un code mal formé, une SIM vidée ou déjà retirée lèvent le même refus
    //   qu'au serveur, avec le même message court — avant la file, pas après
    //   que la caissière a cru l'enregistrer.
    let visee
    let cible
    if (action === 'deplacer') {
      const source = fiches.find((c) => c.id === sourceId)
      if (!source) throw Object.assign(new Error('Cette SIM n’est plus sur la fiche.'), { code: 'SIM_INCONNUE' })
      const deplace = deplacerSim(source, fiche, commande, { boutique })
      // La source porte encore la SIM : elle n'est pas un doublon d'elle-même.
      refuserSiPortee([deplace.apres.codeAgent, deplace.apres.numeroAgent], { ficheId: sourceId, simId: sourceSimId })
      visee = deplace.apres
      cible = deplace.cible
    } else {
      cible = appliquerGeste(fiche, commande, { boutique }).fiche
      if (action !== 'retirer') refuserSiPortee([sim?.codeAgent, sim?.numeroAgent], { ficheId: clientId, simId: commande.simId })
      visee = action === 'retirer' ? simsDe(fiche).find((s) => s.id === simId) : sim
    }
    const charge = {
      commande,
      boutique,
      // De quoi décrire le geste dans la liste des envois, refusé compris.
      nomClient: `${fiche.nom ?? ''} ${fiche.prenom ?? ''}`.trim(),
      code: visee?.codeAgent || visee?.numeroAgent || '',
    }
    return { commande, charge, cible }
  }

  /** Le geste préparé part : par la file, ou tout de suite sans elle. */
  async function envoyerSim({ commande, charge }) {
    if (envois?.disponible !== true) {
      await executerCommandeSim({ ...commande, commandeId: nouvelIdSim() })
    } else {
      await envois.soumettre(SIM, charge)
    }
  }

  const value = {
    clients: clientsAffiches,
    lignes,
    verificationDe,
    loading,
    error,
    addClient,
    deleteClient,
    editClient,
    commandeSim,
  }

  return (
    <ClientsContext.Provider value={value}>
      {children}
    </ClientsContext.Provider>
  )
}

import { useMemo } from 'react'
import { useTransactions } from '../context/transactions.jsx'
import { useEnvois } from '../context/envoisContexte.js'
import { REFUSEE, SAISIE } from '../services/fileEnvoi.js'
import { useMaintenant } from '../hooks/useMaintenant.js'
import { businessDateKey } from '../utils/businessDate.js'
import { calculerJournee } from '../utils/journeeBoutique.js'
import TableauJournee from '../components/tableauDeBord/TableauJournee.jsx'

/**
 * Tableau de bord de la boutique — la journée au comptoir.
 *
 * Il ne lit RIEN : il calcule sur les listes que l'écran Transactions montre
 * déjà (`useTransactions()`, file d'envoi comprise). Zéro lecture Firestore,
 * et il marche hors connexion. Spec : docs/superpowers/specs/
 * 2026-12-15-tableau-de-bord-design.md §6.3.
 *
 * Il remplace l'ancien poste de pilotage (balance, réseau, flux sur 14 jours,
 * commerciaux) : ses blocs répondaient à des questions de distributeur, et
 * plusieurs se calculaient sur la seule journée chargée, donc faux.
 */
// Même phrase que la page Historique (`HISTORIQUE_ARRETE`).
const HISTORIQUE_ARRETE = 'L’historique ne se met plus à jour. Rechargez la page.'

function Dashboard() {
  const { pendingTransactions, completedTransactions, historiqueArrete = false } = useTransactions()
  const operations = useEnvois()?.operations
  const maintenant = useMaintenant()
  const jour = businessDateKey(maintenant)

  // Une saisie refusée reste affichée avec sa raison, mais n'existe pas au
  // serveur : sa ligne porte l'identifiant de l'opération de la file. Une
  // ligne dont seul le RÈGLEMENT a été refusé, elle, est une vraie opération.
  const refusees = useMemo(
    () => new Set((operations ?? []).filter((op) => op.type === SAISIE && op.etat === REFUSEE).map((op) => op.id)),
    [operations],
  )

  const journee = useMemo(
    () => calculerJournee({ nonTerminees: pendingTransactions, historique: completedTransactions, jour, ignorer: refusees }),
    [pendingTransactions, completedTransactions, jour, refusees],
  )

  return (
    <TableauJournee
      journee={journee}
      maintenant={maintenant}
      titre="Tableau de bord"
      avertissement={historiqueArrete ? HISTORIQUE_ARRETE : undefined}
    />
  )
}

export default Dashboard

import { useMemo } from 'react'
import { useTransactions } from '../context/transactions.jsx'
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
function Dashboard() {
  const { pendingTransactions, completedTransactions } = useTransactions()
  const maintenant = useMaintenant()
  const jour = businessDateKey(maintenant)

  const journee = useMemo(
    () => calculerJournee({ nonTerminees: pendingTransactions, historique: completedTransactions, jour }),
    [pendingTransactions, completedTransactions, jour],
  )

  return <TableauJournee journee={journee} maintenant={maintenant} titre="Tableau de bord" />
}

export default Dashboard

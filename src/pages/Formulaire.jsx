import { useNavigate } from 'react-router-dom'
import { useClients } from '../hooks/useClients'
import ClientForm from '../components/ClientForm'

function Formulaire() {
  const navigate = useNavigate()
  const { addClient } = useClients()

  // `envoi` : la fiche, et les options de « Créer la fiche avec cette SIM »
  // (spec 2026-12-06), dont le message se voit avant de quitter la page.
  const handleSubmit = async (...envoi) => {
    await addClient(...envoi)
    await envoi[1]?.avantFermeture?.()
    navigate('/clients')
  }

  return (
    <ClientForm onSubmit={handleSubmit} />
  )
}

export default Formulaire

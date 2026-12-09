import { useNavigate } from 'react-router-dom'
import { useClients } from '../hooks/useClients'
import ClientForm from '../components/ClientForm'

function Formulaire() {
  const navigate = useNavigate()
  const { addClient } = useClients()

  // `envoi` : la fiche, et la SIM prise à une autre fiche (`simDe`,
  // « Déplacer la SIM dans cette fiche », spec 2026-12-06).
  const handleSubmit = async (...envoi) => {
    await addClient(...envoi)
    navigate('/clients')
  }

  return (
    <ClientForm onSubmit={handleSubmit} />
  )
}

export default Formulaire

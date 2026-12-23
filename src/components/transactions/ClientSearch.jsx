import { useState, useMemo, useEffect, useCallback, useContext } from 'react'
import { Plus } from 'lucide-react'
import { libelleAgent } from '../../utils/agentFields.js'
import { chercherClients } from '../../utils/rechercheClients.js'
import { ClientsContext } from '../../context/ClientsContext.jsx'
import BadgeVerification from '../clients/BadgeVerification.jsx'

/**
 * Ce que le menu montre. Au-delà, il DIT combien d'autres existent : une liste
 * coupée en silence est ce qui faisait croire qu'une fiche n'était pas en base.
 */
const RESULTATS_AFFICHES = 10

function ClientSearch({ clients, onClientSelect, selectedClient, onManualCodeChange, onEnregistrerNouveau = null, resetToken = 0 }) {
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('')
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  // Le badge « Vérifié » de chaque fiche (spec 2026-12-23). Le contexte est lu
  // sans son hook : hors de la caisse, la recherche marche sans badge.
  const verificationDe = useContext(ClientsContext)?.verificationDe

  // Un client choisi DEPUIS L'EXTÉRIEUR (la fiche qu'on vient de créer) s'affiche
  // comme un client choisi dans la liste : son nom dans le champ, pas le code
  // qui avait été tapé.
  useEffect(() => {
    if (selectedClient) setSearchTerm(`${selectedClient.nom ?? ''} ${selectedClient.prenom ?? ''}`.trim())
  }, [selectedClient])

  // Debouncing du terme de recherche
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm)
    }, 300) // 300ms de délai

    return () => clearTimeout(timer)
  }, [searchTerm])

  /**
   * CINQ CHAMPS, et une recherche qui pardonne la façon d'écrire.
   *
   * Le filtre vit dans `utils/rechercheClients.js`, partagé avec la liste des
   * clients : accents pliés, numéros comparés en chiffres seuls, et TOUS LES
   * MOTS tapés doivent correspondre — ce qui fait enfin trouver « OUEDRAOGO
   * SALIF », le nom et le prénom étant deux champs distincts en base.
   */
  const { resultats: filteredClients, reste } = useMemo(
    () => chercherClients(clients, debouncedSearchTerm, { maximum: RESULTATS_AFFICHES }),
    [clients, debouncedSearchTerm],
  )

  const handleInputChange = useCallback((e) => {
    const nextValue = e.target.value
    setSearchTerm(nextValue)
    if (selectedClient) {
      onClientSelect(null)
    }
    onManualCodeChange?.(nextValue.trim())
    setIsDropdownOpen(true)
  }, [onClientSelect, onManualCodeChange, selectedClient])

  const handleClientSelect = (client) => {
    setSearchTerm(`${client.nom} ${client.prenom}`)
    onManualCodeChange?.('')
    setIsDropdownOpen(false)
    onClientSelect(client)
  }

  useEffect(() => {
    setSearchTerm('')
    setDebouncedSearchTerm('')
    setIsDropdownOpen(false)
  }, [resetToken])

  /**
   * « TRAORÉ Moussa | Code 4082311 · Tanghin ».
   *
   * ⚠ UNE ENTRÉE PAR SIM, ET LA LOCALITÉ LES DISTINGUE. Les SIM d'une même
   *   personne portent le même nom : sans leur lieu, la caissière choisirait
   *   entre trois lignes qui se ressemblent (spec 2026-12-04).
   */
  const formatClientDisplay = (client) => {
    const details = [libelleAgent(client), client.localite].filter(Boolean).join(' · ')
    return details ? `${client.nom} ${client.prenom} | ${details}` : `${client.nom} ${client.prenom}`
  }

  return (
    <div className="relative">
      {/* Pas de libellé visible : le formulaire n'en a jamais eu, et le
          placeholder dit ce qu'on peut taper. Le nom accessible dit à quoi
          sert le champ (UI-03, TC-320). */}
      <input
        type="text"
        aria-label="Rechercher un client"
        placeholder="Nom, prénom, code agent, numéro agent ou numéro personnel…"
        value={searchTerm}
        onChange={handleInputChange}
        onFocus={() => searchTerm && setIsDropdownOpen(true)}
        onBlur={() => setTimeout(() => setIsDropdownOpen(false), 300)}
        className="w-full rounded border border-line bg-surface px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      />
      
      {isDropdownOpen && filteredClients.length > 0 && (
        <ul className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded shadow-lg max-h-60 overflow-y-auto">
          {filteredClients.map((client) => (
            <li
              key={client.cle ?? client.id}
              onMouseDown={(e) => {
                e.preventDefault()
                handleClientSelect(client)
              }}
              className="px-3 py-2 cursor-pointer hover:bg-gray-100 border-b border-gray-200 last:border-b-0"
            >
              <div className="flex flex-wrap items-center gap-2 text-sm text-gray-800">
                <span>{formatClientDisplay(client)}</span>
                {verificationDe && <BadgeVerification verification={verificationDe(client.id)} />}
              </div>
            </li>
          ))}
          {/* ⚠ UNE LISTE COUPÉE EN SILENCE SE LIT COMME UNE BASE INCOMPLÈTE.
              Dire le reste transforme « ce client n'y est pas » en « précisez ». */}
          {reste > 0 && (
            <li className="px-3 py-2 text-sm text-gray-600 bg-gray-50">
              … et {reste} autre{reste > 1 ? 's' : ''} : précisez le nom ou tapez le code agent entier.
            </li>
          )}
        </ul>
      )}

      {isDropdownOpen && debouncedSearchTerm.trim() && filteredClients.length === 0 && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded shadow-lg">
          {/* Enregistrer la fiche d'abord : elle sert à toutes les opérations
              suivantes, là où « sans client » ne garde qu'un code. Le geste se
              fait au clic ET au clavier ; `mouseDown` ne sert qu'à garder le
              focus dans le champ pendant que le menu reste ouvert. */}
          {onEnregistrerNouveau && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setIsDropdownOpen(false)
                onEnregistrerNouveau(debouncedSearchTerm.trim())
              }}
              className="flex w-full items-center gap-2 border-b border-gray-200 px-3 py-3 text-left text-sm font-semibold text-brand-600 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Enregistrer ce client
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault()
              onClientSelect(null)
              onManualCodeChange?.(debouncedSearchTerm.trim())
              setIsDropdownOpen(false)
            }}
            className="w-full px-3 py-3 text-left hover:bg-gray-100"
          >
            <div className="text-sm font-semibold text-gray-800">
              Utiliser ce code sans client enregistré
            </div>
            <div className="text-sm text-gray-600">
              Code agent: {debouncedSearchTerm.trim()}
            </div>
          </button>
        </div>
      )}
    </div>
  )
}

export default ClientSearch

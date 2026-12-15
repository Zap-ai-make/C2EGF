/**
 * Le message d'un réglage du Profil, dans deux zones TOUJOURS MONTÉES
 * (audit du 14 décembre, UI-09, I-2 de l'interface).
 *
 * Une zone d'annonce qui naît avec son texte n'est pas toujours lue. Vides,
 * elles ne prennent aucune place : le succès dans un statut, l'échec dans une
 * alerte.
 *
 * @param {{ message: {texte: string, erreur: boolean}|null, className?: string }} props
 */
export default function MessageProfil({ message, className = '' }) {
  const succes = message && !message.erreur ? message.texte : ''
  const echec = message?.erreur ? message.texte : ''
  return (
    <>
      <p role="status" className={succes ? `text-sm font-medium text-success ${className}` : 'sr-only'}>{succes}</p>
      <p role="alert" className={echec ? `text-sm font-medium text-danger ${className}` : 'sr-only'}>{echec}</p>
    </>
  )
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { ecranDOuverture } from './pages/admin/ouverturePatron.js'

const afficher = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Le patron voit son écran d'emblée ; les autres espaces n'attendent rien.
const ouverture = ecranDOuverture()
if (ouverture) ouverture.then(afficher)
else afficher()

// Le Service Worker est automatiquement enregistré par vite-plugin-pwa
// via registerSW.js injecté dans index.html

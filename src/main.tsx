import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { watchForNewVersion } from './utils/appVersion'
import { purgeLegacyRegisteredUsers } from './services/authService'
import './styles.css'

purgeLegacyRegisteredUsers()

// Si se desplegó una versión nueva, recarga antes de que la persona empiece a
// usar la interfaz anterior.
watchForNewVersion()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </React.StrictMode>,
)

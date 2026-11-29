import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/sofia-sans/400.css'
import '@fontsource/sofia-sans/500.css'
import '@fontsource/sofia-sans/600.css'
import '@fontsource/sofia-sans/700.css'
import '@fontsource/sofia-sans/800.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/600.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

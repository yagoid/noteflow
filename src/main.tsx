import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { TextContextMenu } from './components/TextContextMenu'
import { useThemeStore } from './stores/themeStore'
import { useLanguageStore } from './stores/languageStore'

useThemeStore.getState().initTheme()
useLanguageStore.getState().initLanguage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Before the app: its key listener must run before the app's own. */}
    <TextContextMenu />
    <App />
  </StrictMode>,
)

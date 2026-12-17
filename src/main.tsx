import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './components/Editor/math.css'
import App from './App.tsx'
import { TextContextMenu } from './components/TextContextMenu'
import { useThemeStore } from './stores/themeStore'
import { useLanguageStore } from './stores/languageStore'
import { defineMathElement } from './lib/mathElement'

useThemeStore.getState().initTheme()
useLanguageStore.getState().initLanguage()
defineMathElement()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Before the app: its key listener must run before the app's own. */}
    <TextContextMenu />
    <App />
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import WorkspaceApp from './workspace/Workspace.tsx'
import { captureLink } from './vault/link.ts'

// Runs before React reads the address, both on first load and in an open tab.
captureLink()
window.addEventListener('hashchange', captureLink)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WorkspaceApp />
  </StrictMode>,
)

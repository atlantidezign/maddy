import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-700.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/markdown.css'
import './i18n'
import { App } from './App'
import { applyCachedColorTheme } from './themes'
import { createTauriApi, installExternalLinkHandler } from './native/tauriApi'
import { getRendererPerformanceReport } from './lib/performanceMetrics'

applyCachedColorTheme()

// The native bridge (Tauri commands/events) is installed before anything reads `window.api`.
window.api = createTauriApi()
installExternalLinkHandler(window.api)

declare global {
  interface Window {
    __maddyPerformance?: {
      getRendererReport: () => ReturnType<typeof getRendererPerformanceReport>
      getReport: () => Promise<{
        renderer: ReturnType<typeof getRendererPerformanceReport>
        main: Awaited<ReturnType<typeof window.api.getPerformanceReport>>
      }>
    }
  }
}

// DevTools-only local report. It exposes numeric timings and memory samples, never document data.
window.__maddyPerformance = {
  getRendererReport: getRendererPerformanceReport,
  getReport: async () => ({ renderer: getRendererPerformanceReport(), main: await window.api.getPerformanceReport() })
}

// Test hook for tests/e2e (built with VITE_E2E=1 only; absent from release bundles).
if (import.meta.env.VITE_E2E) {
  void Promise.all([import('./native/exporter'), import('./lib/exportImages'), import('./lib/exportHtml')]).then(([exporter, images, html]) => {
    ;(window as unknown as Record<string, unknown>).__maddyE2E = { ...exporter, ...images, ...html }
  })
}

const container = document.getElementById('root')
if (!container) throw new Error('Root element not found')

createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

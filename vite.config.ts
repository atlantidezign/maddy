import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'

function keepKatexWoff2(css: string): string {
  return css.replace(
    /url\(fonts\/([\w-]+\.woff2)\) format\("woff2"\),\s*url\(fonts\/[\w-]+\.woff\) format\("woff"\),\s*url\(fonts\/[\w-]+\.ttf\) format\("truetype"\)/g,
    'url(fonts/$1) format("woff2")'
  )
}

/** WOFF2 is supported by every Tauri WebView, so the legacy KaTeX font fallbacks are not emitted. */
function katexWoff2Only(): Plugin {
  const katexCss = resolve(__dirname, 'node_modules/katex/dist/katex.min.css').replace(/\\/g, '/')
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replace(/\\/g, '/')
      return normalizedId === katexCss ? { code: keepKatexWoff2(code), map: null } : null
    }
  }
}

function interWoff2Only(): Plugin {
  const interCss = resolve(__dirname, 'node_modules/@fontsource/inter/latin-400.css').replace(/\\/g, '/')
  return {
    name: 'inter-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replace(/\\/g, '/')
      if (normalizedId !== interCss) return null
      return {
        code: code.replace(
          /url\(([^)]+\.woff2)\) format\('woff2'\),\s*url\([^)]+\.woff\) format\('woff'\)/g,
          'url($1) format("woff2")'
        ),
        map: null
      }
    }
  }
}

/** markdown-it-texmath always receives our KaTeX engine, so its CommonJS fallback is dead code. */
function texmathWithoutFallbackKatex(): Plugin {
  return {
    name: 'texmath-without-fallback-katex',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replace(/\\/g, '/')
      if (!normalizedId.endsWith('/node_modules/markdown-it-texmath/texmath.js')) return null
      return {
        code: code.replace(
          /else if \(typeof module === "object"\)\s*texmath\.katex = require\('katex'\);\s*else/,
          'else'
        ),
        map: null
      }
    }
  }
}

/**
 * Exposes `virtual:katex-fonts-css`: KaTeX's stylesheet with every woff2 font inlined as base64.
 * Exports are standalone documents (HTML file, or an isolated iframe rasterized to PNG/PDF) that
 * have no access to the app's own assets, so the fonts must travel inside the CSS.
 */
function katexEmbeddedFonts(): Plugin {
  const virtualId = 'virtual:katex-fonts-css'
  const resolvedId = '\0' + virtualId
  const katexDist = resolve(__dirname, 'node_modules/katex/dist')
  return {
    name: 'katex-embedded-fonts',
    resolveId: (id) => (id === virtualId ? resolvedId : null),
    load(id) {
      if (id !== resolvedId) return null
      let css = keepKatexWoff2(readFileSync(resolve(katexDist, 'katex.min.css'), 'utf8'))
      css = css.replace(
        /url\(fonts\/([\w-]+\.woff2)\)/g,
        (_match, file: string) =>
          `url(data:font/woff2;base64,${readFileSync(resolve(katexDist, 'fonts', file)).toString('base64')})`
      )
      return `export default ${JSON.stringify(css)}`
    }
  }
}

/** Same idea for the UI fonts: exports declare Poppins (and Inter) from embedded woff2 so they look like the preview. */
function embeddedFonts(): Plugin {
  const virtualId = 'virtual:inter-font-css'
  const resolvedId = '\0' + virtualId
  const faces: Array<[string, number, string]> = [
    ['Poppins', 400, '@fontsource/poppins/files/poppins-latin-400-normal.woff2'],
    ['Poppins', 500, '@fontsource/poppins/files/poppins-latin-500-normal.woff2'],
    ['Poppins', 600, '@fontsource/poppins/files/poppins-latin-600-normal.woff2'],
    ['Poppins', 700, '@fontsource/poppins/files/poppins-latin-700-normal.woff2'],
    ['Inter', 400, '@fontsource/inter/files/inter-latin-400-normal.woff2']
  ]
  return {
    name: 'embedded-fonts',
    resolveId: (id) => (id === virtualId ? resolvedId : null),
    load(id) {
      if (id !== resolvedId) return null
      const css = faces
        .map(([family, weight, file]) => {
          const data = readFileSync(resolve(__dirname, 'node_modules', file)).toString('base64')
          return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2')}`
        })
        .join('\n')
      return `export default ${JSON.stringify(css)}`
    }
  }
}

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  root: 'src',
  base: './',
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: '127.0.0.1' },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  worker: { format: 'es' },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: ['es2022', 'safari15'],
    rollupOptions: { input: resolve(__dirname, 'src/index.html') }
  },
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  plugins: [react(), texmathWithoutFallbackKatex(), katexWoff2Only(), interWoff2Only(), katexEmbeddedFonts(), embeddedFonts()],
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom'
  }
})

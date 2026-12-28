/** Selectable app color themes. The palettes live in styles/theme.css as [data-app-theme] blocks. */
export type ColorScheme = 'dark' | 'light'

export interface ColorThemeDef {
  id: string
  scheme: ColorScheme
  /** [background, accent] swatch shown in the settings picker. */
  swatch: [string, string]
}

export const DEFAULT_COLOR_THEME = 'default'

export const COLOR_THEMES: ColorThemeDef[] = [
  { id: 'default', scheme: 'dark', swatch: ['#15101f', '#a98bff'] },
  { id: 'graphite', scheme: 'dark', swatch: ['#161718', '#c2c2c2'] },
  { id: 'ocean', scheme: 'dark', swatch: ['#0e1620', '#80bbff'] },
  { id: 'forest', scheme: 'dark', swatch: ['#101e17', '#99e6bf'] },
  { id: 'ember', scheme: 'dark', swatch: ['#1f150f', '#ffb380'] },
  { id: 'rose', scheme: 'dark', swatch: ['#1f0f16', '#ff80b5'] },
  { id: 'silver', scheme: 'light', swatch: ['#fcfcfd', '#4b5563'] },
  { id: 'lavender', scheme: 'light', swatch: ['#fcfbfd', '#5720b6'] },
  { id: 'sky', scheme: 'light', swatch: ['#fbfdfe', '#1571c1'] },
  { id: 'mint', scheme: 'light', swatch: ['#fcfdfc', '#2bab6b'] },
  { id: 'prism', scheme: 'light', swatch: ['#fcfcfd', 'conic-gradient(#ff3b5c, #ffd60a, #2ecc71, #1ec8ff, #c13bff, #ff3b5c)'] },
  { id: 'amethyst', scheme: 'dark', swatch: ['#3a1580', '#ffe14d'] }
]

export function resolveColorTheme(id: unknown): ColorThemeDef {
  return COLOR_THEMES.find((t) => t.id === id) ?? COLOR_THEMES[0]
}

const CACHE_KEY = 'maddy.colorTheme'

/** Sets the theme on <html>; also cached so the next launch paints with it before settings load. */
export function applyColorTheme(id: unknown): ColorThemeDef {
  const def = resolveColorTheme(id)
  const root = document.documentElement
  root.dataset.appTheme = def.id
  root.style.colorScheme = def.scheme
  try { localStorage.setItem(CACHE_KEY, def.id) } catch { /* storage unavailable */ }
  return def
}

export function applyCachedColorTheme(): void {
  let id: string | null = null
  try { id = localStorage.getItem(CACHE_KEY) } catch { /* ignore */ }
  const def = resolveColorTheme(id)
  document.documentElement.dataset.appTheme = def.id
  document.documentElement.style.colorScheme = def.scheme
}

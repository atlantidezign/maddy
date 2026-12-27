/**
 * Central command registry.
 *
 * Every action reachable from the keyboard, the command palette or the formatting toolbar is
 * declared here once. Labels come from the `commands.<id>` locale keys; shortcut overrides are
 * stored in settings as `{ [id]: accelerator }` (an empty string unbinds the command).
 */

export type CommandGroup = 'file' | 'view' | 'edit' | 'format' | 'table' | 'tools' | 'app'

/** Where a command can run: anywhere, only with an open document, or only inside the source editor. */
export type CommandScope = 'app' | 'document' | 'editor' | 'table'

export interface CommandDef {
  id: string
  group: CommandGroup
  scope: CommandScope
  /** Default accelerators ("Mod" = Ctrl on Windows/Linux, Cmd on macOS). */
  shortcuts: string[]
}

const c = (id: string, group: CommandGroup, scope: CommandScope, ...shortcuts: string[]): CommandDef => ({ id, group, scope, shortcuts })

export const COMMANDS: readonly CommandDef[] = [
  c('file.new', 'file', 'app', 'Mod+N'),
  c('file.open', 'file', 'app', 'Mod+O'),
  c('file.save', 'file', 'document', 'Mod+S'),
  c('file.saveAs', 'file', 'document', 'Mod+Shift+S'),
  c('file.close', 'file', 'document', 'Mod+W'),
  c('file.exportPdf', 'file', 'document', 'Mod+Shift+E'),
  c('file.exportHtml', 'file', 'document'),
  c('file.exportPng', 'file', 'document'),
  c('file.quit', 'file', 'app', 'Mod+Q'),
  c('doc.next', 'file', 'document', 'Mod+Tab'),
  c('doc.prev', 'file', 'document', 'Mod+Shift+Tab'),
  c('nav.back', 'file', 'document', 'Alt+ArrowLeft'),
  c('nav.forward', 'file', 'document', 'Alt+ArrowRight'),

  c('view.toggleMode', 'view', 'document', 'Mod+E'),
  c('view.visualEditor', 'view', 'document'),
  c('view.codeEditor', 'view', 'document'),
  c('view.presentation', 'view', 'document', 'F5'),
  c('view.toggleSplit', 'view', 'document', 'Mod+\\'),
  c('view.toggleOutline', 'view', 'document'),
  c('view.fullscreen', 'view', 'app', 'F11'),
  c('view.zen', 'view', 'app', 'Mod+Shift+J'),
  c('view.focusMode', 'view', 'app', 'Mod+Shift+D'),
  c('view.typewriterMode', 'view', 'app', 'Mod+Shift+T'),
  c('view.zoomIn', 'view', 'app', 'Mod+='),
  c('view.zoomOut', 'view', 'app', 'Mod+-'),
  c('view.zoomReset', 'view', 'app', 'Mod+0'),
  c('view.toggleTheme', 'view', 'app'),

  c('edit.find', 'edit', 'document', 'Mod+F'),
  c('edit.replace', 'edit', 'document', 'Mod+H'),
  c('edit.findNext', 'edit', 'document', 'F3', 'Mod+G'),
  c('edit.findPrevious', 'edit', 'document', 'Shift+F3', 'Mod+Shift+G'),
  c('edit.copyMarkdown', 'edit', 'document'),
  c('edit.copyHtml', 'edit', 'document'),
  c('edit.copyText', 'edit', 'document'),

  c('format.bold', 'format', 'editor', 'Mod+B'),
  c('format.italic', 'format', 'editor', 'Mod+I'),
  c('format.strike', 'format', 'editor', 'Mod+Shift+X'),
  c('format.inlineCode', 'format', 'editor', 'Mod+Shift+M'),
  c('format.link', 'format', 'editor', 'Mod+K'),
  c('format.image', 'format', 'editor', 'Mod+Shift+I'),
  c('format.heading1', 'format', 'editor', 'Mod+1'),
  c('format.heading2', 'format', 'editor', 'Mod+2'),
  c('format.heading3', 'format', 'editor', 'Mod+3'),
  c('format.bulletList', 'format', 'editor', 'Mod+L'),
  c('format.numberedList', 'format', 'editor', 'Mod+Shift+7'),
  c('format.taskList', 'format', 'editor', 'Mod+Shift+L'),
  c('format.quote', 'format', 'editor', 'Mod+Shift+9'),
  c('format.codeBlock', 'format', 'editor', 'Mod+Shift+K'),
  c('format.rule', 'format', 'editor'),
  c('format.frontMatter', 'format', 'editor'),
  c('image.width25', 'format', 'editor'),
  c('image.width50', 'format', 'editor'),
  c('image.width75', 'format', 'editor'),
  c('image.widthReset', 'format', 'editor'),

  c('attachments.clean', 'tools', 'document'),

  c('table.insert', 'table', 'editor'),
  c('table.rowAbove', 'table', 'table'),
  c('table.rowBelow', 'table', 'table'),
  c('table.columnLeft', 'table', 'table'),
  c('table.columnRight', 'table', 'table'),
  c('table.deleteRow', 'table', 'table'),
  c('table.deleteColumn', 'table', 'table'),
  c('table.alignLeft', 'table', 'table'),
  c('table.alignCenter', 'table', 'table'),
  c('table.alignRight', 'table', 'table'),
  c('table.format', 'table', 'table'),

  c('app.palette', 'app', 'app', 'Mod+Shift+P'),
  c('app.shortcuts', 'app', 'app'),
  c('app.settings', 'app', 'app', 'Mod+,'),
  c('app.about', 'app', 'app')
]

export const COMMAND_BY_ID: ReadonlyMap<string, CommandDef> = new Map(COMMANDS.map((command) => [command.id, command]))

export type ShortcutOverrides = Readonly<Record<string, string>>

/** Accelerators currently bound to `id` (the user's override, or the defaults). */
export function shortcutsFor(id: string, overrides: ShortcutOverrides = {}): string[] {
  const command = COMMAND_BY_ID.get(id)
  if (!command) return []
  if (Object.prototype.hasOwnProperty.call(overrides, id)) {
    const custom = overrides[id]
    return custom ? [custom] : []
  }
  return command.shortcuts
}

const KEY_BY_CODE: Record<string, string> = {
  Equal: '=', Minus: '-', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'"
}

interface KeyLike {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** Layout-independent name of the pressed key: letters by `key`, digits and punctuation by `code`. */
export function normalizedKey(event: Pick<KeyLike, 'key' | 'code'>): string {
  const code = event.code ?? ''
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6)
  if (code in KEY_BY_CODE) return KEY_BY_CODE[code]
  const key = event.key
  if (key === '+') return '+'
  return key.length === 1 ? key.toLowerCase() : key
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'])

/** Accelerator string for a key event, or null for a bare modifier press. */
export function acceleratorFromEvent(event: KeyLike): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  const key = normalizedKey(event)
  parts.push(key.length === 1 ? key.toUpperCase() : key)
  return parts.join('+')
}

export function canonicalAccelerator(accelerator: string): string {
  const raw = accelerator.trim()
  if (!raw) return ''
  // "Mod++" ends with the key "+", which a plain split would lose.
  const keyPart = raw.endsWith('++') ? '+' : raw.split('+').pop() ?? ''
  const head = raw.endsWith('++') ? raw.slice(0, -2) : raw.slice(0, Math.max(0, raw.length - keyPart.length - 1))
  const mods = new Set(head.split('+').filter(Boolean).map((part) => part.toLowerCase()))
  const parts: string[] = []
  if (mods.has('mod') || mods.has('ctrl') || mods.has('cmd') || mods.has('meta')) parts.push('Mod')
  if (mods.has('alt')) parts.push('Alt')
  if (mods.has('shift')) parts.push('Shift')
  parts.push(keyPart.length === 1 ? keyPart.toUpperCase() : keyPart)
  return parts.join('+')
}

export type BindingTable = ReadonlyMap<string, string>

/** Maps each canonical accelerator to its command id. When two commands claim one, the later wins nothing: the first does. */
export function buildBindings(overrides: ShortcutOverrides = {}): BindingTable {
  const table = new Map<string, string>()
  for (const command of COMMANDS) {
    for (const accelerator of shortcutsFor(command.id, overrides)) {
      const canonical = canonicalAccelerator(accelerator)
      if (canonical && !table.has(canonical)) table.set(canonical, command.id)
    }
  }
  return table
}

export function matchCommand(event: KeyLike, bindings: BindingTable): string | null {
  const accelerator = acceleratorFromEvent(event)
  if (!accelerator) return null
  const direct = bindings.get(canonicalAccelerator(accelerator))
  if (direct) return direct
  // Zoom in is Ctrl+= and Ctrl+Shift+= ("+") on most layouts: accept the shifted form too.
  if (event.shiftKey && normalizedKey(event) === '=') return bindings.get(canonicalAccelerator(accelerator.replace('Shift+', ''))) ?? null
  return null
}

/** Commands whose current accelerator equals `accelerator`, excluding `exceptId`. */
export function conflictsFor(accelerator: string, exceptId: string, overrides: ShortcutOverrides = {}): string[] {
  const target = canonicalAccelerator(accelerator)
  if (!target) return []
  return COMMANDS.filter((command) => command.id !== exceptId && shortcutsFor(command.id, overrides).some((item) => canonicalAccelerator(item) === target)).map((command) => command.id)
}

export function formatAccelerator(accelerator: string, mac = false): string {
  const canonical = canonicalAccelerator(accelerator)
  if (!canonical) return ''
  const keyPart = canonical.endsWith('++') ? '+' : canonical.split('+').pop() ?? ''
  const head = canonical.endsWith('++') ? canonical.slice(0, -2) : canonical.slice(0, canonical.length - keyPart.length - 1)
  const mods = head.split('+').filter(Boolean)
  if (mac) {
    const symbols: Record<string, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' }
    return mods.map((m) => symbols[m] ?? m).join('') + keyPart
  }
  return [...mods.map((m) => (m === 'Mod' ? 'Ctrl' : m)), keyPart].join('+')
}

/** Case-insensitive subsequence match with a score favouring prefixes and tight matches; null = no match. */
export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.trim().toLowerCase()
  if (!needle) return 0
  const hay = text.toLowerCase()
  let position = 0
  let score = 0
  let previous = -2
  for (const ch of needle) {
    const found = hay.indexOf(ch, position)
    if (found === -1) return null
    score += found === previous + 1 ? 3 : 1
    if (found === 0 || /[\s./-]/.test(hay[found - 1])) score += 2
    previous = found
    position = found + 1
  }
  return score - hay.length * 0.01
}

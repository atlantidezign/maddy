/**
 * YAML front matter as a list of top-level fields, for the Visual editor's form. Nothing is
 * interpreted: a field is a key, the text after its colon, and (when present) the indented lines
 * below it, which are kept verbatim. That covers nested maps, block scalars (`|`, `>`), multi-line
 * values and anchors, and writes them back exactly. A plain `key:` followed by `- item` lines is
 * shown as a list. Only text that is not a sequence of `key: value` entries returns null, and the
 * block is then edited as source.
 */

export interface FrontMatterField {
  key: string
  /** Text after the colon on the key's own line (may be `|`, `>-`, an anchor, a flow list...). */
  value: string
  /** Items of a simple block list; null otherwise. */
  items: string[] | null
  /** The indented lines below the key (nested map, block scalar, multi-line value), verbatim. */
  block?: string
  /** Indentation of the list items, when they are not at column 0. */
  itemIndent?: string
  /** Comment and blank lines that precede the key, kept as they were. */
  before?: string[]
}

export interface FrontMatterForm {
  fields: FrontMatterField[]
  newline: string
  /** Comment and blank lines after the last field. */
  tail?: string[]
}

const KEY_LINE = /^((?:"[^"]*"|'[^']*'|[\p{L}\p{N}_][\p{L}\p{N}_ .-]*?)):(?:[ \t]+(.*?))?[ \t]*$/u
const ITEM_LINE = /^([ \t]*)-[ \t]+(.*?)[ \t]*$/

function finishField(field: FrontMatterField, lines: string[]): void {
  if (!lines.length) return
  const items = lines.map((line) => ITEM_LINE.exec(line))
  const indent = items[0]?.[1] ?? ''
  if (field.value === '' && items.every((m) => m && m[1] === indent)) {
    field.items = items.map((m) => m![2])
    if (indent) field.itemIndent = indent
    return
  }
  field.block = lines.join('\n')
}

export function parseFrontMatterForm(text: string): FrontMatterForm | null {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  if (lines.length < 2 || !/^---\s*$/.test(lines[0]) || !/^(---|\.\.\.)\s*$/.test(lines[lines.length - 1])) return null
  const fields: FrontMatterField[] = []
  let current: FrontMatterField | null = null
  let currentLines: string[] = []
  let gap: string[] = []
  for (const line of lines.slice(1, -1)) {
    const blank = line.trim() === ''
    const continuation = (!blank && /^[ \t]/.test(line)) || /^-(\s|$)/.test(line)
    if (continuation) {
      if (!current) return null
      currentLines.push(...gap, line)
      gap = []
    } else if (blank || line.startsWith('#')) {
      gap.push(line)
    } else {
      const match = KEY_LINE.exec(line)
      if (!match) return null
      if (current) finishField(current, currentLines)
      current = { key: match[1], value: match[2] ?? '', items: null }
      if (gap.length) current.before = gap
      fields.push(current)
      currentLines = []
      gap = []
    }
  }
  if (current) finishField(current, currentLines)
  const form: FrontMatterForm = { fields, newline }
  if (gap.length) form.tail = gap
  return form
}

export function serializeFrontMatterForm(form: FrontMatterForm): string {
  const out = ['---']
  for (const field of form.fields) {
    if (!field.key.trim()) continue
    if (field.before) out.push(...field.before)
    const key = field.key.trim()
    const value = field.value.trim()
    out.push(value ? `${key}: ${value}` : `${key}:`)
    if (field.items) {
      for (const item of field.items) if (item.trim()) out.push(`${field.itemIndent ?? ''}- ${item.trim()}`)
    } else if (field.block !== undefined) {
      const block = field.block.replace(/\s+$/, '')
      if (block) out.push(...block.split(/\r?\n/))
    }
  }
  if (form.tail) out.push(...form.tail)
  out.push('---')
  return out.join(form.newline)
}

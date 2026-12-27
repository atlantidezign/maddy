/**
 * YAML front matter as a flat list of fields, for the Visual editor's form. Only the plain shape
 * is supported (`key: value` and `key:` followed by `- item` lines); anything richer (nested maps,
 * multi-line scalars, comments) returns null so the block is edited as source instead.
 */

export interface FrontMatterField {
  key: string
  value: string
  /** Items of a block list; null for a plain value. */
  items: string[] | null
}

export interface FrontMatterForm {
  fields: FrontMatterField[]
  newline: string
}

export function parseFrontMatterForm(text: string): FrontMatterForm | null {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  if (lines.length < 2 || !/^---\s*$/.test(lines[0]) || !/^(---|\.\.\.)\s*$/.test(lines[lines.length - 1])) return null
  const fields: FrontMatterField[] = []
  for (const line of lines.slice(1, -1)) {
    const item = /^\s*-\s+(.*)$/.exec(line)
    if (item) {
      const last = fields[fields.length - 1]
      if (!last || last.value !== '' ) return null
      last.items = [...(last.items ?? []), item[1]]
      continue
    }
    const field = /^([A-Za-z0-9_][\w .-]*?):(?:\s+(.*?))?\s*$/.exec(line)
    if (!field) return null
    const value = field[2] ?? ''
    if (/^[|>][-+]?$/.test(value) || /^[&*!]/.test(value)) return null
    fields.push({ key: field[1], value, items: null })
  }
  return { fields, newline }
}

export function serializeFrontMatterForm(form: FrontMatterForm): string {
  const out = ['---']
  for (const field of form.fields) {
    if (!field.key.trim()) continue
    if (field.items) {
      out.push(`${field.key.trim()}:`)
      for (const item of field.items) if (item.trim()) out.push(`- ${item.trim()}`)
    } else {
      out.push(field.value.trim() ? `${field.key.trim()}: ${field.value.trim()}` : `${field.key.trim()}:`)
    }
  }
  out.push('---')
  return out.join(form.newline)
}

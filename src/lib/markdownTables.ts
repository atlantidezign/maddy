/**
 * Pure helpers for editing GitHub-flavoured Markdown tables in the source text.
 *
 * Everything works on plain lines and returns replacement text for exactly the table's own
 * lines, so the rest of the document is never touched. Raw HTML tables are not handled here
 * (they are not Markdown tables) and are therefore left alone by every command.
 */

export type Align = 'none' | 'left' | 'center' | 'right'

export interface TableModel {
  /** Row 0 is the header; the delimiter row is not stored, `aligns` describes it. */
  rows: string[][]
  aligns: Align[]
}

export interface TableBlock {
  /** Zero-based first and last line (inclusive) of the table. */
  start: number
  end: number
}

const DELIMITER_CELL = /^:?-{1,}:?$/

function splitRow(line: string): string[] {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  const cells: string[] = []
  let current = ''
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (ch === '\\' && text[index + 1] === '|') {
      current += '\\|'
      index += 1
    } else if (ch === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

export function isDelimiterRow(line: string): boolean {
  if (!line.includes('-')) return false
  const cells = splitRow(line)
  return cells.length > 0 && cells.every((cell) => DELIMITER_CELL.test(cell))
}

function looksLikeRow(line: string): boolean {
  return line.trim() !== '' && line.includes('|')
}

/** The Markdown table containing `lineIndex`, or null. */
export function findTable(lines: readonly string[], lineIndex: number): TableBlock | null {
  if (lineIndex < 0 || lineIndex >= lines.length || !looksLikeRow(lines[lineIndex])) return null
  let top = lineIndex
  while (top > 0 && looksLikeRow(lines[top - 1])) top -= 1
  let bottom = lineIndex
  while (bottom < lines.length - 1 && looksLikeRow(lines[bottom + 1])) bottom += 1
  for (let d = top + 1; d <= bottom; d += 1) {
    if (isDelimiterRow(lines[d]) && splitRow(lines[d - 1]).length === splitRow(lines[d]).length) {
      const start = d - 1
      if (lineIndex < start) return null
      return { start, end: bottom }
    }
  }
  return null
}

export function parseTable(lines: readonly string[]): TableModel {
  const delimiter = splitRow(lines[1])
  const aligns: Align[] = delimiter.map((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    return left && right ? 'center' : left ? 'left' : right ? 'right' : 'none'
  })
  const rows = [lines[0], ...lines.slice(2)].map(splitRow)
  const width = aligns.length
  return { aligns, rows: rows.map((row) => normalizeWidth(row, width)) }
}

function normalizeWidth(row: string[], width: number): string[] {
  if (row.length === width) return row
  if (row.length > width) return row.slice(0, width)
  return [...row, ...Array.from({ length: width - row.length }, () => '')]
}

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/

function displayWidth(text: string): number {
  let width = 0
  for (const ch of text) width += WIDE.test(ch) ? 2 : 1
  return width
}

function pad(text: string, width: number, align: Align): string {
  const gap = Math.max(0, width - displayWidth(text))
  if (align === 'right') return ' '.repeat(gap) + text
  if (align === 'center') {
    const left = Math.floor(gap / 2)
    return ' '.repeat(left) + text + ' '.repeat(gap - left)
  }
  return text + ' '.repeat(gap)
}

function delimiterCell(align: Align, width: number): string {
  const w = Math.max(3, width)
  if (align === 'center') return ':' + '-'.repeat(w - 2) + ':'
  if (align === 'left') return ':' + '-'.repeat(w - 1)
  if (align === 'right') return '-'.repeat(w - 1) + ':'
  return '-'.repeat(w)
}

/** Serializes with aligned columns. */
export function serializeTable(model: TableModel): string[] {
  const columns = model.aligns.length
  const widths = Array.from({ length: columns }, (_, c) => Math.max(3, ...model.rows.map((row) => displayWidth(row[c] ?? ''))))
  const line = (row: string[]): string => '| ' + row.map((cell, c) => pad(cell, widths[c], model.aligns[c] === 'none' ? 'left' : model.aligns[c])).join(' | ') + ' |'
  const delimiter = '| ' + model.aligns.map((align, c) => delimiterCell(align, widths[c])).join(' | ') + ' |'
  return [line(model.rows[0]), delimiter, ...model.rows.slice(1).map(line)]
}

export function emptyTable(columns = 3, bodyRows = 2): TableModel {
  return {
    aligns: Array.from({ length: columns }, () => 'none' as Align),
    rows: [
      Array.from({ length: columns }, (_, c) => `Column ${c + 1}`),
      ...Array.from({ length: bodyRows }, () => Array.from({ length: columns }, () => ''))
    ]
  }
}

/** Row index 0 is the header, 1.. are body rows. */
export function insertRow(model: TableModel, index: number): TableModel {
  const at = Math.max(1, Math.min(index, model.rows.length))
  const blank = Array.from({ length: model.aligns.length }, () => '')
  return { ...model, rows: [...model.rows.slice(0, at), blank, ...model.rows.slice(at)] }
}

export function deleteRow(model: TableModel, index: number): TableModel | null {
  if (index < 1 || index >= model.rows.length) return null
  return { ...model, rows: model.rows.filter((_, i) => i !== index) }
}

export function insertColumn(model: TableModel, index: number): TableModel {
  const at = Math.max(0, Math.min(index, model.aligns.length))
  return {
    aligns: [...model.aligns.slice(0, at), 'none', ...model.aligns.slice(at)],
    rows: model.rows.map((row, r) => [...row.slice(0, at), r === 0 ? `Column ${at + 1}` : '', ...row.slice(at)])
  }
}

export function deleteColumn(model: TableModel, index: number): TableModel | null {
  if (model.aligns.length <= 1 || index < 0 || index >= model.aligns.length) return null
  return { aligns: model.aligns.filter((_, i) => i !== index), rows: model.rows.map((row) => row.filter((_, i) => i !== index)) }
}

export function setAlign(model: TableModel, index: number, align: Align): TableModel {
  return { ...model, aligns: model.aligns.map((current, i) => (i === index ? align : current)) }
}

/** Content ranges (trimmed, relative to the line start) of every cell of a row. */
export function cellRanges(line: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = []
  let cellStart = 0
  const first = line.search(/\S/)
  if (first === -1) return ranges
  if (line[first] === '|') cellStart = first + 1
  else cellStart = first
  let end = line.length
  while (end > cellStart && /\s/.test(line[end - 1])) end -= 1
  const hasTrailing = end > cellStart && line[end - 1] === '|' && line[end - 2] !== '\\'
  const limit = hasTrailing ? end - 1 : end
  let from = cellStart
  for (let index = cellStart; index <= limit; index += 1) {
    const atBoundary = index === limit || (line[index] === '|' && line[index - 1] !== '\\')
    if (!atBoundary) continue
    let a = from
    let b = index
    while (a < b && /\s/.test(line[a])) a += 1
    while (b > a && /\s/.test(line[b - 1])) b -= 1
    ranges.push({ from: a, to: b })
    from = index + 1
  }
  return ranges
}

/** Column of the cell containing the character offset `ch` of a row line. */
export function columnAt(line: string, ch: number): number {
  const ranges = cellRanges(line)
  if (ranges.length === 0) return 0
  let column = 0
  for (let index = 0; index < ranges.length; index += 1) {
    if (ch >= ranges[index].from) column = index
  }
  return column
}

/** Converts tab-separated text (spreadsheet clipboard) into a Markdown table, or null when it is not tabular. */
export function tsvToTable(text: string): string[] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  if (lines.length < 2 || !lines.every((line) => line.includes('\t'))) return null
  const cells = lines.map((line) => line.split('\t').map((cell) => cell.trim().replace(/\|/g, '\\|')))
  const width = Math.max(...cells.map((row) => row.length))
  if (width < 2) return null
  const rows = cells.map((row) => normalizeWidth(row, width))
  return serializeTable({ aligns: Array.from({ length: width }, () => 'none' as Align), rows })
}

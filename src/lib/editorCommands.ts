import { resizeImageEdit } from './imageTools'
import { EditorSelection, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state'
import {
  cellRanges, columnAt, deleteColumn, deleteRow, emptyTable, findTable, insertColumn, insertRow, parseTable,
  serializeTable, setAlign, type Align, type TableModel
} from './markdownTables'

/** What the commands need from an editor: an `EditorView` satisfies it, and so does a test double. */
export interface EditorTarget {
  state: EditorState
  dispatch: (spec: TransactionSpec) => void
}

const USER_EVENT = { userEvent: 'input.markdown', scrollIntoView: true } as const

function readOnly(target: EditorTarget): boolean {
  return target.state.readOnly
}

/** Wraps each selection in `before`/`after`; unwraps when it is already wrapped. */
export function toggleWrap(target: EditorTarget, before: string, after = before, placeholder = ''): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const spec = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to)
    const outerBefore = state.sliceDoc(Math.max(0, range.from - before.length), range.from)
    const outerAfter = state.sliceDoc(range.to, Math.min(state.doc.length, range.to + after.length))
    if (range.from !== range.to && outerBefore === before && outerAfter === after) {
      return {
        changes: [{ from: range.from - before.length, to: range.from, insert: '' }, { from: range.to, to: range.to + after.length, insert: '' }],
        range: EditorSelection.range(range.from - before.length, range.to - before.length)
      }
    }
    if (range.from !== range.to && selected.startsWith(before) && selected.endsWith(after) && selected.length >= before.length + after.length) {
      const inner = selected.slice(before.length, selected.length - after.length)
      return { changes: { from: range.from, to: range.to, insert: inner }, range: EditorSelection.range(range.from, range.from + inner.length) }
    }
    const inner = selected || placeholder
    const anchor = range.from + before.length
    return { changes: { from: range.from, to: range.to, insert: `${before}${inner}${after}` }, range: EditorSelection.range(anchor, anchor + inner.length) }
  })
  target.dispatch({ ...spec, ...USER_EVENT })
  return true
}

export function insertLinkCommand(target: EditorTarget): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const spec = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to) || 'text'
    const open = `[${selected}](`
    const isUrl = /^(https?:\/\/|mailto:)\S+$/i.test(selected)
    if (isUrl) {
      const insert = `[text](${selected})`
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.range(range.from + 1, range.from + 5) }
    }
    return {
      changes: { from: range.from, to: range.to, insert: `${open}url)` },
      range: EditorSelection.range(range.from + open.length, range.from + open.length + 3)
    }
  })
  target.dispatch({ ...spec, ...USER_EVENT })
  return true
}

export function insertImageCommand(target: EditorTarget): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const spec = state.changeByRange((range) => {
    const alt = state.sliceDoc(range.from, range.to) || 'alt text'
    const open = `![${alt}](`
    return {
      changes: { from: range.from, to: range.to, insert: `${open}path/to/image.png)` },
      range: EditorSelection.range(range.from + open.length, range.from + open.length + 'path/to/image.png'.length)
    }
  })
  target.dispatch({ ...spec, ...USER_EVENT })
  return true
}

function selectedLineNumbers(state: EditorState): number[] {
  const numbers = new Set<number>()
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    // A selection ending at a line start does not include that line.
    let lastPos = range.to
    if (range.to > range.from && state.doc.lineAt(range.to).from === range.to) lastPos = range.to - 1
    const last = state.doc.lineAt(lastPos).number
    for (let n = first; n <= last; n += 1) numbers.add(n)
  }
  return [...numbers].sort((a, b) => a - b)
}

const LIST_MARKER = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/
const HEADING = /^(\s{0,3})#{1,6}\s+/

/** Applies a line prefix to every selected line, or removes it when all of them already have it. */
function toggleLines(target: EditorTarget, kind: 'bullet' | 'numbered' | 'task' | 'quote'): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const lines = selectedLineNumbers(state).map((n) => state.doc.line(n)).filter((line) => line.text.trim() !== '' || selectedLineNumbers(state).length === 1)
  if (lines.length === 0) return false
  const matchers: Record<typeof kind, RegExp> = {
    bullet: /^(\s*)[-*+]\s+(?!\[[ xX]\])/,
    task: /^(\s*)[-*+]\s+\[[ xX]\]\s+/,
    numbered: /^(\s*)\d+[.)]\s+/,
    quote: /^(\s*)>\s?/
  }
  const allHave = lines.every((line) => matchers[kind].test(line.text))
  const changes: ChangeSpec[] = []
  lines.forEach((line, index) => {
    const indent = /^\s*/.exec(line.text)![0]
    const existing = kind === 'quote' ? matchers.quote.exec(line.text) : LIST_MARKER.exec(line.text)
    const bodyStart = line.from + (existing && !(kind === 'quote' && !matchers.quote.test(line.text) ) ? existing[0].length : indent.length)
    if (allHave) {
      changes.push({ from: line.from + indent.length, to: bodyStart, insert: '' })
      return
    }
    const prefix = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : kind === 'quote' ? '> ' : `${index + 1}. `
    // Switching list type replaces the old marker; a quote simply stacks on top of the text.
    const replaceFrom = line.from + indent.length
    const replaceTo = kind === 'quote' ? replaceFrom : Math.max(replaceFrom, existing && !matchers.quote.test(line.text) ? line.from + existing[0].length : replaceFrom)
    changes.push({ from: replaceFrom, to: replaceTo, insert: prefix })
  })
  target.dispatch({ changes, ...USER_EVENT })
  return true
}

export const toggleBulletList = (target: EditorTarget): boolean => toggleLines(target, 'bullet')
export const toggleNumberedList = (target: EditorTarget): boolean => toggleLines(target, 'numbered')
export const toggleTaskList = (target: EditorTarget): boolean => toggleLines(target, 'task')
export const toggleQuote = (target: EditorTarget): boolean => toggleLines(target, 'quote')

/** Sets the heading level of the selected lines; the same level again removes it. */
export function setHeading(target: EditorTarget, level: 1 | 2 | 3): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const prefix = `${'#'.repeat(level)} `
  const lines = selectedLineNumbers(state).map((n) => state.doc.line(n))
  const changes: ChangeSpec[] = lines.map((line) => {
    const existing = HEADING.exec(line.text)
    const indent = existing ? existing[1].length : /^\s*/.exec(line.text)![0].length
    const from = line.from + indent
    const to = existing ? line.from + existing[0].length : from
    const sameLevel = existing && existing[0].trim() === prefix.trim()
    return { from, to, insert: sameLevel ? '' : prefix }
  })
  target.dispatch({ changes, ...USER_EVENT })
  return true
}

export function insertCodeBlock(target: EditorTarget): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const spec = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to)
    const needsLeadingBreak = range.from > 0 && state.sliceDoc(range.from - 1, range.from) !== '\n'
    const lead = needsLeadingBreak ? '\n' : ''
    const body = selected || ''
    const insert = `${lead}\`\`\`\n${body}\n\`\`\`\n`
    const cursor = range.from + lead.length + 4
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.range(cursor, cursor + body.length) }
  })
  target.dispatch({ ...spec, ...USER_EVENT })
  return true
}

export function insertRule(target: EditorTarget): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const spec = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.to)
    const insert = `${line.text.trim() === '' ? '' : '\n'}\n---\n\n`
    return { changes: { from: line.to, insert }, range: EditorSelection.cursor(line.to + insert.length) }
  })
  target.dispatch({ ...spec, ...USER_EVENT })
  return true
}

// ---- Tables ----------------------------------------------------------------

interface TableContext {
  from: number
  to: number
  model: TableModel
  /** Row of the caret (0 = header) and its column. */
  row: number
  column: number
}

/** Table at the main caret, as text range plus parsed model; null when the caret is outside any table. */
export function tableAtCaret(state: EditorState): TableContext | null {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  // Cheap rejection first: most carets are not on a table row, and this runs on every selection change.
  if (!line.text.includes('|')) return null
  // Only the run of pipe-containing lines around the caret matters, not the whole document.
  const MAX_ROWS = 2000
  let top = line.number
  while (top > 1 && line.number - top < MAX_ROWS && state.doc.line(top - 1).text.includes('|')) top -= 1
  let bottom = line.number
  while (bottom < state.doc.lines && bottom - line.number < MAX_ROWS && state.doc.line(bottom + 1).text.includes('|')) bottom += 1
  const lines: string[] = []
  for (let n = top; n <= bottom; n += 1) lines.push(state.doc.line(n).text)
  const found = findTable(lines, line.number - top)
  if (!found) return null
  const block = { start: found.start + top - 1, end: found.end + top - 1 }
  const first = state.doc.line(block.start + 1)
  const last = state.doc.line(block.end + 1)
  const model = parseTable(lines.slice(found.start, found.end + 1))
  const lineIndex = line.number - 1 - block.start
  if (lineIndex === 1) return { from: first.from, to: last.to, model, row: 1, column: columnAt(line.text, head - line.from) }
  const row = lineIndex === 0 ? 0 : lineIndex - 1
  return { from: first.from, to: last.to, model, row, column: columnAt(line.text, head - line.from) }
}

export function isInTable(state: EditorState): boolean {
  return tableAtCaret(state) !== null
}

function replaceTable(target: EditorTarget, context: TableContext, model: TableModel, caretRow: number, caretColumn: number): void {
  const lines = serializeTable(model)
  const text = lines.join('\n')
  // Line of the caret row in the output: header 0, delimiter 1, body rows from 2.
  const lineIndex = caretRow === 0 ? 0 : caretRow + 1
  let offset = 0
  for (let i = 0; i < lineIndex; i += 1) offset += lines[i].length + 1
  const ranges = cellRanges(lines[lineIndex])
  const range = ranges[Math.min(caretColumn, ranges.length - 1)] ?? { from: 0, to: 0 }
  const anchor = context.from + offset + range.from
  target.dispatch({ changes: { from: context.from, to: context.to, insert: text }, selection: EditorSelection.range(anchor, context.from + offset + range.to), ...USER_EVENT })
}

export function insertTable(target: EditorTarget): boolean {
  if (readOnly(target)) return false
  const { state } = target
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  const lines = serializeTable(emptyTable())
  const text = lines.join('\n')
  const atBlank = line.text.trim() === ''
  const from = atBlank ? line.from : line.to
  const insert = (atBlank ? '' : '\n\n') + text + '\n'
  const first = cellRanges(lines[0])[0]
  const start = from + (atBlank ? 0 : 2) + first.from
  target.dispatch({ changes: { from, to: atBlank ? line.to : from, insert }, selection: EditorSelection.range(start, start + (first.to - first.from)), ...USER_EVENT })
  return true
}

export function tableCommand(target: EditorTarget, id: string): boolean {
  if (readOnly(target)) return false
  const context = tableAtCaret(target.state)
  if (!context) return false
  const { model, row, column } = context
  switch (id) {
    case 'table.rowAbove': replaceTable(target, context, insertRow(model, Math.max(1, row)), Math.max(1, row), column); return true
    case 'table.rowBelow': replaceTable(target, context, insertRow(model, row + 1), row + 1, column); return true
    case 'table.columnLeft': replaceTable(target, context, insertColumn(model, column), row, column); return true
    case 'table.columnRight': replaceTable(target, context, insertColumn(model, column + 1), row, column + 1); return true
    case 'table.deleteRow': {
      const next = deleteRow(model, row)
      if (!next) return false
      replaceTable(target, context, next, Math.min(row, next.rows.length - 1), column)
      return true
    }
    case 'table.deleteColumn': {
      const next = deleteColumn(model, column)
      if (!next) return false
      replaceTable(target, context, next, row, Math.min(column, next.aligns.length - 1))
      return true
    }
    case 'table.alignLeft': case 'table.alignCenter': case 'table.alignRight': {
      const align: Align = id === 'table.alignLeft' ? 'left' : id === 'table.alignCenter' ? 'center' : 'right'
      replaceTable(target, context, setAlign(model, column, align), row, column)
      return true
    }
    case 'table.format': replaceTable(target, context, model, row, column); return true
    default: return false
  }
}

/**
 * Tab / Shift+Tab inside a table: move to the next or previous cell. At the last cell, Tab adds a
 * row. Returns false outside tables so the normal Tab behaviour (indent) still applies.
 */
export function tableNavigate(target: EditorTarget, direction: 1 | -1): boolean {
  const { state } = target
  const context = tableAtCaret(state)
  if (!context) return false
  const head = state.selection.main.head
  const caretLine = state.doc.lineAt(head)
  const columns = context.model.aligns.length
  let row = context.row
  let column = context.column + direction
  if (column >= columns) {
    column = 0
    row += 1
  } else if (column < 0) {
    column = columns - 1
    row -= 1
  }
  if (row < 0) return true
  if (row >= context.model.rows.length) {
    replaceTable(target, context, insertRow(context.model, context.model.rows.length), context.model.rows.length, 0)
    return true
  }
  // Move without reformatting: find the target row's line (header 0, delimiter skipped).
  const firstLine = state.doc.lineAt(context.from).number
  const lineNumber = firstLine + (row === 0 ? 0 : row + 1)
  const line = state.doc.line(lineNumber)
  const ranges = cellRanges(line.text)
  const range = ranges[Math.min(column, ranges.length - 1)]
  if (!range) return false
  void caretLine
  target.dispatch({ selection: EditorSelection.range(line.from + range.from, line.from + range.to), scrollIntoView: true })
  return true
}

/** Adds a YAML front matter block at the top of the document (never when one is already there). */
export function insertFrontMatter(target: EditorTarget, today: Date = new Date()): boolean {
  const head = target.state.sliceDoc(0, Math.min(target.state.doc.length, 4000))
  if (/^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.test(head)) return false
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const block = `---\ntitle: \ndate: ${date}\ntags: []\n---\n\n`
  target.dispatch({ changes: { from: 0, to: 0, insert: block }, selection: { anchor: '---\ntitle: '.length }, userEvent: 'input' })
  return true
}

function resizeImageCommand(target: EditorTarget, width: number | null): boolean {
  const head = target.state.selection.main.head
  const line = target.state.doc.lineAt(head)
  const edit = resizeImageEdit(line.text, line.from, head, width)
  if (!edit) return false
  target.dispatch({ changes: edit, userEvent: 'input.resize' })
  return true
}

/** Dispatch table for editor-scoped commands; returns false when the command does not apply. */
export function runEditorCommand(target: EditorTarget, id: string): boolean {
  switch (id) {
    case 'format.bold': return toggleWrap(target, '**', '**', 'bold')
    case 'format.italic': return toggleWrap(target, '*', '*', 'italic')
    case 'format.strike': return toggleWrap(target, '~~', '~~', 'text')
    case 'format.inlineCode': return toggleWrap(target, '`', '`', 'code')
    case 'format.link': return insertLinkCommand(target)
    case 'format.image': return insertImageCommand(target)
    case 'format.heading1': return setHeading(target, 1)
    case 'format.heading2': return setHeading(target, 2)
    case 'format.heading3': return setHeading(target, 3)
    case 'format.bulletList': return toggleBulletList(target)
    case 'format.numberedList': return toggleNumberedList(target)
    case 'format.taskList': return toggleTaskList(target)
    case 'format.quote': return toggleQuote(target)
    case 'format.codeBlock': return insertCodeBlock(target)
    case 'format.rule': return insertRule(target)
    case 'table.insert': return insertTable(target)
    case 'format.frontMatter': return insertFrontMatter(target)
    case 'image.width25': return resizeImageCommand(target, 25)
    case 'image.width50': return resizeImageCommand(target, 50)
    case 'image.width75': return resizeImageCommand(target, 75)
    case 'image.widthReset': return resizeImageCommand(target, null)
    default: return id.startsWith('table.') ? tableCommand(target, id) : false
  }
}

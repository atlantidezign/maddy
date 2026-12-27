/**
 * Splits a Markdown source into its top-level blocks, remembering where each one lives in the text.
 *
 * The Visual editor edits one block at a time and writes back only that block's text, so every
 * byte outside the edited block stays exactly as it was. Text between blocks (blank lines, link
 * definitions) is never rewritten either: blocks are addressed by character range into the source.
 */
import { parseSourceTokens } from './markdownCore'

export type BlockKind =
  | 'frontmatter' | 'heading' | 'paragraph' | 'bullet' | 'ordered' | 'tasks' | 'quote'
  | 'code' | 'mermaid' | 'math' | 'table' | 'html' | 'rule' | 'other'

export interface SourceBlock {
  kind: BlockKind
  /** Language of a fenced code block. */
  lang?: string
  /** Character range in the source: `from` is the first character, `to` the end of the last line (no newline). */
  from: number
  to: number
  lineFrom: number
  lineTo: number
  text: string
}

const TASK_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\](?:\s|$)/m

function kindOf(type: string, text: string, info: string): { kind: BlockKind; lang?: string } {
  switch (type) {
    case 'front_matter': return { kind: 'frontmatter' }
    case 'heading_open': return { kind: 'heading' }
    case 'paragraph_open': return { kind: /^\$\$[\s\S]*\$\$$/.test(text.trim()) ? 'math' : 'paragraph' }
    case 'bullet_list_open': return { kind: TASK_ITEM.test(text) ? 'tasks' : 'bullet' }
    case 'ordered_list_open': return { kind: TASK_ITEM.test(text) ? 'tasks' : 'ordered' }
    case 'blockquote_open': return { kind: 'quote' }
    case 'fence': {
      const lang = info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
      if (lang === 'mermaid') return { kind: 'mermaid', lang }
      return { kind: 'code', lang }
    }
    case 'code_block': return { kind: 'code', lang: '' }
    case 'table_open': return { kind: 'table' }
    case 'html_block': return { kind: 'html' }
    case 'hr': return { kind: 'rule' }
    default:
      return /^math/.test(type) ? { kind: 'math' } : { kind: 'other' }
  }
}

export function splitSourceBlocks(source: string): SourceBlock[] {
  if (!source.trim()) return []
  // Line start offsets; the parser sees the text with `\n` newlines, which keeps offsets identical
  // as long as the source is not CRLF (CRLF documents are normalized by the caller's offsets below).
  const lineStarts: number[] = [0]
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1)
  const lineCount = lineStarts.length
  const lineEnd = (line: number): number => {
    const next = line + 1 < lineCount ? lineStarts[line + 1] - 1 : source.length
    return next > lineStarts[line] && source[next - 1] === '\r' ? next - 1 : next
  }

  const blocks: SourceBlock[] = []
  for (const token of parseSourceTokens(source)) {
    if (token.level !== 0 || token.nesting === -1 || !token.map) continue
    const [lineFrom, lineTo] = token.map
    if (lineTo <= lineFrom || lineFrom >= lineCount) continue
    const from = lineStarts[lineFrom]
    const to = lineEnd(Math.min(lineTo, lineCount) - 1)
    const text = source.slice(from, to)
    blocks.push({ ...kindOf(token.type, text, token.info ?? ''), from, to, lineFrom, lineTo, text })
  }
  blocks.sort((a, b) => a.from - b.from)
  // Drop anything nested inside a previous block (defensive) so ranges never overlap.
  const flat: SourceBlock[] = []
  for (const block of blocks) {
    const last = flat[flat.length - 1]
    if (last && block.from < last.to) continue
    flat.push(block)
  }

  // Text the parser consumed without a block (link definitions, footnote definitions) must stay
  // visible and editable, so each stretch of it becomes an `other` block.
  const result: SourceBlock[] = []
  let cursor = 0
  const pushGap = (gapFrom: number, gapTo: number): void => {
    const gap = source.slice(gapFrom, gapTo)
    if (!gap.trim()) return
    const leading = gap.length - gap.trimStart().length
    const trailing = gap.length - gap.trimEnd().length
    const from = gapFrom + leading
    const to = gapTo - trailing
    const lineFrom = lineStarts.findIndex((start, i) => start <= from && (i + 1 === lineCount || lineStarts[i + 1] > from))
    const lineTo = lineStarts.findIndex((start, i) => start <= to && (i + 1 === lineCount || lineStarts[i + 1] > to)) + 1
    result.push({ kind: 'other', from, to, lineFrom, lineTo, text: source.slice(from, to) })
  }
  for (const block of flat) {
    pushGap(cursor, block.from)
    result.push(block)
    cursor = block.to
  }
  pushGap(cursor, source.length)
  return result
}

/** Link reference definitions of the document, appended to a block when it is rendered on its own. */
export function referenceDefinitions(blocks: readonly SourceBlock[]): { links: string; footnotes: string } {
  const links: string[] = []
  const notes: string[] = []
  for (const block of blocks) {
    if (block.kind !== 'other') continue
    for (const line of block.text.split('\n')) {
      if (/^\s{0,3}\[\^[^\]]+\]:/.test(line)) notes.push(line)
      else if (/^\s{0,3}\[[^\]]+\]:\s*\S/.test(line)) links.push(line)
    }
  }
  return { links: links.join('\n'), footnotes: notes.join('\n') }
}

export function replaceBlock(source: string, block: SourceBlock, text: string): string {
  return source.slice(0, block.from) + text + source.slice(block.to)
}

/** Inserts `text` as a new block after `block` (or at the start/end), separated by one blank line. */
export function insertBlockAfter(source: string, block: SourceBlock | null, text: string): string {
  if (!source.trim()) return `${text}\n`
  if (!block) return `${text}\n\n${source}`
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const atEnd = block.to >= source.trimEnd().length
  const tail = source.slice(block.to)
  return source.slice(0, block.to) + `${newline}${newline}${text}` + (atEnd && !tail.includes('\n') ? newline : tail)
}

/** Removes a block together with the blank line that separated it from its neighbour. */
export function removeBlock(source: string, block: SourceBlock): string {
  let from = block.from
  let to = block.to
  // Swallow the following newline(s) up to the next content, else the preceding ones.
  const after = /^(?:[ \t]*\r?\n)+/.exec(source.slice(to))
  if (after && to + after[0].length < source.length) to += after[0].length
  else {
    const before = /(?:\r?\n[ \t]*)+$/.exec(source.slice(0, from))
    if (before) from -= before[0].length
  }
  return source.slice(0, from) + source.slice(to)
}

/** Swaps a block with its neighbour; text between and around the two is untouched. */
export function moveBlock(source: string, blocks: readonly SourceBlock[], index: number, direction: -1 | 1): string | null {
  const other = index + direction
  if (index < 0 || other < 0 || other >= blocks.length || index >= blocks.length) return null
  const [first, second] = direction === -1 ? [blocks[other], blocks[index]] : [blocks[index], blocks[other]]
  return source.slice(0, first.from) + second.text + source.slice(first.to, second.from) + first.text + source.slice(second.to)
}

/** Smallest single replacement that turns `before` into `after` (common prefix and suffix kept). */
export function minimalEdit(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null
  let start = 0
  const limit = Math.min(before.length, after.length)
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let endBefore = before.length
  let endAfter = after.length
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) { endBefore--; endAfter-- }
  return { from: start, to: endBefore, insert: after.slice(start, endAfter) }
}

export interface BlockFrame {
  head: string
  inner: string
  tail: string
}

/**
 * Splits a block into its delimiters and the content the person actually edits: the fences of a
 * code or Mermaid block, the `$$` of a formula, the `---` of front matter. Null when the block
 * has no frame (HTML, tables, plain Markdown): it is edited whole.
 */
export function unwrapBlock(block: Pick<SourceBlock, 'kind' | 'text'>): BlockFrame | null {
  const newline = block.text.includes('\r\n') ? '\r\n' : '\n'
  const lines = block.text.split(/\r?\n/)
  if (lines.length < 2) return null
  const first = lines[0]
  const last = lines[lines.length - 1]
  if (block.kind === 'code' || block.kind === 'mermaid') {
    const open = /^(\s{0,3})(`{3,}|~{3,})/.exec(first)
    if (!open) return null
    const closed = lines.length > 2 && new RegExp(`^\\s{0,3}${open[2][0]}{${open[2].length},}\\s*$`).test(last)
    const innerLines = closed ? lines.slice(1, -1) : lines.slice(1)
    return { head: first, inner: innerLines.join(newline), tail: closed ? last : open[1] + open[2] }
  }
  if (block.kind === 'math' && first.trim() === '$$' && last.trim() === '$$' && lines.length >= 3) {
    return { head: first, inner: lines.slice(1, -1).join(newline), tail: last }
  }
  if (block.kind === 'frontmatter' && lines.length >= 2) {
    return { head: first, inner: lines.slice(1, -1).join(newline), tail: last }
  }
  return null
}

export function wrapBlock(frame: BlockFrame, inner: string, newline = '\n'): string {
  return frame.inner === '' && inner === '' ? `${frame.head}${newline}${frame.tail}` : `${frame.head}${newline}${inner}${newline}${frame.tail}`
}

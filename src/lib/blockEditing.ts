/**
 * Rich-text editing of a single Markdown block (paragraph, heading, list, quote) with ProseMirror.
 *
 * Only the block being edited goes through this code; the rest of the document is never parsed
 * into a rich-text model or re-serialized. A block is opened for visual editing only when it is
 * *known to round-trip*: its text, parsed and written back, must render to the same HTML as the
 * original. Otherwise (inline HTML, footnotes, inline math, unusual constructs) the block is edited
 * as clean source instead, so no meaning is ever lost behind the user's back.
 */
import MarkdownIt from 'markdown-it'
import { MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer, schema as baseSchema } from 'prosemirror-markdown'
import { Schema, type Node as PMNode } from 'prosemirror-model'
import { renderMarkdown } from './markdown'

export const blockSchema = new Schema({
  nodes: baseSchema.spec.nodes,
  marks: baseSchema.spec.marks.addToEnd('strikethrough', {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { style: 'text-decoration=line-through' }],
    toDOM: () => ['s', 0]
  })
})

const tokenizer = new MarkdownIt('commonmark', { html: false }).enable('strikethrough')

export const blockParser = new MarkdownParser(blockSchema, tokenizer, {
  ...defaultMarkdownParser.tokens,
  s: { mark: 'strikethrough' }
})

const defaultNodes = defaultMarkdownSerializer.nodes
export const blockSerializer = new MarkdownSerializer(
  {
    ...defaultNodes,
    // `-` like most hand-written Markdown (the default serializer writes `*`).
    bullet_list(state, node) {
      state.renderList(node, '  ', () => '- ')
    }
  },
  {
    ...defaultMarkdownSerializer.marks,
    strikethrough: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true }
  },
  { strict: false }
)

/**
 * Parses one block. The document's link definitions are appended so reference links resolve and
 * become ordinary links in the rich-text model (the definitions themselves stay untouched in the source).
 */
export function parseBlock(markdown: string, definitions = ''): PMNode {
  return blockParser.parse(definitions ? `${markdown}\n\n${definitions}` : markdown)
}

export function serializeBlock(doc: PMNode): string {
  return blockSerializer.serialize(doc).replace(/\n+$/, '')
}

function normalizedHtml(markdown: string, documentPath: string | null): string {
  return renderMarkdown(markdown, { documentPath })
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim()
}

/**
 * True when the block can be edited visually without changing what it means: re-serializing the
 * parsed text renders to the same HTML as the original text (with the document's link definitions).
 */
export function canEditVisually(markdown: string, definitions: string, documentPath: string | null): boolean {
  // Constructs the rich-text model would show as raw syntax: inline HTML, footnote references,
  // inline math, task markers. They are edited as clean source instead.
  if (/<\/?[a-zA-Z!]/.test(markdown) || /\[\^[^\]]+\]/.test(markdown) || /\$[^$\n]+\$/.test(markdown) || /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/m.test(markdown)) return false
  try {
    const doc = parseBlock(markdown, definitions)
    const rewritten = serializeBlock(doc)
    const suffix = definitions ? `\n\n${definitions}` : ''
    return normalizedHtml(markdown + suffix, documentPath) === normalizedHtml(rewritten + suffix, documentPath)
  } catch {
    return false
  }
}

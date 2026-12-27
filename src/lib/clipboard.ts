import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { tsvToTable } from './markdownTables'

/** Tags that carry meaning worth keeping; editors that only paste styled spans (VS Code, terminals) lack them. */
const SEMANTIC = /<(h[1-6]|strong|b|em|i|a|ul|ol|li|table|blockquote|img|s|del|pre)\b/i

export function hasSemanticHtml(html: string): boolean {
  return SEMANTIC.test(html)
}

let service: TurndownService | null = null

function turndown(): TurndownService {
  if (service) return service
  const created = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---',
    linkStyle: 'inlined'
  })
  created.use(gfm)
  created.remove(['style', 'script', 'meta', 'title', 'head', 'noscript', 'iframe', 'object', 'embed'])
  // A javascript: link is never worth keeping: keep the text only.
  created.addRule('unsafeLinks', {
    filter: (node) => node.nodeName === 'A' && /^\s*(javascript|vbscript|data):/i.test(node.getAttribute('href') ?? ''),
    replacement: (content) => content
  })
  // Google Docs / Word wrap everything in <b style="font-weight:normal">; those are not bold.
  created.addRule('fakeBold', {
    filter: (node) => node.nodeName === 'B' && /font-weight:\s*(normal|400)/i.test(node.getAttribute('style') ?? ''),
    replacement: (content) => content
  })
  created.addRule('strikethroughDouble', {
    filter: ['del', 's', 'strike'] as unknown as TurndownService.Filter,
    replacement: (content) => `~~${content}~~`
  })
  service = created
  return created
}

export function htmlToMarkdown(html: string): string {
  const markdown = turndown().turndown(html)
  return markdown
    .replace(/\u00a0/g, ' ')
    .replace(/^(\s*)([-*+]|\d+\.)\s{2,}/gm, '$1$2 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * What to insert for a paste, or null to let the editor paste the text as it is.
 * Spreadsheet text becomes a table; semantic HTML (browser, Word, Docs) becomes Markdown.
 */
export function markdownForPaste(clip: { html: string; text: string }, options: { inCode?: boolean } = {}): string | null {
  if (options.inCode) return null
  const { html, text } = clip
  if (html && hasSemanticHtml(html)) {
    const markdown = htmlToMarkdown(html)
    if (markdown && markdown !== text.trim()) return markdown
    return null
  }
  const table = tsvToTable(text)
  return table ? table.join('\n') : null
}

const BLOCKS = new Set(['P', 'DIV', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'HR'])

/** Readable plain text of rendered HTML: blocks on their own lines, no tags. */
export function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, template').forEach((node) => node.remove())
  doc.querySelectorAll('img').forEach((img) => img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? '')))
  doc.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode('\n')))
  doc.querySelectorAll('td, th').forEach((cell) => cell.append(doc.createTextNode('\t')))
  doc.querySelectorAll('*').forEach((node) => {
    if (BLOCKS.has(node.tagName)) node.append(doc.createTextNode('\n'))
  })
  return (doc.body.textContent ?? '').replace(/\t\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export async function writeClipboard(items: { text: string; html?: string }): Promise<void> {
  if (items.html && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([items.html], { type: 'text/html' }),
        'text/plain': new Blob([items.text], { type: 'text/plain' })
      })
    ])
    return
  }
  await navigator.clipboard.writeText(items.text)
}

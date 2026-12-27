/**
 * Pure helpers for images in the Markdown source: building references to attachments and
 * resizing an image in place without losing its other attributes.
 */

export interface TextEdit {
  from: number
  to: number
  insert: string
}

const IMAGE_EXTENSIONS = new Set(['avif', 'bmp', 'gif', 'ico', 'jpeg', 'jpg', 'png', 'svg', 'webp'])

/** File extension for a pasted image MIME type, or null when it is not a supported image. */
export function extensionForMime(mime: string): string | null {
  const type = mime.toLowerCase()
  if (type === 'image/jpeg' || type === 'image/jpg') return 'jpg'
  if (type === 'image/svg+xml') return 'svg'
  if (type === 'image/x-icon' || type === 'image/vnd.microsoft.icon') return 'ico'
  const match = /^image\/([a-z0-9]+)$/.exec(type)
  return match && IMAGE_EXTENSIONS.has(match[1]) ? match[1] : null
}

export function isImageFileName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot >= 0 && IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
}

export function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

/** Percent-encodes what would break a Markdown destination (spaces, parentheses). */
export function encodeReference(reference: string): string {
  return reference.split('/').map((part) => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
}

export function imageMarkdown(reference: string, alt: string): string {
  const cleanAlt = alt.replace(/[\[\]\n]/g, ' ').trim()
  return `![${cleanAlt}](${encodeReference(reference)})`
}

const escapeAttr = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const unescapeAttr = (value: string): string => value.replace(/&quot;/g, '"').replace(/&amp;/g, '&')

const MARKDOWN_IMAGE = /!\[([^\]\n]*)\]\(\s*(<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/g
const HTML_IMG = /<img\b[^>\n]*>/gi

function setWidthAttribute(tag: string, width: number | null): string {
  let next = tag.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  if (width !== null) next = next.replace(/\s*(\/?)>$/, (_all, slash: string) => ` width="${width}%"${slash ? ' />' : '>'}`)
  return next
}

/**
 * Resizes the image on the caret's line (the one containing `pos`, else the first on that line).
 * `width` is a percentage of the page width; `null` removes any size. Markdown images become an
 * `<img>` tag (the only way to carry a size) with src, alt and title preserved; existing `<img>`
 * tags keep every other attribute. Returns null when the line holds no image.
 */
export function resizeImageEdit(lineText: string, lineFrom: number, pos: number, width: number | null): TextEdit | null {
  const found: Array<{ from: number; to: number; kind: 'md' | 'html'; match: RegExpExecArray }> = []
  for (const re of [MARKDOWN_IMAGE, HTML_IMG]) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(lineText))) found.push({ from: m.index, to: m.index + m[0].length, kind: re === MARKDOWN_IMAGE ? 'md' : 'html', match: m })
  }
  if (found.length === 0) return null
  found.sort((a, b) => a.from - b.from)
  const rel = pos - lineFrom
  const target = found.find((f) => rel >= f.from && rel <= f.to) ?? found[0]
  let insert: string
  if (target.kind === 'html') {
    insert = setWidthAttribute(target.match[0], width)
  } else {
    if (width === null) return null
    const [, alt, rawSrc, dq, sq] = target.match
    const src = rawSrc.startsWith('<') ? rawSrc.slice(1, -1) : rawSrc
    const title = dq ?? sq
    insert = `<img src="${escapeAttr(unescapeAttr(src))}" alt="${escapeAttr(alt)}"${title ? ` title="${escapeAttr(title)}"` : ''} width="${width}%">`
  }
  if (insert === target.match[0]) return null
  return { from: lineFrom + target.from, to: lineFrom + target.to, insert }
}

export interface ImageRange {
  from: number
  to: number
}

/**
 * Every image of the source in document order, as the preview renders them: Markdown images and
 * raw `<img>` tags, but not those inside fenced code, inline code, HTML comments or front matter.
 */
export function listImageRanges(text: string): ImageRange[] {
  const blocked: Array<[number, number]> = []
  const block = (re: RegExp, source: string): void => {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(source))) blocked.push([m.index, m.index + m[0].length])
  }
  const front = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
  if (front) blocked.push([0, front[0].length])
  block(/^(```|~~~)[^\n]*\n[\s\S]*?(?:\n\1[^\n]*|$)/gm, text)
  block(/<!--[\s\S]*?-->/g, text)
  block(/`+[^`\n]+`+/g, text)
  const found: ImageRange[] = []
  for (const re of [MARKDOWN_IMAGE, HTML_IMG]) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      const from = m.index
      if (!blocked.some(([a, b]) => from >= a && from < b)) found.push({ from, to: from + m[0].length })
    }
  }
  return found.sort((a, b) => a.from - b.from)
}

/** Resize edit for the `index`-th image of the document (see `listImageRanges`). */
export function resizeImageByIndex(text: string, index: number, width: number | null): TextEdit | null {
  const range = listImageRanges(text)[index]
  if (!range) return null
  const lineFrom = text.lastIndexOf('\n', range.from - 1) + 1
  let lineTo = text.indexOf('\n', range.from)
  if (lineTo < 0) lineTo = text.length
  return resizeImageEdit(text.slice(lineFrom, lineTo), lineFrom, range.from + 1, width)
}

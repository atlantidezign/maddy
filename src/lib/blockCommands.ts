/**
 * Formatting commands applied to a whole Markdown block as text, for the Visual editor when no
 * block is open for rich editing. Each returns the block's new text, or null when the command
 * does not apply to that kind of block.
 */

const PREFIX = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/

function mapLines(text: string, fn: (indent: string, marker: string, content: string, index: number) => string): string {
  return text.split('\n').map((line, index) => {
    const match = PREFIX.exec(line) as RegExpExecArray
    return fn(match[1] ?? '', match[2] ?? '', line.slice(match[0].length), index)
  }).join('\n')
}

const INLINE: Record<string, [string, string]> = {
  'format.bold': ['**', '**'],
  'format.italic': ['*', '*'],
  'format.strike': ['~~', '~~'],
  'format.inlineCode': ['`', '`']
}

const LIST_MARKER: Record<string, (index: number) => string> = {
  'format.bulletList': () => '- ',
  'format.numberedList': (index) => `${index + 1}. `,
  'format.taskList': () => '- [ ] ',
  'format.quote': () => '> '
}

export function applyBlockCommand(id: string, text: string, kind: string): string | null {
  if (!['paragraph', 'heading', 'bullet', 'ordered', 'quote', 'tasks'].includes(kind)) return null

  const wrap = INLINE[id]
  if (wrap) {
    const [open, close] = wrap
    return mapLines(text, (indent, marker, content) => {
      if (!content.trim()) return indent + marker + content
      const wrapped = content.startsWith(open) && content.endsWith(close) && content.length >= open.length + close.length + 1
      const inner = wrapped ? content.slice(open.length, content.length - close.length) : `${open}${content}${close}`
      return indent + marker + inner
    })
  }

  if (id === 'format.link') {
    return mapLines(text, (indent, marker, content, index) => (index === 0 && content.trim() ? `${indent}${marker}[${content}](https://)` : indent + marker + content))
  }

  const level = /^format\.heading([123])$/.exec(id)
  if (level) {
    const prefix = `${'#'.repeat(Number(level[1]))} `
    const current = /^(#{1,6})\s/.exec(text)
    const body = text.split('\n').map((line) => line.replace(PREFIX, (_m, indent: string) => indent).trim()).join(' ').trim()
    return current && current[1].length === Number(level[1]) ? body : prefix + body
  }

  const marker = LIST_MARKER[id]
  if (marker) {
    const lines = text.split('\n')
    const sameKind = (id === 'format.quote' && /^\s*>/.test(lines[0]))
      || (id === 'format.bulletList' && /^\s*[-*+]\s+(?!\[[ xX]\])/.test(lines[0]))
      || (id === 'format.numberedList' && /^\s*\d+[.)]\s/.test(lines[0]))
      || (id === 'format.taskList' && /^\s*[-*+]\s+\[[ xX]\]/.test(lines[0]))
    return mapLines(text, (_indent, _m, content, index) => (sameKind ? content : marker(index) + content))
  }

  if (id === 'format.codeBlock') return `\`\`\`\n${text}\n\`\`\``
  return null
}

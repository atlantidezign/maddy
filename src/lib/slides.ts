/**
 * Splits a Markdown document into presentation slides: thematic breaks (`---`, `***`, `___`)
 * outside fenced code separate slides; a document without breaks is split at its H1/H2 headings.
 * Front matter is dropped. Pure text in, text out, so the document itself is never altered.
 */
export function splitSlides(source: string): string[] {
  let text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = /^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  if (front) text = text.slice(front[0].length)

  const lines = text.split('\n')
  const bySlide: string[][] = [[]]
  let fence: string | null = null
  const marker = /^ {0,3}(`{3,}|~{3,})/
  const rule = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
  lines.forEach((line, index) => {
    const m = marker.exec(line)
    if (m) {
      if (fence === null) fence = m[1][0]
      else if (m[1][0] === fence) fence = null
    }
    // `---` right under a paragraph line is a setext heading underline, not a break.
    const previous = lines[index - 1] ?? ''
    const setext = line.trim().startsWith('-') && /^-+\s*$/.test(line.trim()) && previous.trim() !== '' && !/^ {0,3}(?:[-*_]\s*){3,}$/.test(previous)
    if (fence === null && !m && rule.test(line) && !setext) bySlide.push([])
    else bySlide[bySlide.length - 1].push(line)
  })
  let slides = bySlide.map((chunk) => chunk.join('\n').trim()).filter((slide) => slide.length > 0)

  if (slides.length <= 1 && slides[0]) {
    const sections: string[][] = [[]]
    let inFence: string | null = null
    for (const line of slides[0].split('\n')) {
      const m = marker.exec(line)
      if (m) {
        if (inFence === null) inFence = m[1][0]
        else if (m[1][0] === inFence) inFence = null
      }
      if (inFence === null && !m && /^#{1,2}\s/.test(line) && sections[sections.length - 1].some((l) => l.trim() !== '')) sections.push([])
      sections[sections.length - 1].push(line)
    }
    slides = sections.map((chunk) => chunk.join('\n').trim()).filter(Boolean)
  }
  return slides
}

const NOTES = /<!--\s*notes?:([\s\S]*?)-->/gi

/** Splits a slide into what the audience sees and the speaker notes written as `<!-- notes: … -->`. */
export function extractNotes(slide: string): { body: string; notes: string } {
  const notes: string[] = []
  const body = slide.replace(NOTES, (_match, text: string) => {
    notes.push(text.trim())
    return ''
  })
  return { body: body.trim(), notes: notes.join('\n\n') }
}

import { describe, expect, it } from 'vitest'
import { renderMarkdown, extractMarkdownOutline } from '../src/lib/markdown'

describe('front matter', () => {
  const doc = '---\ntitle: "A | B"\ntags: [x, y]\n---\n\n# Heading\n\nText'

  it('renders a collapsed block instead of a rule and stray text', () => {
    const html = renderMarkdown(doc)
    expect(html).toContain('class="front-matter"')
    expect(html).toContain('title: "A | B"')
    expect(html).not.toContain('<hr')
    expect(html).toContain('<h1')
  })

  it('escapes its content', () => {
    expect(renderMarkdown('---\nx: <script>alert(1)</script>\n---\n')).not.toContain('<script>')
  })

  it('keeps the outline', () => {
    expect(extractMarkdownOutline(doc).map((item) => item.text)).toEqual(['Heading'])
  })

  it('only applies on the first line and needs a closing fence', () => {
    expect(renderMarkdown('text\n\n---\na: b\n---\n')).not.toContain('front-matter')
    expect(renderMarkdown('---\nno closing')).not.toContain('front-matter')
    expect(renderMarkdown('---\n\nx\n')).toContain('<hr')
  })
})

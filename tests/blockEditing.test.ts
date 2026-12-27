import { describe, expect, it } from 'vitest'
import { canEditVisually, parseBlock, serializeBlock } from '../src/lib/blockEditing'

const ok = (text: string, defs = ''): boolean => canEditVisually(text, defs, null)

describe('visual block editing is only offered when it is lossless', () => {
  it('accepts ordinary Markdown blocks', () => {
    for (const text of [
      'A paragraph with *emphasis*, **strong**, ~~strike~~, `code` and a [link](docs/a.md "Title").',
      '## A heading with **bold**',
      '- one\n- two\n  - nested\n- three',
      '1. first\n2. second',
      '> quote with **bold**\n> second line',
      'Hard break  \nnext line',
      'Image: ![alt](assets/a%20b.png)'
    ]) expect(ok(text), text).toBe(true)
  })

  it('serializes in the standard style but keeps the meaning', () => {
    expect(serializeBlock(parseBlock('__strong__ and *em*'))).toBe('**strong** and *em*')
    expect(serializeBlock(parseBlock('Setext\n======'))).toBe('# Setext')
    expect(serializeBlock(parseBlock('* a\n* b'))).toBe('- a\n- b')
    expect(serializeBlock(parseBlock('1) a\n2) b'))).toBe('1. a\n2. b')
  })

  it('falls back to source editing for inline HTML, footnotes and inline math', () => {
    expect(ok('Some <b>raw</b> html')).toBe(false)
    expect(ok('Text with a footnote[^1].')).toBe(false)
    expect(ok('Inline math $a^2$ here')).toBe(false)
  })
})

describe('reference links', () => {
  it('open visually as ordinary links when the document defines them', () => {
    expect(canEditVisually('See the [ref link][r1] here.', '[r1]: https://example.com', null)).toBe(true)
    expect(serializeBlock(parseBlock('See the [ref link][r1] here.', '[r1]: https://example.com'))).toBe('See the [ref link](https://example.com) here.')
  })
})

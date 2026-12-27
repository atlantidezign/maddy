import { describe, expect, it } from 'vitest'
import { splitSlides } from '../src/lib/slides'

describe('splitSlides', () => {
  it('splits on thematic breaks and drops front matter', () => {
    expect(splitSlides('---\ntitle: x\n---\n\n# A\n\ntext\n\n---\n\n# B\n\n***\n\nC')).toEqual(['# A\n\ntext', '# B', 'C'])
  })
  it('ignores breaks inside fenced code and setext underlines', () => {
    const slides = splitSlides('Title\n-----\n\n```\n---\n```\n\n---\n\nnext')
    expect(slides).toHaveLength(2)
    expect(slides[0]).toContain('```\n---\n```')
  })
  it('falls back to H1/H2 sections when there are no breaks', () => {
    expect(splitSlides('# One\na\n## Two\nb\n### Sub\nc')).toEqual(['# One\na', '## Two\nb\n### Sub\nc'])
  })
  it('returns no slides for an empty document', () => {
    expect(splitSlides('  \n')).toEqual([])
  })
})

import { extractNotes } from '../src/lib/slides'
describe('speaker notes', () => {
  it('separates notes comments from the slide', () => {
    expect(extractNotes('# Hi\n\n<!-- notes: say hello\nand smile -->\nText')).toEqual({ body: '# Hi\n\n\nText', notes: 'say hello\nand smile' })
    expect(extractNotes('# Plain')).toEqual({ body: '# Plain', notes: '' })
  })
})

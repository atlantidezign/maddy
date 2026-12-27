import { describe, expect, it } from 'vitest'
import { unusedAttachments } from '../src/lib/attachments'

const files = [{ name: 'a.png', size: 1 }, { name: 'b c.png', size: 2 }, { name: 'Old.JPG', size: 3 }, { name: 'html.png', size: 4 }]

describe('unusedAttachments', () => {
  it('keeps files named in Markdown, HTML or encoded form, in any letter case', () => {
    const text = '![x](assets/a.png)\n![y](assets/b%20c.png)\n<img src="assets/HTML.png">'
    expect(unusedAttachments(text, files).map((f) => f.name)).toEqual(['Old.JPG'])
  })
  it('lists everything when nothing is referenced', () => {
    expect(unusedAttachments('no images', files)).toHaveLength(4)
  })
})

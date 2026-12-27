import { describe, expect, it } from 'vitest'
import { encodeReference, extensionForMime, fileStem, imageMarkdown, isImageFileName, resizeImageEdit } from '../src/lib/imageTools'

const apply = (line: string, pos: number, width: number | null): string => {
  const edit = resizeImageEdit(line, 0, pos, width)
  return edit ? line.slice(0, edit.from) + edit.insert + line.slice(edit.to) : line
}

describe('image references', () => {
  it('maps MIME types and file names', () => {
    expect(extensionForMime('image/png')).toBe('png')
    expect(extensionForMime('image/jpeg')).toBe('jpg')
    expect(extensionForMime('image/svg+xml')).toBe('svg')
    expect(extensionForMime('text/plain')).toBeNull()
    expect(isImageFileName('A.JPG')).toBe(true)
    expect(isImageFileName('notes.md')).toBe(false)
    expect(fileStem('C:\\x\\photo.final.png')).toBe('photo.final')
  })
  it('encodes spaces and parentheses but keeps folders', () => {
    expect(encodeReference('my assets/a (1).png')).toBe('my%20assets/a%20%281%29.png')
    expect(imageMarkdown('assets/a.png', 'a [b]')).toBe('![a  b](assets/a.png)')
  })
})

describe('resizeImageEdit', () => {
  it('turns a Markdown image into an img tag keeping alt and title', () => {
    expect(apply('![Logo](assets/a.png "Hi")', 3, 50)).toBe('<img src="assets/a.png" alt="Logo" title="Hi" width="50%">')
  })
  it('updates width on an existing img and keeps other attributes', () => {
    expect(apply('<img src="a.png" alt="x" class="c" width="200" height="100">', 5, 25)).toBe('<img src="a.png" alt="x" class="c" width="25%">')
    expect(apply('<img src="a.png" />', 2, 75)).toBe('<img src="a.png" width="75%" />')
  })
  it('removes the size with null and leaves Markdown images alone', () => {
    expect(apply('<img src="a.png" width="50%">', 2, null)).toBe('<img src="a.png">')
    expect(resizeImageEdit('![a](b.png)', 0, 1, null)).toBeNull()
  })
  it('picks the image under the caret, else the first, and ignores plain lines', () => {
    const line = '![a](1.png) text ![b](2.png)'
    expect(apply(line, 20, 50)).toBe('![a](1.png) text <img src="2.png" alt="b" width="50%">')
    expect(apply(line, 12, 50)).toBe('<img src="1.png" alt="a" width="50%"> text ![b](2.png)')
    expect(resizeImageEdit('no image', 0, 0, 50)).toBeNull()
  })
  it('handles angle-bracket and parenthesised destinations', () => {
    expect(apply('![a](<my pic.png>)', 2, 50)).toBe('<img src="my pic.png" alt="a" width="50%">')
    expect(apply('![a](x_(1).png)', 2, 50)).toBe('<img src="x_(1).png" alt="a" width="50%">')
  })
})

import { listImageRanges, resizeImageByIndex } from '../src/lib/imageTools'

describe('image order and resize by index', () => {
  const doc = [
    '---', 'cover: ![x](front.png)', '---', '',
    '![one](1.png)', '', '```', '![code](no.png)', '```', '',
    'text `![inline](no.png)` <!-- ![c](no.png) --> ![two](2.png)', '',
    '<img src="3.png" alt="three">', ''
  ].join('\n')
  it('lists only the images the preview renders, in order', () => {
    const found = listImageRanges(doc).map((r) => doc.slice(r.from, r.to))
    expect(found).toEqual(['![one](1.png)', '![two](2.png)', '<img src="3.png" alt="three">'])
  })
  it('resizes the n-th image without touching the rest', () => {
    const edit = resizeImageByIndex(doc, 1, 40)!
    const next = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to)
    expect(next).toContain('<img src="2.png" alt="two" width="40%">')
    expect(next.replace('<img src="2.png" alt="two" width="40%">', '![two](2.png)')).toBe(doc)
  })
})

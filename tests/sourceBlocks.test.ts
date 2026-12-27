import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { insertBlockAfter, moveBlock, referenceDefinitions, removeBlock, replaceBlock, splitSourceBlocks } from '../src/lib/sourceBlocks'

const complex = readFileSync('tests/fixtures/complex.md', 'utf8')
const readme = readFileSync('tests/fixtures/readme-sample.md', 'utf8')

describe.each([['complex document', complex], ['project README', readme], ['CRLF document', complex.replace(/\n/g, '\r\n')]])('source blocks: %s', (_name, source) => {
  const blocks = splitSourceBlocks(source)

  it('covers every visible character exactly once, in order, without overlaps', () => {
    expect(blocks.length).toBeGreaterThan(5)
    let cursor = 0
    for (const block of blocks) {
      expect(block.from).toBeGreaterThanOrEqual(cursor)
      expect(source.slice(block.from, block.to)).toBe(block.text)
      expect(source.slice(cursor, block.from).trim(), 'text between blocks must be blank').toBe('')
      cursor = block.to
    }
    expect(source.slice(cursor).trim()).toBe('')
  })

  it('writing every block back unchanged gives the identical document', () => {
    let rebuilt = source
    for (const block of [...blocks].reverse()) rebuilt = replaceBlock(rebuilt, block, block.text)
    expect(rebuilt).toBe(source)
  })

  it('editing one block changes only that block', () => {
    const index = blocks.findIndex((b) => b.kind === 'paragraph')
    const edited = replaceBlock(source, blocks[index], blocks[index].text + ' EDITED')
    const after = splitSourceBlocks(edited)
    expect(after.length).toBe(blocks.length)
    expect(edited.slice(0, blocks[index].to)).toBe(source.slice(0, blocks[index].to))
    expect(edited.slice(blocks[index].to + ' EDITED'.length)).toBe(source.slice(blocks[index].to))
  })

  it('removing, inserting and moving keep the neighbours intact', () => {
    const index = Math.min(3, blocks.length - 2)
    const without = removeBlock(source, blocks[index])
    expect(splitSourceBlocks(without).map((b) => b.text)).toEqual(blocks.filter((_, i) => i !== index).map((b) => b.text))
    const withNew = insertBlockAfter(source, blocks[index], 'New paragraph')
    expect(splitSourceBlocks(withNew).map((b) => b.text)).toEqual([...blocks.slice(0, index + 1).map((b) => b.text), 'New paragraph', ...blocks.slice(index + 1).map((b) => b.text)])
    const moved = moveBlock(source, blocks, index, 1)!
    expect(splitSourceBlocks(moved).map((b) => b.text)).toEqual(blocks.map((_b, i, all) => all[i === index ? index + 1 : i === index + 1 ? index : i].text))
    const back = moveBlock(moved, splitSourceBlocks(moved), index + 1, -1)
    expect(back).toBe(source)
  })
})

describe('block kinds in the complex document', () => {
  const blocks = splitSourceBlocks(complex)
  const kinds = blocks.map((b) => b.kind)
  it('recognizes each construct, including the ones that cannot be edited visually', () => {
    for (const kind of ['frontmatter', 'heading', 'paragraph', 'html', 'quote', 'bullet', 'ordered', 'tasks', 'table', 'mermaid', 'code', 'math', 'rule', 'other']) {
      expect(kinds, kind).toContain(kind)
    }
  })
  it('keeps front matter, comments and HTML as single blocks with their exact text', () => {
    expect(blocks[0].text).toBe('---\ntitle: "Demo *quoted*"\ntags: [a, b]\n---')
    expect(blocks.find((b) => b.text.startsWith('<!--'))?.kind).toBe('html')
    expect(blocks.find((b) => b.text.startsWith('<table>'))?.text).toContain('<img src="assets/in-table.png" width="50%"> **not bold**')
  })
  it('collects link and footnote definitions so blocks can be rendered on their own', () => {
    const defs = referenceDefinitions(blocks)
    expect(defs.links).toBe('[r1]: https://example.com')
    expect(defs.footnotes).toBe('[^1]: The note.')
  })
})

import { minimalEdit, unwrapBlock, wrapBlock } from '../src/lib/sourceBlocks'
describe('edit helpers', () => {
  it('minimalEdit keeps everything outside the change', () => {
    expect(minimalEdit('abc def ghi', 'abc XYZ ghi')).toEqual({ from: 4, to: 7, insert: 'XYZ' })
    expect(minimalEdit('same', 'same')).toBeNull()
    expect(minimalEdit('', 'x')).toEqual({ from: 0, to: 0, insert: 'x' })
  })
  it('unwrapBlock separates fences, $$ and front matter from the edited content', () => {
    const blocks = splitSourceBlocks(complex)
    const mermaid = blocks.find((b) => b.kind === 'mermaid')!
    const frame = unwrapBlock(mermaid)!
    expect(frame).toEqual({ head: '```mermaid', inner: 'graph TD; A-->B', tail: '```' })
    expect(wrapBlock(frame, frame.inner)).toBe(mermaid.text)
    const math = unwrapBlock(blocks.find((b) => b.kind === 'math')!)!
    expect(math.inner).toBe('E = mc^2')
    const front = unwrapBlock(blocks[0])!
    expect(front.inner).toBe('title: "Demo *quoted*"\ntags: [a, b]')
    expect(unwrapBlock(blocks.find((b) => b.kind === 'html')!)).toBeNull()
  })
})

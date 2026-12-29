import { describe, expect, it } from 'vitest'
import { parseFrontMatterForm, serializeFrontMatterForm } from '../src/lib/frontMatterForm'

const roundTrip = (text: string): string => serializeFrontMatterForm(parseFrontMatterForm(text)!)

describe('front matter form', () => {
  it('reads plain fields and block lists and writes them back', () => {
    const text = '---\ntitle: Hello\ndraft: true\ntags:\n- a\n- b\n---'
    const form = parseFrontMatterForm(text)
    expect(form?.fields).toEqual([
      { key: 'title', value: 'Hello', items: null },
      { key: 'draft', value: 'true', items: null },
      { key: 'tags', value: '', items: ['a', 'b'] }
    ])
    expect(serializeFrontMatterForm(form!)).toBe(text)
  })
  it('keeps CRLF and quoted values', () => {
    const form = parseFrontMatterForm('---\r\ntitle: "A: b"\r\n---')
    expect(serializeFrontMatterForm(form!)).toBe('---\r\ntitle: "A: b"\r\n---')
  })
  it('keeps the indentation of lists', () => {
    expect(roundTrip('---\ntags:\n  - a\n  - b\n---')).toBe('---\ntags:\n  - a\n  - b\n---')
  })
  it('edits nested maps as an indented block, byte for byte', () => {
    const text = '---\ntitle: T\nauthor:\n  name: Ann\n  links:\n    - https://x.test\n    - https://y.test\ndate: 2026-01-01\n---'
    const form = parseFrontMatterForm(text)!
    expect(form.fields.map((f) => f.key)).toEqual(['title', 'author', 'date'])
    expect(form.fields[1].block).toBe('  name: Ann\n  links:\n    - https://x.test\n    - https://y.test')
    expect(serializeFrontMatterForm(form)).toBe(text)
    form.fields[1].block = '  name: Bob'
    expect(serializeFrontMatterForm(form)).toBe('---\ntitle: T\nauthor:\n  name: Bob\ndate: 2026-01-01\n---')
  })
  it('edits block scalars and multi-line values', () => {
    const text = '---\ndescription: |\n  line one\n\n  line two\nsummary: >-\n  folded\n  text\nnote: "a\n  b"\n---'
    const form = parseFrontMatterForm(text)!
    expect(form.fields[0]).toMatchObject({ key: 'description', value: '|', block: '  line one\n\n  line two' })
    expect(form.fields[1].value).toBe('>-')
    expect(serializeFrontMatterForm(form)).toBe(text)
  })
  it('keeps comments, blank lines, anchors and lists of maps', () => {
    const text = '---\n# top\ntitle: T\n\nbase: &base\n  a: 1\nitems:\n  - name: x\n    role: y\n  - name: z\n# end\n---'
    expect(roundTrip(text)).toBe(text)
  })
  it('lists remain editable as items', () => {
    const form = parseFrontMatterForm('---\ntags:\n- a\n---')!
    form.fields[0].items = ['a', 'b']
    expect(serializeFrontMatterForm(form)).toBe('---\ntags:\n- a\n- b\n---')
  })
  it('refuses text that is not a sequence of key: value entries', () => {
    expect(parseFrontMatterForm('---\njust text\n---')).toBeNull()
    expect(parseFrontMatterForm('---\n  indented: first\n---')).toBeNull()
    expect(parseFrontMatterForm('no fences')).toBeNull()
  })
})

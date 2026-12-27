import { describe, expect, it } from 'vitest'
import { parseFrontMatterForm, serializeFrontMatterForm } from '../src/lib/frontMatterForm'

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
  it('refuses anything richer than flat fields', () => {
    expect(parseFrontMatterForm('---\na:\n  b: 1\n---')).toBeNull()
    expect(parseFrontMatterForm('---\n# comment\n---')).toBeNull()
    expect(parseFrontMatterForm('---\ntext: |\n  long\n---')).toBeNull()
    expect(parseFrontMatterForm('no fences')).toBeNull()
  })
})

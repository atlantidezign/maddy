import { describe, expect, it } from 'vitest'
import { applyBlockCommand } from '../src/lib/blockCommands'

describe('block commands', () => {
  it('wraps and unwraps inline marks after the line marker', () => {
    expect(applyBlockCommand('format.bold', 'Hello', 'paragraph')).toBe('**Hello**')
    expect(applyBlockCommand('format.bold', '**Hello**', 'paragraph')).toBe('Hello')
    expect(applyBlockCommand('format.italic', '## Title', 'heading')).toBe('## *Title*')
    expect(applyBlockCommand('format.strike', '- a\n- b', 'bullet')).toBe('- ~~a~~\n- ~~b~~')
  })
  it('sets, changes and clears headings', () => {
    expect(applyBlockCommand('format.heading2', 'Some text', 'paragraph')).toBe('## Some text')
    expect(applyBlockCommand('format.heading1', '## Some text', 'heading')).toBe('# Some text')
    expect(applyBlockCommand('format.heading2', '## Some text', 'heading')).toBe('Some text')
  })
  it('toggles lists and quotes', () => {
    expect(applyBlockCommand('format.bulletList', 'a\nb', 'paragraph')).toBe('- a\n- b')
    expect(applyBlockCommand('format.numberedList', '- a\n- b', 'bullet')).toBe('1. a\n2. b')
    expect(applyBlockCommand('format.bulletList', '- a\n- b', 'bullet')).toBe('a\nb')
    expect(applyBlockCommand('format.taskList', 'a', 'paragraph')).toBe('- [ ] a')
    expect(applyBlockCommand('format.quote', 'a', 'paragraph')).toBe('> a')
    expect(applyBlockCommand('format.quote', '> a', 'quote')).toBe('a')
  })
  it('wraps code and ignores blocks that are not text', () => {
    expect(applyBlockCommand('format.codeBlock', 'x', 'paragraph')).toBe('```\nx\n```')
    expect(applyBlockCommand('format.bold', '| a |', 'table')).toBeNull()
  })
})

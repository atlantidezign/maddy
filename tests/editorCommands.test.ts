import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { isInTable, runEditorCommand, tableNavigate, type EditorTarget } from '../src/lib/editorCommands'

function editor(doc: string, anchor: number, head = anchor): EditorTarget & { text: () => string; sel: () => [number, number] } {
  const target = {
    state: EditorState.create({ doc, selection: EditorSelection.single(anchor, head), extensions: [EditorState.allowMultipleSelections.of(true)] }),
    dispatch(spec: TransactionSpec) {
      target.state = target.state.update(spec).state
    },
    text: () => target.state.doc.toString(),
    sel: (): [number, number] => [target.state.selection.main.from, target.state.selection.main.to]
  }
  return target
}

describe('inline formatting', () => {
  it('wraps and unwraps a selection', () => {
    const e = editor('hello world', 0, 5)
    runEditorCommand(e, 'format.bold')
    expect(e.text()).toBe('**hello** world')
    expect(e.sel()).toEqual([2, 7])
    runEditorCommand(e, 'format.bold')
    expect(e.text()).toBe('hello world')
  })

  it('inserts a placeholder when nothing is selected', () => {
    const e = editor('a ', 2)
    runEditorCommand(e, 'format.italic')
    expect(e.text()).toBe('a *italic*')
  })

  it('does not touch the text around the selection', () => {
    const e = editor('keep <b>this</b> as is\nsecond', 5, 5)
    runEditorCommand(e, 'format.strike')
    expect(e.text()).toBe('keep ~~text~~<b>this</b> as is\nsecond')
  })

  it('turns a selected URL into a link', () => {
    const e = editor('https://example.com', 0, 19)
    runEditorCommand(e, 'format.link')
    expect(e.text()).toBe('[text](https://example.com)')
  })
})

describe('line formatting', () => {
  it('toggles headings and switches level', () => {
    const e = editor('Title', 2)
    runEditorCommand(e, 'format.heading2')
    expect(e.text()).toBe('## Title')
    runEditorCommand(e, 'format.heading1')
    expect(e.text()).toBe('# Title')
    runEditorCommand(e, 'format.heading1')
    expect(e.text()).toBe('Title')
  })

  it('toggles lists over several lines and renumbers', () => {
    const e = editor('one\ntwo\nthree', 0, 13)
    runEditorCommand(e, 'format.numberedList')
    expect(e.text()).toBe('1. one\n2. two\n3. three')
    runEditorCommand(e, 'format.bulletList')
    expect(e.text()).toBe('- one\n- two\n- three')
    runEditorCommand(e, 'format.taskList')
    expect(e.text()).toBe('- [ ] one\n- [ ] two\n- [ ] three')
    runEditorCommand(e, 'format.taskList')
    expect(e.text()).toBe('one\ntwo\nthree')
  })

  it('quotes and unquotes', () => {
    const e = editor('a\nb', 0, 3)
    runEditorCommand(e, 'format.quote')
    expect(e.text()).toBe('> a\n> b')
    runEditorCommand(e, 'format.quote')
    expect(e.text()).toBe('a\nb')
  })

  it('fences code', () => {
    const e = editor('x = 1', 0, 5)
    runEditorCommand(e, 'format.codeBlock')
    expect(e.text()).toBe('```\nx = 1\n```\n')
  })
})

const table = 'before\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nafter'

describe('tables', () => {
  it('detects the caret inside a table only', () => {
    expect(isInTable(editor(table, table.indexOf('| 1')).state)).toBe(true)
    expect(isInTable(editor(table, 2).state)).toBe(false)
    expect(isInTable(editor(table, table.length - 1).state)).toBe(false)
  })

  it('inserts a table at a blank line', () => {
    const e = editor('text\n\n', 6)
    runEditorCommand(e, 'table.insert')
    expect(e.text()).toContain('| Column 1 | Column 2 | Column 3 |')
  })

  it('adds and removes rows and columns without touching the rest', () => {
    const e = editor(table, table.indexOf('| 1') + 2)
    runEditorCommand(e, 'table.rowBelow')
    expect(e.text().startsWith('before\n\n| a   | b   |')).toBe(true)
    expect(e.text().endsWith('\n\nafter')).toBe(true)
    expect(e.text().split('\n').filter((l) => l.startsWith('|'))).toHaveLength(4)
    runEditorCommand(e, 'table.deleteRow')
    expect(e.text().split('\n').filter((l) => l.startsWith('|'))).toHaveLength(3)
    runEditorCommand(e, 'table.columnRight')
    expect(e.text()).toContain('Column 2')
    runEditorCommand(e, 'table.alignRight')
    expect(e.text()).toMatch(/--:/)
  })

  it('moves between cells with Tab and adds a row at the end', () => {
    const e = editor(table, table.indexOf('| a') + 2)
    expect(tableNavigate(e, 1)).toBe(true)
    expect(e.text().slice(...e.sel())).toBe('b')
    expect(tableNavigate(e, 1)).toBe(true)
    expect(e.text().slice(...e.sel())).toBe('1')
    expect(tableNavigate(e, -1)).toBe(true)
    expect(e.text().slice(...e.sel())).toBe('b')
    tableNavigate(e, 1)
    tableNavigate(e, 1)
    tableNavigate(e, 1)
    expect(e.text().split('\n').filter((l) => l.startsWith('|'))).toHaveLength(4)
    expect(tableNavigate(editor('plain', 1), 1)).toBe(false)
  })

  it('leaves raw HTML tables alone', () => {
    const html = '<table>\n<tr><td>a | b</td></tr>\n</table>'
    const e = editor(html, 12)
    expect(isInTable(e.state)).toBe(false)
    expect(runEditorCommand(e, 'table.rowBelow')).toBe(false)
    expect(e.text()).toBe(html)
  })
})

import { insertFrontMatter } from '../src/lib/editorCommands'
describe('insertFrontMatter', () => {
  const make = (doc: string) => {
    let state = EditorState.create({ doc })
    return { get state() { return state }, dispatch: (spec: TransactionSpec) => { state = state.update(spec).state } }
  }
  it('adds a YAML block at the top and keeps the rest', () => {
    const target = make('# Title\n')
    expect(insertFrontMatter(target, new Date(2026, 0, 5))).toBe(true)
    expect(target.state.doc.toString()).toBe('---\ntitle: \ndate: 2026-01-05\ntags: []\n---\n\n# Title\n')
    expect(target.state.selection.main.head).toBe('---\ntitle: '.length)
  })
  it('does nothing when front matter already exists', () => {
    const target = make('---\na: 1\n---\n\ntext')
    expect(insertFrontMatter(target)).toBe(false)
    expect(target.state.doc.toString()).toBe('---\na: 1\n---\n\ntext')
  })
})

import { describe, expect, it } from 'vitest'
import { cellRanges, columnAt, deleteColumn, deleteRow, emptyTable, findTable, insertColumn, insertRow, parseTable, serializeTable, setAlign, tsvToTable } from '../src/lib/markdownTables'

const doc = ['intro', '', '| a | b |', '|---|:-:|', '| 1 | 2 |', '| 3 | 4 |', '', 'after | text']

describe('markdown tables', () => {
  it('finds the table around a line and ignores prose with pipes', () => {
    expect(findTable(doc, 4)).toEqual({ start: 2, end: 5 })
    expect(findTable(doc, 2)).toEqual({ start: 2, end: 5 })
    expect(findTable(doc, 0)).toBeNull()
    expect(findTable(doc, 7)).toBeNull()
  })

  it('round-trips and pads columns', () => {
    const model = parseTable(doc.slice(2, 6))
    expect(model.aligns).toEqual(['none', 'center'])
    expect(serializeTable(model)).toEqual(['| a   |  b  |', '| --- | :-: |', '| 1   |  2  |', '| 3   |  4  |'])
  })

  it('edits rows and columns', () => {
    const model = parseTable(doc.slice(2, 6))
    expect(insertRow(model, 1).rows).toHaveLength(4)
    expect(insertRow(model, 99).rows).toHaveLength(4)
    expect(deleteRow(model, 0)).toBeNull()
    expect(deleteRow(model, 1)!.rows).toHaveLength(2)
    expect(insertColumn(model, 1).aligns).toHaveLength(3)
    expect(deleteColumn(deleteColumn(model, 0)!, 0)).toBeNull()
    expect(setAlign(model, 0, 'right').aligns[0]).toBe('right')
    expect(serializeTable(setAlign(model, 0, 'right'))[1]).toContain('--:')
  })

  it('keeps escaped pipes inside a cell', () => {
    const model = parseTable(['| x | y |', '| - | - |', '| a \\| b | c |'])
    expect(model.rows[1]).toEqual(['a \\| b', 'c'])
  })

  it('locates cells for keyboard navigation', () => {
    const line = '| one | two |'
    expect(cellRanges(line)).toEqual([{ from: 2, to: 5 }, { from: 8, to: 11 }])
    expect(columnAt(line, 9)).toBe(1)
    expect(columnAt(line, 3)).toBe(0)
  })

  it('builds a new table', () => {
    expect(serializeTable(emptyTable(2, 1))).toHaveLength(3)
  })

  it('converts spreadsheet text to a table', () => {
    const table = tsvToTable('Name\tQty\nApple\t3\nPear\t10\n')!
    expect(table[0]).toBe('| Name  | Qty |')
    expect(table).toHaveLength(4)
    expect(tsvToTable('just text')).toBeNull()
    expect(tsvToTable('a\tb')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { lineDiff } from '../src/lib/lineDiff'

describe('lineDiff', () => {
  it('reports additions, deletions and unchanged lines', () => {
    const diff = lineDiff('a\nb\nc\nd', 'a\nx\nc\nd\ne')!
    expect(diff.filter((d) => d.type === 'del').map((d) => d.text)).toEqual(['b'])
    expect(diff.filter((d) => d.type === 'add').map((d) => d.text)).toEqual(['x', 'e'])
    expect(diff.filter((d) => d.type === 'same').map((d) => d.text)).toEqual(['a', 'c', 'd'])
  })
  it('is empty of changes for identical text and rebuilds both sides', () => {
    expect(lineDiff('x\ny', 'x\ny')!.every((d) => d.type === 'same')).toBe(true)
    const before = 'one\ntwo\nthree'
    const after = 'one\n2\nthree\nfour'
    const diff = lineDiff(before, after)!
    expect(diff.filter((d) => d.type !== 'add').map((d) => d.text).join('\n')).toBe(before)
    expect(diff.filter((d) => d.type !== 'del').map((d) => d.text).join('\n')).toBe(after)
  })
  it('gives up on huge changed regions instead of freezing', () => {
    const big = Array.from({ length: 3000 }, (_, i) => `a${i}`).join('\n')
    const other = Array.from({ length: 3000 }, (_, i) => `b${i}`).join('\n')
    expect(lineDiff(big, other)).toBeNull()
  })
})

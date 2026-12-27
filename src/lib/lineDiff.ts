export interface DiffLine {
  type: 'same' | 'add' | 'del'
  text: string
}

const MAX_CELLS = 4_000_000

/**
 * Line diff between two texts (`del` = only in `before`, `add` = only in `after`). Common
 * prefix and suffix are trimmed first; returns null when the changed middle is too large to diff cheaply.
 */
export function lineDiff(before: string, after: string): DiffLine[] | null {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  if (midA.length * midB.length > MAX_CELLS) return null

  const n = midA.length
  const m = midB.length
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = midA[i] === midB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const out: DiffLine[] = a.slice(0, start).map((text) => ({ type: 'same', text }))
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) { out.push({ type: 'same', text: midA[i] }); i++; j++ }
    else if (j < m && (i === n || table[i][j + 1] >= table[i + 1][j])) { out.push({ type: 'add', text: midB[j] }); j++ }
    else { out.push({ type: 'del', text: midA[i] }); i++ }
  }
  for (const text of a.slice(endA)) out.push({ type: 'same', text })
  return out
}

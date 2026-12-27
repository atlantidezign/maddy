import type MarkdownIt from 'markdown-it'

/**
 * YAML front matter: a `---` block on the very first line, closed by `---` or `...`.
 *
 * The preview shows it as a collapsed "Front matter" section instead of a horizontal rule followed
 * by stray text. The block is consumed whole (line numbers stay intact for split-view scrolling)
 * and the source document is never modified.
 */
export function frontMatterPlugin(md: MarkdownIt): void {
  md.block.ruler.before('table', 'front_matter', (state, startLine, endLine, silent) => {
    if (startLine !== 0 || state.sCount[0] - state.blkIndent >= 4) return false
    const line = (index: number): string => state.src.slice(state.bMarks[index] + state.tShift[index], state.eMarks[index]).trimEnd()
    if (line(0) !== '---') return false
    let closing = 1
    while (closing < endLine && line(closing) !== '---' && line(closing) !== '...') closing += 1
    if (closing >= endLine) return false
    if (silent) return true
    const token = state.push('front_matter', '', 0)
    token.block = true
    token.map = [0, closing + 1]
    token.content = state.getLines(1, closing, 0, false).replace(/\n$/, '')
    state.line = closing + 1
    return true
  })

  md.renderer.rules.front_matter = (tokens, index) => {
    const code = md.utils.escapeHtml(tokens[index].content)
    return `<details class="front-matter"><summary>Front matter</summary><pre><code>${code}</code></pre></details>\n`
  }
}

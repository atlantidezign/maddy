import { describe, expect, it } from 'vitest'
import { htmlToMarkdown, htmlToPlainText, markdownForPaste } from '../src/lib/clipboard'

describe('paste conversion', () => {
  it('converts rich HTML to clean Markdown', () => {
    const md = htmlToMarkdown('<h2>Title</h2><p>Some <strong>bold</strong> and <em>italic</em> with <a href="https://x.dev">a link</a>.</p><ul><li>one</li><li>two</li></ul>')
    expect(md).toBe('## Title\n\nSome **bold** and *italic* with [a link](https://x.dev).\n\n- one\n- two')
  })

  it('converts tables, strikethrough and code', () => {
    const md = htmlToMarkdown('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><p><del>old</del> <code>x</code></p><pre><code>a\nb</code></pre>')
    expect(md).toContain('| A | B |')
    expect(md).toContain('| 1 | 2 |')
    expect(md).toContain('~~old~~')
    expect(md).toContain('`x`')
    expect(md).toContain('```\na\nb\n```')
  })

  it('drops scripts, styles and javascript links, and Word fakes', () => {
    const md = htmlToMarkdown('<style>p{color:red}</style><script>alert(1)</script><p><a href="javascript:alert(1)">click</a> <b style="font-weight:normal">plain</b></p>')
    expect(md).toBe('click plain')
  })

  it('lets plain text and styled-span editors paste normally', () => {
    expect(markdownForPaste({ html: '<div style="font-family:monospace"><span>code here</span></div>', text: 'code here' })).toBeNull()
    expect(markdownForPaste({ html: '', text: 'just words' })).toBeNull()
    expect(markdownForPaste({ html: '<b>x</b>', text: 'x' }, { inCode: true })).toBeNull()
  })

  it('turns spreadsheet text into a table', () => {
    const md = markdownForPaste({ html: '', text: 'A\tB\n1\t2\n' })!
    expect(md.split('\n')).toHaveLength(3)
    expect(md).toContain('| A')
  })

  it('makes readable plain text from rendered HTML', () => {
    const text = htmlToPlainText('<h1>Title</h1><p>One<br>two</p><ul><li>a</li><li>b</li></ul><p><img alt="pic" src="x.png"></p><table><tr><td>1</td><td>2</td></tr></table>')
    expect(text).toBe('Title\nOne\ntwo\na\nb\npic\n1\t2')
  })
})

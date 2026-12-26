// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../src/lib/markdown'
import { classifyImageSource, EMPTY_IMAGE, LOCAL_SRC_ATTR, rewriteLocalImages } from '../src/lib/localImages'

const DOC = '/home/u/docs/project/README.md'

function render(markdown: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = renderMarkdown(markdown, { documentPath: DOC })
  return host
}

const originals = (host: HTMLElement): Array<string | null> =>
  Array.from(host.querySelectorAll('img')).map((img) => img.getAttribute(LOCAL_SRC_ATTR))

describe('classifyImageSource', () => {
  it.each([
    ['assets/img.png', 'local'],
    ['./assets/img.png', 'local'],
    ['../shared/img.png', 'local'],
    ['../../images/img.png', 'local'],
    ['..\\shared\\img.png', 'local'],
    ['foto%20con%20spazi.jpg', 'local'],
    ['日本語/画像.png', 'local'],
    ['C:\\Users\\a\\x.png', 'local'], // local, but the backend refuses absolute paths
    ['file:///etc/passwd.png', 'local'],
    ['http://example.com/a.png', 'external'],
    ['https://example.com/a.png', 'external'],
    ['data:image/png;base64,AAAA', 'external'],
    ['blob:https://x/uuid', 'external'],
    ['//cdn.example.com/a.png', 'external'],
    ['asset://localhost/x.png', 'external'],
    ['#fragment', 'none'],
    ['', 'none'],
    ['   ', 'none']
  ])('%s -> %s', (source, kind) => {
    expect(classifyImageSource(source)).toBe(kind)
  })
})

describe('Markdown images and raw HTML images share one resolution path', () => {
  const FIXTURE = `### Base (5)

<table>
<tr>
<td align="center" width="150"><img src="assets/skin/capy/head.png" width="130" alt="Capy"><br><sub>Capy</sub></td>
</tr>
</table>

![Capy](assets/skin/capy/head.png)
`

  it('rewrites the HTML <img> inside the table AND the Markdown image, keeping every attribute', () => {
    const host = render(FIXTURE)
    const [htmlImg, mdImg] = Array.from(host.querySelectorAll('img'))

    // The original reference is parked verbatim; src is only a placeholder until the backend answers.
    expect(htmlImg.getAttribute(LOCAL_SRC_ATTR)).toBe('assets/skin/capy/head.png')
    expect(mdImg.getAttribute(LOCAL_SRC_ATTR)).toBe('assets/skin/capy/head.png')
    expect(htmlImg.getAttribute('src')).toBe(EMPTY_IMAGE)
    expect(mdImg.getAttribute('src')).toBe(EMPTY_IMAGE)

    // Legitimate attributes survive untouched.
    expect(htmlImg.getAttribute('width')).toBe('130')
    expect(htmlImg.getAttribute('alt')).toBe('Capy')
    expect(mdImg.getAttribute('alt')).toBe('Capy')

    // Table, alignment, width, <br> and caption are intact.
    const cell = host.querySelector('table td') as HTMLElement
    expect(cell.getAttribute('align')).toBe('center')
    expect(cell.getAttribute('width')).toBe('150')
    expect(cell.querySelector('br')).not.toBeNull()
    expect(cell.querySelector('sub')?.textContent).toBe('Capy')
    expect(host.querySelector('h3')?.textContent).toBe('Base (5)')
  })

  it('keeps authored references exactly, for every shape listed in the specification', () => {
    const host = render(
      [
        '![Locale](assets/img.png)',
        '![Sottocartella](./assets/img.png)',
        '![Cartella superiore](../shared/img.png)',
        '![Due livelli sopra](../../images/img.png)',
        '![spazi](../images/foto%20con%20spazi.jpg)',
        '<img src="../images/foto con spazi.jpg" alt="raw">',
        '<img src="assets\\win\\img.png" alt="win">',
        '![uni](assets/日本語/画像.png)',
        '<p><img src="../../a/b/c.png"></p>',
        '<div><div><span><img src="./deep.png"></span></div></div>'
      ].join('\n\n')
    )
    expect(originals(host)).toEqual([
      'assets/img.png',
      './assets/img.png',
      '../shared/img.png',
      '../../images/img.png',
      '../images/foto%20con%20spazi.jpg',
      '../images/foto con spazi.jpg',
      'assets\\win\\img.png',
      // markdown-it percent-encodes non-ASCII destinations; the backend decodes them again.
      'assets/%E6%97%A5%E6%9C%AC%E8%AA%9E/%E7%94%BB%E5%83%8F.png',
      '../../a/b/c.png',
      './deep.png'
    ])
    expect(host.querySelectorAll('img').length).toBe(10)
  })

  it('leaves remote, data, blob and protocol-relative images alone', () => {
    const host = render(
      [
        '![r](https://example.com/a.png)',
        '<img src="http://example.com/b.png">',
        '<img src="data:image/png;base64,iVBORw0KGgo=">',
        '<img src="//cdn.example.com/c.png">'
      ].join('\n\n')
    )
    const images = Array.from(host.querySelectorAll('img'))
    expect(images.map((i) => i.hasAttribute(LOCAL_SRC_ATTR))).toEqual([false, false, false, false])
    expect(images[0].getAttribute('src')).toBe('https://example.com/a.png')
    expect(images[2].getAttribute('src')).toMatch(/^data:image\/png/)
    expect(images[3].getAttribute('src')).toBe('//cdn.example.com/c.png')
  })

  it('preserves loading/decoding if the author set them and adds lazy loading otherwise', () => {
    const host = render('<img src="a.png" loading="eager" decoding="sync" class="x y" align="right" height="40" title="t">\n\n![b](b.png)')
    const [a, b] = Array.from(host.querySelectorAll('img'))
    expect(a.getAttribute('loading')).toBe('eager')
    expect(a.getAttribute('decoding')).toBe('sync')
    expect(a.getAttribute('class')).toBe('x y')
    expect(a.getAttribute('align')).toBe('right')
    expect(a.getAttribute('height')).toBe('40')
    expect(a.getAttribute('title')).toBe('t')
    expect(b.getAttribute('loading')).toBe('lazy')
  })
})

describe('sanitization is not weakened', () => {
  it('still removes scripts, event handlers and javascript: URLs', () => {
    const host = render(
      [
        '<script>window.__pwned = 1</script>',
        '<img src="x.png" onerror="window.__pwned = 2">',
        '<a href="javascript:window.__pwned=3">x</a>',
        '<iframe src="https://evil.example"></iframe>',
        '<svg onload="window.__pwned = 4"><circle r="5"/></svg>',
        '<img src="javascript:window.__pwned=5">'
      ].join('\n\n')
    )
    expect(host.querySelector('script')).toBeNull()
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.innerHTML).not.toMatch(/onerror|onload/i)
    expect(host.innerHTML).not.toMatch(/javascript:/i)
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
    // The image with an onerror handler is still a normal local image, minus the handler.
    expect(host.querySelector('img[data-local-src="x.png"]')).not.toBeNull()
  })

  it('does not let an author pre-seed the private marker attributes', () => {
    const host = render('<img src="https://example.com/a.png" data-local-src="../../secret.png" data-asset-state="loaded">')
    const image = host.querySelector('img') as HTMLImageElement
    expect(image.hasAttribute(LOCAL_SRC_ATTR)).toBe(false)
    expect(image.hasAttribute('data-asset-state')).toBe(false)
    expect(image.getAttribute('src')).toBe('https://example.com/a.png')
  })

  it('drops srcset on local images so the WebView cannot resolve it against its own origin', () => {
    const host = render('<img src="a.png" srcset="a@2x.png 2x">')
    expect(host.querySelector('img')?.hasAttribute('srcset')).toBe(false)
  })
})

describe('rewriteLocalImages on an existing DOM', () => {
  it('counts only local images', () => {
    const root = document.createElement('div')
    root.innerHTML = '<img src="a.png"><img src="https://x/y.png"><img src="../b.png">'
    expect(rewriteLocalImages(root)).toBe(2)
  })
})

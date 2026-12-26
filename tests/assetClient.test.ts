// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readLocalImageDataUrl, resetAssetClient, resolveLocalImage, syncDocumentRegistry } from '../src/lib/assetClient'
import { inlineLocalImages } from '../src/lib/exportImages'
import { EMPTY_IMAGE, MISSING_IMAGE } from '../src/lib/localImages'
import type { RendererApi } from '../src/native/api'

function installApi(overrides: Partial<RendererApi> = {}): { calls: string[] } {
  const calls: string[] = []
  window.api = {
    syncDocuments: vi.fn(async (docs) => {
      calls.push(`sync:${docs.map((d: { id: string; path: string | null }) => `${d.id}=${d.path}`).join(',')}`)
    }),
    resolveImage: vi.fn(async (id: string, ref: string) => {
      calls.push(`resolve:${id}:${ref}`)
      return ref.includes('missing') ? { ok: false as const, error: 'not-found' } : { ok: true as const, url: `asset://${id}/${ref}` }
    }),
    readImageDataUrl: vi.fn(async (_id: string, ref: string) =>
      ref.includes('missing') ? { ok: false as const, error: 'not-found' } : { ok: true as const, dataUrl: `data:image/png;base64,${btoa(ref)}` }
    ),
    ...overrides
  } as unknown as RendererApi
  return { calls }
}

describe('asset client', () => {
  beforeEach(() => resetAssetClient())

  it('deduplicates concurrent requests and caches successes', async () => {
    const { calls } = installApi()
    await syncDocumentRegistry([{ id: 'a', path: '/x/a.md' }])
    const [r1, r2] = await Promise.all([resolveLocalImage('a', '../i.png'), resolveLocalImage('a', '../i.png')])
    expect(r1).toEqual(r2)
    await resolveLocalImage('a', '../i.png')
    expect(calls.filter((c) => c.startsWith('resolve:'))).toHaveLength(1)
  })

  it('does not cache failures (the file may appear later)', async () => {
    const { calls } = installApi()
    await syncDocumentRegistry([{ id: 'a', path: '/x/a.md' }])
    expect(await resolveLocalImage('a', 'missing.png')).toEqual({ ok: false, error: 'not-found' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await resolveLocalImage('a', 'missing.png')
    expect(calls.filter((c) => c.startsWith('resolve:'))).toHaveLength(2)
  })

  it('keeps documents apart and invalidates a document after Save As', async () => {
    const { calls } = installApi()
    await syncDocumentRegistry([{ id: 'a', path: '/x/a.md' }, { id: 'b', path: '/y/b.md' }])
    await resolveLocalImage('a', 'i.png')
    await resolveLocalImage('b', 'i.png')
    expect(calls.filter((c) => c.startsWith('resolve:'))).toEqual(['resolve:a:i.png', 'resolve:b:i.png'])

    // Save As moves `a` to another directory: its cache entry goes, `b` keeps its own.
    await syncDocumentRegistry([{ id: 'a', path: '/z/a.md' }, { id: 'b', path: '/y/b.md' }])
    await resolveLocalImage('a', 'i.png')
    await resolveLocalImage('b', 'i.png')
    expect(calls.filter((c) => c.startsWith('resolve:')).length).toBe(3)
  })

  it('always sends the registration before a resolution that depends on it', async () => {
    const { calls } = installApi()
    void syncDocumentRegistry([{ id: 'a', path: '/x/a.md' }])
    await resolveLocalImage('a', 'i.png')
    expect(calls[0]).toBe('sync:a=/x/a.md')
    expect(calls[1]).toBe('resolve:a:i.png')
  })

  it('turns an IPC failure into a handled error', async () => {
    installApi({ resolveImage: vi.fn(async () => { throw new Error('boom') }) })
    expect(await resolveLocalImage('a', 'i.png')).toEqual({ ok: false, error: 'boom' })
  })

  it('exposes the data URL reader used by export', async () => {
    installApi()
    expect(await readLocalImageDataUrl('a', 'x.png')).toMatchObject({ ok: true })
  })
})

describe('inlineLocalImages (export)', () => {
  beforeEach(() => resetAssetClient())

  it('embeds Markdown and raw-HTML images alike, marks missing ones, keeps the table intact', async () => {
    installApi()
    const html =
      '<table><tr><td align="center" width="150">' +
      `<img src="${EMPTY_IMAGE}" data-local-src="assets/skin/capy/head.png" width="130" alt="Capy" loading="lazy"><br><sub>Capy</sub></td></tr></table>` +
      `<p><img src="${EMPTY_IMAGE}" data-local-src="missing/none.png" alt="gone"><img src="https://example.com/r.png" alt="remote"></p>`
    const { html: out, failed } = await inlineLocalImages(html, 'a')
    const host = document.createElement('div')
    host.innerHTML = out
    const [ok, missing, remote] = Array.from(host.querySelectorAll('img'))
    expect(ok.getAttribute('src')).toBe(`data:image/png;base64,${btoa('assets/skin/capy/head.png')}`)
    expect(ok.getAttribute('width')).toBe('130')
    expect(ok.hasAttribute('data-local-src')).toBe(false)
    expect(missing.getAttribute('src')).toBe(MISSING_IMAGE)
    expect(remote.getAttribute('src')).toBe('https://example.com/r.png')
    expect(failed).toEqual(['missing/none.png'])
    expect(host.querySelector('td')?.getAttribute('align')).toBe('center')
    expect(host.querySelector('sub')?.textContent).toBe('Capy')
  })

  it('returns the HTML untouched when there is nothing to inline', async () => {
    installApi()
    const html = '<p>no images</p>'
    expect((await inlineLocalImages(html, 'a')).html).toBe(html)
  })
})

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Theme } from '@/shared'
import { renderMarkdownAsync } from '../../lib/markdown'
import { patchMermaidFlowcharts } from '../../lib/mermaid'
import { resolveLocalImage } from '../../lib/assetClient'
import { ASSET_STATE_ATTR, LOCAL_SRC_ATTR, MISSING_IMAGE } from '../../lib/localImages'
import type { BlockKind } from '../../lib/sourceBlocks'

const htmlCache = new Map<string, string>()
const MAX_CACHE = 600

interface BlockViewProps {
  text: string
  kind: BlockKind
  definitions: { links: string; footnotes: string }
  documentId: string
  documentPath: string | null
  theme: Theme
  /** Render at once instead of waiting until the block scrolls near the viewport. */
  eager?: boolean
}

function renderSourceFor(text: string, definitions: { links: string; footnotes: string }): string {
  let source = text
  if (definitions.links && /\]\s*(?:\[|$)|\[[^\]]+\]/.test(text)) source += `\n\n${definitions.links}`
  if (definitions.footnotes && text.includes('[^')) source += `\n\n${definitions.footnotes}`
  return source
}

/** A block drawn exactly like the preview draws it (same renderer, sanitizer, image and Mermaid handling). */
export const BlockView = memo(function BlockView({ text, kind, definitions, documentId, documentPath, theme, eager }: BlockViewProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(Boolean(eager))
  const [html, setHtml] = useState('')
  const source = useMemo(() => renderSourceFor(text, definitions), [definitions, text])

  useEffect(() => {
    if (visible) return
    const host = hostRef.current
    if (!host || typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '800px 0px' })
    observer.observe(host)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const key = `${documentPath ?? ''}\u0000${source}`
    const cached = htmlCache.get(key)
    if (cached !== undefined) { setHtml(cached); return }
    let cancelled = false
    void renderMarkdownAsync(source, { documentPath }).then((rendered) => {
      if (cancelled) return
      const template = document.createElement('template')
      template.innerHTML = rendered
      template.content.querySelectorAll('.footnotes, .footnotes-sep').forEach((node) => node.remove())
      const clean = template.innerHTML
      if (htmlCache.size >= MAX_CACHE) htmlCache.delete(htmlCache.keys().next().value as string)
      htmlCache.set(key, clean)
      setHtml(clean)
    }).catch(() => { if (!cancelled) setHtml('') })
    return () => { cancelled = true }
  }, [documentPath, source, visible])

  useEffect(() => {
    const host = hostRef.current
    if (!host || !html) return
    let cancelled = false
    for (const image of Array.from(host.querySelectorAll<HTMLImageElement>(`img[${LOCAL_SRC_ATTR}]`))) {
      const reference = image.getAttribute(LOCAL_SRC_ATTR) ?? ''
      void resolveLocalImage(documentId, reference).then((result) => {
        if (cancelled) return
        if (result.ok) { image.src = result.url; image.setAttribute(ASSET_STATE_ATTR, 'loaded') }
        else { image.src = MISSING_IMAGE; image.setAttribute(ASSET_STATE_ATTR, 'missing') }
      })
    }
    if (kind === 'mermaid') void patchMermaidFlowcharts(host, theme, () => !cancelled)
    return () => { cancelled = true }
  }, [documentId, html, kind, theme])

  if (kind === 'other' && !eager) {
    return <pre ref={hostRef as never} className="vblock__source-note">{text}</pre>
  }
  return <div ref={hostRef} className="vblock__view" dangerouslySetInnerHTML={{ __html: html }} style={html ? undefined : { minHeight: Math.max(24, text.split('\n').length * 22) }} />
})

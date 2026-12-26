/**
 * Rasterizes standalone export HTML in slices, using only web-platform APIs that every Tauri
 * WebView (WKWebView, WebView2, WebKitGTK) provides: a sandboxed off-screen iframe lays the
 * document out, and each slice is drawn through an SVG `<foreignObject>` onto a canvas.
 */

export class ExportCanceledError extends Error {
  constructor() {
    super('Export canceled.')
  }
}

export interface RasterSession {
  /** Total content height in CSS px. */
  height: number
  width: number
  /** Draws [offset, offset + sliceHeight) at `scale` and returns the canvas. */
  drawSlice(offset: number, sliceHeight: number, scale: number): Promise<HTMLCanvasElement>
  dispose(): void
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The document could not be rasterized by this WebView.'))
    image.src = url
  })
}

export async function openRasterSession(html: string, width: number): Promise<RasterSession> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin') // layout only: no scripts can run in the export document
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = `position:fixed;left:-100000px;top:0;border:0;width:${width}px;height:200px;visibility:hidden`
  document.body.appendChild(frame)
  try {
    await new Promise<void>((resolve) => {
      frame.addEventListener('load', () => resolve(), { once: true })
      frame.srcdoc = html
    })
    const doc = frame.contentDocument
    if (!doc) throw new Error('Export document unavailable.')
    await doc.fonts?.ready
    await Promise.all(
      Array.from(doc.images).map((image) => image.decode().catch(() => undefined))
    )
    const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight)
    return {
      height,
      width,
      async drawSlice(offset, sliceHeight, scale) {
        const body = doc.body
        body.style.position = 'relative'
        body.style.top = `${-offset}px`
        const xhtml = new XMLSerializer().serializeToString(doc.documentElement)
        body.style.top = ''
        const svg =
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${sliceHeight}" viewBox="0 0 ${width} ${sliceHeight}">` +
          `<foreignObject x="0" y="0" width="${width}" height="${height + 64}">${xhtml}</foreignObject></svg>`
        const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
        try {
          const image = await loadImage(url)
          const canvas = document.createElement('canvas')
          canvas.width = Math.round(width * scale)
          canvas.height = Math.round(sliceHeight * scale)
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Canvas unavailable.')
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          context.drawImage(image, 0, 0, canvas.width, canvas.height)
          return canvas
        } finally {
          // data: URL: nothing to revoke.
        }
      },
      dispose() {
        frame.remove()
      }
    }
  } catch (error) {
    frame.remove()
    throw error
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed.'))), type, quality)
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

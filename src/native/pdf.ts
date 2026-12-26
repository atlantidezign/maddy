/**
 * Minimal PDF writer: one JPEG image per page. Enough to turn the sliced, rasterized export
 * into a multi-page document without a native PDF engine (the WebView has no cross-platform
 * equivalent of Electron's `printToPDF`).
 */

export interface PdfPage {
  /** JPEG bytes of the page bitmap. */
  jpeg: Uint8Array
  /** Bitmap size in pixels. */
  pixelWidth: number
  pixelHeight: number
  /** Where the bitmap is placed on the page, in PDF points (1/72 in), origin at the top-left. */
  x: number
  y: number
  width: number
  height: number
}

const encoder = new TextEncoder()

function fmt(value: number): string {
  return Number(value.toFixed(3)).toString()
}

export function buildPdf(pageWidthPt: number, pageHeightPt: number, pages: PdfPage[], title: string): Uint8Array {
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (data: Uint8Array | string): void => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data
    chunks.push(bytes)
    length += bytes.length
  }
  const startObject = (id: number): void => {
    offsets[id] = length
    push(`${id} 0 obj\n`)
  }

  // Object ids: 1 catalog, 2 pages, 3 info, then per page: page, content, image.
  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n')
  startObject(1)
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  const pageIds = pages.map((_, index) => 4 + index * 3)
  startObject(2)
  push(`<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>\nendobj\n`)
  startObject(3)
  const safeTitle = title.replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '')
  push(`<< /Title (${safeTitle}) /Producer (Maddy) >>\nendobj\n`)

  pages.forEach((page, index) => {
    const pageId = 4 + index * 3
    const contentId = pageId + 1
    const imageId = pageId + 2
    startObject(pageId)
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageWidthPt)} ${fmt(pageHeightPt)}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    )
    const bottom = pageHeightPt - page.y - page.height
    const content = `q ${fmt(page.width)} 0 0 ${fmt(page.height)} ${fmt(page.x)} ${fmt(bottom)} cm /Im0 Do Q`
    startObject(contentId)
    push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`)
    startObject(imageId)
    push(
      `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
    )
    push(page.jpeg)
    push('\nendstream\nendobj\n')
  })

  const objectCount = 4 + pages.length * 3
  const xrefOffset = length
  push(`xref\n0 ${objectCount}\n0000000000 65535 f \n`)
  for (let id = 1; id < objectCount; id += 1) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${objectCount} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  const output = new Uint8Array(length)
  let cursor = 0
  for (const chunk of chunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  return output
}

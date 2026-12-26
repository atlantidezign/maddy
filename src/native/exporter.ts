import { EXPORT_PAGE_SIZES, type ExportFormat, type ExportPageOrientation, type ExportPageSize, type ExportProgress, type ExportRequest } from '@/shared'
import { buildPdf, type PdfPage } from './pdf'
import { canvasToBlob, ExportCanceledError, openRasterSession } from './raster'

export interface ExportOutput {
  /** UTF-8 text for HTML, raw bytes for PDF / PNG. */
  data: string | Uint8Array
}

const PNG_WIDTH_PX = 900
const PDF_MARGIN_PX = 60 // ≈ 16 mm at 96 dpi, matching the print stylesheet's @page margin
const PX_TO_PT = 0.75
const MAX_CANVAS_PIXELS = 120_000_000
const SLICE_CSS_PX = 2048

function rasterHtml(html: string, extraCss: string): string {
  return html
    .replace('<html ', '<html class="export-png" ')
    .replace('</style>', `${extraCss}</style>`)
}

function pageGeometry(size: ExportPageSize, orientation: ExportPageOrientation): { width: number; height: number } {
  const entry = EXPORT_PAGE_SIZES.find((item) => item.value === size) ?? EXPORT_PAGE_SIZES[0]
  return orientation === 'landscape' ? { width: entry.height, height: entry.width } : { width: entry.width, height: entry.height }
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

async function exportPng(request: ExportRequest, report: (p: ExportProgress) => void, check: () => void): Promise<Uint8Array> {
  const session = await openRasterSession(rasterHtml(request.html, '.markdown-body{max-width:none}'), PNG_WIDTH_PX)
  try {
    check()
    const height = Math.max(1, session.height)
    let scale = 2
    if (PNG_WIDTH_PX * scale * height * scale > MAX_CANVAS_PIXELS) scale = 1
    if (PNG_WIDTH_PX * height > MAX_CANVAS_PIXELS) throw new Error('The document is too tall to export as a single PNG. Use PDF instead.')
    const full = document.createElement('canvas')
    full.width = PNG_WIDTH_PX * scale
    full.height = Math.ceil(height * scale)
    const context = full.getContext('2d')
    if (!context) throw new Error('Canvas unavailable.')
    const slices = Math.ceil(height / SLICE_CSS_PX)
    for (let index = 0; index < slices; index += 1) {
      check()
      report({ phase: 'capture', slice: index + 1, slices })
      const offset = index * SLICE_CSS_PX
      const sliceHeight = Math.min(SLICE_CSS_PX, height - offset)
      const canvas = await session.drawSlice(offset, sliceHeight, scale)
      context.drawImage(canvas, 0, Math.round(offset * scale))
    }
    check()
    report({ phase: 'compress' })
    return await blobBytes(await canvasToBlob(full, 'image/png'))
  } finally {
    session.dispose()
  }
}

async function exportPdf(request: ExportRequest, report: (p: ExportProgress) => void, check: () => void): Promise<Uint8Array> {
  const page = pageGeometry(request.pageSize, request.pageOrientation)
  const contentWidth = page.width - PDF_MARGIN_PX * 2
  const contentHeight = page.height - PDF_MARGIN_PX * 2
  const session = await openRasterSession(
    rasterHtml(request.html, '.markdown-body{max-width:none;margin:0;padding:0}'),
    contentWidth
  )
  try {
    check()
    const total = Math.max(1, Math.ceil(session.height / contentHeight))
    const scale = 2
    const pages: PdfPage[] = []
    for (let index = 0; index < total; index += 1) {
      check()
      report({ phase: 'capture', slice: index + 1, slices: total })
      const offset = index * contentHeight
      const sliceHeight = Math.min(contentHeight, Math.max(1, session.height - offset))
      const canvas = await session.drawSlice(offset, sliceHeight, scale)
      const jpeg = await blobBytes(await canvasToBlob(canvas, 'image/jpeg', 0.92))
      pages.push({
        jpeg,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        x: PDF_MARGIN_PX * PX_TO_PT,
        y: PDF_MARGIN_PX * PX_TO_PT,
        width: contentWidth * PX_TO_PT,
        height: sliceHeight * PX_TO_PT
      })
    }
    report({ phase: 'compress' })
    const titleMatch = /<title>([^<]*)<\/title>/.exec(request.html)
    return buildPdf(page.width * PX_TO_PT, page.height * PX_TO_PT, pages, titleMatch?.[1] ?? request.baseName)
  } finally {
    session.dispose()
  }
}

export async function renderExport(
  request: ExportRequest,
  report: (progress: ExportProgress) => void,
  isCanceled: () => boolean
): Promise<ExportOutput> {
  const check = (): void => {
    if (isCanceled()) throw new ExportCanceledError()
  }
  report({ phase: 'render' })
  const format: ExportFormat = request.format
  if (format === 'html') {
    check()
    return { data: request.html }
  }
  report({ phase: 'fonts' })
  const data = format === 'png' ? await exportPng(request, report, check) : await exportPdf(request, report, check)
  report({ phase: 'write' })
  return { data }
}

export { ExportCanceledError }

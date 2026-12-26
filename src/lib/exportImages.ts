import { readLocalImageDataUrl } from './assetClient'
import { LOCAL_SRC_ATTR, MISSING_IMAGE, ASSET_STATE_ATTR } from './localImages'

/**
 * Makes an export self-contained: every local image (Markdown or raw HTML, they share the same
 * `data-local-src` marker) is read through the same backend resolver the preview uses and
 * embedded as a `data:` URL. A missing image becomes the placeholder instead of failing the export.
 */
export async function inlineLocalImages(sanitizedHtml: string, documentId: string): Promise<{ html: string; failed: string[] }> {
  if (!sanitizedHtml.includes(LOCAL_SRC_ATTR)) return { html: sanitizedHtml, failed: [] }
  const template = document.createElement('template')
  template.innerHTML = sanitizedHtml
  const images = Array.from(template.content.querySelectorAll<HTMLImageElement>(`img[${LOCAL_SRC_ATTR}]`))
  const failed: string[] = []
  const cache = new Map<string, Promise<string | null>>()

  await Promise.all(images.map(async (image) => {
    const reference = image.getAttribute(LOCAL_SRC_ATTR) ?? ''
    let pending = cache.get(reference)
    if (!pending) {
      pending = readLocalImageDataUrl(documentId, reference).then((result) => (result.ok ? result.dataUrl : null))
      cache.set(reference, pending)
    }
    const dataUrl = await pending
    image.removeAttribute(LOCAL_SRC_ATTR)
    image.removeAttribute(ASSET_STATE_ATTR)
    image.removeAttribute('loading')
    if (dataUrl) {
      image.setAttribute('src', dataUrl)
    } else {
      failed.push(reference)
      image.setAttribute('src', MISSING_IMAGE)
      image.classList.add('local-image--missing')
    }
  }))

  return { html: template.innerHTML, failed }
}

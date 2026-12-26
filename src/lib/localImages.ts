/**
 * Local image references.
 *
 * Every `<img>` in the rendered document is processed by ONE function, `rewriteImageElement`,
 * regardless of whether it came from Markdown (`![alt](path)`) or from raw HTML
 * (`<img src="path">`, also nested in tables or any other container). It runs inside the
 * DOMPurify pass (`markdown.ts`), i.e. on the DOM that DOMPurify built from the HTML, never on
 * the HTML string via regular expressions.
 *
 * The original reference is read with `getAttribute('src')`, never `img.src`: the latter is
 * already resolved by the browser against the WebView origin, which is exactly the wrong base.
 * The reference is kept untouched in `data-local-src`; the preview later asks the Rust backend to
 * resolve it against the directory of the document that owns the preview (see `assetClient.ts`).
 */

export const LOCAL_SRC_ATTR = 'data-local-src'
export const ASSET_STATE_ATTR = 'data-asset-state'

/** 1x1 transparent GIF used while a local image is waiting to be resolved. */
export const EMPTY_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='

/** Shown instead of a missing / unauthorized / unsupported local image. */
export const MISSING_IMAGE =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64">' +
      '<rect x="1" y="1" width="94" height="62" rx="6" fill="#8884" stroke="#888" stroke-dasharray="4 3"/>' +
      '<path d="M30 44l12-14 9 10 6-7 9 11z" fill="#888"/><circle cx="36" cy="22" r="5" fill="#888"/>' +
      '<path d="M18 52L78 12" stroke="#d33" stroke-width="3" stroke-linecap="round"/></svg>'
  )

export type ImageSourceKind = 'local' | 'external' | 'none'

/**
 * Classifies a raw `src` value.
 *
 *  - external: `http:`, `https:`, `data:`, `blob:`, `asset:`, protocol-relative `//host/x`, any other scheme;
 *  - none: empty or fragment-only values;
 *  - local: everything else, i.e. a relative path (`a.png`, `./a.png`, `../a.png`, `a\b.png`)
 *    and — only so that the backend can refuse them with a clear message — absolute paths,
 *    `file:` URLs and Windows drive paths.
 */
export function classifyImageSource(rawSource: string | null | undefined): ImageSourceKind {
  const source = (rawSource ?? '').trim()
  if (!source || source.startsWith('#')) return 'none'
  if (/^[A-Za-z]:[\\/]/.test(source)) return 'local' // C:\x.png — a drive path, not a URL scheme
  if (/^file:/i.test(source)) return 'local'
  if (source.startsWith('//')) return 'external'
  if (/^[a-z][a-z\d+.-]*:/i.test(source)) return 'external'
  return 'local'
}

/**
 * Marks one image for lazy local resolution. Returns true when the element was a local image.
 * `alt`, `width`, `height`, `align`, classes… are left alone; only `src` is parked in
 * `data-local-src` (and `srcset`, which the WebView would resolve against the wrong base, is dropped).
 */
export function rewriteImageElement(image: Element): boolean {
  if (image.tagName.toLowerCase() !== 'img') return false
  // Authors cannot pre-seed our private attributes: they are only ever written below.
  image.removeAttribute(LOCAL_SRC_ATTR)
  image.removeAttribute(ASSET_STATE_ATTR)
  const original = image.getAttribute('src')
  if (classifyImageSource(original) !== 'local') return false
  image.setAttribute(LOCAL_SRC_ATTR, (original ?? '').trim())
  image.setAttribute('src', EMPTY_IMAGE)
  image.removeAttribute('srcset')
  if (!image.hasAttribute('loading')) image.setAttribute('loading', 'lazy')
  if (!image.hasAttribute('decoding')) image.setAttribute('decoding', 'async')
  return true
}

/** Rewrites every `img[src]` below `root`. Used by tests and the export pipeline. */
export function rewriteLocalImages(root: ParentNode): number {
  let count = 0
  for (const image of Array.from(root.querySelectorAll('img[src]'))) {
    if (rewriteImageElement(image)) count += 1
  }
  return count
}

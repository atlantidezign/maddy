import type { DocumentRegistration, ImageResolution } from '../native/api'

/**
 * Renderer side of local image resolution: dedup, bounded cache, ordering against document
 * registration. Preview and export share it, so Markdown images and raw HTML `<img>` get the same
 * resolver, the same authorization and the same error handling.
 */

const MAX_CACHED_RESOLUTIONS = 400

const resolutions = new Map<string, Promise<ImageResolution>>()
const registeredPaths = new Map<string, string | null>()
let pendingSync: Promise<void> = Promise.resolve()

function cacheKey(documentId: string, reference: string): string {
  return `${documentId}\u0000${reference}`
}

function dropDocument(documentId: string): void {
  const prefix = `${documentId}\u0000`
  for (const key of Array.from(resolutions.keys())) {
    if (key.startsWith(prefix)) resolutions.delete(key)
  }
}

/**
 * Tells the backend which documents are open. A document whose path changed (Save As) or that was
 * closed loses its cached resolutions, so every image is resolved again from the new directory.
 */
export function syncDocumentRegistry(documents: DocumentRegistration[]): Promise<void> {
  const next = new Map(documents.map((doc) => [doc.id, doc.path] as const))
  let changed = next.size !== registeredPaths.size
  for (const [id, path] of next) {
    if (!registeredPaths.has(id) || registeredPaths.get(id) !== path) {
      changed = true
      dropDocument(id)
    }
  }
  for (const id of registeredPaths.keys()) {
    if (!next.has(id)) {
      changed = true
      dropDocument(id)
    }
  }
  if (!changed) return pendingSync
  registeredPaths.clear()
  for (const [id, path] of next) registeredPaths.set(id, path)
  const snapshot = documents.map(({ id, path }) => ({ id, path }))
  pendingSync = pendingSync
    .catch(() => undefined)
    .then(() => window.api.syncDocuments(snapshot))
    .catch(() => undefined)
  return pendingSync
}

/** Resolves a local reference to a URL the WebView can load. Concurrent identical requests share one call. */
export function resolveLocalImage(documentId: string, reference: string): Promise<ImageResolution> {
  const key = cacheKey(documentId, reference)
  const cached = resolutions.get(key)
  if (cached) {
    // Refresh LRU position.
    resolutions.delete(key)
    resolutions.set(key, cached)
    return cached
  }
  const request = pendingSync
    .then(() => window.api.resolveImage(documentId, reference))
    .catch((error: unknown): ImageResolution => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
  resolutions.set(key, request)
  if (resolutions.size > MAX_CACHED_RESOLUTIONS) {
    const oldest = resolutions.keys().next().value as string | undefined
    if (oldest) resolutions.delete(oldest)
  }
  // A failure is not cached: the file may appear later (it is re-resolved on the next render).
  void request.then((result) => {
    if (!result.ok && resolutions.get(key) === request) resolutions.delete(key)
  })
  return request
}

export function readLocalImageDataUrl(documentId: string, reference: string): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  return pendingSync
    .then(() => window.api.readImageDataUrl(documentId, reference))
    .catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }))
}

/** Test seam. */
export function resetAssetClient(): void {
  resolutions.clear()
  registeredPaths.clear()
  pendingSync = Promise.resolve()
}

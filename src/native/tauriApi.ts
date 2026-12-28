import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import type {
  AutoSaveDraft,
  DiagramPngRequest,
  DocumentMetadata,
  ExternalChange,
  ExportProgress,
  ExportRequest,
  OpenManyDone,
  OpenManyProgress,
  OpenResult,
  PerformanceReport,
  Settings,
  UpdateState,
  WriteResult
} from '@/shared'
import type { DocumentRegistration, ImageDataResolution, ImageResolution, RendererApi } from './api'
import { ExportCanceledError, renderExport } from './exporter'

type Handler<T> = (payload: T) => void

/**
 * Backend events are listened to ONCE per event name, from the moment the bridge is created, and fanned
 * out synchronously to the handlers React effects add and remove. Tauri's `listen` is asynchronous,
 * while an effect can unsubscribe and resubscribe within a single render pass; subscribing the backend
 * directly would open gaps in which a document opened by the OS at launch is emitted to nobody.
 * Events that arrive while nobody is subscribed are kept (bounded) and delivered to the next subscriber.
 */
interface Channel {
  handlers: Set<Handler<unknown>>
  backlog: unknown[]
}

const channels = new Map<string, Channel>()
const registrations: Promise<unknown>[] = []
const MAX_BACKLOG = 64

function channel(event: string): Channel {
  let existing = channels.get(event)
  if (!existing) {
    const created: Channel = { handlers: new Set(), backlog: [] }
    existing = created
    channels.set(event, created)
    registrations.push(
      listen<unknown>(event, (message) => {
        if (created.handlers.size === 0) {
          created.backlog.push(message.payload)
          if (created.backlog.length > MAX_BACKLOG) created.backlog.shift()
          return
        }
        for (const handler of Array.from(created.handlers)) handler(message.payload)
      })
    )
  }
  return existing
}

function subscribe<T>(event: string, handler: Handler<T>): () => void {
  const entry = channel(event)
  entry.handlers.add(handler as Handler<unknown>)
  if (entry.backlog.length > 0) {
    const pending = entry.backlog.splice(0)
    queueMicrotask(() => {
      for (const payload of pending) handler(payload as T)
    })
  }
  return () => {
    entry.handlers.delete(handler as Handler<unknown>)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown error'
}

async function safe<T extends { ok: boolean }>(call: Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await call
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

const exportProgressListeners = new Set<Handler<ExportProgress>>()
let exportCancelRequested = false
let exportRunning = false

function emitExportProgress(progress: ExportProgress): void {
  for (const listener of exportProgressListeners) listener(progress)
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')
  const binary = atob(dataUrl.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Asks the backend for a destination (native save dialog), then writes exactly to that path. */
async function writeExport(format: string, baseName: string, data: string | Uint8Array): Promise<WriteResult> {
  const picked = await invoke<{ ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }>('export_pick_path', { format, baseName })
  if (!picked.ok) return picked
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  await invoke('export_write_file', bytes, { headers: { 'x-export-path': encodeURIComponent(picked.path) } })
  return { ok: true, path: picked.path }
}

export function createTauriApi(): RendererApi {
  for (const event of ['open-document', 'request-close', 'open-many-progress', 'open-many-done', 'update-state', 'tray-new-document']) channel(event)
  return {
    getSettings: () => invoke<Settings>('get_settings'),
    setSettings: (patch) => invoke<Settings>('set_settings', { patch }),
    getDrafts: () => invoke<AutoSaveDraft[]>('get_drafts'),
    saveDraft: (draft) => invoke('save_draft', { draft }),
    appendDraftEdits: (id, batches, expectedLength) => invoke('append_draft_edits', { id, batches, expectedLength }),
    removeDraft: (id) => invoke('remove_draft', { id }),

    openDialog: () => invoke('open_dialog'),
    startOpenMany: (sessionId) => invoke('start_open_many', { sessionId }),
    cancelOpenMany: (sessionId) => invoke('cancel_open_many', { sessionId }),
    readPath: (filePath) => invoke<OpenResult>('read_path', { path: filePath }),
    openLocalPath: (fileUrl) => safe(invoke<WriteResult>('open_local_path', { fileUrl })),
    authorizeLinkedDocument: (fileUrl) => invoke<{ ok: boolean; path?: string; error?: string }>('authorize_linked_document', { fileUrl }).catch((e: unknown) => ({ ok: false, error: errorMessage(e) })),
    savePastedImage: (docPath, dir, ext, name, bytes) =>
      invoke<{ ok: boolean; reference?: string; error?: string }>('save_pasted_image', bytes, {
        headers: { 'x-doc-path': encodeURIComponent(docPath), 'x-attachments-dir': encodeURIComponent(dir), 'x-image-ext': encodeURIComponent(ext), 'x-image-name': encodeURIComponent(name) }
      }).catch((e: unknown) => ({ ok: false, error: errorMessage(e) })),
    listAttachments: (docPath, dir) =>
      invoke<{ ok: boolean; files?: { name: string; size: number }[]; error?: string }>('list_attachments', { docPath, dir }).catch((e: unknown) => ({ ok: false, error: errorMessage(e) })),
    deleteAttachments: (docPath, dir, names) =>
      invoke<{ ok: boolean; removed?: number; error?: string }>('delete_attachments', { docPath, dir, names }).catch((e: unknown) => ({ ok: false, error: errorMessage(e) })),
    importImage: (docPath, sourcePath, dir) =>
      invoke<{ ok: boolean; reference?: string; error?: string }>('import_image', { docPath, sourcePath, dir }).catch((e: unknown) => ({ ok: false, error: errorMessage(e) })),
    readSample: (sampleName) => invoke<OpenResult>('read_sample', { name: sampleName }),
    save: (filePath, content, force) => safe(invoke<WriteResult>('save_file', { path: filePath, content, force: force === true })),
    checkExternalChanges: (paths) => invoke<ExternalChange[]>('check_external_changes', { paths }).catch(() => []),
    acknowledgeExternalChange: (path) => invoke<void>('acknowledge_external_change', { path }).catch(() => undefined),
    saveAs: (content, suggestedName) => safe(invoke<WriteResult>('save_file_as', { content, suggestedName })),
    exportAs: async (request: ExportRequest) => {
      if (exportRunning) return { ok: false, error: 'An export is already running.' }
      exportRunning = true
      exportCancelRequested = false
      try {
        const picked = await invoke<{ ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }>('export_pick_path', {
          format: request.format,
          baseName: request.baseName
        })
        if (!picked.ok) return picked
        const output = await renderExport(request, emitExportProgress, () => exportCancelRequested)
        const bytes = typeof output.data === 'string' ? new TextEncoder().encode(output.data) : output.data
        await invoke('export_write_file', bytes, { headers: { 'x-export-path': encodeURIComponent(picked.path) } })
        return { ok: true, path: picked.path }
      } catch (error) {
        if (error instanceof ExportCanceledError) return { ok: false, canceled: true }
        return { ok: false, error: errorMessage(error) }
      } finally {
        exportRunning = false
      }
    },
    cancelExport: async () => {
      exportCancelRequested = true
    },
    exportDiagramPng: async (request: DiagramPngRequest) => {
      try {
        return await writeExport('png', request.baseName, dataUrlToBytes(request.dataUrl))
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    confirmClose: (shouldClose) => invoke('confirm_close', { shouldClose }),
    notifyReady: () => {
      // The UI is mounted; the window (hidden until now) can be shown. Not waiting on animation frames:
      // a hidden WebView may not run them, and the dark window background covers the first paint.
      void Promise.allSettled(registrations).then(() => invoke('renderer_ready'))
    },
    requestQuit: () => void invoke('request_quit'),
    getUpdateState: () => invoke<UpdateState>('get_update_state'),
    checkForUpdate: () => invoke<UpdateState>('check_for_update'),
    installUpdate: () => invoke<UpdateState>('install_update'),
    getPerformanceReport: async (): Promise<PerformanceReport> => ({ metrics: [] }),
    openExternal: (url) => invoke('open_external', { url }),

    syncDocuments: (documents: DocumentRegistration[]) => invoke('sync_documents', { documents }),
    resolveImage: async (documentId, reference): Promise<ImageResolution> => {
      const result = await invoke<{ ok: true; path: string } | { ok: false; error: string }>('resolve_image', { documentId, reference })
      // The backend has authorized this single file in the asset protocol scope; convertFileSrc
      // only builds the URL (asset://localhost/... or http://asset.localhost/...) that serves it.
      return result.ok ? { ok: true, url: convertFileSrc(result.path) } : result
    },
    readImageDataUrl: (documentId, reference) => invoke<ImageDataResolution>('read_image_data_url', { documentId, reference }),

    onOpenDocument: (cb) => subscribe<DocumentMetadata>('open-document', cb),
    onExportProgress: (cb) => {
      exportProgressListeners.add(cb)
      return () => exportProgressListeners.delete(cb)
    },
    onOpenManyProgress: (cb) => subscribe<OpenManyProgress>('open-many-progress', cb),
    onOpenManyDone: (cb) => subscribe<OpenManyDone>('open-many-done', cb),
    onCloseRequest: (cb) => subscribe<null>('request-close', () => cb()),
    onTrayNewDocument: (cb) => subscribe<null>('tray-new-document', () => cb()),
    onUpdateState: (cb) => subscribe<UpdateState>('update-state', cb),
    onFileDrop: (cb) => {
      let disposed = false
      let unlisten: UnlistenFn | null = null
      void getCurrentWebview()
        .onDragDropEvent(async (event) => {
          const payload = event.payload
          if (payload.type === 'enter') cb({ type: 'enter' })
          else if (payload.type === 'leave') cb({ type: 'leave' })
          else if (payload.type === 'drop') {
            const authorized = await Promise.all(
              payload.paths.map((path) => invoke<string>('authorize_dropped_path', { path }).catch(() => ''))
            )
            cb({ type: 'drop', paths: authorized.filter(Boolean) })
          }
        })
        .then((fn) => {
          if (disposed) fn()
          else unlisten = fn
        })
      return () => {
        disposed = true
        unlisten?.()
      }
    }
  }
}

/** Opens http(s) links in the system browser instead of navigating the app WebView away. */
export function installExternalLinkHandler(api: RendererApi): void {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    const anchor = (event.target as Element | null)?.closest?.('a[href]')
    const href = anchor?.getAttribute('href') ?? ''
    if (/^https?:/i.test(href) || /^mailto:/i.test(href)) {
      event.preventDefault()
      void api.openExternal(href)
    }
  }, true)
}

import type {
  AutoSaveDraft,
  DiagramPngRequest,
  DocumentMetadata,
  ExternalChange,
  DraftAppendResult,
  DraftEditPayload,
  DraftResult,
  ExportProgress,
  ExportRequest,
  OpenDialogResult,
  OpenManyDone,
  OpenManyProgress,
  OpenResult,
  PerformanceReport,
  Settings,
  UpdateState,
  WriteResult
} from '@/shared'

/** One open workspace document as the backend needs to know it. */
export interface DocumentRegistration {
  id: string
  path: string | null
}

export type FileDropEvent = { type: 'enter' } | { type: 'leave' } | { type: 'drop'; paths: string[] }

export type ImageResolution = { ok: true; url: string } | { ok: false; error: string }
export type ImageDataResolution = { ok: true; dataUrl: string } | { ok: false; error: string }

/**
 * The renderer's whole view of the native side. This surface was designed so that the React UI could stay unchanged; `tauriApi.ts` implements it
 * with Tauri commands/events, and the few additions below are the image/asset and drag&drop pieces.
 */
export interface RendererApi {
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  getDrafts(): Promise<AutoSaveDraft[]>
  saveDraft(draft: AutoSaveDraft): Promise<DraftResult>
  appendDraftEdits(id: string, batches: DraftEditPayload[][], expectedLength: number): Promise<DraftAppendResult>
  removeDraft(id: string): Promise<DraftResult>

  openDialog(): Promise<OpenDialogResult>
  startOpenMany(sessionId: string): Promise<void>
  cancelOpenMany(sessionId: string): Promise<void>
  readPath(filePath: string): Promise<OpenResult>
  openLocalPath(fileUrl: string): Promise<WriteResult>
  /** Authorizes a relative link to another Markdown file so it can open in a tab. */
  authorizeLinkedDocument(fileUrl: string): Promise<{ ok: boolean; path?: string; error?: string }>
  /** Stores pasted image bytes in the attachments folder beside the document; resolves a document-relative reference. */
  savePastedImage(docPath: string, dir: string, ext: string, name: string, bytes: Uint8Array): Promise<{ ok: boolean; reference?: string; error?: string }>
  /** Copies a dropped image file into the attachments folder beside the document. */
  listAttachments(docPath: string, dir: string): Promise<{ ok: boolean; files?: { name: string; size: number }[]; error?: string }>
  deleteAttachments(docPath: string, dir: string, names: string[]): Promise<{ ok: boolean; removed?: number; error?: string }>
  importImage(docPath: string, sourcePath: string, dir: string): Promise<{ ok: boolean; reference?: string; error?: string }>
  readSample(sampleName: string): Promise<OpenResult>
  /** `force` overwrites a file that changed on disk; without it a changed file yields `conflict`. */
  save(filePath: string, content: string, force?: boolean): Promise<WriteResult>
  checkExternalChanges(paths: string[]): Promise<ExternalChange[]>
  acknowledgeExternalChange(path: string): Promise<void>
  saveAs(content: string, suggestedName?: string): Promise<WriteResult>
  exportAs(request: ExportRequest): Promise<WriteResult>
  cancelExport(): Promise<void>
  exportDiagramPng(request: DiagramPngRequest): Promise<WriteResult>
  confirmClose(shouldClose: boolean): Promise<void>
  notifyReady(): void
  requestQuit(): void
  getUpdateState(): Promise<UpdateState>
  checkForUpdate(): Promise<UpdateState>
  /** Downloads, verifies (signature) and installs the published update, then restarts. Resolves only on failure. */
  installUpdate(): Promise<UpdateState>
  getPerformanceReport(): Promise<PerformanceReport>
  /** Opens an http(s) link in the system browser. */
  openExternal(url: string): Promise<void>

  /** Tells the backend which documents are open and where they live (re-sent on every change, e.g. Save As). */
  syncDocuments(documents: DocumentRegistration[]): Promise<void>
  /** Resolves `reference` against the directory of document `documentId`; authorizes that single file. */
  resolveImage(documentId: string, reference: string): Promise<ImageResolution>
  /** Same resolution and authorization, but returns the bytes as a data: URL (HTML export). */
  readImageDataUrl(documentId: string, reference: string): Promise<ImageDataResolution>

  onOpenDocument(cb: (doc: DocumentMetadata) => void): () => void
  onExportProgress(cb: (progress: ExportProgress) => void): () => void
  onOpenManyProgress(cb: (progress: OpenManyProgress) => void): () => void
  onOpenManyDone(cb: (done: OpenManyDone) => void): () => void
  onCloseRequest(cb: () => void): () => void
  /** "New document" chosen from the tray menu. */
  onTrayNewDocument(cb: () => void): () => void
  onUpdateState(cb: (state: UpdateState) => void): () => void
  /** Drag & drop of files onto the window (Tauri reports paths, not `File` objects). */
  onFileDrop(cb: (event: FileDropEvent) => void): () => void
}

declare global {
  interface Window {
    api: RendererApi
  }
}

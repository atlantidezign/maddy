import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { Preview } from './components/Preview'
import { Welcome } from './components/Welcome'
import { DocumentTabs, type DocumentTabItem } from './components/DocumentTabs'
import { SplitView } from './components/SplitView'
import { FormatToolbar } from './components/FormatToolbar'
import { CommandPalette } from './components/CommandPalette'
import { VisualEditor, type VisualEditorHandle } from './components/VisualEditor'
import { Presentation } from './components/Presentation'
import { OutlineMinimap } from './components/OutlineMinimap'
import { extensionForMime, fileStem, imageMarkdown, isImageFileName, listImageRanges, resizeImageByIndex } from './lib/imageTools'
import { COMMANDS, COMMAND_BY_ID, buildBindings, formatAccelerator, matchCommand, shortcutsFor } from './lib/commands'
import { htmlToPlainText, writeClipboard } from './lib/clipboard'
import { ExternalChangeDialog, type ExternalChangePrompt, type ExternalChoice } from './components/ExternalChangeDialog'
import { ConfirmDialog, type ConfirmChoice } from './components/ConfirmDialog'
import { AttachmentsDialog } from './components/AttachmentsDialog'
import { unusedAttachments, type AttachmentFile } from './lib/attachments'
import type { ExportDialogOptions } from './components/ExportDialog'
import type { EditorCaretContext, EditorDocumentStats, EditorHandle, EditorIdleStats } from './components/Editor'
import { SettingsDialog } from './components/SettingsDialog'
import { AboutDialog } from './components/AboutDialog'
import { UpdateNotice } from './components/UpdateNotice'
import { ExportProgress } from './components/ExportProgress'
import { OpenProgress } from './components/OpenProgress'
import { syncDocumentRegistry } from './lib/assetClient'
import { inlineLocalImages } from './lib/exportImages'
import {
  MarkdownWorkerRequestCanceledError,
  renderMarkdownDocumentInWorker,
  renderMarkdownInWorker,
  type MarkdownRenderResult
} from './lib/markdown'
import { scrollPreviewHeadingIntoView } from './lib/previewScroll'
import { buildSplitAnchors, editorLineForPreviewTop, headingIdForLine, previewTopForEditorLine, type SplitAnchor } from './lib/splitScroll'
import { useDebounced } from './lib/useDebounced'
import { useDocumentState, usePanelState, useSearchState, useSettingsState, useUpdateState, type WorkspaceDocument } from './hooks/useAppState'
import { useElementWidth } from './hooks/useElementWidth'
import { getPreviewSchedule } from './lib/previewSchedule'
import { beginRendererMeasure } from './lib/performanceMetrics'
import { findLiteralMatches } from './lib/search'
import { draftFailureNotice } from './lib/draftFailure'
import { friendlyErrorMessage } from './lib/errorMessages'
import type { OutlineItem } from './lib/outline'
import { getExtraMermaidGuideExamples } from './lib/mermaidGuide'
import { renderMermaidFlowcharts } from './lib/mermaid'
import {
  AUTO_SAVE_DELAY_MS,
  MAX_RECENT_FILES,
  SPLIT_MIN_WIDTH_PX,
  type DocumentSizeProfile,
  type DraftEditPayload,
  type ExportFormat,
  type ExportProgress as ExportProgressState,
  type Settings,
} from '@/shared'
import packageJson from '../package.json'
import { applyColorTheme, resolveColorTheme } from './themes'

const loadEditor = (): Promise<typeof import('./components/Editor')> => import('./components/Editor')
const loadExportDialog = (): Promise<typeof import('./components/ExportDialog')> => import('./components/ExportDialog')

const Editor = lazy(async () => ({ default: (await loadEditor()).Editor }))
const ExportDialog = lazy(async () => ({ default: (await loadExportDialog()).ExportDialog }))

/**
 * Fetch the editor chunk once the app has settled.
 *
 * Splitting it out keeps CodeMirror off the startup path, but the first keystroke would
 * then pay for the download. Warming it while the window is idle keeps both: the chunk is
 * not on the critical path, and it is already there when the user starts typing. The
 * import is cached by the module registry, so `lazy` later resolves without a second
 * fetch, and a failure here is not surfaced — `lazy` will retry and report it properly.
 */
function warmLazyChunks(): () => void {
  const warm = (): void => {
    void loadEditor().catch(() => undefined)
  }

  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(warm, { timeout: 2000 })
    return () => cancelIdleCallback(handle)
  }

  const handle = setTimeout(warm, 1000)
  return () => clearTimeout(handle)
}

const MIN_PREVIEW_FONT_SIZE = 12
const MAX_PREVIEW_FONT_SIZE = 24
const DEFAULT_PREVIEW_FONT_SIZE = 16
const MIN_EDITOR_FONT_SIZE = 12
const MAX_EDITOR_FONT_SIZE = 24
/** Matches the `.cm-editor` base size, so an untouched editor looks unchanged. */
const DEFAULT_EDITOR_FONT_SIZE = 14

/** Below this file count, an open-dialog selection resolves fast enough that a progress banner would only flicker. */
const LARGE_OPEN_SELECTION_THRESHOLD = 4
type DocumentState = WorkspaceDocument

interface DocumentInput {
  path: string | null
  title?: string | null
  content: string
  savedContent?: string
  draftId?: string | null
  draftSavedContent?: string | null
  readOnly?: boolean
  sizeProfile?: DocumentSizeProfile
}

/**
 * State for one open-dialog batch. Main only ever pushes metadata (`IPC.openManyProgress`); the
 * queue below holds paths waiting for their content to be pulled through the same streamed
 * `readPath` a single open uses, one at a time, so a huge selection never opens dozens of
 * concurrent reads.
 */
interface OpenManySessionState {
  showProgress: boolean
  /** Paths successfully opened so far, for `rememberRecent` once the session finishes. */
  paths: string[]
  /** Metadata received from main but not yet read for content. */
  queue: string[]
  /** True while `drainOpenManyQueue` is already working through this session's queue. */
  draining: boolean
  /** True once main's own pass (`IPC.openManyDone`) is over — nothing more will be queued. */
  metaDone: boolean
  /** Set by `cancelOpenMany`: stops the queue from draining further and drops what is still
   *  queued, so a file the user just canceled does not open anyway just because its metadata
   *  had already arrived from main before the abort reached it. */
  canceled: boolean
  /** Documents actually opened (content delivered) or confirmed failed; drives the progress bar. */
  delivered: number
  total: number
  errors: string[]
}

// `draftSavedRevision === null` means no draft snapshot exists on disk yet; that is only
// dirty once the document has actually been edited (revision > 0). A freshly created or
// just-restored draft with revision 0 has nothing to flush.
function draftIsDirty(doc: Pick<DocumentState, 'draftSavedRevision' | 'revision'>): boolean {
  if (doc.draftSavedRevision === doc.revision) return false
  return !(doc.draftSavedRevision === null && doc.revision === 0)
}

function needsUnsavedConfirmation(doc: DocumentState, autoSave: boolean): boolean {
  if (autoSave && !doc.path && doc.draftId) return draftIsDirty(doc)
  return doc.savedRevision !== doc.revision
}

interface DocumentStats {
  length: number
  lines: number
  tokens: number
  words: number
}

function getDocumentStats(text: string): DocumentStats {
  let lines = text ? 1 : 0
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') lines += 1
  }

  const trimmed = text.trim()
  let words = 0
  let characters = 0
  let insideWord = false
  for (const character of trimmed) {
    characters += 1
    if (/\s/.test(character)) {
      insideWord = false
    } else if (!insideWord) {
      words += 1
      insideWord = true
    }
  }

  return {
    length: text.length,
    lines,
    tokens: Math.ceil(characters / 4),
    words
  }
}

function baseName(path: string | null): string | null {
  if (!path) return null
  return path.split(/[\\/]/).pop() ?? path
}

function documentName(doc: Pick<DocumentState, 'path' | 'title'>, fallback: string): string {
  return baseName(doc.path) ?? doc.title ?? fallback
}

function markdownFileName(name: string): string {
  return /\.(md|markdown)$/i.test(name) ? name : `${name}.md`
}

/**
 * True only when a path is confirmed gone or never was a document — not for a permission
 * error, a busy/locked file, a network share timing out, or the IPC read itself timing out.
 * Only this case should drop a path from the recent-files list; anything else is transient
 * and the entry should survive to be tried again.
 */
function isMissingDocumentError(error: string | undefined): boolean {
  if (!error) return false
  return error === 'unsupported' || /\bENOENT\b|\bENOTDIR\b/.test(error)
}

function replaceTextLiteral(
  text: string,
  search: string,
  replacement: string,
  all: boolean,
  activeIndex: number | null
): { text: string; count: number; nextIndex: number | null } {
  const matches = findLiteralMatches(text, search)
  if (matches.length === 0) return { text, count: 0, nextIndex: null }

  if (!all) {
    const index = Math.min(activeIndex ?? 0, matches.length - 1)
    const match = matches[index]
    const nextText = `${text.slice(0, match.from)}${replacement}${text.slice(match.to)}`
    const nextCount = findLiteralMatches(nextText, search).length
    return { text: nextText, count: 1, nextIndex: nextCount > 0 ? Math.min(index, nextCount - 1) : null }
  }

  let lastIndex = 0
  let nextText = ''

  for (const match of matches) {
    nextText += `${text.slice(lastIndex, match.from)}${replacement}`
    lastIndex = match.to
  }

  return { text: `${nextText}${text.slice(lastIndex)}`, count: matches.length, nextIndex: null }
}

const EMPTY_MARKDOWN_RESULT: MarkdownRenderResult = { html: '', outline: [], headingLines: new Map() }

export function App(): JSX.Element {
  const { t, i18n } = useTranslation()

  const { settings, setSettings, mdTheme, setMdTheme } = useSettingsState()
  const { documents, setDocuments, activeDocId, setActiveDocId, mode, setMode, activeDoc } = useDocumentState()

  // Tell the backend which documents are open and where they live. A layout effect so that it is
  // always queued before the preview's own (passive) image-resolution effects. Save As changes `path`
  // and therefore re-registers the document: its images are then resolved from the new directory.
  useLayoutEffect(() => {
    void syncDocumentRegistry(documents.map((doc) => ({ id: doc.id, path: doc.path })))
  }, [documents])
  // `documents` gets a new array reference on every keystroke (content/revision changes), but
  // the *set* of open ids rarely does. Editor's cache-eviction effect keys off this array, so
  // keeping its reference stable when only unrelated fields changed saves it from re-running
  // (and rebuilding a Set from it) on every edit.
  const documentIdsKey = documents.map((doc) => doc.id).join(' ')
  const documentIds = useMemo(
    () => (documentIdsKey ? documentIdsKey.split(' ') : []),
    [documentIdsKey]
  )
  const { searchTerm, setSearchTerm, activeSearchIndex, setActiveSearchIndex, editorSearchMatchCount, setEditorSearchMatchCount, previewSearchMatchCount, setPreviewSearchMatchCount } = useSearchState()
  const [editorOutline, setEditorOutline] = useState<OutlineItem[]>([])
  const [previewState, setPreviewState] = useState<{
    documentId: string | null
    result: MarkdownRenderResult
  }>({ documentId: null, result: EMPTY_MARKDOWN_RESULT })
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [openProgress, setOpenProgress] = useState<{ completed: number; total: number; canceling: boolean } | null>(null)
  const [exportProgress, setExportProgress] = useState<{ progress: ExportProgressState; canceling: boolean } | null>(null)
  // Keyed by sessionId: a new batch opened while a previous one is still delivering files must
  // not drop that batch's remaining documents, so every in-flight session is tracked, not just
  // the latest.
  const openSessionsRef = useRef<Map<string, OpenManySessionState>>(new Map())
  const activeOpenSessionIdRef = useRef<string | null>(null)
  const { updateState, setUpdateState, dismissedUpdate, setDismissedUpdate } = useUpdateState()
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)
  const [editorHeadingRequest, setEditorHeadingRequest] = useState<{ line: number; request: number } | null>(null)
  const [previewHeadingRequest, setPreviewHeadingRequest] = useState<{ id: string; request: number } | null>(null)

  const colorScheme = resolveColorTheme(settings.colorTheme).scheme
  useEffect(() => {
    applyColorTheme(settings.colorTheme)
  }, [settings.colorTheme])

  useEffect(() => {
    document.documentElement.lang = settings.language
    document.documentElement.dir = settings.language === 'ar' ? 'rtl' : 'ltr'
  }, [settings.language])

  const { dialogOpen, setDialogOpen, exportDialogFormat, setExportDialogFormat, settingsOpen, setSettingsOpen, aboutOpen, setAboutOpen, outlineVisible, setOutlineVisible, searchFocusRequest, setSearchFocusRequest, replaceFocusRequest, setReplaceFocusRequest, topBarDismissRequest, setTopBarDismissRequest } = usePanelState()
  const dialogResolver = useRef<((c: ConfirmChoice) => void) | null>(null)
  const nextDocSeq = useRef(1)
  const nextUntitledSeq = useRef(1)
  const noticeTimerRef = useRef<number | null>(null)
  const draftsLoaded = useRef(false)
  const draftSavesInFlight = useRef(new Map<string, Promise<boolean>>())
  /** Editor transactions awaiting autosave, per draft, kept as ordered batches. */
  const pendingDraftEdits = useRef(new Map<string, DraftEditPayload[][]>())
  const previewHeadingsRef = useRef<HTMLElement[]>([])
  const editorRef = useRef<EditorHandle | null>(null)
  const visualRef = useRef<VisualEditorHandle | null>(null)
  const visualActiveRef = useRef(false)
  /** Whatever scrolls the source: the Visual editor when it is showing, else the code editor. */
  const scrollSource = useCallback((): { getTopVisibleLine: () => number; scrollToLine: (line: number) => void; isScrolledToBottom: () => boolean; cancelScrollSync: () => void } | null => (visualActiveRef.current ? visualRef.current : editorRef.current), [])
  const mainRef = useRef<HTMLElement>(null)
  const previewPaneRef = useRef<HTMLDivElement | null>(null)
  const [previewPaneElement, setPreviewPaneElement] = useState<HTMLDivElement | null>(null)
  /** Pane the font-size control acts on while both are visible. */
  const [splitFocus, setSplitFocus] = useState<'editor' | 'preview'>('editor')
  const editorTopLineRef = useRef(0)
  const syncedHeadingRef = useRef<string | null>(null)
  /** Only a new user interaction changes direction; delayed layout events cannot take over. */
  const scrollOwnerRef = useRef<'editor' | 'preview' | null>(null)
  const scrollIntentFrameRef = useRef(0)
  const splitAnchorsRef = useRef<{
    pane: HTMLDivElement
    headings: HTMLElement[]
    lines: ReadonlyMap<string, number>
    width: number
    height: number
    anchors: SplitAnchor[]
  } | null>(null)

  const hasDoc = activeDoc !== null
  const content = activeDoc?.content ?? ''
  const dirty = hasDoc && activeDoc.revision !== activeDoc.savedRevision
  const hasDirtyDocs = documents.some((doc) => needsUnsavedConfirmation(doc, settings.autoSave))
  const previewSchedule = getPreviewSchedule(activeDoc?.stats.length ?? 0)
  const virtualizedPreview = activeDoc?.sizeProfile === 'very-large'
  const workspaceWidth = useElementWidth(mainRef)
  const panelOpen = exportDialogFormat !== null || settingsOpen || aboutOpen
  /** Two panes below this width leave neither of them readable. */
  const splitFits = workspaceWidth >= SPLIT_MIN_WIDTH_PX
  // The split pairs the live preview with the source editor, so it only exists while editing.
  // The toggle stays disabled outside edit mode instead of silently switching modes, keeping the
  // button's enabled state predictable while viewing.
  const canToggleSplit = mode === 'edit' && hasDoc && !panelOpen && splitFits
  const splitActive = canToggleSplit && settings.splitView
  const previewVisible = mode === 'view' || splitActive

  const debouncedContent = useDebounced(content, previewSchedule.debounceMs)
  const debouncedSearchTerm = useDebounced(searchTerm, 200)

  useEffect(() => warmLazyChunks(), [])
  useEffect(() => {
    // With no document open the preview is not mounted at all — the welcome screen is —
    // so rendering here would be work nothing displays.
    if (!activeDoc || !previewVisible || debouncedContent !== content) {
      return
    }

    let canceled = false
    const documentId = activeDoc?.id ?? null
    const documentPath = activeDoc?.path
    void renderMarkdownDocumentInWorker(debouncedContent, {
      documentPath,
      blockMode: virtualizedPreview
    })
      .then((result) => {
        if (!canceled) setPreviewState({ documentId, result })
      })
      .catch((error: unknown) => {
        if (!canceled && !(error instanceof MarkdownWorkerRequestCanceledError)) {
          console.error('Markdown preview failed:', error)
        }
      })

    return () => {
      canceled = true
    }
  }, [activeDoc?.id, activeDoc?.path, content, debouncedContent, previewVisible, virtualizedPreview])
  const preview = previewVisible && previewState.documentId === (activeDoc?.id ?? null)
    ? previewState.result
    : EMPTY_MARKDOWN_RESULT
  const html = preview.html
  const outline = useMemo(() => {
    if (!outlineVisible) return []
    return mode === 'view' ? preview.outline : editorOutline
  }, [editorOutline, mode, outlineVisible, preview.outline])
  const outlineRef = useRef(outline)
  outlineRef.current = outline
  const stats = activeDoc?.stats ?? { length: 0, lines: 0, tokens: 0, words: 0 }
  const searchMatchCount = mode === 'view' ? previewSearchMatchCount : editorSearchMatchCount
  // Live snapshot: the sync callback is stable but has to read the current render.
  const splitSyncRef = useRef({
    active: splitActive,
    virtualized: virtualizedPreview,
    headingLines: preview.headingLines,
    totalLines: stats.lines
  })
  splitSyncRef.current = {
    active: splitActive,
    virtualized: virtualizedPreview,
    headingLines: preview.headingLines,
    totalLines: stats.lines
  }
  // With both panes on screen the font control follows the pane last touched.
  const visualEditor = settings.editorStyle === 'visual' && mode === 'edit'
  visualActiveRef.current = visualEditor
  const fontTarget: 'editor' | 'preview' = visualEditor ? 'preview' : splitActive ? splitFocus : mode === 'edit' ? 'editor' : 'preview'
  const activeFontSize = fontTarget === 'editor' ? settings.editorFontSize : settings.previewFontSize
  const defaultFontSize = fontTarget === 'editor' ? DEFAULT_EDITOR_FONT_SIZE : DEFAULT_PREVIEW_FONT_SIZE
  const tabs = useMemo<DocumentTabItem[]>(
    () =>
      documents.map((doc) => ({
        id: doc.id,
        title: documentName(doc, t('app.untitled')),
        dirty: doc.revision !== doc.savedRevision
      })),
    [documents, t]
  )

  // Keep a live snapshot for stable menu/IPC handlers.
  const stateRef = useRef({
    documents,
    activeDocId,
    activeDoc,
    hasDoc,
    mode,
    mdTheme,
    dirty,
    hasDirtyDocs,
    autoSave: settings.autoSave,
    searchMatchCount,
    exportDialogOpen: false,
    settingsOpen: false,
    aboutOpen: false,
    canToggleSplit,
    splitView: settings.splitView,
    splitActive,
    fontTarget
  })
  stateRef.current = {
    documents,
    activeDocId,
    activeDoc,
    hasDoc,
    mode,
    mdTheme,
    dirty,
    hasDirtyDocs,
    autoSave: settings.autoSave,
    searchMatchCount,
    exportDialogOpen: exportDialogFormat !== null,
    settingsOpen,
    aboutOpen,
    canToggleSplit,
    splitView: settings.splitView,
    splitActive,
    fontTarget
  }

  const flash = useCallback((text: string, error = false) => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    setNotice({ text, error })
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null)
      noticeTimerRef.current = null
    }, 2600)
  }, [])

  useEffect(() => () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
  }, [])

  const openLocalPath = useCallback(async (fileUrl: string): Promise<void> => {
    const result = await window.api.openLocalPath(fileUrl)
    if (!result.ok) flash(t('notice.openFailed', { error: friendlyErrorMessage(result.error ?? '', t) }), true)
  }, [flash, t])

  const updateKey = `${updateState.status}:${updateState.version ?? ''}:${updateState.error ?? ''}`

  const checkForUpdate = useCallback(() => {
    setDismissedUpdate(null)
    setUpdateState((current) => ({ ...current, status: 'checking' }))
    void window.api.checkForUpdate().then(setUpdateState)
  }, [])

  const installUpdate = useCallback(() => {
    setDismissedUpdate(null)
    setUpdateState((current) => ({ ...current, status: 'downloading', progress: undefined, error: undefined }))
    // Resolves only when the install failed: on success the app restarts.
    void window.api.installUpdate().then(setUpdateState).catch((error: unknown) =>
      setUpdateState((current) => ({ ...current, status: 'error', error: String(error) })))
  }, [])

  // --- Recent files ------------------------------------------------------
  // Live snapshot so the record/prune helpers never read a stale list.
  const recentFilesRef = useRef<string[]>(settings.recentFiles)
  recentFilesRef.current = settings.recentFiles

  const persistRecentFiles = useCallback((next: string[]) => {
    const capped = next.slice(0, MAX_RECENT_FILES)
    setSettings((prev) => ({ ...prev, recentFiles: capped }))
    void window.api.setSettings({ recentFiles: capped })
  }, [])

  // Move the given paths to the front (most-recent first), deduped.
  const rememberRecent = useCallback(
    (paths: Array<string | null>) => {
      const fresh = paths.filter((p): p is string => Boolean(p))
      const unique = fresh.filter((p, index) => fresh.indexOf(p) === index)
      if (unique.length === 0) return
      persistRecentFiles([...unique, ...recentFilesRef.current.filter((p) => !unique.includes(p))])
    },
    [persistRecentFiles]
  )

  const forgetRecent = useCallback(
    (paths: string[]) => {
      const remove = new Set(paths)
      const next = recentFilesRef.current.filter((p) => !remove.has(p))
      if (next.length !== recentFilesRef.current.length) persistRecentFiles(next)
    },
    [persistRecentFiles]
  )

  const newDocumentId = useCallback(() => {
    const id = `doc-${Date.now()}-${nextDocSeq.current}`
    nextDocSeq.current += 1
    return id
  }, [])

  const addDocuments = useCallback(
    (items: DocumentInput[], nextMode: 'view' | 'edit' = 'view') => {
      if (items.length === 0) return

       const editorContent = stateRef.current.mode === 'edit' ? editorRef.current?.getContent() : undefined
       // CodeMirror owns text between materialization points. Build from that latest text instead
       // of a stale React snapshot, or adding another file can overwrite the last editor changes.
       const currentDocs = stateRef.current.documents.map((doc) => (
         doc.id === stateRef.current.activeDocId && editorContent !== undefined && editorContent !== doc.content
           ? { ...doc, content: editorContent }
           : doc
       ))
       const nextDocs = [...currentDocs]
       const addedDocs: DocumentState[] = []
       let nextActiveId: string | null = null

      for (const item of items) {
        const existingIndex = item.path ? nextDocs.findIndex((doc) => doc.path === item.path) : -1

        if (existingIndex >= 0) {
          const existing = nextDocs[existingIndex]
          nextActiveId ??= existing.id
          if (existing.revision === existing.savedRevision) {
            nextDocs[existingIndex] = {
              ...existing,
              content: item.content,
              stats: getDocumentStats(item.content),
              revision: 0,
              savedRevision: 0,
              readOnly: existing.readOnly || item.readOnly === true,
              sizeProfile: item.sizeProfile ?? existing.sizeProfile
            }
          }
          continue
        }

        const revision = item.savedContent === undefined || item.savedContent === item.content ? 0 : 1
        const doc: DocumentState = {
          id: newDocumentId(),
          path: item.path,
          title: item.title ?? null,
          content: item.content,
          stats: getDocumentStats(item.content),
          revision,
          savedRevision: 0,
          draftId: item.draftId ?? (item.path ? null : `draft-${newDocumentId()}`),
          // A restored draft already has an on-disk snapshot matching `content`, so it starts
          // in sync with `revision`; a brand-new document has no snapshot yet (`null`).
          draftSavedRevision: item.draftSavedContent === undefined ? null : revision,
          readOnly: item.readOnly === true,
          sizeProfile: item.sizeProfile
         }
         nextDocs.push(doc)
         addedDocs.push(doc)
         nextActiveId ??= doc.id
      }

      setDocuments(nextDocs)
      setActiveDocId(nextActiveId)
       // Very large editable documents open in the editor. Preview remains an
       // explicit action, avoiding an immediate full Markdown parse on open.
       const deferPreview = nextMode === 'view' && addedDocs.some(
         (doc) => !doc.readOnly && (doc.sizeProfile === 'very-large' || getPreviewSchedule(doc.content.length).deferred)
       )
       setMode(deferPreview ? 'edit' : nextMode)
      setExportDialogFormat(null)
      setSettingsOpen(false)
      setAboutOpen(false)
    },
    [newDocumentId]
  )

  const materializeEditorContent = useCallback((): string | null => {
    const doc = stateRef.current.activeDoc
    if (!doc || stateRef.current.mode !== 'edit') return null
    const nextContent = editorRef.current?.getContent()
    if (nextContent === undefined || nextContent === doc.content) return nextContent ?? null
    setDocuments((prev) => prev.map((item) => (item.id === doc.id ? { ...item, content: nextContent } : item)))
    return nextContent
  }, [])

  const updateActiveRevision = useCallback((documentId: string, nextStats: EditorDocumentStats) => {
    if (stateRef.current.activeDocId !== documentId || stateRef.current.activeDoc?.readOnly) return
    setDocuments((prev) => prev.map((doc) => (
      doc.id === documentId
        ? { ...doc, revision: doc.revision + 1, stats: { ...doc.stats, ...nextStats } }
        : doc
    )))
  }, [])

  /**
   * Feed the live preview while typing.
   *
   * Between saves the editor owns the text — keystrokes only bump the revision — so the split
   * view has to pull it out on idle. The document schedule sets the pace, which keeps large
   * documents from re-rendering faster than they can.
   */
  useEffect(() => {
    if (!splitActive) return
    const timer = window.setTimeout(() => materializeEditorContent(), previewSchedule.debounceMs)
    return () => window.clearTimeout(timer)
  }, [activeDoc?.revision, materializeEditorContent, previewSchedule.debounceMs, splitActive])

  /**
   * Queues one transaction for the next autosave. Batches stay separate because each is expressed
   * against the text the previous one produced.
   */
  const recordEditorEdits = useCallback((documentId: string, edits: DraftEditPayload[]) => {
    const doc = stateRef.current.documents.find((item) => item.id === documentId)
    if (!doc?.draftId || doc.path || doc.readOnly || !stateRef.current.autoSave) return
    const queued = pendingDraftEdits.current.get(doc.draftId)
    if (queued) queued.push(edits)
    else pendingDraftEdits.current.set(doc.draftId, [edits])
  }, [])

  const updateIdleStats = useCallback((documentId: string, nextStats: EditorIdleStats) => {
    setDocuments((prev) => prev.map((doc) => (doc.id === documentId ? { ...doc, stats: nextStats } : doc)))
  }, [])

  const updateEditorOutline = useCallback((documentId: string, nextOutline: OutlineItem[]) => {
    // The editor stays mounted in both view and edit mode, so it keeps emitting outline
    // updates while hidden; drop only stale callbacks from a since-deactivated document,
    // not ones that just arrived while viewing, or edit mode would open with a stale outline.
    if (stateRef.current.activeDocId === documentId) {
      setEditorOutline(nextOutline)
    }
  }, [])

  // Keep active tab valid when the last active document is removed.
  useEffect(() => {
    if (documents.length > 0 && !activeDoc) setActiveDocId(documents[0].id)
  }, [documents, activeDoc])

  useEffect(() => {
    if (!searchTerm.trim() || searchMatchCount === 0) {
      setActiveSearchIndex(null)
      return
    }
    setActiveSearchIndex((index) => (index === null ? 0 : Math.min(index, searchMatchCount - 1)))
  }, [debouncedSearchTerm, searchMatchCount])

  // --- Initial settings and recovered untitled documents ----------------
  useEffect(() => {
    if (draftsLoaded.current) return
    draftsLoaded.current = true

    void Promise.all([window.api.getSettings(), window.api.getDrafts()])
      .then(([s, drafts]) => {
        setSettings(s)
        setMdTheme(s.previewTheme)
        void i18n.changeLanguage(s.language)
        if (drafts.length > 0) {
          // `doNew` numbers new untitled documents from `nextUntitledSeq`; a restored draft
          // named "Untitled" or "Untitled N" must push that counter past N, or the next new
          // document reuses a name already on screen. `i18n.changeLanguage` above is async and
          // has not resolved yet, so `t()` would still answer in the language active before
          // this load — `getFixedT` reads the saved language's resources directly instead.
          const untitledBase = i18n.getFixedT(s.language)('app.untitled')
          let maxRestoredSeq = 0
          for (const draft of drafts) {
            let seq = 0
            if (draft.title === untitledBase) seq = 1
            else if (draft.title.startsWith(`${untitledBase} `)) {
              const parsed = Number(draft.title.slice(untitledBase.length + 1))
              if (Number.isInteger(parsed) && parsed > 0) seq = parsed
            }
            if (seq > maxRestoredSeq) maxRestoredSeq = seq
          }
          if (maxRestoredSeq > 0) {
            nextUntitledSeq.current = Math.max(nextUntitledSeq.current, maxRestoredSeq + 1)
          }

          addDocuments(
            drafts.map((draft) => ({
              path: null,
              title: draft.title,
              content: draft.content,
              savedContent: '',
              draftId: draft.id,
              draftSavedContent: draft.content
            }))
          )
        }
      })
      .catch((err: Error) => flash(t('notice.draftRestoreFailed', { error: friendlyErrorMessage(err.message, t) }), true))
  }, [addDocuments, flash, i18n, t])

  // --- Document title ----------------------------------------------------
  useEffect(() => {
    const name = activeDoc ? documentName(activeDoc, t('app.untitled')) : t('app.untitled')
    const marker = dirty ? `${t('app.modifiedMarker')} ` : ''
    document.title = hasDoc ? `${marker}${name} - ${t('app.name')}` : t('app.name')
  }, [activeDoc, dirty, hasDoc, t])

  // --- Unsaved-changes guard --------------------------------------------
  const [presentation, setPresentation] = useState<{ id: string; path: string | null; source: string } | null>(null)
  const [externalPrompt, setExternalPrompt] = useState<ExternalChangePrompt | null>(null)
  const externalResolver = useRef<((choice: ExternalChoice) => void) | null>(null)
  const externalCheckRunning = useRef(false)

  const askExternal = useCallback((prompt: ExternalChangePrompt): Promise<ExternalChoice> => {
    return new Promise((resolve) => {
      externalResolver.current = resolve
      setExternalPrompt(prompt)
    })
  }, [])

  const onExternalChoice = useCallback((choice: ExternalChoice) => {
    setExternalPrompt(null)
    externalResolver.current?.(choice)
    externalResolver.current = null
  }, [])

  const askUnsaved = useCallback((): Promise<ConfirmChoice> => {
    return new Promise((resolve) => {
      dialogResolver.current = resolve
      setDialogOpen(true)
    })
  }, [])

  const onDialogChoice = useCallback((choice: ConfirmChoice) => {
    setDialogOpen(false)
    dialogResolver.current?.(choice)
    dialogResolver.current = null
  }, [])

  const persistDraftDocument = useCallback(
    async (docId: string): Promise<boolean> => {
      if (!stateRef.current.autoSave) return false

      const doc = stateRef.current.documents.find((item) => item.id === docId)
      if (!doc || doc.path || doc.readOnly || !doc.draftId || !draftIsDirty(doc)) {
        return false
      }

      const inFlight = draftSavesInFlight.current.get(doc.draftId)
      if (inFlight) return inFlight

      const draftId = doc.draftId
      const revision = doc.revision
      const title = documentName(doc, t('app.untitled'))
      // Drained together with the length they produce: both are updated by the same editor
      // transaction, and nothing can run between these two synchronous reads.
      const batches = pendingDraftEdits.current.get(draftId) ?? []
      pendingDraftEdits.current.delete(draftId)
      const editedLength = doc.stats.length
      // Journaling only works on top of a snapshot this draft already has on disk.
      const canJournal = doc.draftSavedRevision !== null && batches.length > 0

      const operation = (async (): Promise<boolean> => {
        try {
          if (canJournal) {
            const appended = await window.api.appendDraftEdits(draftId, batches, editedLength)
            if (appended.ok) {
              setDocuments((prev) =>
                prev.map((item) =>
                  item.id === docId && item.draftId === draftId
                    ? { ...item, draftSavedRevision: revision }
                    : item
                )
              )
              return true
            }
            if (appended.reason === 'error') {
              const notice = draftFailureNotice(appended)
              flash(t(notice.key, notice.params), true)
              return false
            }
            // The journal cannot describe this state; fall through to a full snapshot.
          }

          const content = doc.id === stateRef.current.activeDocId
            ? materializeEditorContent() ?? doc.content
            : doc.content
          const result = await window.api.saveDraft({ id: draftId, title, content })
          if (!result.ok) {
            const notice = draftFailureNotice(result)
            flash(t(notice.key, notice.params), true)
            return false
          }
          setDocuments((prev) =>
            prev.map((item) =>
              item.id === docId && item.draftId === draftId
                ? { ...item, content, draftSavedRevision: revision }
                : item
            )
          )
          return true
        } catch (err) {
          flash(t('notice.autoSaveFailed', { error: friendlyErrorMessage((err as Error).message, t) }), true)
          return false
        }
      })()

      draftSavesInFlight.current.set(draftId, operation)
      try {
        return await operation
      } finally {
        draftSavesInFlight.current.delete(draftId)
      }
    },
    [flash, materializeEditorContent, t]
  )

  useEffect(() => {
    if (!settings.autoSave) return
    const pending = documents.filter(
      (doc) => !doc.path && !doc.readOnly && doc.draftId && draftIsDirty(doc)
    )
    if (pending.length === 0) return

    const timer = window.setTimeout(() => {
      pending.forEach((doc) => void persistDraftDocument(doc.id))
    }, AUTO_SAVE_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [documents, persistDraftDocument, settings.autoSave])

  /**
   * Writes every draft whose edits are still only in memory. Autosave is debounced, so leaving the
   * editor, switching tabs or quitting must not drop the window between the last keystroke and the
   * next tick.
   */
  const flushPendingDrafts = useCallback(async (): Promise<void> => {
    if (!stateRef.current.autoSave) return
    const pending = stateRef.current.documents.filter(
      (doc) => !doc.path && !doc.readOnly && doc.draftId && draftIsDirty(doc)
    )
    await Promise.all(pending.map((doc) => persistDraftDocument(doc.id)))
  }, [persistDraftDocument])

  const removeDocumentDraft = useCallback(
    async (doc: Pick<DocumentState, 'draftId'>): Promise<boolean> => {
      if (!doc.draftId) return true
      await draftSavesInFlight.current.get(doc.draftId)
      try {
        const result = await window.api.removeDraft(doc.draftId)
        if (result.ok) return true
        flash(t('notice.autoSaveCleanupFailed', { error: friendlyErrorMessage(result.error ?? '', t) }), true)
        return false
      } catch (err) {
        flash(t('notice.autoSaveCleanupFailed', { error: friendlyErrorMessage((err as Error).message, t) }), true)
        return false
      }
    },
    [flash, t]
  )

  const saveDocumentAs = useCallback(
    async (docId: string): Promise<boolean> => {
      const doc = stateRef.current.documents.find((item) => item.id === docId)
      if (!doc) return false
      if (doc.readOnly) {
        flash(t('notice.readOnlyGuide'), true)
        return false
      }

      const suggested = markdownFileName(documentName(doc, 'untitled'))
      const savedText = doc.id === stateRef.current.activeDocId
        ? materializeEditorContent() ?? doc.content
        : doc.content
      const savedRevision = doc.revision
      const res = await window.api.saveAs(savedText, suggested)
      if (res.ok) {
        const draftRemoved = await removeDocumentDraft(doc)
        setDocuments((prev) =>
          prev.map((item) =>
            item.id === docId
              ? {
                  ...item,
                  path: res.path,
                  content: savedText,
                  savedRevision,
                  draftId: draftRemoved ? null : item.draftId,
                  draftSavedRevision: draftRemoved ? null : item.draftSavedRevision
                }
              : item
          )
        )
        flash(t('notice.saveSuccess'))
        return true
      }
      if (!res.canceled) flash(t('notice.saveFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
      return false
    },
    [flash, removeDocumentDraft, t]
  )

  /** Replaces a document's text with what is on disk, discarding in-memory edits. */
  const reloadDocumentFromDisk = useCallback(async (docId: string): Promise<boolean> => {
    const doc = stateRef.current.documents.find((item) => item.id === docId)
    if (!doc?.path) return false
    const res = await window.api.readPath(doc.path)
    if (!res.ok) {
      flash(t('notice.openFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
      return false
    }
    editorRef.current?.forgetDocument(docId)
    setDocuments((prev) =>
      prev.map((item) =>
        item.id === docId
          ? { ...item, content: res.content, stats: getDocumentStats(res.content), revision: item.revision + 1, savedRevision: item.revision + 1 }
          : item
      )
    )
    return true
  }, [flash, t])

  const saveDocument = useCallback(
    async (docId: string): Promise<boolean> => {
      const doc = stateRef.current.documents.find((item) => item.id === docId)
      if (!doc) {
        flash(t('notice.noDocument'), true)
        return false
      }
      if (doc.readOnly) {
        flash(t('notice.readOnlyGuide'), true)
        return false
      }
      if (!doc.path) return saveDocumentAs(docId)

      const savedText = doc.id === stateRef.current.activeDocId
        ? materializeEditorContent() ?? doc.content
        : doc.content
      const savedRevision = doc.revision
      let res = await window.api.save(doc.path, savedText)
      if (!res.ok && res.conflict) {
        // The file changed (or vanished) outside Maddy: never overwrite silently.
        const choice = await askExternal({ name: documentName(doc, 'untitled'), kind: 'conflict', mine: savedText, path: doc.path })
        if (choice === 'reload') {
          await reloadDocumentFromDisk(docId)
          return false
        }
        if (choice === 'saveas') {
          const saved = await saveDocumentAs(docId)
          if (saved) await window.api.acknowledgeExternalChange(doc.path)
          return saved
        }
        if (choice !== 'overwrite') return false
        res = await window.api.save(doc.path, savedText, true)
      }
      if (res.ok) {
        const draftRemoved = await removeDocumentDraft(doc)
        setDocuments((prev) =>
          prev.map((item) =>
            item.id === docId
              ? {
                  ...item,
                  content: savedText,
                  savedRevision,
                  draftId: draftRemoved ? null : item.draftId,
                  draftSavedRevision: draftRemoved ? null : item.draftSavedRevision
                }
              : item
          )
        )
        flash(t('notice.saveSuccess'))
        return true
      }
      flash(t('notice.saveFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
      return false
    },
    [askExternal, flash, reloadDocumentFromDisk, removeDocumentDraft, saveDocumentAs, t]
  )

  const doSave = useCallback(async (): Promise<boolean> => {
    const doc = stateRef.current.activeDoc
    if (!doc) {
      flash(t('notice.noDocument'), true)
      return false
    }
    return saveDocument(doc.id)
  }, [flash, saveDocument, t])

  const checkExternalChanges = useCallback(async (): Promise<void> => {
    if (externalCheckRunning.current) return
    externalCheckRunning.current = true
    try {
      const watched = stateRef.current.documents.filter((doc) => doc.path && !doc.readOnly)
      if (watched.length === 0) return
      const changes = await window.api.checkExternalChanges(watched.map((doc) => doc.path as string))
      for (const change of changes) {
        const doc = stateRef.current.documents.find((item) => item.path === change.path)
        if (!doc) continue
        const name = documentName(doc, 'untitled')
        const dirty = doc.savedRevision !== doc.revision
        if (!dirty) {
          if (change.status === 'modified' && (await reloadDocumentFromDisk(doc.id))) {
            flash(t('externalChange.reloaded', { name }))
          } else if (change.status === 'deleted') {
            flash(t('externalChange.deletedNotice', { name }), true)
          }
          await window.api.acknowledgeExternalChange(change.path)
          continue
        }
        setActiveDocId(doc.id)
        const choice = await askExternal({ name, kind: change.status, mine: doc.id === stateRef.current.activeDocId ? materializeEditorContent() ?? doc.content : doc.content, path: doc.path })
        if (choice === 'reload' && change.status === 'modified') {
          await reloadDocumentFromDisk(doc.id)
        } else if (choice === 'saveas') {
          await saveDocumentAs(doc.id)
        }
        await window.api.acknowledgeExternalChange(change.path)
      }
    } finally {
      externalCheckRunning.current = false
    }
  }, [askExternal, flash, reloadDocumentFromDisk, saveDocumentAs, setActiveDocId, t])

  // Outside edits are noticed when the window regains focus, and every few seconds while visible.
  useEffect(() => {
    const check = (): void => {
      if (document.visibilityState === 'visible') void checkExternalChanges()
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 5000)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
      window.clearInterval(timer)
    }
  }, [checkExternalChanges])

  const confirmUnsavedDocument = useCallback(
    async (docId: string): Promise<'proceed' | 'cancel'> => {
      const doc = stateRef.current.documents.find((item) => item.id === docId)
      if (!doc || doc.readOnly || !needsUnsavedConfirmation(doc, stateRef.current.autoSave)) return 'proceed'

      setActiveDocId(docId)
      const choice = await askUnsaved()
      if (choice === 'discard') return 'proceed'
      if (choice === 'save') return (await saveDocument(docId)) ? 'proceed' : 'cancel'
      return 'cancel'
    },
    [askUnsaved, saveDocument]
  )

  const confirmAnyUnsaved = useCallback(async (): Promise<'proceed' | 'cancel'> => {
    // Persist debounced draft edits first, so quitting never asks about work autosave already owns.
    await flushPendingDrafts()
    const dirtyDocs = stateRef.current.documents.filter((doc) =>
      needsUnsavedConfirmation(doc, stateRef.current.autoSave)
    )
    if (dirtyDocs.length === 0) return 'proceed'

    setActiveDocId(dirtyDocs[0].id)
    const choice = await askUnsaved()
    if (choice === 'discard') {
      const removed = await Promise.all(dirtyDocs.map(removeDocumentDraft))
      return removed.every(Boolean) ? 'proceed' : 'cancel'
    }
    if (choice !== 'save') return 'cancel'

    for (const doc of dirtyDocs) {
      setActiveDocId(doc.id)
      if (!(await saveDocument(doc.id))) return 'cancel'
    }
    return 'proceed'
  }, [askUnsaved, flushPendingDrafts, removeDocumentDraft, saveDocument])

  const doOpen = useCallback(async () => {
    const res = await window.api.openDialog()
    if (!res.ok) {
      if (!res.canceled) flash(t('notice.openFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
      return
    }
    materializeEditorContent()
    const showProgress = res.total >= LARGE_OPEN_SELECTION_THRESHOLD
    openSessionsRef.current.set(res.sessionId, {
      showProgress,
      paths: [],
      queue: [],
      draining: false,
      metaDone: false,
      canceled: false,
      delivered: 0,
      total: res.total,
      errors: []
    })
    activeOpenSessionIdRef.current = res.sessionId
    setOpenProgress(showProgress ? { completed: 0, total: res.total, canceling: false } : null)
    void window.api.startOpenMany(res.sessionId)
  }, [flash, materializeEditorContent, t])

  const cancelExport = useCallback(() => {
    setExportProgress((prev) => (prev ? { ...prev, canceling: true } : prev))
    void window.api.cancelExport()
  }, [])

  const cancelOpenMany = useCallback(() => {
    const sessionId = activeOpenSessionIdRef.current
    if (!sessionId) return
    const session = openSessionsRef.current.get(sessionId)
    if (session) {
      session.canceled = true
      // Already-queued metadata belongs to files the user just canceled; drop them instead of
      // letting the in-flight `drainOpenManyQueue` loop keep opening them after this point.
      session.queue = []
    }
    setOpenProgress((prev) => (prev ? { ...prev, canceling: true } : prev))
    void window.api.cancelOpenMany(sessionId)
  }, [])

  const openPaths = useCallback(
    async (paths: string[]) => {
      const opened: DocumentInput[] = []
      const missing: string[] = []
      for (const path of paths) {
        // Covers the whole delivery: main's chunked read, IPC, and streaming UTF-8 decode.
        const finishMeasure = beginRendererMeasure('document:ipc-delivery')
        const res = await window.api.readPath(path)
        finishMeasure({ sizeBytes: res.ok ? res.sizeBytes : 0 })
        if (res.ok) opened.push({ path: res.path, content: res.content, sizeProfile: res.sizeProfile })
        else {
          if (res.error === 'unsupported') flash(t('notice.unsupported'), true)
          else flash(t('notice.openFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
          // A transient failure (permission, a network share timing out, the IPC read's own
          // timeout) must not remove the path — only a file confirmed gone or never a document.
          if (isMissingDocumentError(res.error)) missing.push(path)
        }
      }
      materializeEditorContent()
      addDocuments(opened)
      rememberRecent(opened.map((doc) => doc.path))
      forgetRecent(missing)
    },
    [addDocuments, flash, forgetRecent, materializeEditorContent, rememberRecent, t]
  )

  /** Ends and clears one open-many session once main is done and its content queue is drained. */
  const finishOpenManySession = useCallback((sessionId: string) => {
    const session = openSessionsRef.current.get(sessionId)
    if (!session || !session.metaDone || session.draining || session.queue.length > 0) return
    openSessionsRef.current.delete(sessionId)
    if (activeOpenSessionIdRef.current === sessionId) {
      activeOpenSessionIdRef.current = null
      setOpenProgress(null)
    }
    if (session.paths.length > 0) rememberRecent(session.paths)
    if (session.errors.length > 0) flash(t('notice.openFailed', { error: friendlyErrorMessage(session.errors[0], t) }), true)
  }, [flash, rememberRecent, t])

  /**
   * Pulls one open-many session's queued paths one at a time through the streamed `readPath`
   * a single open already uses — the only place document content crosses into the renderer.
   * Serialized per session so a huge selection never opens many concurrent streamed reads at once.
   */
  const drainOpenManyQueue = useCallback(async (sessionId: string) => {
    const session = openSessionsRef.current.get(sessionId)
    if (!session || session.draining) return
    session.draining = true
    try {
      while (!session.canceled && session.queue.length > 0) {
        const path = session.queue.shift() as string
        const res = await window.api.readPath(path)
        if (res.ok) {
          addDocuments([{ path: res.path, content: res.content, sizeProfile: res.sizeProfile }])
          session.paths.push(res.path)
        } else if (res.error) {
          session.errors.push(res.error)
        }
        session.delivered += 1
        if (session.showProgress && activeOpenSessionIdRef.current === sessionId) {
          setOpenProgress((prev) => (prev ? { ...prev, completed: session.delivered, total: session.total } : prev))
        }
      }
    } finally {
      session.draining = false
      finishOpenManySession(sessionId)
    }
  }, [addDocuments, finishOpenManySession])

  const openRecent = useCallback((path: string) => void openPaths([path]), [openPaths])

  const openExportDialog = useCallback(
    (format: ExportFormat = 'pdf') => {
      const s = stateRef.current
      if (!s.hasDoc || !s.activeDoc) {
        flash(t('notice.noDocument'), true)
        return
      }
      setSettingsOpen(false)
      setAboutOpen(false)
      setExportDialogFormat(format)
    },
    [flash, t]
  )

  const doExport = useCallback(
    async ({ format, pageSize, pageOrientation }: ExportDialogOptions) => {
      const s = stateRef.current
      if (!s.hasDoc || !s.activeDoc) {
        flash(t('notice.noDocument'), true)
        return
      }
      const sourceContent = s.activeDoc.id === s.activeDocId
        ? materializeEditorContent() ?? s.activeDoc.content
        : s.activeDoc.content
      const renderedMarkdown = await renderMarkdownInWorker(sourceContent, { documentPath: s.activeDoc.path })
      // Local images (Markdown and raw HTML) are embedded so the export is self-contained.
      const { html: withImages } = await inlineLocalImages(renderedMarkdown, s.activeDoc.id)
      const rendered = await renderMermaidFlowcharts(withImages, 'light')
      const { buildStandaloneHtml } = await import('./lib/exportHtml')
      const name = documentName(s.activeDoc, t('app.untitled'))
      // Exports (HTML/PDF/PNG) always use the light theme, regardless of the preview theme.
      const doc = buildStandaloneHtml(rendered, 'light', name, {
        fontFamily: settings.previewFontFamily,
        fontSize: settings.previewFontSize,
        lineHeight: settings.previewLineHeight
      })
      const base = name.replace(/\.[^.]+$/, '')
      setExportProgress({ progress: { phase: 'render' }, canceling: false })
      try {
        const res = await window.api.exportAs({
          format,
          pageSize,
          pageOrientation,
          html: doc,
          baseName: base
        })
        if (res.ok) flash(t('notice.exportSuccess', { path: res.path }))
        else if (!res.canceled) flash(t('notice.exportFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
      } finally {
        setExportProgress(null)
      }
    },
    [flash, materializeEditorContent, settings.previewFontFamily, settings.previewFontSize, settings.previewLineHeight, t]
  )

  const confirmExport = useCallback(
    (options: ExportDialogOptions) => {
      setExportDialogFormat(null)
      void doExport(options)
    },
    [doExport]
  )

  const setModeSafe = useCallback((next: 'view' | 'edit') => {
    if (!stateRef.current.hasDoc) return
    if (stateRef.current.mode === 'edit' && next === 'view') materializeEditorContent()
    setExportDialogFormat(null)
    setSettingsOpen(false)
    setAboutOpen(false)
    setMode(next)
  }, [materializeEditorContent])

  const doNewRef = useRef<() => void>(() => {})
  const doNew = useCallback(() => {
    const sequence = nextUntitledSeq.current++
    const title = sequence === 1 ? t('app.untitled') : `${t('app.untitled')} ${sequence}`
    materializeEditorContent()
    addDocuments([{ path: null, title, content: '' }], 'edit')
  }, [addDocuments, materializeEditorContent, t])
  doNewRef.current = doNew

  const doSearch = useCallback((term: string) => {
    setSearchTerm(term)
    setActiveSearchIndex(null)
    setEditorSearchMatchCount(0)
    setPreviewSearchMatchCount(0)
  }, [])

  const doFindNext = useCallback(() => {
    const term = searchTerm.trim()
    const count = stateRef.current.searchMatchCount
    if (!term || count === 0) {
      flash(t('notice.replaceNone'), true)
      return
    }
    setExportDialogFormat(null)
    setSettingsOpen(false)
    setAboutOpen(false)
    setActiveSearchIndex((index) => (index === null ? 0 : (index + 1) % count))
  }, [flash, searchTerm, t])

  const doFindPrevious = useCallback(() => {
    const term = searchTerm.trim()
    const count = stateRef.current.searchMatchCount
    if (!term || count === 0) {
      flash(t('notice.replaceNone'), true)
      return
    }
    setExportDialogFormat(null)
    setSettingsOpen(false)
    setAboutOpen(false)
    setActiveSearchIndex((index) => (index === null ? count - 1 : (index - 1 + count) % count))
  }, [flash, searchTerm, t])

  const doReplace = useCallback(
    (search: string, replacement: string, all: boolean) => {
      const term = search.trim()
      const doc = stateRef.current.activeDoc

      if (!doc) {
        flash(t('notice.noDocument'), true)
        return
      }

      if (stateRef.current.mode !== 'edit' || doc.readOnly) return

      if (!term) {
        flash(t('notice.replaceNeedsSearch'), true)
        return
      }

      const sourceContent = materializeEditorContent() ?? doc.content
      const result = replaceTextLiteral(sourceContent, term, replacement, all, activeSearchIndex)
      if (result.count === 0) {
        flash(t('notice.replaceNone'), true)
        return
      }

      editorRef.current?.replaceContent(result.text)
      setActiveSearchIndex(result.nextIndex)
      setExportDialogFormat(null)
      setSettingsOpen(false)
      setAboutOpen(false)
      flash(t(all ? 'notice.replaceAllSuccess' : 'notice.replaceOneSuccess', { count: result.count }))
    },
    [activeSearchIndex, flash, materializeEditorContent, t]
  )

  const doGuide = useCallback(async () => {
    const guideFiles: Record<string, string> = {
      'en': 'markdown-guide.en.md',
      'en-GB': 'markdown-guide.en-GB.md',
      'pt-BR': 'markdown-guide.pt-BR.md',
      'pt-PT': 'markdown-guide.pt-PT.md',
      'es': 'markdown-guide.es.md',
      'fr': 'markdown-guide.fr.md',
      'de': 'markdown-guide.de.md',
      'it': 'markdown-guide.it.md',
      'nl': 'markdown-guide.nl.md',
      'ar': 'markdown-guide.ar.md',
      'hi': 'markdown-guide.hi.md',
      'ja': 'markdown-guide.ja.md',
      'zh': 'markdown-guide.zh.md',
      'zh-TW': 'markdown-guide.zh-TW.md',
      'ru': 'markdown-guide.ru.md',
    }
    const guideFile = guideFiles[settings.language] ?? guideFiles['en']
    const res = await window.api.readSample(guideFile)
    if (res.ok) {
      materializeEditorContent()
      addDocuments([{
        path: res.path,
        content: res.content.replace('<!-- MERMAID_EXAMPLES -->', getExtraMermaidGuideExamples(settings.language)),
        sizeProfile: res.sizeProfile,
        readOnly: true
      }], 'view')
    }
    else flash(t('notice.openFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
  }, [addDocuments, flash, materializeEditorContent, settings.language, t])

  const doManual = useCallback(async () => {
    const res = await window.api.readSample(settings.language === 'it' ? 'user-manual.it.md' : 'user-manual.en.md')
    if (res.ok) {
      materializeEditorContent()
      setAboutOpen(false)
      addDocuments([{ path: res.path, content: res.content, sizeProfile: res.sizeProfile, readOnly: true }], 'view')
    }
    else flash(t('notice.openFailed', { error: friendlyErrorMessage(res.error ?? '', t) }), true)
  }, [addDocuments, flash, materializeEditorContent, settings.language, t])

  const selectDocument = useCallback((docId: string) => {
    if (docId !== stateRef.current.activeDocId) {
      materializeEditorContent()
      void flushPendingDrafts()
    }
    setActiveDocId(docId)
    setExportDialogFormat(null)
    setSettingsOpen(false)
    setAboutOpen(false)
  }, [flushPendingDrafts, materializeEditorContent])

  const closeDocument = useCallback(
    async (docId: string) => {
      if ((await confirmUnsavedDocument(docId)) === 'cancel') return

      const currentDocs = stateRef.current.documents
      const index = currentDocs.findIndex((doc) => doc.id === docId)
      if (index < 0) return
      if (!(await removeDocumentDraft(currentDocs[index]))) return

      const nextDocs = currentDocs.filter((doc) => doc.id !== docId)
      const nextActive =
        stateRef.current.activeDocId === docId
          ? nextDocs[Math.min(index, nextDocs.length - 1)]?.id ?? null
          : stateRef.current.activeDocId

      setDocuments(nextDocs)
      setActiveDocId(nextActive)
      if (nextDocs.length === 0) setMode('view')
      setExportDialogFormat(null)
      setSettingsOpen(false)
      setAboutOpen(false)
    },
    [confirmUnsavedDocument, removeDocumentDraft]
  )

  const closeDocuments = useCallback(
    async (ids: string[]) => {
      const idSet = new Set(ids)
      if (idSet.size === 0) return

      // Confirm each dirty document in the set; abort all if the user cancels.
      const dirtyDocs = stateRef.current.documents.filter(
        (doc) => idSet.has(doc.id) && needsUnsavedConfirmation(doc, stateRef.current.autoSave)
      )
      for (const doc of dirtyDocs) {
        if ((await confirmUnsavedDocument(doc.id)) === 'cancel') return
      }

      const currentDocs = stateRef.current.documents
      const removed = await Promise.all(currentDocs.filter((doc) => idSet.has(doc.id)).map(removeDocumentDraft))
      if (!removed.every(Boolean)) return
      const nextDocs = currentDocs.filter((doc) => !idSet.has(doc.id))
      const survivorIds = new Set(nextDocs.map((doc) => doc.id))

      let nextActive = stateRef.current.activeDocId
      if (nextActive && !survivorIds.has(nextActive)) {
        const activeIndex = currentDocs.findIndex((doc) => doc.id === nextActive)
        nextActive = null
        for (let i = activeIndex; i < currentDocs.length; i += 1) {
          if (survivorIds.has(currentDocs[i].id)) {
            nextActive = currentDocs[i].id
            break
          }
        }
        if (!nextActive) {
          for (let i = activeIndex - 1; i >= 0; i -= 1) {
            if (survivorIds.has(currentDocs[i].id)) {
              nextActive = currentDocs[i].id
              break
            }
          }
        }
      }

      setDocuments(nextDocs)
      setActiveDocId(nextActive)
      if (nextDocs.length === 0) setMode('view')
      setExportDialogFormat(null)
      setSettingsOpen(false)
      setAboutOpen(false)
    },
    [confirmUnsavedDocument, removeDocumentDraft]
  )

  const closeOtherDocuments = useCallback(
    (docId: string) => {
      const ids = stateRef.current.documents.filter((doc) => doc.id !== docId).map((doc) => doc.id)
      void closeDocuments(ids)
    },
    [closeDocuments]
  )

  const closeDocumentsToRight = useCallback(
    (docId: string) => {
      const docs = stateRef.current.documents
      const index = docs.findIndex((doc) => doc.id === docId)
      if (index < 0) return
      void closeDocuments(docs.slice(index + 1).map((doc) => doc.id))
    },
    [closeDocuments]
  )

  const closeDocumentFromTab = useCallback((docId: string) => {
    void closeDocument(docId)
  }, [closeDocument])

  const closeSavedDocuments = useCallback(() => {
    const ids = stateRef.current.documents
      .filter((doc) => doc.revision === doc.savedRevision)
      .map((doc) => doc.id)
    void closeDocuments(ids)
  }, [closeDocuments])

  const closeAllDocuments = useCallback(() => {
    void closeDocuments(stateRef.current.documents.map((doc) => doc.id))
  }, [closeDocuments])

  // `file.md#heading` links: remember the heading and scroll to it once that document's outline is ready.
  const pendingFragmentRef = useRef<string | null>(null)
  const [fragmentTick, setFragmentTick] = useState(0)

  const scrollToHeading = useCallback((id: string) => {
    if (mode === 'edit') {
      const line = outlineRef.current.find((item) => item.id === id)?.sourceLine
      if (line === undefined) return
      scrollOwnerRef.current = 'editor'
      scrollSource()?.cancelScrollSync()
      setEditorHeadingRequest((previous) => ({ line, request: (previous?.request ?? 0) + 1 }))
      setActiveHeadingId(id)
      return
    }
    const target = previewHeadingsRef.current.find((heading) => heading.id === id)
    if (target) scrollPreviewHeadingIntoView(target, 'auto')
    else setPreviewHeadingRequest((previous) => ({ id, request: (previous?.request ?? 0) + 1 }))
    setActiveHeadingId(id)
  }, [mode])

  /**
   * Highlight the outline entry for the section the editor is showing.
   *
   * The preview pane feeds `activeHeadingId` through its own scroll-spy; a lone editor (edit
   * mode without the split view) has no preview to spy from, so the outline is followed here
   * instead: the last heading at or above the first visible source line becomes the active one.
   * While the split is on, the preview is what scrolls (synced from the editor) and drives the
   * outline, so that path stays in charge.
   */
  const updateActiveHeadingFromEditorLine = useCallback((line: number) => {
    if (stateRef.current.mode !== 'edit' || splitSyncRef.current.active) return
    let bestId: string | null = null
    let bestLine = -1
    for (const item of outlineRef.current) {
      const sourceLine = item.sourceLine
      if (sourceLine !== undefined && sourceLine <= line && sourceLine > bestLine) {
        bestId = item.id
        bestLine = sourceLine
      }
    }
    setActiveHeadingId(bestId)
  }, [])

  const setPreviewHeadings = useCallback((headings: HTMLElement[]) => {
    previewHeadingsRef.current = headings
    splitAnchorsRef.current = null
  }, [])

  const canToggleMdTheme = useCallback(() => {
    const s = stateRef.current
    return s.hasDoc && (s.mode === 'view' || s.splitActive) && !s.exportDialogOpen && !s.settingsOpen && !s.aboutOpen
  }, [])

  const canAdjustFontSize = useCallback(() => {
    const s = stateRef.current
    return s.hasDoc && !s.exportDialogOpen && !s.settingsOpen && !s.aboutOpen
  }, [])

  const canToggleOutline = useCallback(() => {
    const s = stateRef.current
    return s.hasDoc && !s.exportDialogOpen && !s.settingsOpen && !s.aboutOpen
  }, [])

  const toggleOutline = useCallback(() => {
    if (!canToggleOutline()) return
    setOutlineVisible((prev) => !prev)
  }, [canToggleOutline])

  const toggleMdTheme = useCallback(() => {
    if (!canToggleMdTheme()) return
    const next = mdTheme === 'dark' ? 'light' : 'dark'
    setMdTheme(next)
    setSettings((current) => ({ ...current, previewTheme: next }))
    void window.api.setSettings({ previewTheme: next }).then((saved) => {
      setSettings(saved)
      setMdTheme(saved.previewTheme)
    })
  }, [canToggleMdTheme, mdTheme])

  const changeSettings = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((prev) => ({ ...prev, ...patch, theme: 'dark' }))
      if (patch.language) {
        void i18n.changeLanguage(patch.language)
      }
      void window.api.setSettings(patch).then((next) => {
        setSettings(next)
        if (patch.language && next.language !== i18n.language) void i18n.changeLanguage(next.language)
      })
    },
    [i18n]
  )

  const togglePreviewFluidWidth = useCallback(
    () => changeSettings({ previewFluidWidth: !settings.previewFluidWidth }),
    [changeSettings, settings.previewFluidWidth]
  )

  const toggleSplitView = useCallback(() => {
    const s = stateRef.current
    if (!s.canToggleSplit) return
    changeSettings({ splitView: !s.splitView })
  }, [changeSettings])

  const changeSplitRatio = useCallback(
    (ratio: number) => changeSettings({ splitRatio: ratio }),
    [changeSettings]
  )

  const setPreviewPane = useCallback((element: HTMLDivElement | null) => {
    previewPaneRef.current = element
    setPreviewPaneElement(element)
  }, [])

  /**
   * Sync runs one way at a time.
   *
   * Scrolling either pane scrolls the other, and that scroll is itself an event: without an
   * owner the two panes would keep correcting each other. Ownership follows user input,
   * not a timeout: CodeMirror may finish measuring long wrapped lines much later.
   */
  const claimScrollOwner = useCallback((pane: 'editor' | 'preview'): boolean => {
    const owner = scrollOwnerRef.current
    if (owner && owner !== pane) return false
    scrollOwnerRef.current = pane
    return true
  }, [])

  const splitAnchorsFor = useCallback((pane: HTMLDivElement, headingLines: ReadonlyMap<string, number>) => {
    const headings = previewHeadingsRef.current
    const width = pane.clientWidth
    const height = pane.scrollHeight
    const cached = splitAnchorsRef.current
    if (cached && cached.pane === pane && cached.headings === headings && cached.lines === headingLines
      && cached.width === width && cached.height === height) return cached.anchors

    const origin = pane.getBoundingClientRect().top - pane.scrollTop
    const anchors = buildSplitAnchors(
      headings.map((heading) => ({ id: heading.id, top: heading.getBoundingClientRect().top - origin })),
      headingLines
    )
    splitAnchorsRef.current = { pane, headings, lines: headingLines, width, height, anchors }
    return anchors
  }, [])

  // Fonts, DOM patches and image loads can move headings even when the total height is unchanged.
  useEffect(() => {
    splitAnchorsRef.current = null
    const body = previewPaneElement?.querySelector('.markdown-body')
    if (!body || !splitActive) return
    const invalidate = (): void => { splitAnchorsRef.current = null }
    const observer = new MutationObserver(invalidate)
    observer.observe(body, { childList: true, subtree: true, attributes: true, characterData: true })
    body.addEventListener('load', invalidate, true)
    document.fonts.addEventListener('loadingdone', invalidate)
    return () => {
      observer.disconnect()
      body.removeEventListener('load', invalidate, true)
      document.fonts.removeEventListener('loadingdone', invalidate)
    }
  }, [previewPaneElement, splitActive, mdTheme])

  // Search navigation originates in the toolbar, outside the panes' input handlers.
  useEffect(() => {
    scrollOwnerRef.current = mode === 'edit' ? 'editor' : 'preview'
    scrollSource()?.cancelScrollSync()
  }, [activeDocId, mode, searchTerm, activeSearchIndex, splitActive])

  /**
   * Move the live preview to the part of the document the editor is showing.
   *
   * A virtualized preview only keeps the visible blocks in the DOM, so there are no heading
   * offsets to interpolate between; it falls back to jumping to the enclosing heading.
   */
  const syncPreviewToEditorLine = useCallback((line: number) => {
    editorTopLineRef.current = line
    const { active, virtualized, headingLines, totalLines } = splitSyncRef.current
    if (!active) return
    if (!claimScrollOwner('editor')) return

    const pane = previewPaneRef.current
    if (!pane) return
    const editorAtBottom = scrollSource()?.isScrolledToBottom() ?? false
    if (virtualized && editorAtBottom) {
      syncedHeadingRef.current = null
      const top = Math.max(0, pane.scrollHeight - pane.clientHeight)
      if (Math.abs(pane.scrollTop - top) > 1) pane.scrollTo({ top, behavior: 'auto' })
      return
    }

    if (virtualized) {
      const id = headingIdForLine(line, headingLines)
      if (!id || id === syncedHeadingRef.current) return
      syncedHeadingRef.current = id
      setPreviewHeadingRequest((previous) => ({ id, request: (previous?.request ?? 0) + 1 }))
      return
    }

    const top = previewTopForEditorLine(line, splitAnchorsFor(pane, headingLines), {
      contentHeight: pane.scrollHeight,
      maxScrollTop: Math.max(0, pane.scrollHeight - pane.clientHeight),
      totalLines,
      editorAtBottom
    })
    if (Math.abs(pane.scrollTop - top) > 1) pane.scrollTo({ top, behavior: 'auto' })
  }, [claimScrollOwner, splitAnchorsFor])

  /** Move the editor to the part of the document the live preview is showing. */
  const syncEditorToPreviewScroll = useCallback(() => {
    const { active, headingLines, totalLines } = splitSyncRef.current
    const pane = previewPaneRef.current
    if (!active || !pane || !scrollSource()) return
    if (!claimScrollOwner('preview')) return

    const line = editorLineForPreviewTop(pane.scrollTop, splitAnchorsFor(pane, headingLines), {
      contentHeight: pane.scrollHeight,
      maxScrollTop: Math.max(0, pane.scrollHeight - pane.clientHeight),
      totalLines
    })
    editorTopLineRef.current = line
    scrollSource()?.scrollToLine(line)
  }, [claimScrollOwner, splitAnchorsFor])

  const onSplitScrollIntent = useCallback((pane: 'editor' | 'preview') => {
    scrollOwnerRef.current = pane
    syncedHeadingRef.current = null
    if (pane === 'editor') scrollSource()?.cancelScrollSync()
    window.cancelAnimationFrame(scrollIntentFrameRef.current)
    // A thumb click may not produce a scroll event. Reconcile from the chosen
    // pane anyway, after the native control has applied its initial movement.
    scrollIntentFrameRef.current = window.requestAnimationFrame(() => {
      scrollIntentFrameRef.current = 0
      if (pane === 'editor') {
        syncPreviewToEditorLine(scrollSource()?.getTopVisibleLine() ?? editorTopLineRef.current)
      } else {
        syncEditorToPreviewScroll()
      }
    })
  }, [syncEditorToPreviewScroll, syncPreviewToEditorLine])

  useEffect(() => () => window.cancelAnimationFrame(scrollIntentFrameRef.current), [])

  // A scroll of the editor both follows along in the split preview (when on) and, without a
  // preview to spy from, drives the outline's active entry.
  const onEditorVisibleLineChange = useCallback((line: number) => {
    updateActiveHeadingFromEditorLine(line)
    syncPreviewToEditorLine(line)
  }, [syncPreviewToEditorLine, updateActiveHeadingFromEditorLine])

  // Follow the preview while it is the pane being scrolled.
  useEffect(() => {
    if (!splitActive || !previewPaneElement) return
    let frame = 0
    const onScroll = (): void => {
      // Scroll fires far more often than the editor can be laid out; one sync per frame is enough.
      if (frame !== 0) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        syncEditorToPreviewScroll()
      })
    }
    previewPaneElement.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame)
      previewPaneElement.removeEventListener('scroll', onScroll)
    }
  }, [previewPaneElement, splitActive, syncEditorToPreviewScroll])

  // Another tab starts from an unknown position in the preview.
  useEffect(() => {
    syncedHeadingRef.current = null
  }, [activeDocId])

  // Re-align after the preview re-renders: new content shifts every offset below the edit.
  useEffect(() => {
    if (!splitActive) return
    const frame = window.requestAnimationFrame(() => {
      splitAnchorsRef.current = null
      scrollOwnerRef.current = 'editor'
      syncPreviewToEditorLine(scrollSource()?.getTopVisibleLine() ?? editorTopLineRef.current)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [
    html, preview.blocks, mdTheme, settings.previewFluidWidth, settings.previewFontSize,
    settings.previewLineHeight, settings.previewFontFamily, settings.previewWidth,
    settings.splitRatio, splitActive, syncPreviewToEditorLine
  ])

  // A lone editor produces no scroll event on mode/tab/outline changes, so the outline's active
  // entry is re-derived from the current viewport top instead of waiting for the next scroll.
  useEffect(() => {
    if (mode !== 'edit' || splitActive) return
    updateActiveHeadingFromEditorLine(scrollSource()?.getTopVisibleLine() ?? 0)
  }, [activeDocId, editorOutline, mode, outlineVisible, splitActive, updateActiveHeadingFromEditorLine])

  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'shortcuts'>('general')
  const openSettings = useCallback((tab: 'general' | 'shortcuts' = 'general') => {
    setExportDialogFormat(null)
    setAboutOpen(false)
    setSettingsInitialTab(tab)
    setSettingsOpen(true)
  }, [])

  const openAbout = useCallback(() => {
    setExportDialogFormat(null)
    setSettingsOpen(false)
    setAboutOpen(true)
  }, [])

  const toggleSettings = useCallback(() => {
    if (stateRef.current.settingsOpen) {
      setSettingsOpen(false)
      return
    }
    openSettings()
  }, [openSettings])

  const toggleAbout = useCallback(() => {
    if (stateRef.current.aboutOpen) {
      setAboutOpen(false)
      return
    }
    openAbout()
  }, [openAbout])

  const focusSearch = useCallback(() => {
    if (!stateRef.current.hasDoc || stateRef.current.exportDialogOpen) return
    setSettingsOpen(false)
    setAboutOpen(false)
    setSearchFocusRequest((value) => value + 1)
  }, [])

  const focusReplace = useCallback(() => {
    const doc = stateRef.current.activeDoc
    if (!doc || doc.readOnly || stateRef.current.exportDialogOpen) return
    setSettingsOpen(false)
    setAboutOpen(false)
    setMode('edit')
    setReplaceFocusRequest((value) => value + 1)
  }, [])

  const selectAdjacentDocument = useCallback((direction: 1 | -1) => {
    const docs = stateRef.current.documents
    const activeId = stateRef.current.activeDocId
    if (docs.length < 2 || !activeId) return
    const index = docs.findIndex((doc) => doc.id === activeId)
    if (index < 0) return
    const next = docs[(index + direction + docs.length) % docs.length]
    selectDocument(next.id)
  }, [selectDocument])

  const toggleMode = useCallback(() => {
    const s = stateRef.current
    if (!s.hasDoc) return
    if (s.mode === 'view') setModeSafe('edit')
    else setModeSafe('view')
  }, [setModeSafe])

  const closeActivePanel = useCallback((): boolean => {
    const s = stateRef.current
    if (s.exportDialogOpen) {
      setExportDialogFormat(null)
      return true
    }
    if (s.settingsOpen) {
      setSettingsOpen(false)
      return true
    }
    if (s.aboutOpen) {
      setAboutOpen(false)
      return true
    }
    setTopBarDismissRequest((value) => value + 1)
    return false
  }, [])

  useEffect(() => {
    const wanted = pendingFragmentRef.current
    if (!wanted || !activeDoc) return
    let decoded = wanted
    try { decoded = decodeURIComponent(wanted) } catch { /* keep raw */ }
    const item = outline.find((entry) => entry.id === wanted || entry.id === decoded || entry.id === decoded.toLowerCase())
    if (!item) return
    pendingFragmentRef.current = null
    window.setTimeout(() => scrollToHeading(item.id), 80)
  }, [activeDoc, fragmentTick, outline, scrollToHeading])

  // Font size follows the visible pane: preview in view mode, source editor in edit mode, and
  // the pane last touched while the split view shows both.
  const changeFontSize = useCallback(
    (next: number) => {
      if (!canAdjustFontSize()) return
      if (stateRef.current.fontTarget === 'editor') {
        changeSettings({ editorFontSize: Math.min(MAX_EDITOR_FONT_SIZE, Math.max(MIN_EDITOR_FONT_SIZE, next)) })
        return
      }
      changeSettings({ previewFontSize: Math.min(MAX_PREVIEW_FONT_SIZE, Math.max(MIN_PREVIEW_FONT_SIZE, next)) })
    },
    [canAdjustFontSize, changeSettings]
  )

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
      return
    }
    void document.documentElement.requestFullscreen()
  }, [])

  // --- Command registry: keyboard shortcuts, command palette, toolbar -----------------------
  const [zenMode, setZenMode] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [caretContext, setCaretContext] = useState<EditorCaretContext>({ inTable: false, selection: null })
  const caretInTableRef = useRef(false)
  caretInTableRef.current = caretContext.inTable
  const bindings = useMemo(() => buildBindings(settings.shortcuts), [settings.shortcuts])

  const copyAs = useCallback(
    async (kind: 'markdown' | 'html' | 'text'): Promise<void> => {
      const s = stateRef.current
      const doc = s.activeDoc
      if (!doc) {
        flash(t('notice.noDocument'), true)
        return
      }
      try {
        const selected = s.mode === 'edit' ? editorRef.current?.getSelectedText() ?? '' : ''
        const wholeDocument = materializeEditorContent() ?? doc.content
        const source = selected.trim() ? selected : wholeDocument
        if (kind === 'markdown') {
          await writeClipboard({ text: source })
        } else {
          const rendered = await renderMarkdownInWorker(source, { documentPath: doc.path })
          const { html } = await inlineLocalImages(rendered, doc.id)
          const text = htmlToPlainText(html)
          await writeClipboard(kind === 'html' ? { text, html } : { text })
        }
        flash(t(kind === 'markdown' ? 'notice.copiedMarkdown' : kind === 'html' ? 'notice.copiedHtml' : 'notice.copiedText'))
      } catch (error) {
        flash(t('notice.copyFailed', { error: friendlyErrorMessage(error instanceof Error ? error.message : String(error), t) }), true)
      }
    },
    [flash, materializeEditorContent, t]
  )

  // --- Images: pasted / dropped pictures become files beside the document ---------------------
  const insertImages = useCallback(
    async (sources: Array<{ file: File } | { sourcePath: string }>): Promise<void> => {
      const s = stateRef.current
      const doc = s.activeDoc
      if (!doc || !editorRef.current || doc.readOnly) {
        flash(t('notice.imageNeedsEditor'), true)
        return
      }
      if (!doc.path) {
        flash(t('notice.imageNeedsSave'), true)
        return
      }
      const dir = settings.attachmentsDir || 'assets'
      const lines: string[] = []
      for (const source of sources) {
        let result: { ok: boolean; reference?: string; error?: string }
        let label: string
        if ('file' in source) {
          const ext = extensionForMime(source.file.type)
          if (!ext) continue
          label = fileStem(source.file.name || 'image')
          result = await window.api.savePastedImage(doc.path, dir, ext, source.file.name ? fileStem(source.file.name) : 'image', new Uint8Array(await source.file.arrayBuffer()))
        } else {
          label = fileStem(source.sourcePath)
          result = await window.api.importImage(doc.path, source.sourcePath, dir)
        }
        if (result.ok && result.reference) lines.push(imageMarkdown(result.reference, label === 'image' ? '' : label))
        else flash(t('notice.imageFailed', { error: friendlyErrorMessage(result.error ?? '', t) }), true)
      }
      if (lines.length === 0) return
      if (visualRef.current) visualRef.current.insertBlockMarkdown(lines.join('\n\n'))
      else editorRef.current?.insertText(lines.join('\n'))
      flash(t('notice.imageAdded', { count: lines.length, dir }))
    },
    [flash, settings.attachmentsDir, t]
  )

  // Resizing from the read-only preview: switch to the Visual editor, then apply the change there.
  const pendingResize = useRef<{ index: number; widthPercent: number; total: number } | null>(null)
  const resizeImageFromPreviewRef = useRef<(index: number, widthPercent: number, total: number) => void>(() => {})
  // Unused attachments: the files in the images folder that the document never mentions.
  const [attachmentCleanup, setAttachmentCleanup] = useState<{ docPath: string; folder: string; files: AttachmentFile[] } | null>(null)
  const cleanAttachments = useCallback(async (): Promise<void> => {
    const doc = stateRef.current.activeDoc
    if (!doc?.path || doc.readOnly) { flash(t('attachments.needsFile'), true); return }
    const folder = settings.attachmentsDir || 'assets'
    const listed = await window.api.listAttachments(doc.path, folder)
    if (!listed.ok || !listed.files) { flash(t('attachments.failed', { error: friendlyErrorMessage(listed.error ?? '', t) }), true); return }
    const source = stateRef.current.mode === 'edit' ? editorRef.current?.getContent() ?? doc.content : doc.content
    const unused = unusedAttachments(source, listed.files)
    if (unused.length === 0) { flash(t('attachments.none', { folder })); return }
    setAttachmentCleanup({ docPath: doc.path, folder, files: unused })
  }, [flash, settings.attachmentsDir, t])
  const deleteChosenAttachments = async (names: string[]): Promise<void> => {
    const job = attachmentCleanup
    setAttachmentCleanup(null)
    if (!job) return
    const result = await window.api.deleteAttachments(job.docPath, job.folder, names)
    if (result.ok) flash(t('attachments.deleted', { count: result.removed ?? 0 }))
    else flash(t('attachments.failed', { error: friendlyErrorMessage(result.error ?? '', t) }), true)
  }

  const resizeImageFromPreview = useCallback(
    (index: number, widthPercent: number, total: number): void => {
      const editor = editorRef.current
      if (!editor) {
        if (stateRef.current.mode !== 'view' || stateRef.current.activeDoc?.readOnly) return
        pendingResize.current = { index, widthPercent, total }
        changeSettings({ editorStyle: 'visual' })
        setModeSafe('edit')
        let tries = 0
        const wait = (): void => {
          if (!pendingResize.current) return
          if (editorRef.current) {
            const job = pendingResize.current
            pendingResize.current = null
            resizeImageFromPreviewRef.current(job.index, job.widthPercent, job.total)
          } else if (tries++ < 40) window.setTimeout(wait, 100)
          else pendingResize.current = null
        }
        window.setTimeout(wait, 100)
        return
      }
      const text = editor.getContent()
      // The n-th rendered image must be the n-th image of the source; otherwise do nothing rather than guess.
      if (listImageRanges(text).length !== total) {
        flash(t('notice.imageResizeUnavailable'), true)
        return
      }
      const edit = resizeImageByIndex(text, index, widthPercent)
      if (edit) editor.applyEdit(edit)
    },
    [flash, t]
  )

  resizeImageFromPreviewRef.current = resizeImageFromPreview

  // --- Links between Markdown files, with back / forward -------------------------------------
  const navRef = useRef<{ back: string[]; forward: string[] }>({ back: [], forward: [] })
  const openLinkedDocument = useCallback(
    async (fileUrl: string): Promise<void> => {
      const hashIndex = fileUrl.indexOf('#')
      const fragment = hashIndex >= 0 ? fileUrl.slice(hashIndex + 1) : ''
      const target = await window.api.authorizeLinkedDocument(fileUrl.split('#')[0])
      if (!target.ok || !target.path) {
        flash(t('notice.openFailed', { error: friendlyErrorMessage(target.error ?? '', t) }), true)
        return
      }
      const s = stateRef.current
      const previous = s.activeDocId
      const samePath = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
      const existing = s.documents.find((d) => d.path && samePath(d.path, target.path as string))
      if (existing) selectDocument(existing.id)
      else await openPaths([target.path])
      pendingFragmentRef.current = fragment || null
      setFragmentTick((n) => n + 1)
      if (previous) navRef.current = { back: [...navRef.current.back, previous].slice(-50), forward: [] }
    },
    [flash, openPaths, selectDocument, t]
  )
  const navigate = (direction: 'back' | 'forward'): void => {
    const s = stateRef.current
    const nav = navRef.current
    const from = direction === 'back' ? nav.back : nav.forward
    const open = new Set(s.documents.map((d) => d.id))
    while (from.length > 0 && !open.has(from[from.length - 1])) from.pop()
    const next = from.pop()
    if (!next) return
    const other = direction === 'back' ? nav.forward : nav.back
    if (s.activeDocId) other.push(s.activeDocId)
    selectDocument(next)
  }
  const canNavigate = (direction: 'back' | 'forward'): boolean => {
    const open = new Set(stateRef.current.documents.map((d) => d.id))
    return (direction === 'back' ? navRef.current.back : navRef.current.forward).some((id) => open.has(id))
  }

  const isCommandEnabled = (id: string): boolean => {
    const definition = COMMAND_BY_ID.get(id)
    const s = stateRef.current
    if (!definition) return false
    if (id === 'nav.back' || id === 'nav.forward') return canNavigate(id === 'nav.back' ? 'back' : 'forward')
    const panelOpen = s.exportDialogOpen || s.settingsOpen || s.aboutOpen
    switch (definition.scope) {
      case 'app': return true
      case 'document': return s.hasDoc
      case 'editor': return s.hasDoc && s.mode === 'edit' && !s.activeDoc?.readOnly && !panelOpen
      case 'table': return s.hasDoc && s.mode === 'edit' && !s.activeDoc?.readOnly && !panelOpen && (caretInTableRef.current || visualActiveRef.current)
    }
  }

  const runCommand = (id: string): void => {
    const s = stateRef.current
    switch (id) {
      case 'file.new': doNew(); return
      case 'file.open': void doOpen(); return
      case 'file.save': if (s.activeDoc) void saveDocument(s.activeDoc.id); else flash(t('notice.noDocument'), true); return
      case 'file.saveAs': if (s.activeDoc) void saveDocumentAs(s.activeDoc.id); else flash(t('notice.noDocument'), true); return
      case 'file.close': if (s.activeDocId) void closeDocument(s.activeDocId); return
      case 'file.exportPdf': openExportDialog('pdf'); return
      case 'file.exportHtml': openExportDialog('html'); return
      case 'file.exportPng': openExportDialog('png'); return
      case 'file.quit': window.api.requestQuit(); return
      case 'doc.next': selectAdjacentDocument(1); return
      case 'doc.prev': selectAdjacentDocument(-1); return
      case 'nav.back': navigate('back'); return
      case 'nav.forward': navigate('forward'); return
      case 'view.toggleMode': toggleMode(); return
      case 'view.toggleSplit': toggleSplitView(); return
      case 'view.presentation':
        if (s.activeDoc) setPresentation({ id: s.activeDoc.id, path: s.activeDoc.path, source: materializeEditorContent() ?? s.activeDoc.content })
        return
      case 'view.visualEditor': changeSettings({ editorStyle: 'visual' }); setModeSafe('edit'); return
      case 'view.codeEditor': changeSettings({ editorStyle: 'code' }); setModeSafe('edit'); return
      case 'view.toggleOutline': toggleOutline(); return
      case 'view.fullscreen': toggleFullscreen(); return
      case 'view.zen':
        if (!zenMode) flash(t('notice.zenHint'))
        setZenMode(!zenMode)
        return
      case 'view.focusMode': changeSettings({ focusMode: !settings.focusMode }); return
      case 'view.typewriterMode': changeSettings({ typewriterMode: !settings.typewriterMode }); return
      case 'view.zoomIn': changeFontSize(activeFontSize + 1); return
      case 'view.zoomOut': changeFontSize(activeFontSize - 1); return
      case 'view.zoomReset': changeFontSize(defaultFontSize); return
      case 'view.toggleTheme': toggleMdTheme(); return
      case 'edit.find': focusSearch(); return
      case 'edit.replace': focusReplace(); return
      case 'edit.findNext': doFindNext(); return
      case 'edit.findPrevious': doFindPrevious(); return
      case 'edit.copyMarkdown': void copyAs('markdown'); return
      case 'edit.copyHtml': void copyAs('html'); return
      case 'edit.copyText': void copyAs('text'); return
      case 'attachments.clean': void cleanAttachments(); return
      case 'app.palette': setPaletteOpen(true); return
      case 'app.shortcuts': openSettings('shortcuts'); return
      case 'app.settings': openSettings(); return
      case 'app.about': toggleAbout(); return
      default:
        if (id.startsWith('format.') || id.startsWith('table.') || id.startsWith('image.')) {
          if (visualEditor ? !visualRef.current?.runCommand(id) : !editorRef.current?.runCommand(id)) flash(t(id === 'format.frontMatter' ? 'notice.frontMatterExists' : id.startsWith('image.') ? 'notice.noImageOnLine' : id.startsWith('table.') && id !== 'table.insert' ? 'notice.notInTable' : 'notice.editorOnly'), true)
        }
    }
  }
  const runCommandRef = useRef(runCommand)
  runCommandRef.current = runCommand
  const isCommandEnabledRef = useRef(isCommandEnabled)
  isCommandEnabledRef.current = isCommandEnabled
  const keyboardStateRef = useRef({ dialogOpen, paletteOpen, zenMode, bindings })
  keyboardStateRef.current = { dialogOpen, paletteOpen, zenMode, bindings }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const k = keyboardStateRef.current
      if (event.isComposing || k.dialogOpen || k.paletteOpen || document.documentElement.dataset.recordingShortcut || document.documentElement.dataset.presenting) return

      if (event.key === 'Escape') {
        event.preventDefault()
        if (k.zenMode) setZenMode(false)
        else closeActivePanel()
        return
      }

      // A layout like pt-BR's ABNT2 produces `\` (and other symbols) through AltGr, which
      // Chromium reports as Ctrl+Alt. Never consume that text input as an app shortcut.
      const altGraph = typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')
      if (altGraph || (event.ctrlKey && event.altKey)) return
      // Plain typing stays typing: shortcuts need Ctrl/Cmd, or are function keys.
      // Alt+Arrow (back / forward between linked documents) is the one exception, and only outside the editor.
      const altArrow = event.altKey && !event.ctrlKey && !event.metaKey && /^Arrow(Left|Right)$/.test(event.key) && !(event.target instanceof Element && event.target.closest('.cm-editor, input, textarea'))
      if (!(event.ctrlKey || event.metaKey) && !/^F\d+$/.test(event.key) && !altArrow) return

      const id = matchCommand(event, k.bindings)
      if (!id || !isCommandEnabledRef.current(id)) return
      const definition = COMMAND_BY_ID.get(id)
      // Editor commands only apply while the caret is in the source editor.
      // (In the Visual editor they apply while the focus is on the blocks or inside a rich-text block, not in a form field.)
      if ((definition?.scope === 'editor' || definition?.scope === 'table') && !(event.target instanceof Element && (event.target.closest('.cm-editor') || (visualActiveRef.current && event.target.closest('.visual-editor') && !event.target.closest('input, textarea'))))) return
      event.preventDefault()
      event.stopPropagation()
      runCommandRef.current(id)
    }

    // Capture phase: a registered shortcut must win over CodeMirror's own keymap.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [closeActivePanel])

  const paletteEntries = paletteOpen
    ? COMMANDS.map((command) => {
        const accelerator = shortcutsFor(command.id, settings.shortcuts)[0]
        return {
          id: command.id,
          label: t(`commands.${command.id}`),
          group: t(`commandGroups.${command.group}`),
          shortcut: accelerator ? formatAccelerator(accelerator, /mac/i.test(navigator.platform)) : '',
          enabled: isCommandEnabled(command.id)
        }
      })
    : []

  // --- Wire main-process requests + pushed documents --------------------
  useEffect(() => {
    const offTrayNew = window.api.onTrayNewDocument(() => doNewRef.current())
    const offClose = window.api.onCloseRequest(() => {
      void confirmAnyUnsaved().then((result) => window.api.confirmClose(result === 'proceed'))
    })
    // Main pushes only metadata; the content arrives through the same streamed read as every
    // other open, so document text is fetched in exactly one place.
    // Several documents can arrive in the same instant ("Open with…" on a multi-selection, a launch with
    // several files): they are batched into one `openPaths` so none overwrites another's state update.
    let queuedOpenPaths: string[] = []
    let openBatchTimer: number | null = null
    const offDoc = window.api.onOpenDocument((doc) => {
      queuedOpenPaths.push(doc.path)
      if (openBatchTimer !== null) window.clearTimeout(openBatchTimer)
      openBatchTimer = window.setTimeout(() => {
        openBatchTimer = null
        const paths = queuedOpenPaths
        queuedOpenPaths = []
        void openPaths(paths)
      }, 40)
    })
    // Tells main this listener is live: a document opened by the OS while the window was
    // still loading is held there until this fires, instead of being sent into the void.
    window.api.notifyReady()
    const offProgress = window.api.onOpenManyProgress((progress) => {
      const session = openSessionsRef.current.get(progress.sessionId)
      if (!session) return
      if (progress.document) {
        if (session.canceled) return
        // Metadata only; queue it so `drainOpenManyQueue` pulls the actual bytes one at a time.
        session.queue.push(progress.document.path)
        void drainOpenManyQueue(progress.sessionId)
        return
      }
      // Errors are collected once, from `openManyDone` below: main re-sends the same list in
      // `done.errors`, so pushing `progress.error` here too would double every failure.
      // A file main could not even stat never reaches the queue, so it has to bump the
      // progress bar here or it would stall short of `total`.
      session.delivered += 1
      if (session.showProgress && activeOpenSessionIdRef.current === progress.sessionId) {
        setOpenProgress((prev) => (prev ? { ...prev, completed: session.delivered, total: session.total } : prev))
      }
    })
    const offExport = window.api.onExportProgress((progress) => {
      // Only decorate a run this window started; the export owns its own lifetime.
      setExportProgress((prev) => (prev ? { ...prev, progress } : prev))
    })
    const offDone = window.api.onOpenManyDone((done) => {
      const session = openSessionsRef.current.get(done.sessionId)
      if (!session) return
      session.metaDone = true
      session.errors.push(...done.errors)
      // The queue may still hold entries whose content hasn't been pulled yet — this only
      // finalizes the session once `drainOpenManyQueue` has actually emptied it.
      finishOpenManySession(done.sessionId)
    })
    return () => {
      offExport()
      offClose()
      offTrayNew()
      offDoc()
      if (openBatchTimer !== null) {
        window.clearTimeout(openBatchTimer)
        openBatchTimer = null
        if (queuedOpenPaths.length > 0) void openPaths(queuedOpenPaths)
        queuedOpenPaths = []
      }
      offProgress()
      offDone()
    }
  }, [confirmAnyUnsaved, drainOpenManyQueue, finishOpenManySession, openPaths])

  // --- Drag & drop -------------------------------------------------------
  // Tauri reports dropped files as filesystem paths (HTML5 `File` objects carry none). The bridge
  // has already asked the backend to authorize each Markdown path before it reaches this callback.
  useEffect(() => window.api.onFileDrop((event) => {
    if (event.type === 'enter') {
      setDragging(true)
    } else if (event.type === 'leave') {
      setDragging(false)
    } else {
      setDragging(false)
      const images = event.paths.filter(isImageFileName)
      const documents = event.paths.filter((path) => !isImageFileName(path))
      if (documents.length > 0) void openPaths(documents)
      if (images.length > 0) void insertImages(images.map((sourcePath) => ({ sourcePath })))
    }
  }), [insertImages, openPaths])

  const title = hasDoc
    ? `${dirty ? `${t('app.modifiedMarker')} ` : ''}${activeDoc ? documentName(activeDoc, t('app.untitled')) : ''}`
    : ''

  const previewPane = activeDoc ? (
    <Preview
      documentId={activeDoc.id}
      html={html}
      blocks={preview.blocks}
      virtualized={virtualizedPreview}
      headingRequest={previewHeadingRequest}
      documentName={documentName(activeDoc, t('app.untitled'))}
      mdTheme={mdTheme}
      searchTerm={debouncedSearchTerm}
      activeSearchIndex={mode === 'view' ? activeSearchIndex : null}
      onSearchMatchCountChange={setPreviewSearchMatchCount}
      onActiveHeadingChange={setActiveHeadingId}
      settings={settings}
      onOpenLocalPath={(fileUrl) => void openLocalPath(fileUrl)}
      onOpenLinkedDocument={(fileUrl) => void openLinkedDocument(fileUrl)}
      onResizeImage={(mode === 'edit' && settings.splitView) || (mode === 'view' && !activeDoc?.readOnly) ? resizeImageFromPreview : undefined}
      onPreviewHeadingsChange={setPreviewHeadings}
      onPaneElement={setPreviewPane}
    />
  ) : null

  return (
    <div
      className={`app ${zenMode ? 'app--zen' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <TopBar
        title={title}
        hasDoc={hasDoc}
        readOnly={activeDoc?.readOnly === true}
        mode={mode}
        exportOpen={exportDialogFormat !== null}
        settingsOpen={settingsOpen}
        aboutOpen={aboutOpen}
        theme={mdTheme}
        onSetMode={setModeSafe}
        editorStyle={settings.editorStyle}
        onSetEditorStyle={(editorStyle) => changeSettings({ editorStyle })}
        onOpen={doOpen}
        onNew={doNew}
        onSave={doSave}
        onSearch={doSearch}
        onFindNext={doFindNext}
        onFindPrevious={doFindPrevious}
        onReplace={doReplace}
        searchMatchCount={searchMatchCount}
        activeSearchIndex={activeSearchIndex}
        canToggleTheme={canToggleMdTheme()}
        fontSize={activeFontSize}
        minFontSize={fontTarget === 'editor' ? MIN_EDITOR_FONT_SIZE : MIN_PREVIEW_FONT_SIZE}
        maxFontSize={fontTarget === 'editor' ? MAX_EDITOR_FONT_SIZE : MAX_PREVIEW_FONT_SIZE}
        defaultFontSize={defaultFontSize}
        canAdjustFontSize={canAdjustFontSize()}
        onFontSizeChange={changeFontSize}
        previewFluidWidth={settings.previewFluidWidth}
        canTogglePreviewWidth={canToggleMdTheme()}
        onTogglePreviewWidth={togglePreviewFluidWidth}
        outlineVisible={outlineVisible}
        canToggleOutline={canToggleOutline()}
        onToggleOutline={toggleOutline}
        splitView={settings.splitView}
        canToggleSplit={canToggleSplit}
        splitFits={splitFits}
        onToggleSplit={toggleSplitView}
        onToggleTheme={toggleMdTheme}
        onExport={openExportDialog}
        onOpenSettings={toggleSettings}
        onOpenAbout={toggleAbout}
        onOpenPalette={() => setPaletteOpen(true)}
        searchFocusRequest={searchFocusRequest}
        replaceFocusRequest={replaceFocusRequest}
        dismissRequest={topBarDismissRequest}
      />

      {hasDoc && (
        <DocumentTabs
          tabs={tabs}
          activeId={activeDocId}
          onSelect={selectDocument}
          onClose={closeDocumentFromTab}
          onCloseOthers={closeOtherDocuments}
          onCloseToRight={closeDocumentsToRight}
          onCloseSaved={closeSavedDocuments}
          onCloseAll={closeAllDocuments}
        />
      )}

      <div className="body">
        {hasDoc && !exportDialogFormat && !settingsOpen && !aboutOpen && outlineVisible && (
          <Sidebar
            hasDoc={hasDoc}
            outline={outline}
            activeId={activeHeadingId}
            showOutline={!exportDialogFormat}
            onSelectHeading={scrollToHeading}
          />
        )}

        <main className="main" ref={mainRef}>
          <div className="workspace">
            {settingsOpen ? (
              <div className="export-workspace export-workspace--settings">
                <SettingsDialog
                  key={settingsInitialTab}
                  initialTab={settingsInitialTab}
                  settings={settings}
                  onClose={() => setSettingsOpen(false)}
                  onChange={changeSettings}
                />
              </div>
            ) : aboutOpen ? (
              <div className="export-workspace">
                <AboutDialog
                  version={packageJson.version}
                  updateState={updateState}
                  onClose={() => setAboutOpen(false)}
                  onCheckForUpdates={checkForUpdate}
                  onInstallUpdate={installUpdate}
                  onOpenManual={() => void doManual()}
                />
              </div>
            ) : !hasDoc ? (
              <Welcome
                onOpen={() => void doOpen()}
                onNew={doNew}
                recentFiles={settings.recentFiles}
                onOpenRecent={openRecent}
                onForgetRecent={(path) => forgetRecent([path])}
              />
            ) : exportDialogFormat ? (
              <div className="export-workspace">
                <Suspense fallback={null}>
                  <ExportDialog
                    initialFormat={exportDialogFormat}
                    onCancel={() => setExportDialogFormat(null)}
                    onExport={confirmExport}
                  />
                </Suspense>
              </div>
            ) : (
              <SplitView
                split={mode === 'edit' && splitActive}
                viewOnly={mode === 'view'}
                ratio={settings.splitRatio}
                onRatioChange={changeSplitRatio}
                onFocusPane={setSplitFocus}
                onScrollIntent={onSplitScrollIntent}
                editor={
                  <Suspense fallback={null}>
                    {!zenMode && !visualEditor && (
                      <FormatToolbar
                        shortcuts={settings.shortcuts}
                        inTable={caretContext.inTable}
                        readOnly={activeDoc.readOnly}
                        onCommand={(id) => runCommandRef.current(id)}
                      />
                    )}
                    <Editor
                      ref={editorRef}
                      hidden={visualEditor}
                      onPasteImages={(files) => void insertImages(files.map((file) => ({ file })))}
                      documentId={activeDoc.id}
                      documentIds={documentIds}
                      value={content}
                      readOnly={activeDoc.readOnly}
                      theme={colorScheme}
                      fontSize={settings.editorFontSize}
                      searchTerm={debouncedSearchTerm}
                      activeSearchIndex={activeSearchIndex}
                      highlightActive={activeSearchIndex !== null}
                      headingToReveal={editorHeadingRequest}
                      outlineVisible={outlineVisible}
                      onSearchMatchCountChange={setEditorSearchMatchCount}
                      onChange={updateActiveRevision}
                      onEdits={recordEditorEdits}
                      onIdleStatsChange={updateIdleStats}
                      onOutlineChange={updateEditorOutline}
                      onBlur={() => void persistDraftDocument(activeDoc.id)}
                      onVisibleLineChange={onEditorVisibleLineChange}
                      spellcheck={settings.spellcheck}
                      language={settings.spellcheckLanguage || settings.language}
                      focusMode={settings.focusMode}
                      typewriterMode={settings.typewriterMode}
                      onCaretContextChange={setCaretContext}
                    />
                    {visualEditor && (
                      <VisualEditor
                        ref={visualRef}
                        documentId={activeDoc.id}
                        documentPath={activeDoc.path}
                        value={content}
                        editor={editorRef}
                        readOnly={activeDoc.readOnly}
                        theme={mdTheme}
                        fontFamily={settings.previewFontFamily}
                        fontSize={settings.previewFontSize}
                        lineHeight={settings.previewLineHeight}
                        readingWidth={settings.previewWidth}
                        headingToReveal={editorHeadingRequest}
                        searchTerm={debouncedSearchTerm}
                        activeSearchIndex={activeSearchIndex}
                        onVisibleLineChange={onEditorVisibleLineChange}
                        focusMode={settings.focusMode}
                        typewriterMode={settings.typewriterMode}
                        onOpenLinkedDocument={(fileUrl) => void openLinkedDocument(fileUrl)}
                        onOpenLocalPath={(fileUrl) => void openLocalPath(fileUrl)}
                      />
                    )}
                  </Suspense>
                }
                preview={previewPane}
              />
            )}
          </div>
        {hasDoc && mode === 'edit' && outlineVisible && settings.outlineMinimap && !settingsOpen && !aboutOpen && !exportDialogFormat && (
          <OutlineMinimap items={outline} totalLines={stats.lines} activeId={activeHeadingId} label={t('outline.minimap')} source={content} onSelect={scrollToHeading} />
        )}
        </main>
      </div>

      <StatusBar hasDoc={hasDoc} stats={{ ...stats, characters: stats.length }} selection={mode === 'edit' ? caretContext.selection : null} onGuide={doGuide} />

      {dragging && <div className="drop-overlay">{t('welcome.dropHint')}</div>}
      {dismissedUpdate !== updateKey && (
        <UpdateNotice
          state={updateState}
          onDismiss={() => setDismissedUpdate(updateKey)}
          onRetry={checkForUpdate}
          onInstall={installUpdate}
        />
      )}
      {exportProgress && (
        <ExportProgress
          progress={exportProgress.progress}
          canceling={exportProgress.canceling}
          onCancel={cancelExport}
        />
      )}
      {openProgress && (
        <OpenProgress
          completed={openProgress.completed}
          total={openProgress.total}
          canceling={openProgress.canceling}
          onCancel={cancelOpenMany}
        />
      )}
      {notice && <div className={`notice ${notice.error ? 'notice--error' : ''}`}>{notice.text}</div>}
      {dialogOpen && <ConfirmDialog onChoice={onDialogChoice} />}
      {attachmentCleanup && <AttachmentsDialog folder={attachmentCleanup.folder} files={attachmentCleanup.files} onDelete={(names) => void deleteChosenAttachments(names)} onClose={() => setAttachmentCleanup(null)} />}
      {paletteOpen && <CommandPalette entries={paletteEntries} onRun={(id) => runCommandRef.current(id)} onClose={() => setPaletteOpen(false)} />}
      {presentation && <Presentation documentId={presentation.id} documentPath={presentation.path} source={presentation.source} onClose={() => setPresentation(null)} />}
      {externalPrompt && <ExternalChangeDialog prompt={externalPrompt} onChoice={onExternalChoice} />}
    </div>
  )
}

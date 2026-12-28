import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, type CSSProperties } from 'react'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, crosshairCursor, drawSelection, keymap, lineNumbers, rectangularSelection } from '@codemirror/view'
import { Annotation, EditorState, Compartment, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, codeFolding, defaultHighlightStyle, foldGutter, foldKeymap, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { search, searchKeymap, SearchQuery } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import type { DraftEditPayload, Theme } from '@/shared'
import { extractMarkdownOutline } from '../lib/markdown'
import { measureRendererNextFrame } from '../lib/performanceMetrics'
import { collectDraftEdits } from '../lib/draftEdits'
import { isInTable, runEditorCommand, tableNavigate } from '../lib/editorCommands'
import { markdownForPaste } from '../lib/clipboard'
import { EDITOR_INDENT_UNIT, indentWithTab, outdentWithShiftTab } from '../lib/editorIndent'
import type { OutlineItem } from '../lib/outline'

interface EditorProps {
  documentId: string
  documentIds: readonly string[]
  value: string
  readOnly: boolean
  theme: Theme
  fontSize: number
  searchTerm: string
  activeSearchIndex: number | null
  highlightActive: boolean
  headingToReveal: { line: number; request: number } | null
  outlineVisible: boolean
  onSearchMatchCountChange: (count: number) => void
  onChange: (documentId: string, stats: EditorDocumentStats) => void
  /** Edits of one transaction, for incremental draft autosave. */
  onEdits: (documentId: string, edits: DraftEditPayload[]) => void
  onIdleStatsChange: (documentId: string, stats: EditorIdleStats) => void
  onOutlineChange: (documentId: string, outline: OutlineItem[]) => void
  onBlur: () => void
  /** First source line showing in the viewport, used to follow along in the live preview. */
  onVisibleLineChange?: (line: number) => void
  spellcheck: boolean
  /** Interface language, used by the spellchecker. */
  language: string
  focusMode: boolean
  typewriterMode: boolean
  /** Caret moved: whether it sits in a Markdown table, and the size of the selection if any. */
  onCaretContextChange: (context: EditorCaretContext) => void
  /** Image files found on the clipboard; the host stores them and inserts the references. */
  onPasteImages: (files: File[]) => void
  /** Kept mounted as the document model while the Visual editor is shown on top of it. */
  hidden?: boolean
}

export interface EditorCaretContext {
  inTable: boolean
  selection: { words: number; characters: number } | null
}

export interface EditorHandle {
  getContent: () => string
  replaceContent: (content: string) => void
  /** Zero-based source line at the top of the viewport. */
  getTopVisibleLine: () => number
  /** Whether a scrollable editor has reached the end of its document. */
  isScrolledToBottom: () => boolean
  /** Scroll so `line` (zero-based, fractional allowed) sits at the top of the viewport. */
  scrollToLine: (line: number) => void
  /** Discard pending preview-driven measurements when the user takes over the editor. */
  cancelScrollSync: () => void
  /** Drop the cached editor state of a tab whose text was replaced from outside. */
  forgetDocument: (documentId: string) => void
  /** Run a registry command (formatting, tables) on the editor; false when it does not apply. */
  runCommand: (id: string) => boolean
  /** Calls `listener` after every document change; returns the unsubscribe function. */
  onDocChange: (listener: () => void) => () => void
  undo: () => boolean
  redo: () => boolean
  /** Applies one text change (e.g. an image resize) as a normal, undoable edit. */
  applyEdit: (edit: { from: number; to: number; insert: string }) => void
  /** Inserts text at the caret (replacing the selection) and focuses the editor. */
  insertText: (text: string) => void
  /** Text of the current selection, or '' when nothing is selected. */
  getSelectedText: () => string
  /** Offset of the caret (selection start) in the document. */
  getCaretOffset: () => number
  focus: () => void
}

export interface EditorDocumentStats {
  length: number
  lines: number
}

export interface EditorIdleStats extends EditorDocumentStats {
  tokens: number
  words: number
}

const externalSearchTerm = StateEffect.define<string>()
const externalSearchIndex = StateEffect.define<number | null>()
const externalHighlightActive = StateEffect.define<boolean>()
const externalContentSync = Annotation.define<boolean>()
const externalSearchMark = Decoration.mark({ class: 'cm-external-searchMatch' })
const externalSearchActiveMark = Decoration.mark({ class: 'cm-external-searchMatch cm-external-searchMatch--active' })
const MAX_SEARCH_DECORATIONS = 2_000

const oneDarkProEditorTheme = EditorView.theme({
  '&': {
    color: '#abb2bf',
    backgroundColor: '#282c34'
  },
  '.cm-content': {
    caretColor: '#abb2bf'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: '#528bff'
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: '#3e4451'
  },
  '.cm-panels': {
    color: '#abb2bf',
    backgroundColor: '#282c34'
  },
  '.cm-gutters': {
    color: '#5c6370',
    backgroundColor: '#282c34',
    border: 'none'
  },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: '#2c313a'
  }
}, { dark: true })

const oneDarkProHighlightStyle = HighlightStyle.define([
  { tag: [tags.heading, tags.keyword, tags.modifier], color: '#c678dd' },
  { tag: [tags.atom, tags.number, tags.bool], color: '#d19a66' },
  { tag: [tags.string, tags.special(tags.string)], color: '#98c379' },
  { tag: [tags.comment, tags.quote], color: '#5c6370', fontStyle: 'italic' },
  { tag: [tags.variableName, tags.propertyName], color: '#abb2bf' },
  { tag: [tags.typeName, tags.className, tags.labelName], color: '#e5c07b' },
  { tag: [tags.definition(tags.name), tags.function(tags.variableName)], color: '#61afef' },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: '#56b6c2' },
  { tag: [tags.link, tags.url, tags.escape], color: '#e06c75' },
  { tag: [tags.emphasis], fontStyle: 'italic' },
  { tag: [tags.strong], fontWeight: '700' }
])

const oneDarkProExtensions = [oneDarkProEditorTheme, syntaxHighlighting(oneDarkProHighlightStyle)]

// Light app themes: the editor follows the theme tokens and uses a GitHub-like highlight palette.
const lightEditorTheme = EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--bg)' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)' },
  '.cm-panels': { color: 'var(--text)', backgroundColor: 'var(--bg-elevated)' },
  '.cm-gutters': { color: 'var(--text-muted)', backgroundColor: 'var(--bg)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 7%, transparent)' }
}, { dark: false })
const lightEditorHighlightStyle = HighlightStyle.define([
  { tag: [tags.heading, tags.keyword, tags.modifier], color: '#d73a49' },
  { tag: [tags.atom, tags.number, tags.bool], color: '#005cc5' },
  { tag: [tags.string, tags.special(tags.string)], color: '#032f62' },
  { tag: [tags.comment, tags.quote], color: '#6a737d', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.className, tags.labelName], color: '#e36209' },
  { tag: [tags.definition(tags.name), tags.function(tags.variableName)], color: '#6f42c1' },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: '#22863a' },
  { tag: [tags.link, tags.url, tags.escape], color: '#0366d6' }
])
const lightEditorExtensions = [lightEditorTheme, syntaxHighlighting(lightEditorHighlightStyle)]

// Formatting shortcuts (bold, italic, links, lists...) live in the command registry
// (`lib/commands.ts`) and are dispatched by App.tsx, so they can be customized.
const markdownKeymap = [
  // Inside a Markdown table Tab moves between cells; anywhere else it indents.
  { key: 'Tab', run: (view: EditorView) => tableNavigate(view, 1) || indentWithTab(view), preventDefault: true },
  { key: 'Shift-Tab', run: (view: EditorView) => tableNavigate(view, -1) || outdentWithShiftTab(view), preventDefault: true },
  // Tab indents instead of moving focus, which traps keyboard users inside the editor.
  // `Mod-Escape` was tried first (it's what CodeMirror's own docs suggest as an escape
  // hatch), but Windows reserves plain Ctrl+Escape for the Start menu and never delivers
  // it to the app. `Mod-m` matches the binding Monaco/VS Code already ships for the same
  // "toggle tab moves focus" affordance, so it also lands as something some users already know.
  {
    key: 'Mod-m',
    run: (view: EditorView) => {
      view.contentDOM.blur()
      return true
    }
  }
]

/** Lines outside the paragraph being edited are dimmed in focus mode. */
const dimmedLine = Decoration.line({ class: 'cm-dimmed-line' })

const focusModePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) {
    this.decorations = this.build(view)
  }
  update(update: ViewUpdate): void {
    if (update.docChanged || update.selectionSet || update.viewportChanged) this.decorations = this.build(update.view)
  }
  build(view: EditorView): DecorationSet {
    const { state } = view
    const doc = state.doc
    const caret = doc.lineAt(state.selection.main.head).number
    let first = caret
    let last = caret
    if (doc.line(caret).text.trim() !== '') {
      while (first > 1 && doc.line(first - 1).text.trim() !== '') first -= 1
      while (last < doc.lines && doc.line(last + 1).text.trim() !== '') last += 1
    }
    const builder = new RangeSetBuilder<Decoration>()
    for (const { from, to } of view.visibleRanges) {
      let line = doc.lineAt(from)
      for (;;) {
        if (line.number < first || line.number > last) builder.add(line.from, line.from, dimmedLine)
        if (line.to >= to || line.number >= doc.lines) break
        line = doc.line(line.number + 1)
      }
    }
    return builder.finish()
  }
}, { decorations: (plugin) => plugin.decorations })

function inCodeAt(state: EditorState, pos: number): boolean {
  const name = syntaxTree(state).resolveInner(pos, -1).name
  return name === 'FencedCode' || name === 'CodeBlock' || name === 'CodeText' || name === 'InlineCode' || name === 'CodeInfo'
}

function viewOptions(spellcheck: boolean, language: string, focusMode: boolean) {
  return [
    EditorView.contentAttributes.of({ spellcheck: spellcheck ? 'true' : 'false', lang: language, autocorrect: 'off', autocapitalize: 'off' }),
    focusMode ? focusModePlugin : []
  ]
}

function selectionStatsOf(state: EditorState): { words: number; characters: number } | null {
  let from = 0
  let to = 0
  let total = 0
  for (const range of state.selection.ranges) {
    total += range.to - range.from
    if (total > 2_000_000) return null
  }
  if (total === 0) return null
  let words = 0
  let characters = 0
  for (const range of state.selection.ranges) {
    from = range.from
    to = range.to
    const text = state.sliceDoc(from, to)
    characters += text.length
    const found = text.match(/\S+/g)
    words += found ? found.length : 0
  }
  return { words, characters }
}

// App.tsx owns Ctrl+F, F3/Ctrl+G, and Escape through its own top-bar search UI and the
// window-level keydown listener doesn't stopPropagation, so leaving CodeMirror's own
// bindings in place fires both handlers for the same keystroke.
const appOwnedSearchKeys = new Set(['Mod-f', 'F3', 'Mod-g', 'Escape'])
const editorSearchKeymap = searchKeymap.filter((binding) => !appOwnedSearchKeys.has(binding.key ?? ''))

interface SearchMatch {
  from: number
  to: number
}

interface SearchDecorations {
  decorations: DecorationSet
  matches: SearchMatch[]
}

function buildSearchDecorations(
  matches: SearchMatch[],
  activeIndex: number | null,
  highlightActive: boolean
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (let index = 0; index < matches.length; index += 1) {
    const { from, to } = matches[index]
    const isActive = highlightActive && index === activeIndex
    builder.add(from, to, isActive ? externalSearchActiveMark : externalSearchMark)
  }
  return builder.finish()
}

function findSearchMatches(state: EditorState, rawTerm: string): SearchMatch[] {
  const term = rawTerm.trim()
  if (!term) return []

  const query = new SearchQuery({ search: term, caseSensitive: false, literal: true })
  if (!query.valid) return []

  const matches: SearchMatch[] = []
  const cursor = query.getCursor(state)
  for (let index = 0, match = cursor.next(); !match.done && index < MAX_SEARCH_DECORATIONS; index += 1, match = cursor.next()) {
    const { from, to } = match.value
    if (from !== to) {
      matches.push({ from, to })
    }
  }
  return matches
}

const externalSearchHighlight = StateField.define<{
  term: string
  activeIndex: number | null
  highlightActive: boolean
  decorations: DecorationSet
  matches: SearchMatch[]
}>({
  create() {
    return { term: '', activeIndex: null, highlightActive: false, decorations: Decoration.none, matches: [] }
  },
  update(value, tr) {
    let term = value.term
    let activeIndex = value.activeIndex
    let highlightActive = value.highlightActive
    for (const effect of tr.effects) {
      if (effect.is(externalSearchTerm)) term = effect.value
      if (effect.is(externalSearchIndex)) activeIndex = effect.value
      if (effect.is(externalHighlightActive)) highlightActive = effect.value
    }
    if (
      term === value.term &&
      activeIndex === value.activeIndex &&
      highlightActive === value.highlightActive &&
      !tr.docChanged
    )
      return value
    const matches = tr.docChanged || term !== value.term
      ? findSearchMatches(tr.state, term)
      : value.matches
    const result: SearchDecorations = {
      matches,
      decorations: buildSearchDecorations(matches, activeIndex, highlightActive)
    }
    return { term, activeIndex, highlightActive, ...result }
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations)
})

/** Reads layout, so it must never run while CodeMirror is applying an update. */
function topVisibleLine(view: EditorView): number {
  const rect = view.scrollDOM.getBoundingClientRect()
  const height = Math.max(0, rect.top - view.documentTop)
  const block = view.lineBlockAtHeight(height)
  const fraction = block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0
  return view.state.doc.lineAt(block.from).number - 1 + fraction
}

/**
 * Put `line` at the top of the editor viewport.
 *
 * Screen coordinates are the only space both the line block and the scroller agree on, so the
 * distance is measured there and applied to `scrollTop`; the fractional part of `line` moves
 * inside a wrapped line, which keeps the preview mapping continuous instead of stepping.
 */
function scrollLineToTop(view: EditorView, line: number, isCurrent: () => boolean): number {
  const doc = view.state.doc
  const index = Math.min(Math.max(0, Math.floor(line)), doc.lines - 1)
  const fraction = Math.min(Math.max(line - index, 0), 1)
  const scroller = view.scrollDOM
  const readScrollTop = (): number | null => {
    if (!isCurrent() || view.state.doc !== doc) return null
    const block = view.lineBlockAt(doc.line(index + 1).from)
    const delta = view.documentTop + block.top + fraction * block.height - scroller.getBoundingClientRect().top
    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    return Math.min(Math.max(0, scroller.scrollTop + delta), maxScrollTop)
  }
  const applyScrollTop = (next: number | null): void => {
    if (isCurrent() && next !== null && Math.abs(scroller.scrollTop - next) > 1) scroller.scrollTop = next
  }
  // Let CodeMirror resolve offscreen height estimates and scroll anchoring first.
  // Writing scrollTop directly here can be shifted again by its pending layout pass.
  view.dispatch({ effects: EditorView.scrollIntoView(doc.line(index + 1).from, { y: 'start', yMargin: 0 }) })
  return window.requestAnimationFrame(() => {
    if (!isCurrent() || view.state.doc !== doc || !view.dom.isConnected) return
    view.requestMeasure({ key: scrollLineToTop, read: readScrollTop, write: applyScrollTop })
  })
}

function activeElementAcceptsText(): boolean {
  const element = document.activeElement
  if (!(element instanceof HTMLElement)) return false

  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    element.isContentEditable
  )
}

function countIdleStats(state: EditorState): EditorIdleStats {
  const text = state.doc.toString().trim()
  let words = 0
  let tokens = 0
  let insideWord = false

  for (const character of text) {
    tokens += 1
    if (/\s/.test(character)) {
      insideWord = false
    } else if (!insideWord) {
      words += 1
      insideWord = true
    }
  }

  return { length: state.doc.length, lines: state.doc.lines, words, tokens: Math.ceil(tokens / 4) }
}

/** CodeMirror 6 Markdown source editor with theme-aware styling. */
export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor({ documentId, documentIds, value, readOnly, theme, fontSize, searchTerm, activeSearchIndex, highlightActive, headingToReveal, outlineVisible, onSearchMatchCountChange, onChange, onEdits, onIdleStatsChange, onOutlineChange, onBlur, onVisibleLineChange, spellcheck, language, focusMode, typewriterMode, onCaretContextChange, onPasteImages, hidden }, ref): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const stateCacheRef = useRef(new Map<string, EditorState>())
  const activeDocumentIdRef = useRef(documentId)
  const idleStatsTimerRef = useRef<number | null>(null)
  const outlineTimerRef = useRef<number | null>(null)
  const outlineVisibleRef = useRef(outlineVisible)
  outlineVisibleRef.current = outlineVisible
  const themeCompartment = useRef(new Compartment())
  const readOnlyCompartment = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onEditsRef = useRef(onEdits)
  onEditsRef.current = onEdits
  const onBlurRef = useRef(onBlur)
  onBlurRef.current = onBlur
  const onSearchMatchCountChangeRef = useRef(onSearchMatchCountChange)
  onSearchMatchCountChangeRef.current = onSearchMatchCountChange
  const onIdleStatsChangeRef = useRef(onIdleStatsChange)
  onIdleStatsChangeRef.current = onIdleStatsChange
  const onOutlineChangeRef = useRef(onOutlineChange)
  onOutlineChangeRef.current = onOutlineChange
  const onVisibleLineChangeRef = useRef(onVisibleLineChange)
  onVisibleLineChangeRef.current = onVisibleLineChange
  const docChangeListeners = useRef(new Set<() => void>())
  const onPasteImagesRef = useRef(onPasteImages)
  onPasteImagesRef.current = onPasteImages
  const onCaretContextChangeRef = useRef(onCaretContextChange)
  onCaretContextChangeRef.current = onCaretContextChange
  const lastCaretContext = useRef<EditorCaretContext>({ inTable: false, selection: null })
  const typewriterRef = useRef(typewriterMode)
  typewriterRef.current = typewriterMode
  const viewOptionsCompartment = useRef(new Compartment())
  const visibleLineFrame = useRef(0)
  const scrollToLineFrame = useRef(0)
  const scrollSyncGeneration = useRef(0)

  // Deferred to the next frame: the editor refuses layout reads inside an update, and a
  // scroll can fire many times per frame.
  const notifyVisibleLine = useCallback(() => {
    if (visibleLineFrame.current !== 0 || !onVisibleLineChangeRef.current) return
    visibleLineFrame.current = window.requestAnimationFrame(() => {
      visibleLineFrame.current = 0
      const view = viewRef.current
      if (view) onVisibleLineChangeRef.current?.(topVisibleLine(view))
    })
  }, [])

  useImperativeHandle(ref, () => ({
    getContent: () => viewRef.current?.state.doc.toString() ?? value,
    replaceContent: (content: string) => {
      const view = viewRef.current
      if (!view) return
      const current = view.state.doc.toString()
      if (current === content) return
      view.dispatch({ changes: { from: 0, to: current.length, insert: content } })
    },
    getTopVisibleLine: () => {
      const view = viewRef.current
      return view ? topVisibleLine(view) : 0
    },
    isScrolledToBottom: () => {
      const scroller = viewRef.current?.scrollDOM
      if (!scroller) return false
      const maxScrollTop = scroller.scrollHeight - scroller.clientHeight
      return maxScrollTop > 0 && maxScrollTop - scroller.scrollTop <= 2
    },
    scrollToLine: (line: number) => {
      const view = viewRef.current
      if (!view) return
      window.cancelAnimationFrame(scrollToLineFrame.current)
      const generation = ++scrollSyncGeneration.current
      scrollToLineFrame.current = scrollLineToTop(view, line, () => generation === scrollSyncGeneration.current)
    },
    runCommand: (id: string) => {
      const view = viewRef.current
      if (!view) return false
      const done = runEditorCommand(view, id)
      if (done) view.focus()
      return done
    },
    onDocChange: (listener) => {
      docChangeListeners.current.add(listener)
      return () => { docChangeListeners.current.delete(listener) }
    },
    undo: () => (viewRef.current ? undo(viewRef.current) : false),
    redo: () => (viewRef.current ? redo(viewRef.current) : false),
    applyEdit: (edit) => {
      viewRef.current?.dispatch({ changes: edit, userEvent: 'input.resize' })
    },
    insertText: (text: string) => {
      const view = viewRef.current
      if (!view) return
      view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true })
      view.focus()
    },
    getSelectedText: () => {
      const state = viewRef.current?.state
      if (!state) return ''
      return state.selection.ranges.map((range) => state.sliceDoc(range.from, range.to)).join('\n')
    },
    getCaretOffset: () => viewRef.current?.state.selection.main.from ?? 0,
    focus: () => viewRef.current?.focus(),
    forgetDocument: (id: string) => {
      stateCacheRef.current.delete(id)
    },
    cancelScrollSync: () => {
      scrollSyncGeneration.current += 1
      window.cancelAnimationFrame(scrollToLineFrame.current)
    }
  }), [value])

  const createState = (content: string): EditorState => EditorState.create({
    doc: content,
    extensions: [
        lineNumbers(),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        history(),
        EditorState.allowMultipleSelections.of(true),
        drawSelection(),
        rectangularSelection(),
        crosshairCursor(),
        codeFolding(),
        foldGutter(),
        keymap.of([...markdownKeymap, ...foldKeymap, ...defaultKeymap, ...historyKeymap, ...editorSearchKeymap]),
        viewOptionsCompartment.current.of(viewOptions(spellcheck, language, focusMode)),
        markdown({ base: markdownLanguage }),
        indentUnit.of(EDITOR_INDENT_UNIT),
        search(),
        externalSearchHighlight,
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        EditorView.domEventHandlers({
          blur: () => onBlurRef.current(),
          paste: (event, view) => {
            if (view.state.readOnly || !event.clipboardData) return false
            // A screenshot or a copied picture: store it as a file beside the document. Rich text that
            // merely carries a rendering image (Word, spreadsheets) keeps going through the text path.
            const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
            if (images.length > 0) {
              const plain = event.clipboardData.getData('text/plain').trim()
              const htmlText = event.clipboardData.getData('text/html').replace(/<[^>]*>/g, '').trim()
              if (!plain && !htmlText) {
                event.preventDefault()
                onPasteImagesRef.current(images)
                return true
              }
            }
            const clip = { html: event.clipboardData.getData('text/html'), text: event.clipboardData.getData('text/plain') }
            const inCode = view.state.selection.ranges.some((range) => inCodeAt(view.state, range.head))
            const markdown = markdownForPaste(clip, { inCode })
            if (markdown === null) return false
            event.preventDefault()
            view.dispatch(view.state.replaceSelection(markdown), { userEvent: 'input.paste', scrollIntoView: true })
            return true
          }
        }),
        themeCompartment.current.of(theme === 'dark' ? oneDarkProExtensions : lightEditorExtensions),
        EditorView.updateListener.of((update) => {
          const externalSync = update.transactions.some((transaction) => transaction.annotation(externalContentSync))
          if (update.docChanged || update.viewportChanged) notifyVisibleLine()
          if (update.docChanged) docChangeListeners.current.forEach((listener) => listener())
          if (update.selectionSet || update.docChanged) {
            const next: EditorCaretContext = { inTable: isInTable(update.state), selection: selectionStatsOf(update.state) }
            const previous = lastCaretContext.current
            if (next.inTable !== previous.inTable || next.selection?.words !== previous.selection?.words || next.selection?.characters !== previous.selection?.characters) {
              lastCaretContext.current = next
              onCaretContextChangeRef.current(next)
            }
            if (typewriterRef.current && update.view.hasFocus) {
              const view = update.view
              window.requestAnimationFrame(() => {
                if (view.dom.isConnected) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) })
              })
            }
          }
          if (update.docChanged && !externalSync) {
            const stats = { length: update.state.doc.length, lines: update.state.doc.lines }
            measureRendererNextFrame('editor:transaction-to-frame', stats)
            onChangeRef.current(activeDocumentIdRef.current, stats)
            const edits = collectDraftEdits(update.changes)
            if (edits.length > 0) onEditsRef.current(activeDocumentIdRef.current, edits)
            if (idleStatsTimerRef.current !== null) window.clearTimeout(idleStatsTimerRef.current)
            const documentId = activeDocumentIdRef.current
            idleStatsTimerRef.current = window.setTimeout(() => {
              if (activeDocumentIdRef.current !== documentId) return
              onIdleStatsChangeRef.current(documentId, countIdleStats(update.state))
              idleStatsTimerRef.current = null
            }, 350)
            if (outlineVisibleRef.current) {
              if (outlineTimerRef.current !== null) window.clearTimeout(outlineTimerRef.current)
              const documentId = activeDocumentIdRef.current
              outlineTimerRef.current = window.setTimeout(() => {
                if (activeDocumentIdRef.current === documentId) {
                  onOutlineChangeRef.current(documentId, extractMarkdownOutline(update.state.doc.toString()))
                }
                outlineTimerRef.current = null
              }, 150)
            }
          }
          if (update.docChanged || update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(externalSearchTerm)))) {
            onSearchMatchCountChangeRef.current(update.state.field(externalSearchHighlight).matches.length)
          }
        })
    ]
  })

  // Create the editor once.
  useEffect(() => {
    if (!hostRef.current) return
    const state = createState(value)
    const view = new EditorView({ state, parent: hostRef.current })
    viewRef.current = view
    stateCacheRef.current.set(documentId, state)
    return () => {
      if (idleStatsTimerRef.current !== null) window.clearTimeout(idleStatsTimerRef.current)
      if (outlineTimerRef.current !== null) window.clearTimeout(outlineTimerRef.current)
      if (visibleLineFrame.current !== 0) window.cancelAnimationFrame(visibleLineFrame.current)
      window.cancelAnimationFrame(scrollToLineFrame.current)
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Scroll does not bubble, so it is observed on the scroller CodeMirror owns.
  useEffect(() => {
    const scroller = viewRef.current?.scrollDOM
    if (!scroller) return
    scroller.addEventListener('scroll', notifyVisibleLine, { passive: true })
    return () => scroller.removeEventListener('scroll', notifyVisibleLine)
  }, [notifyVisibleLine])

  // Keep one CodeMirror state per tab. State carries history, selection and
  // cursor, so moving between tabs does not replay another tab's editor state.
  useEffect(() => {
    const view = viewRef.current
    if (!view || activeDocumentIdRef.current === documentId) return
    const previousDocumentId = activeDocumentIdRef.current
    // The 350ms idle-stats timer (see the updateListener above) aborts once the active
    // document has moved on, so a tab switch right after typing must flush the stats for
    // the tab being left, or its status bar keeps showing the count from before the last edit.
    if (idleStatsTimerRef.current !== null) {
      window.clearTimeout(idleStatsTimerRef.current)
      idleStatsTimerRef.current = null
      onIdleStatsChangeRef.current(previousDocumentId, countIdleStats(view.state))
    }
    stateCacheRef.current.set(previousDocumentId, view.state)
    const cached = stateCacheRef.current.get(documentId)
    view.setState(cached ?? createState(value))
    activeDocumentIdRef.current = documentId
  }, [documentId])

  useEffect(() => {
    const openDocuments = new Set(documentIds)
    for (const id of stateCacheRef.current.keys()) {
      if (!openDocuments.has(id)) stateCacheRef.current.delete(id)
    }
  }, [documentIds])

  useEffect(() => {
    if (!outlineVisible) return
    const view = viewRef.current
    if (!view) return
    onOutlineChangeRef.current(documentId, extractMarkdownOutline(view.state.doc.toString()))
  }, [documentId, outlineVisible])

  // Sync external content changes (e.g. a newly opened file) into the editor.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        annotations: externalContentSync.of(true)
      })
    }
  }, [value])

  // Font size comes from CSS, so CodeMirror has to re-measure line heights itself.
  useEffect(() => {
    viewRef.current?.requestMeasure()
  }, [fontSize])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: viewOptionsCompartment.current.reconfigure(viewOptions(spellcheck, language, focusMode)) })
  }, [spellcheck, language, focusMode])

  // Reconfigure only the theme when it changes.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.current.reconfigure(theme === 'dark' ? oneDarkProExtensions : lightEditorExtensions)
    })
  }, [theme])

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly))
    })
  }, [readOnly])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const term = searchTerm.trim()
    const effects = [
      externalSearchTerm.of(searchTerm),
      externalSearchIndex.of(activeSearchIndex),
      externalHighlightActive.of(highlightActive)
    ]

    if (!term) {
      view.dispatch({ effects })
      return
    }

    view.dispatch({ effects })
    const selected = view.state.field(externalSearchHighlight).matches[activeSearchIndex ?? 0]

    if (!selected) {
      return
    }

    const selection = { anchor: selected.from }
    view.dispatch({
      selection,
      effects: EditorView.scrollIntoView(selected.from, { y: 'center' }),
      userEvent: 'select.search'
    })
    if (!activeElementAcceptsText()) view.focus()
  }, [activeSearchIndex, documentId, searchTerm, highlightActive])

  useEffect(() => {
    const view = viewRef.current
    if (!view || !headingToReveal) return
    const position = view.state.doc.line(Math.min(headingToReveal.line + 1, view.state.doc.lines)).from
    view.dispatch({
      selection: { anchor: position },
      // Top, not centre: it matches where the preview puts a heading picked from the outline,
      // and it is the line the live preview follows.
      effects: EditorView.scrollIntoView(position, { y: 'start' }),
      userEvent: 'select.outline'
    })
    view.focus()
  }, [headingToReveal])

  return <div className="editor-pane pane" hidden={hidden} ref={hostRef} style={{ '--editor-font-size': `${fontSize}px` } as CSSProperties} />
})

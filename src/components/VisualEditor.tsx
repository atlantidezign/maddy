import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Theme } from '@/shared'
import type { EditorHandle } from './Editor'
import { BlockView } from './visual/BlockView'
import { RichBlockEditor } from './visual/RichBlockEditor'
import { SourceBlockEditor } from './visual/SourceBlockEditor'
import { FrontMatterEditor } from './visual/FrontMatterEditor'
import { parseFrontMatterForm } from '../lib/frontMatterForm'
import { TableGridEditor } from './visual/TableGridEditor'
import { activatePreviewSearchMatch, clearPreviewSearchHighlights, highlightPreviewSearchMatches } from '../lib/previewSearch'
import { createCaseInsensitiveMatcher } from '../lib/search'
import { resizeImageByIndex } from '../lib/imageTools'
import { applyBlockCommand } from '../lib/blockCommands'
import { canEditVisually } from '../lib/blockEditing'
import { deleteColumn, deleteRow, emptyTable, insertColumn, insertRow, parseTable, serializeTable, setAlign, type Align } from '../lib/markdownTables'
import { insertBlockAfter, minimalEdit, moveBlock, referenceDefinitions, removeBlock, replaceBlock, splitSourceBlocks, type SourceBlock } from '../lib/sourceBlocks'

interface VisualEditorProps {
  documentId: string
  documentPath: string | null
  /** The document text as the app last saw it; a change means the source moved under us. */
  value: string
  editor: RefObject<EditorHandle | null>
  readOnly: boolean
  theme: Theme
  fontFamily: string
  fontSize: number
  lineHeight: number
  readingWidth: number
  headingToReveal: { line: number; request: number } | null
  searchTerm: string
  activeSearchIndex: number | null
  /** Called while the view scrolls, with the source line at the top (drives the split preview). */
  onVisibleLineChange?: (line: number) => void
  focusMode: boolean
  typewriterMode: boolean
  onOpenLinkedDocument: (fileUrl: string) => void
  onOpenLocalPath: (fileUrl: string) => void
}

export interface VisualEditorHandle {
  /** Formatting commands while a block is edited as rich text; false when none is open. */
  runCommand: (id: string) => boolean
  /** Adds a block (e.g. a pasted or dropped image) after the selected block, or at the end. */
  insertBlockMarkdown: (text: string) => void
  focus: () => void
  /** Zero-based source line at the top of the viewport (fractional inside a block). */
  getTopVisibleLine: () => number
  /** Scroll so source `line` sits at the top of the viewport. */
  scrollToLine: (line: number) => void
  isScrolledToBottom: () => boolean
  cancelScrollSync: () => void
}

type InsertKind = 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'bullet' | 'ordered' | 'tasks' | 'quote' | 'table' | 'code' | 'mermaid' | 'math' | 'rule' | 'html' | 'image'

const TEMPLATES: Record<InsertKind, () => string> = {
  paragraph: () => 'Text',
  heading1: () => '# Heading',
  heading2: () => '## Heading',
  heading3: () => '### Heading',
  bullet: () => '- Item',
  ordered: () => '1. Item',
  tasks: () => '- [ ] Task',
  quote: () => '> Quote',
  table: () => serializeTable(emptyTable(3, 2)).join('\n'),
  code: () => '```\ncode\n```',
  mermaid: () => '```mermaid\ngraph TD\n  A[Start] --> B[End]\n```',
  math: () => '$$\nE = mc^2\n$$',
  rule: () => '---',
  html: () => '<div>\n  \n</div>',
  image: () => '![](path/to/image.png)'
}
const INSERT_ORDER: InsertKind[] = ['paragraph', 'heading1', 'heading2', 'heading3', 'bullet', 'ordered', 'tasks', 'quote', 'table', 'code', 'mermaid', 'math', 'image', 'html', 'rule']

const TEXT_KINDS = new Set(['heading', 'paragraph', 'bullet', 'ordered', 'quote'])

function toggleTask(text: string, index: number): string {
  let seen = -1
  return text.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/gm, (match, prefix: string, mark: string) => {
    seen += 1
    return seen === index ? `${prefix}[${mark === ' ' ? 'x' : ' '}]` : match
  })
}

/**
 * The Visual editor: the document drawn like the preview, one block at a time. Double-click a
 * block to edit it (rich text, a table grid, or a clean source box for blocks that have no
 * faithful visual form). Only the edited block's text is written back, so everything else in the
 * file stays byte for byte as it was. The CodeMirror editor underneath remains the document model.
 */
export const VisualEditor = forwardRef<VisualEditorHandle, VisualEditorProps>(function VisualEditor(props, ref): JSX.Element {
  const { documentId, documentPath, value, editor, readOnly, theme, headingToReveal } = props
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<string>(() => editor.current?.getContent() ?? value)
  const [editing, setEditing] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const sourceRef = useRef(source)
  sourceRef.current = source
  const richEditingRef = useRef(false)
  const [sourceOnly, setSourceOnly] = useState<number | null>(null)
  const richCommands = useRef<((id: string) => boolean) | null>(null)

  const refresh = useCallback(() => {
    const next = editor.current?.getContent()
    if (next !== undefined && next !== sourceRef.current) setSource(next)
  }, [editor])

  useEffect(() => {
    setEditing(null)
    setSelected(null)
    setMenuFor(null)
    refresh()
  }, [documentId, refresh])
  useEffect(() => { refresh() }, [value, refresh])
  useEffect(() => editor.current?.onDocChange(refresh), [editor, refresh, documentId])

  const blocks = useMemo(() => splitSourceBlocks(source), [source])
  const definitions = useMemo(() => referenceDefinitions(blocks), [blocks])
  const visuallyEditable = useMemo(() => new Map<number, boolean>(), [blocks])

  const canEditText = (block: SourceBlock, index: number): boolean => {
    if (!TEXT_KINDS.has(block.kind)) return false
    let ok = visuallyEditable.get(index)
    if (ok === undefined) {
      ok = canEditVisually(block.text, definitions.links, documentPath)
      visuallyEditable.set(index, ok)
    }
    return ok
  }

  /** Writes a new source into the document model as one minimal, undoable edit. */
  const applySource = useCallback((next: string): void => {
    const handle = editor.current
    if (!handle) return
    const edit = minimalEdit(handle.getContent(), next)
    if (!edit) return
    handle.applyEdit(edit)
    setSource(handle.getContent())
  }, [editor])

  const commit = (block: SourceBlock, text: string): void => {
    setEditing(null)
    setSourceOnly(null)
    richEditingRef.current = false
    if (text !== block.text) applySource(replaceBlock(sourceRef.current, block, text))
  }

  const insertAfter = (index: number | null, kind: InsertKind): void => {
    const current = sourceRef.current
    const currentBlocks = splitSourceBlocks(current)
    const anchor = index === null ? null : currentBlocks[index] ?? null
    const text = TEMPLATES[kind]()
    const next = index === -1 ? insertBlockAfter(current, null, text) : insertBlockAfter(current, anchor ?? currentBlocks[currentBlocks.length - 1] ?? null, text)
    applySource(next)
    // Open the new block for editing straight away.
    const fresh = splitSourceBlocks(editor.current?.getContent() ?? next)
    const position = index === -1 ? 0 : (anchor ? currentBlocks.indexOf(anchor) + 1 : fresh.length - 1)
    if (kind !== 'rule') setEditing(position)
    setSelected(position)
    setMenuFor(null)
  }

  const remove = (index: number): void => {
    const block = blocks[index]
    if (!block) return
    setEditing(null)
    applySource(removeBlock(sourceRef.current, block))
    setSelected(null)
  }

  const move = (index: number, direction: -1 | 1): void => {
    const next = moveBlock(sourceRef.current, blocks, index, direction)
    if (next === null) return
    setEditing(null)
    applySource(next)
    setSelected(index + direction)
  }

  useImperativeHandle(ref, () => ({
    runCommand: (id: string) => {
      if (readOnly) return false
      if (richCommands.current?.(id)) return true
      if (editing !== null) return false
      const current = sourceRef.current
      const currentBlocks = splitSourceBlocks(current)
      const place = selected !== null && currentBlocks[selected] ? selected : currentBlocks.length - 1
      const insertKinds: Record<string, InsertKind> = { 'format.rule': 'rule', 'format.image': 'image', 'table.insert': 'table', 'format.codeBlock': 'code' }
      if (id === 'format.frontMatter') {
        if (currentBlocks[0]?.kind === 'frontmatter') return false
        applySource(`---\ntitle: \n---\n\n${current}`)
        setEditing(0)
        return true
      }
      const block = currentBlocks[place]
      if (block && id !== 'format.rule' && id !== 'format.image' && id !== 'table.insert') {
        const next = applyBlockCommand(id, block.text, block.kind)
        if (next !== null && !(id === 'format.codeBlock' && !TEXT_KINDS.has(block.kind))) {
          if (next !== block.text) applySource(replaceBlock(current, block, next))
          return true
        }
      }
      if (id.startsWith('image.width')) {
        // On the selected block: its first image gets the width (the others keep theirs).
        if (!block) return false
        const width = id === 'image.width25' ? 25 : id === 'image.width50' ? 50 : id === 'image.width75' ? 75 : null
        const edit = resizeImageByIndex(block.text, 0, width)
        if (!edit) return false
        applySource(replaceBlock(current, block, block.text.slice(0, edit.from) + edit.insert + block.text.slice(edit.to)))
        return true
      }
      if (id.startsWith('table.') && id !== 'table.insert') {
        // On a selected table the palette acts on the whole table: rows and columns are added or
        // removed at the end, alignment applies to every column. The grid editor does cell-level work.
        if (!block || block.kind !== 'table') return false
        const model = parseTable(block.text.split(/\r?\n/))
        const last = model.rows.length - 1
        const lastColumn = model.aligns.length - 1
        let next: ReturnType<typeof parseTable> | null = model
        if (id === 'table.rowAbove' || id === 'table.rowBelow') next = insertRow(model, model.rows.length)
        else if (id === 'table.columnLeft' || id === 'table.columnRight') next = insertColumn(model, lastColumn + 1)
        else if (id === 'table.deleteRow') next = deleteRow(model, last)
        else if (id === 'table.deleteColumn') next = deleteColumn(model, lastColumn)
        else if (/^table\.align/.test(id)) {
          const align: Align = id === 'table.alignLeft' ? 'left' : id === 'table.alignCenter' ? 'center' : 'right'
          next = model.aligns.reduce((m, _a, column) => setAlign(m, column, align), model)
        }
        if (!next) return false
        const newline = block.text.includes('\r\n') ? '\r\n' : '\n'
        applySource(replaceBlock(current, block, serializeTable(next).join(newline)))
        return true
      }
      const kind = insertKinds[id]
      if (kind) { insertAfter(place < 0 ? -1 : place, kind); return true }
      return false
    },
    insertBlockMarkdown: (text: string) => {
      const current = sourceRef.current
      const currentBlocks = splitSourceBlocks(current)
      const anchor = selected !== null ? currentBlocks[selected] : currentBlocks[currentBlocks.length - 1]
      applySource(insertBlockAfter(current, anchor ?? null, text))
    },
    focus: () => rootRef.current?.focus(),
    getTopVisibleLine: () => topLine(),
    scrollToLine: (line: number) => {
      const root = rootRef.current
      if (!root) return
      const current = splitSourceBlocks(sourceRef.current)
      const index = current.findIndex((block) => line >= block.lineFrom && line < block.lineTo)
      const block = current[index < 0 ? current.length - 1 : index]
      const holder = block && root.querySelector<HTMLElement>(`[data-block-index="${index < 0 ? current.length - 1 : index}"]`)
      if (!block || !holder) return
      const span = Math.max(1, block.lineTo - block.lineFrom)
      const fraction = index < 0 ? 1 : Math.min(1, Math.max(0, (line - block.lineFrom) / span))
      const top = holder.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop + fraction * holder.offsetHeight
      programmaticScroll.current = true
      root.scrollTop = top
    },
    isScrolledToBottom: () => {
      const root = rootRef.current
      return !!root && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
    },
    cancelScrollSync: () => { programmaticScroll.current = false }
  }))

  // Search: highlight matches in the drawn blocks and bring the active one (as found in the
  // source by the editor underneath) into view.
  const columnRef = useRef<HTMLDivElement>(null)
  const { searchTerm, activeSearchIndex } = props
  useEffect(() => {
    const column = columnRef.current
    if (!column) return
    const term = searchTerm.trim()
    const views = (): HTMLElement[] => Array.from(column.querySelectorAll<HTMLElement>('.vblock:not(.vblock--editing) .vblock__view'))
    let timer = 0
    const paint = (): void => {
      observer.disconnect()
      for (const view of views()) {
        if (term) highlightPreviewSearchMatches(view, term, 2000)
        else clearPreviewSearchHighlights(view)
      }
      observer.observe(column, { childList: true, subtree: true })
    }
    const observer = new MutationObserver(() => { window.clearTimeout(timer); timer = window.setTimeout(paint, 120) })
    paint()
    return () => { window.clearTimeout(timer); observer.disconnect(); views().forEach(clearPreviewSearchHighlights) }
  }, [searchTerm, source])

  useEffect(() => {
    const term = searchTerm.trim()
    if (!term || activeSearchIndex === null) return
    const handle = editor.current
    if (!handle) return
    const offset = handle.getCaretOffset()
    const index = blocks.findIndex((block) => offset >= block.from && offset <= block.to)
    if (index < 0) return
    const matcher = createCaseInsensitiveMatcher(term)
    let before = 0
    if (matcher) {
      const text = blocks[index].text
      const limit = offset - blocks[index].from
      for (let at = matcher.findNext(text, 0); at >= 0 && at < limit; at = matcher.findNext(text, at + 1)) before += 1
    }
    const holder = columnRef.current?.querySelector<HTMLElement>(`[data-block-index="${index}"]`)
    if (!holder) return
    const run = (): void => {
      const view = holder.querySelector<HTMLElement>('.vblock__view')
      const target = view ? (activatePreviewSearchMatch(view, before) ?? holder) : holder
      target.scrollIntoView({ block: 'center', behavior: 'auto' })
    }
    holder.scrollIntoView({ block: 'center', behavior: 'auto' })
    const timer = window.setTimeout(run, 200)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSearchIndex])

  // Scroll position as a source line, so the split preview can follow along.
  const programmaticScroll = useRef(false)
  const topLine = (): number => {
    const root = rootRef.current
    if (!root) return 0
    const rootTop = root.getBoundingClientRect().top
    for (const holder of Array.from(root.querySelectorAll<HTMLElement>('[data-block-index]'))) {
      const rect = holder.getBoundingClientRect()
      if (rect.bottom <= rootTop + 1) continue
      const block = blocksRef.current[Number(holder.dataset.blockIndex)]
      if (!block) return 0
      const fraction = rect.height > 0 ? Math.min(1, Math.max(0, (rootTop - rect.top) / rect.height)) : 0
      return block.lineFrom + fraction * Math.max(1, block.lineTo - block.lineFrom)
    }
    return 0
  }
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks
  const onScroll = (): void => {
    if (programmaticScroll.current) { programmaticScroll.current = false; return }
    props.onVisibleLineChange?.(topLine())
  }

  // Typewriter mode: the block being worked on stays in the middle of the view.
  useEffect(() => {
    if (!props.typewriterMode) return
    const active = editing ?? selected
    if (active === null) return
    columnRef.current?.querySelector<HTMLElement>(`[data-block-index="${active}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, selected, props.typewriterMode])

  // Outline clicks: bring the block that holds the heading into view.
  useEffect(() => {
    if (!headingToReveal) return
    const index = blocks.findIndex((block) => headingToReveal.line >= block.lineFrom && headingToReveal.line < block.lineTo)
    if (index < 0) return
    rootRef.current?.querySelector<HTMLElement>(`[data-block-index="${index}"]`)?.scrollIntoView({ block: 'start', behavior: 'auto' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headingToReveal])

  const onClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement
    const holder = target.closest<HTMLElement>('[data-block-index]')
    if (holder) setSelected(Number(holder.dataset.blockIndex))
    if (target.closest('.vedit')) return
    const checkbox = target.closest<HTMLInputElement>('input[type="checkbox"]')
    if (checkbox && holder && !readOnly) {
      const index = Number(holder.dataset.blockIndex)
      const block = blocks[index]
      if (block) {
        event.preventDefault()
        const boxes = Array.from(holder.querySelectorAll('input[type="checkbox"]'))
        applySource(replaceBlock(sourceRef.current, block, toggleTask(block.text, boxes.indexOf(checkbox))))
      }
      return
    }
    const anchor = target.closest('a')
    if (!anchor) return
    const href = anchor.getAttribute('href') ?? ''
    if (href.startsWith('#')) {
      event.preventDefault()
      const id = decodeURIComponent(href.slice(1))
      rootRef.current?.querySelector<HTMLElement>(`[id="${id.replace(/"/g, '')}"]`)?.scrollIntoView({ block: 'start' })
    } else if (/^file:/i.test(href)) {
      event.preventDefault()
      if (/\.(md|markdown|mdown|mkd|txt)$/i.test(href.split('#')[0].split('?')[0])) props.onOpenLinkedDocument(href)
      else props.onOpenLocalPath(href)
    }
  }

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (readOnly) return
    const holder = (event.target as HTMLElement).closest<HTMLElement>('[data-block-index]')
    if (!holder || (event.target as HTMLElement).closest('.vedit, input, a')) return
    const index = Number(holder.dataset.blockIndex)
    const block = blocks[index]
    if (block && block.kind !== 'rule') setEditing(index)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (editing !== null || readOnly) return
    const mod = event.ctrlKey || event.metaKey
    if (mod && !event.altKey && (event.key === 'z' || event.key === 'y' || event.key === 'Z')) {
      event.preventDefault()
      if (event.key === 'y' || event.shiftKey) editor.current?.redo()
      else editor.current?.undo()
      refresh()
    } else if (event.key === 'Enter' && selected !== null && event.target === rootRef.current) {
      const block = blocks[selected]
      if (block && block.kind !== 'rule') setEditing(selected)
    }
  }

  const style = {
    fontFamily: props.fontFamily,
    fontSize: `${props.fontSize}px`,
    lineHeight: props.lineHeight,
    '--reading-width': `${props.readingWidth}%`
  } as CSSProperties

  const renderEditor = (block: SourceBlock, index: number): JSX.Element => {
    const cancel = (): void => { setEditing(null); setSourceOnly(null); richEditingRef.current = false }
    if (block.kind === 'frontmatter' && sourceOnly !== index) {
      const form = parseFrontMatterForm(block.text)
      if (form) return <FrontMatterEditor initial={block.text} form={form} onCommit={(text) => commit(block, text)} onCancel={cancel} onEditSource={() => { setEditing(index); setSourceOnly(index) }} />
    }
    if (block.kind === 'table') return <TableGridEditor initial={block.text} onCommit={(text) => commit(block, text)} onCancel={cancel} />
    if (canEditText(block, index)) {
      richEditingRef.current = true
      return <RichBlockEditor initial={block.text} definitions={definitions.links} documentId={documentId} commandsRef={richCommands} onCommit={(text) => commit(block, text)} onCancel={cancel} />
    }
    return (
      <SourceBlockEditor
        block={block}
        definitions={definitions}
        documentId={documentId}
        documentPath={documentPath}
        theme={theme}
        fallback={TEXT_KINDS.has(block.kind)}
        onCommit={(text) => commit(block, text)}
        onCancel={cancel}
      />
    )
  }

  const menu = (index: number): JSX.Element => (
    <div className="vmenu" role="menu" onMouseLeave={() => setMenuFor(null)}>
      {INSERT_ORDER.map((kind) => (
        <button key={kind} type="button" role="menuitem" onClick={() => insertAfter(index, kind)}>
          {t(`visual.insert.${kind}`)}
        </button>
      ))}
    </div>
  )

  // The block list is rebuilt only when something it shows changes, so scrolling a long document
  // (which updates the app's outline state) does not re-render thousands of blocks.
  /* eslint-disable react-hooks/exhaustive-deps */
  const renderedBlocks = useMemo(() => (
blocks.map((block, index) => (
        <div
          key={`${index}:${block.kind}`}
          data-block-index={index}
          className={`vblock vblock--${block.kind} ${selected === index ? 'vblock--selected' : ''} ${editing === index ? 'vblock--editing' : ''}`}
        >
          {!readOnly && editing !== index && (
            <div className="vblock__gutter" onMouseDown={(event) => event.preventDefault()}>
              <button type="button" title={t('visual.addBlock')} aria-label={t('visual.addBlock')} onClick={() => setMenuFor(menuFor === index ? null : index)}>+</button>
              <button type="button" title={t('visual.removeBlock')} aria-label={t('visual.removeBlock')} onClick={() => remove(index)}>−</button>
              <button type="button" title={t('visual.moveUp')} aria-label={t('visual.moveUp')} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
              <button type="button" title={t('visual.moveDown')} aria-label={t('visual.moveDown')} disabled={index === blocks.length - 1} onClick={() => move(index, 1)}>↓</button>
              {menuFor === index && menu(index)}
            </div>
          )}
          {editing === index ? renderEditor(block, index) : (
            <>
              {(block.kind === 'html' || block.kind === 'mermaid' || block.kind === 'math' || block.kind === 'frontmatter' || block.kind === 'other') && (
                <span className="vblock__tag">{t(`visual.kind.${block.kind}`)}</span>
              )}
              <BlockView text={block.text} kind={block.kind} definitions={definitions} documentId={documentId} documentPath={documentPath} theme={theme} />
            </>
          )}
        </div>
      ))
  ), [blocks, definitions, selected, editing, menuFor, sourceOnly, readOnly, documentId, documentPath, theme, t])
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    <div
      ref={rootRef}
      className={`visual-editor ${props.focusMode ? 'visual-editor--focus' : ''}`}
      tabIndex={0}
      onClick={onClick}
      onScroll={onScroll}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    >
      <div ref={columnRef} className="visual-editor__column markdown-body" style={style}>
      {blocks.length === 0 && (
        <div className="vempty">
          <p>{t('visual.empty')}</p>
          {!readOnly && (
            <div className="vempty__menu">{INSERT_ORDER.slice(0, 9).map((kind) => (
              <button key={kind} type="button" onClick={() => insertAfter(-1, kind)}>{t(`visual.insert.${kind}`)}</button>
            ))}</div>
          )}
        </div>
      )}
      {renderedBlocks}
      </div>
    </div>
  )
})

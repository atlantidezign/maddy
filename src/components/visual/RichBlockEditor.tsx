import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { baseKeymap, setBlockType, toggleMark, wrapIn, lift } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import type { Node as PMNode } from 'prosemirror-model'
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import { EditorState, type Command } from 'prosemirror-state'
import { EditorView, type NodeViewConstructor } from 'prosemirror-view'
import { blockSchema, parseBlock, serializeBlock } from '../../lib/blockEditing'
import { resolveLocalImage } from '../../lib/assetClient'
import { ASSET_STATE_ATTR, MISSING_IMAGE, classifyImageSource } from '../../lib/localImages'

interface RichBlockEditorProps {
  initial: string
  /** The document's link definitions, so reference links open as ordinary links. */
  definitions: string
  documentId: string
  /** Receives a function that runs palette formatting commands inside this block. */
  commandsRef?: MutableRefObject<((id: string) => boolean) | null>
  onCommit: (markdown: string) => void
  onCancel: () => void
}

const { nodes, marks } = blockSchema

function inAncestor(state: EditorState, name: string): boolean {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === name) return true
  return false
}

const toggleList = (listType: typeof nodes.bullet_list): Command => (state, dispatch, view) => {
  if (inAncestor(state, listType.name)) return liftListItem(nodes.list_item)(state, dispatch)
  return wrapInList(listType)(state, dispatch, view)
}
const toggleQuote: Command = (state, dispatch) =>
  inAncestor(state, 'blockquote') ? lift(state, dispatch) : wrapIn(nodes.blockquote)(state, dispatch)

const hardBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView())
  return true
}

function imageView(documentId: string): NodeViewConstructor {
  return (node: PMNode) => {
    const img = document.createElement('img')
    img.className = 'vrich__image'
    img.alt = String(node.attrs.alt ?? '')
    const src = String(node.attrs.src ?? '')
    if (classifyImageSource(src) === 'local') {
      let reference = src
      try { reference = decodeURI(src) } catch { /* keep */ }
      img.setAttribute(ASSET_STATE_ATTR, 'pending')
      void resolveLocalImage(documentId, reference).then((result) => {
        if (result.ok) { img.src = result.url; img.setAttribute(ASSET_STATE_ATTR, 'loaded') }
        else { img.src = MISSING_IMAGE; img.setAttribute(ASSET_STATE_ATTR, 'missing') }
      })
    } else if (/^(?:https?:|data:image\/)/i.test(src)) {
      img.src = src
    } else {
      img.src = MISSING_IMAGE
    }
    return { dom: img }
  }
}

/** One block edited as rich text: no Markdown syntax on screen; on commit only this block is rewritten. */
export function RichBlockEditor({ initial, definitions, documentId, commandsRef, onCommit, onCancel }: RichBlockEditorProps): JSX.Element {
  const { t } = useTranslation()
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const rules = [
      textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, (match) => ({ level: match[1].length })),
      wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, nodes.ordered_list, (match) => ({ order: +match[1] })),
      wrappingInputRule(/^\s*>\s$/, nodes.blockquote)
    ] as InputRule[]
    const view = new EditorView(host, {
      state: EditorState.create({
        doc: parseBlock(initial, definitions),
        plugins: [
          history(),
          inputRules({ rules }),
          keymap({
            'Mod-z': undo,
            'Mod-y': redo,
            'Shift-Mod-z': redo,
            'Mod-b': toggleMark(marks.strong),
            'Mod-i': toggleMark(marks.em),
            'Shift-Mod-x': toggleMark(marks.strikethrough),
            'Mod-`': toggleMark(marks.code),
            Enter: splitListItem(nodes.list_item),
            'Shift-Enter': hardBreak,
            Tab: sinkListItem(nodes.list_item),
            'Shift-Tab': liftListItem(nodes.list_item)
          }),
          keymap(baseKeymap)
        ]
      }),
      nodeViews: { image: imageView(documentId) },
      attributes: { class: 'vrich markdown-body', spellcheck: 'true' }
    })
    viewRef.current = view
    view.focus()
    if (commandsRef) {
      const table: Record<string, Command> = {
        'format.bold': toggleMark(marks.strong),
        'format.italic': toggleMark(marks.em),
        'format.strike': toggleMark(marks.strikethrough),
        'format.inlineCode': toggleMark(marks.code),
        'format.heading1': setBlockType(nodes.heading, { level: 1 }),
        'format.heading2': setBlockType(nodes.heading, { level: 2 }),
        'format.heading3': setBlockType(nodes.heading, { level: 3 }),
        'format.bulletList': toggleList(nodes.bullet_list),
        'format.numberedList': toggleList(nodes.ordered_list),
        'format.quote': toggleQuote
      }
      commandsRef.current = (id) => {
        const command = table[id]
        if (!command) {
          if (id !== 'format.link') return false
          setLinkOpen(true)
          return true
        }
        command(view.state, view.dispatch, view)
        view.focus()
        return true
      }
    }
    return () => {
      if (commandsRef) commandsRef.current = null
      view.destroy()
      viewRef.current = null
    }
    // The initial text is read once: the block owns its content while it is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const run = (command: Command): void => {
    const view = viewRef.current
    if (!view) return
    command(view.state, view.dispatch, view)
    view.focus()
  }

  const finish = (): void => {
    const view = viewRef.current
    if (!view) return
    commitRef.current(serializeBlock(view.state.doc))
  }

  const applyLink = (): void => {
    const view = viewRef.current
    if (!view) return
    const href = linkUrl.trim()
    setLinkOpen(false)
    setLinkUrl('')
    const { from, to, empty } = view.state.selection
    if (!href) { view.focus(); return }
    const mark = marks.link.create({ href })
    if (empty) {
      view.dispatch(view.state.tr.replaceSelectionWith(blockSchema.text(href, [mark])))
    } else {
      view.dispatch(view.state.tr.addMark(from, to, mark))
    }
    view.focus()
  }

  return (
    <div
      className="vedit"
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelRef.current() }
        else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); finish() }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish()
      }}
    >
      <div className="vedit__bar" role="toolbar" onMouseDown={(event) => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault() }}>
        <button type="button" title={t('visual.tool.bold')} onClick={() => run(toggleMark(marks.strong))}><b>B</b></button>
        <button type="button" title={t('visual.tool.italic')} onClick={() => run(toggleMark(marks.em))}><i>I</i></button>
        <button type="button" title={t('visual.tool.strike')} onClick={() => run(toggleMark(marks.strikethrough))}><s>S</s></button>
        <button type="button" title={t('visual.tool.code')} onClick={() => run(toggleMark(marks.code))}>{'</>'}</button>
        <button type="button" title={t('visual.tool.link')} onClick={() => setLinkOpen((open) => !open)}>🔗</button>
        <span className="vedit__sep" />
        <button type="button" title={t('visual.tool.paragraph')} onClick={() => run(setBlockType(nodes.paragraph))}>¶</button>
        <button type="button" title={t('visual.tool.h1')} onClick={() => run(setBlockType(nodes.heading, { level: 1 }))}>H1</button>
        <button type="button" title={t('visual.tool.h2')} onClick={() => run(setBlockType(nodes.heading, { level: 2 }))}>H2</button>
        <button type="button" title={t('visual.tool.h3')} onClick={() => run(setBlockType(nodes.heading, { level: 3 }))}>H3</button>
        <span className="vedit__sep" />
        <button type="button" title={t('visual.tool.bullet')} onClick={() => run(toggleList(nodes.bullet_list))}>•</button>
        <button type="button" title={t('visual.tool.ordered')} onClick={() => run(toggleList(nodes.ordered_list))}>1.</button>
        <button type="button" title={t('visual.tool.quote')} onClick={() => run(toggleQuote)}>❝</button>
        <span className="vedit__spacer" />
        <button type="button" className="vedit__done" onClick={finish}>{t('visual.done')}</button>
        <button type="button" onClick={() => cancelRef.current()}>{t('visual.cancel')}</button>
      </div>
      {linkOpen && (
        <div className="vedit__link">
          <input
            autoFocus
            value={linkUrl}
            placeholder="https://…"
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyLink() } }}
          />
          <button type="button" onClick={applyLink}>{t('visual.tool.linkApply')}</button>
        </div>
      )}
      <div ref={hostRef} className="vedit__host" />
    </div>
  )
}

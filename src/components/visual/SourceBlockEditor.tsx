import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Theme } from '@/shared'
import { unwrapBlock, wrapBlock, type SourceBlock } from '../../lib/sourceBlocks'
import { BlockView } from './BlockView'

interface SourceBlockEditorProps {
  block: SourceBlock
  definitions: { links: string; footnotes: string }
  documentId: string
  documentPath: string | null
  theme: Theme
  /** Why this block is edited as source (text blocks that cannot be edited visually without losing meaning). */
  fallback: boolean
  onCommit: (text: string) => void
  onCancel: () => void
}

/**
 * A block that has no faithful visual form (HTML, Mermaid, formulas, code, front matter, task
 * lists, link definitions): edited as its own clean source, with a live rendering beneath when there is one.
 */
export function SourceBlockEditor({ block, definitions, documentId, documentPath, theme, fallback, onCommit, onCancel }: SourceBlockEditorProps): JSX.Element {
  const { t } = useTranslation()
  const frame = unwrapBlock(block)
  const newline = block.text.includes('\r\n') ? '\r\n' : '\n'
  const [draft, setDraft] = useState(frame ? frame.inner : block.text)
  const [lang, setLang] = useState(frame && (block.kind === 'code' || block.kind === 'mermaid') ? frame.head.replace(/^\s{0,3}(?:`{3,}|~{3,})/, '').trim() : '')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const committed = useRef(false)

  const compose = (): string => {
    if (!frame) return draft
    if (block.kind === 'code' || block.kind === 'mermaid') {
      const fence = /^(\s{0,3})(`{3,}|~{3,})/.exec(frame.head)
      const head = fence ? `${fence[1]}${fence[2]}${lang}` : frame.head
      return wrapBlock({ ...frame, head }, draft, newline)
    }
    return wrapBlock(frame, draft, newline)
  }

  const finish = (): void => {
    if (committed.current) return
    committed.current = true
    onCommit(compose())
  }

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [])

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight + 2, 640)}px`
  }, [draft])

  const label = t(fallback ? 'visual.kind.markdown' : `visual.kind.${block.kind}`)
  const hasLiveView = block.kind === 'mermaid' || block.kind === 'math' || block.kind === 'code' || block.kind === 'html' || block.kind === 'tasks'

  return (
    <div
      className="vedit vedit--source"
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); committed.current = true; onCancel() }
        else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); finish() }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish()
      }}
    >
      <div className="vedit__bar">
        <span className="vedit__tag">{label}</span>
        {(block.kind === 'code' || block.kind === 'mermaid') && (
          <input className="vedit__lang" value={lang} placeholder={t('visual.language')} onChange={(event) => setLang(event.target.value.replace(/[`\s]/g, ''))} />
        )}
        {fallback && <span className="vedit__note">{t('visual.sourceHint')}</span>}
        <span className="vedit__spacer" />
        <button type="button" className="vedit__done" onClick={finish}>{t('visual.done')}</button>
        <button type="button" onClick={() => { committed.current = true; onCancel() }}>{t('visual.cancel')}</button>
      </div>
      <textarea
        ref={areaRef}
        className="vedit__source"
        value={draft}
        spellCheck={block.kind === 'other' || fallback}
        onChange={(event) => setDraft(event.target.value)}
      />
      {hasLiveView && (
        <div className="vedit__live markdown-body">
          <BlockView text={compose()} kind={block.kind} definitions={definitions} documentId={documentId} documentPath={documentPath} theme={theme} eager />
        </div>
      )}
    </div>
  )
}

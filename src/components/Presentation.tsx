import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { renderMarkdown } from '../lib/markdown'
import { extractNotes, splitSlides } from '../lib/slides'
import { resolveLocalImage } from '../lib/assetClient'
import { ASSET_STATE_ATTR, LOCAL_SRC_ATTR, MISSING_IMAGE } from '../lib/localImages'

interface PresentationProps {
  documentId: string
  documentPath: string | null
  source: string
  onClose: () => void
}

/** Full-window slide show: slides come from the document's `---` breaks (or its H1/H2 headings). */
export function Presentation({ documentId, documentPath, source, onClose }: PresentationProps): JSX.Element {
  const { t } = useTranslation()
  const slides = useMemo(() => splitSlides(source), [source])
  const [index, setIndex] = useState(0)
  const [theme, setTheme] = useState<'dark' | 'light' | 'contrast'>('dark')
  const [showNotes, setShowNotes] = useState(false)
  const [transition, setTransition] = useState<'fade' | 'slide' | 'none'>('fade')
  const direction = useRef<'forward' | 'back'>('forward')
  const previous = useRef(0)
  if (index !== previous.current) { direction.current = index > previous.current ? 'forward' : 'back'; previous.current = index }
  const bodyRef = useRef<HTMLDivElement>(null)
  const last = Math.max(0, slides.length - 1)
  const current = useMemo(() => extractNotes(slides[index] ?? ''), [index, slides])
  const html = useMemo(() => (current.body ? renderMarkdown(current.body, { documentPath }).toString() : ''), [documentPath, current])

  useEffect(() => {
    document.documentElement.dataset.presenting = 'true'
    return () => { delete document.documentElement.dataset.presenting }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const next = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']
      const prev = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']
      if (event.key === 'Escape') onClose()
      else if (next.includes(event.key)) setIndex((i) => Math.min(last, i + 1))
      else if (prev.includes(event.key)) setIndex((i) => Math.max(0, i - 1))
      else if (event.key === 'n' || event.key === 'N') setShowNotes((v) => !v)
      else if (event.key === 'x' || event.key === 'X') setTransition((v) => (v === 'fade' ? 'slide' : v === 'slide' ? 'none' : 'fade'))
      else if (event.key === 't' || event.key === 'T') setTheme((v) => (v === 'dark' ? 'light' : v === 'light' ? 'contrast' : 'dark'))
      else if (event.key === 'Home') setIndex(0)
      else if (event.key === 'End') setIndex(last)
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [last, onClose])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    let cancelled = false
    for (const image of Array.from(body.querySelectorAll<HTMLImageElement>(`img[${LOCAL_SRC_ATTR}]`))) {
      const reference = image.getAttribute(LOCAL_SRC_ATTR) ?? ''
      void resolveLocalImage(documentId, reference).then((result) => {
        if (cancelled) return
        if (result.ok) { image.src = result.url; image.setAttribute(ASSET_STATE_ATTR, 'loaded') }
        else { image.src = MISSING_IMAGE; image.setAttribute(ASSET_STATE_ATTR, 'missing') }
      })
    }
    return () => { cancelled = true }
  }, [documentId, html])

  return (
    <div className={`presentation presentation--${theme}`} role="dialog" aria-modal="true" onClick={(e) => { if ((e.target as HTMLElement).closest('.presentation__close')) return; setIndex((i) => Math.min(last, i + 1)) }}>
      <button className="presentation__close" type="button" onClick={onClose} aria-label={t('presentation.close')} title={t('presentation.close')}>×</button>
      {slides.length === 0 ? (
        <p className="presentation__empty">{t('presentation.noSlides')}</p>
      ) : (
        <div key={index} ref={bodyRef} className={`presentation__slide markdown-body presentation__slide--${transition} presentation__slide--${direction.current}`} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      {showNotes && (
        <aside className="presentation__notes" aria-label={t('presentation.notes')}>
          {current.notes || t('presentation.noNotes')}
        </aside>
      )}
      <div className="presentation__footer">
        <span>{t('presentation.hint')}</span>
        <span>{slides.length > 0 ? `${index + 1} / ${slides.length}` : ''}</span>
      </div>
    </div>
  )
}

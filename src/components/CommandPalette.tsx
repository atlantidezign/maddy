import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fuzzyScore } from '../lib/commands'

export interface PaletteEntry {
  id: string
  label: string
  group: string
  shortcut: string
  enabled: boolean
}

interface CommandPaletteProps {
  entries: PaletteEntry[]
  onRun: (id: string) => void
  onClose: () => void
}

/** Fuzzy command search: type, arrows to move, Enter to run, Escape to close. */
export function CommandPalette({ entries, onRun, onClose }: CommandPaletteProps): JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  const results = useMemo(() => {
    const scored: Array<{ entry: PaletteEntry; score: number }> = []
    for (const entry of entries) {
      if (!entry.enabled) continue
      const score = fuzzyScore(query, `${entry.label} ${entry.group}`)
      if (score !== null) scored.push({ entry, score })
    }
    if (query.trim()) scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, 60).map((item) => item.entry)
  }, [entries, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (entry: PaletteEntry | undefined): void => {
    if (!entry) return
    onClose()
    window.setTimeout(() => onRun(entry.id), 0)
  }

  return (
    <div className="dialog-backdrop dialog-backdrop--top" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t('palette.title')} onClick={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette__input"
          value={query}
          placeholder={t('palette.placeholder')}
          aria-label={t('palette.placeholder')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((value) => Math.min(results.length - 1, value + 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((value) => Math.max(0, value - 1))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              run(results[active])
            }
          }}
        />
        <ul className="palette__list" ref={listRef} role="listbox">
          {results.length === 0 && <li className="palette__empty">{t('palette.empty')}</li>}
          {results.map((entry, index) => (
            <li
              key={entry.id}
              role="option"
              aria-selected={index === active}
              className={`palette__item ${index === active ? 'palette__item--active' : ''}`}
              onMouseMove={() => setActive(index)}
              onClick={() => run(entry)}
            >
              <span className="palette__group">{entry.group}</span>
              <span className="palette__label">{entry.label}</span>
              <kbd className="palette__shortcut">{entry.shortcut}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

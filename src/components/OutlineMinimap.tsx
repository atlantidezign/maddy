import { memo, useMemo } from 'react'
import { splitSourceBlocks } from '../lib/sourceBlocks'
import type { OutlineItem } from '../lib/outline'

interface OutlineMinimapProps {
  items: readonly OutlineItem[]
  totalLines: number
  activeId: string | null
  label: string
  /** Document text, used to mark tables, code, diagrams and images between the headings. */
  source?: string
  onSelect: (id: string) => void
}

/**
 * A thin strip along the right edge that maps the document's headings to their position in the
 * source: marker length follows the heading level, the current section is highlighted, a click jumps.
 */
export const OutlineMinimap = memo(function OutlineMinimap({ items, totalLines, activeId, label, source, onSelect }: OutlineMinimapProps): JSX.Element | null {
  const extras = useMemo(() => {
    if (!source || source.length > 400_000) return []
    return splitSourceBlocks(source)
      .map((block) => ({ block, type: block.kind === 'table' ? 'table' : block.kind === 'code' || block.kind === 'mermaid' ? 'code' : block.kind === 'paragraph' && /^!\[|^<img\b/i.test(block.text) ? 'image' : null }))
      .filter((entry): entry is { block: (typeof entry)['block']; type: string } => entry.type !== null)
  }, [source])
  const placed = items.filter((item) => item.sourceLine !== undefined)
  if (placed.length < 2 || totalLines < 2) return null
  return (
    <nav className="outline-minimap" aria-label={label}>
      {extras.map(({ block, type }) => (
        <span
          key={`x:${block.from}`}
          className={`outline-minimap__extra outline-minimap__extra--${type}`}
          style={{ top: `${Math.min(99, (block.lineFrom / totalLines) * 100)}%` }}
          aria-hidden="true"
        />
      ))}
      {placed.map((item) => (
        <button
          key={`${item.id}:${item.sourceLine}`}
          type="button"
          className={`outline-minimap__mark outline-minimap__mark--l${Math.min(item.level, 4)} ${item.id === activeId ? 'outline-minimap__mark--active' : ''}`}
          style={{ top: `${Math.min(99, ((item.sourceLine ?? 0) / totalLines) * 100)}%` }}
          title={item.text}
          aria-label={item.text}
          onClick={() => onSelect(item.id)}
        />
      ))}
    </nav>
  )
})

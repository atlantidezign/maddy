import { memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatAccelerator, shortcutsFor, type ShortcutOverrides } from '../lib/commands'

interface FormatToolbarProps {
  shortcuts: ShortcutOverrides
  inTable: boolean
  readOnly: boolean
  onCommand: (id: string) => void
}

interface ButtonDef {
  id: string
  glyph: ReactNode
}

const INLINE: ButtonDef[] = [
  { id: 'format.heading1', glyph: 'H1' },
  { id: 'format.heading2', glyph: 'H2' },
  { id: 'format.heading3', glyph: 'H3' },
  { id: 'format.bold', glyph: <b>B</b> },
  { id: 'format.italic', glyph: <i>I</i> },
  { id: 'format.strike', glyph: <s>S</s> },
  { id: 'format.inlineCode', glyph: '</>' }
]

const BLOCKS: ButtonDef[] = [
  { id: 'format.bulletList', glyph: '•' },
  { id: 'format.numberedList', glyph: '1.' },
  { id: 'format.taskList', glyph: '☑' },
  { id: 'format.quote', glyph: '❝' },
  { id: 'format.codeBlock', glyph: '{ }' },
  { id: 'format.rule', glyph: '—' }
]

const INSERT: ButtonDef[] = [
  { id: 'format.link', glyph: '🔗' },
  { id: 'format.image', glyph: '🖼' },
  { id: 'table.insert', glyph: '▦' }
]

const TABLE: ButtonDef[] = [
  { id: 'table.rowAbove', glyph: '↑+' },
  { id: 'table.rowBelow', glyph: '↓+' },
  { id: 'table.deleteRow', glyph: '↕×' },
  { id: 'table.columnLeft', glyph: '←+' },
  { id: 'table.columnRight', glyph: '→+' },
  { id: 'table.deleteColumn', glyph: '↔×' },
  { id: 'table.alignLeft', glyph: '⇤' },
  { id: 'table.alignCenter', glyph: '↔' },
  { id: 'table.alignRight', glyph: '⇥' },
  { id: 'table.format', glyph: '≣' }
]

function FormatToolbarView({ shortcuts, inTable, readOnly, onCommand }: FormatToolbarProps): JSX.Element {
  const { t } = useTranslation()
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const render = (defs: ButtonDef[]): JSX.Element[] =>
    defs.map(({ id, glyph }) => {
      const accelerator = shortcutsFor(id, shortcuts)[0]
      const label = t(`commands.${id}`)
      const title = accelerator ? `${label} (${formatAccelerator(accelerator, mac)})` : label
      return (
        <button
          key={id}
          type="button"
          className="fbtn"
          title={title}
          aria-label={label}
          disabled={readOnly}
          // Keep the caret and selection in the editor: a click must not steal focus.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onCommand(id)}
        >
          {glyph}
        </button>
      )
    })

  return (
    <div className="format-toolbar" role="toolbar" aria-label={t('formatToolbar.label')}>
      <div className="fgroup">{render(INLINE)}</div>
      <div className="fgroup">{render(BLOCKS)}</div>
      <div className="fgroup">{render(INSERT)}</div>
      {inTable && <div className="fgroup fgroup--table">{render(TABLE)}</div>}
    </div>
  )
}

export const FormatToolbar = memo(FormatToolbarView)

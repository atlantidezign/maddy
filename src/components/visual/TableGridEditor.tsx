import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteColumn, deleteRow, insertColumn, insertRow, parseTable, serializeTable, setAlign, type Align, type TableModel } from '../../lib/markdownTables'

interface TableGridEditorProps {
  initial: string
  onCommit: (text: string) => void
  onCancel: () => void
}

/** A Markdown table edited as a grid of cells; only the table's own lines are rewritten. */
export function TableGridEditor({ initial, onCommit, onCancel }: TableGridEditorProps): JSX.Element {
  const { t } = useTranslation()
  const [model, setModel] = useState<TableModel>(() => parseTable(initial.split(/\r?\n/)))
  const [focus, setFocus] = useState<{ row: number; col: number }>({ row: 0, col: 0 })
  const committed = useRef(false)
  const newline = initial.includes('\r\n') ? '\r\n' : '\n'

  const finish = (): void => {
    if (committed.current) return
    committed.current = true
    onCommit(serializeTable(model).join(newline))
  }

  const setCell = (row: number, col: number, value: string): void => {
    setModel((current) => ({ ...current, rows: current.rows.map((r, ri) => (ri === row ? r.map((c, ci) => (ci === col ? value.replace(/\n/g, ' ') : c)) : r)) }))
  }

  const apply = (next: TableModel | null): void => { if (next) setModel(next) }

  return (
    <div
      className="vedit vedit--table"
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); committed.current = true; onCancel() }
        else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); finish() }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish()
      }}
    >
      <div className="vedit__bar" onMouseDown={(event) => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault() }}>
        <button type="button" onClick={() => apply(insertRow(model, Math.max(1, focus.row + 1)))}>{t('visual.table.addRow')}</button>
        <button type="button" onClick={() => apply(insertColumn(model, focus.col + 1))}>{t('visual.table.addColumn')}</button>
        <button type="button" onClick={() => apply(deleteRow(model, focus.row))} disabled={focus.row === 0}>{t('visual.table.deleteRow')}</button>
        <button type="button" onClick={() => apply(deleteColumn(model, focus.col))} disabled={model.aligns.length < 2}>{t('visual.table.deleteColumn')}</button>
        <span className="vedit__sep" />
        {(['left', 'center', 'right'] as Align[]).map((align) => (
          <button key={align} type="button" className={model.aligns[focus.col] === align ? 'is-on' : ''} onClick={() => apply(setAlign(model, focus.col, model.aligns[focus.col] === align ? 'none' : align))}>
            {align === 'left' ? '⇤' : align === 'center' ? '↔' : '⇥'}
          </button>
        ))}
        <span className="vedit__spacer" />
        <button type="button" className="vedit__done" onClick={finish}>{t('visual.done')}</button>
        <button type="button" onClick={() => { committed.current = true; onCancel() }}>{t('visual.cancel')}</button>
      </div>
      <table className="vtable">
        <tbody>
          {model.rows.map((row, ri) => (
            <tr key={ri}>
              {model.aligns.map((align, ci) => (
                <td key={ci} className={ri === 0 ? 'vtable__head' : undefined}>
                  <input
                    value={row[ci] ?? ''}
                    style={{ textAlign: align === 'none' ? 'left' : align }}
                    autoFocus={ri === 0 && ci === 0}
                    onFocus={() => setFocus({ row: ri, col: ci })}
                    onChange={(event) => setCell(ri, ci, event.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

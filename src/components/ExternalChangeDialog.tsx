import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { lineDiff, type DiffLine } from '../lib/lineDiff'
import { IconAlertTriangle } from './icons'

export type ExternalChoice = 'reload' | 'keep' | 'overwrite' | 'saveas'

export interface ExternalChangePrompt {
  name: string
  /** `modified` / `deleted`: noticed on focus. `conflict`: a save was refused because the file changed. */
  kind: 'modified' | 'deleted' | 'conflict'
  /** The text in Maddy, and the file's path: lets the dialog show what differs on disk. */
  mine?: string
  path?: string | null
}

interface ExternalChangeDialogProps {
  prompt: ExternalChangePrompt
  onChoice: (choice: ExternalChoice) => void
}

/** Asks what to do when a file changed outside Maddy while the open document has unsaved edits. */
export function ExternalChangeDialog({ prompt, onChoice }: ExternalChangeDialogProps): JSX.Element {
  const { t } = useTranslation()
  const { kind, name } = prompt
  const dismiss: ExternalChoice = 'keep'
  const [diff, setDiff] = useState<DiffLine[] | 'loading' | 'toolarge' | 'unavailable' | null>(null)
  const canCompare = kind !== 'deleted' && prompt.mine !== undefined && !!prompt.path
  const showDifferences = async (): Promise<void> => {
    if (diff !== null) { setDiff(null); return }
    setDiff('loading')
    const disk = await window.api.readPath(prompt.path as string)
    if (!disk.ok) { setDiff('unavailable'); return }
    // "-" = only in Maddy, "+" = only on disk.
    setDiff(lineDiff(prompt.mine as string, disk.content) ?? 'toolarge')
  }
  return (
    <div className="dialog-backdrop" onClick={() => onChoice(dismiss)}>
      <div className="dialog" role="alertdialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog__title">
          <IconAlertTriangle className="dialog__title-icon" aria-hidden="true" />
          <span>{t(kind === 'deleted' ? 'externalChange.deletedTitle' : 'externalChange.modifiedTitle')}</span>
        </h2>
        <p className="dialog__body">
          {t(kind === 'deleted' ? 'externalChange.deletedBody' : kind === 'conflict' ? 'externalChange.conflictBody' : 'externalChange.modifiedBody', { name })}
        </p>
        {canCompare && (
          <div className="external-diff">
            <button className="btn btn--small" onClick={() => void showDifferences()}>
              {t(diff === null ? 'externalChange.showDiff' : 'externalChange.hideDiff')}
            </button>
            {diff === 'loading' && <p className="external-diff__note">{t('externalChange.diffLoading')}</p>}
            {(diff === 'toolarge' || diff === 'unavailable') && <p className="external-diff__note">{t(diff === 'toolarge' ? 'externalChange.diffTooLarge' : 'externalChange.diffUnavailable')}</p>}
            {Array.isArray(diff) && (
              <>
                <p className="external-diff__note">{t('externalChange.diffLegend')}</p>
                <pre className="external-diff__body">
                  {diff.filter((line) => line.type !== 'same').length === 0 ? t('externalChange.diffNone') : diff
                    .map((line, index) => ({ line, index }))
                    .filter(({ line, index }) => line.type !== 'same' || diff.slice(Math.max(0, index - 1), index + 2).some((near) => near.type !== 'same'))
                    .slice(0, 400)
                    .map(({ line, index }) => (
                      <span key={index} className={`external-diff__line external-diff__line--${line.type}`}>
                        {line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  '}{line.text}{'\n'}
                      </span>
                    ))}
                </pre>
              </>
            )}
          </div>
        )}
        <div className="dialog__actions">
          {kind !== 'deleted' && (
            <button className="btn" onClick={() => onChoice('reload')}>
              {t('externalChange.reload')}
            </button>
          )}
          <button className="btn" onClick={() => onChoice('saveas')}>
            {t('externalChange.saveAs')}
          </button>
          {kind === 'conflict' ? (
            <button className="btn btn--primary" onClick={() => onChoice('overwrite')}>
              {t('externalChange.overwrite')}
            </button>
          ) : (
            <button className="btn btn--primary" onClick={() => onChoice('keep')}>
              {t('externalChange.keepMine')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

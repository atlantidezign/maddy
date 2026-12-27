import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconTrash, IconX } from './icons'
import type { AttachmentFile } from '../lib/attachments'

interface AttachmentsDialogProps {
  folder: string
  files: AttachmentFile[]
  onDelete: (names: string[]) => void
  onClose: () => void
}

const formatSize = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Lists attachment images the document no longer mentions; nothing is deleted without this confirmation. */
export function AttachmentsDialog({ folder, files, onDelete, onClose }: AttachmentsDialogProps): JSX.Element {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(files.map((file) => file.name)))
  const toggle = (name: string): void => setChosen((current) => {
    const next = new Set(current)
    if (!next.delete(name)) next.add(name)
    return next
  })
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog dialog--attachments" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog__title"><IconTrash className="dialog__title-icon" aria-hidden="true" /><span>{t('attachments.title')}</span></h2>
        <p className="dialog__body">{t('attachments.body', { folder })}</p>
        <ul className="attachments-list">
          {files.map((file) => (
            <li key={file.name}>
              <label>
                <input type="checkbox" checked={chosen.has(file.name)} onChange={() => toggle(file.name)} />
                <span className="attachments-list__name">{file.name}</span>
                <span className="attachments-list__size">{formatSize(file.size)}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="dialog__body attachments-list__note">{t('attachments.note')}</p>
        <div className="dialog__actions">
          <button className="btn" onClick={onClose}><IconX aria-hidden="true" />{t('dialog.cancel')}</button>
          <button className="btn btn--primary" disabled={chosen.size === 0} onClick={() => onDelete(Array.from(chosen))}>
            <IconTrash aria-hidden="true" />{t('attachments.delete', { count: chosen.size })}
          </button>
        </div>
      </div>
    </div>
  )
}

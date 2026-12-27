import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { COMMANDS, acceleratorFromEvent, conflictsFor, formatAccelerator, shortcutsFor, type ShortcutOverrides } from '../lib/commands'

interface ShortcutsEditorProps {
  overrides: ShortcutOverrides
  onChange: (overrides: Record<string, string>) => void
}

/** Lists every command with its shortcut; click one, then press the new keys (Backspace unbinds). */
export function ShortcutsEditor({ overrides, onChange }: ShortcutsEditorProps): JSX.Element {
  const { t } = useTranslation()
  const mac = /mac/i.test(navigator.platform)
  const [recording, setRecording] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!recording) return undefined
    // Tells the app-wide shortcut handler to stay out of the way while a key is being captured.
    document.documentElement.dataset.recordingShortcut = '1'
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setRecording(null)
        setMessage('')
        return
      }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        onChange({ ...overrides, [recording]: '' })
        setRecording(null)
        setMessage('')
        return
      }
      const accelerator = acceleratorFromEvent(event)
      if (!accelerator) return
      // Plain typing must stay typing: a shortcut needs Ctrl/Cmd, or to be a function key.
      if (!accelerator.startsWith('Mod+') && !/^F\d+$/.test(accelerator)) {
        setMessage(t('shortcuts.needsModifier'))
        return
      }
      const clashes = conflictsFor(accelerator, recording, overrides)
      if (clashes.length > 0) {
        setMessage(t('shortcuts.conflict', { command: clashes.map((id) => t(`commands.${id}`)).join(', ') }))
        return
      }
      onChange({ ...overrides, [recording]: accelerator })
      setRecording(null)
      setMessage('')
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      delete document.documentElement.dataset.recordingShortcut
    }
  }, [onChange, overrides, recording, t])

  const reset = (id: string): void => {
    const next = { ...overrides }
    delete next[id]
    onChange(next)
  }

  let lastGroup = ''
  return (
    <div className="shortcuts" aria-label={t('settingsDialog.shortcuts')}>
      <p className="shortcuts__hint">{recording ? t('shortcuts.recording') : t('shortcuts.hint')}</p>
      {message && <p className="shortcuts__message" role="alert">{message}</p>}
      {COMMANDS.map((command) => {
        const current = shortcutsFor(command.id, overrides)
        const customized = Object.prototype.hasOwnProperty.call(overrides, command.id)
        const heading = command.group !== lastGroup ? t(`commandGroups.${command.group}`) : null
        lastGroup = command.group
        return (
          <div key={command.id}>
            {heading && <div className="shortcuts__group">{heading}</div>}
            <div className="shortcuts__row">
              <span className="shortcuts__label">{t(`commands.${command.id}`)}</span>
              <button
                type="button"
                className={`btn shortcuts__key ${recording === command.id ? 'shortcuts__key--recording' : ''}`}
                onClick={() => {
                  setRecording(command.id)
                  setMessage('')
                }}
              >
                {recording === command.id ? t('shortcuts.press') : current.length ? current.map((item) => formatAccelerator(item, mac)).join(' / ') : t('shortcuts.none')}
              </button>
              <button type="button" className="btn shortcuts__reset" disabled={!customized} onClick={() => reset(command.id)}>
                {t('shortcuts.reset')}
              </button>
            </div>
          </div>
        )
      })}
      <div className="shortcuts__footer">
        <button type="button" className="btn" onClick={() => onChange({})}>{t('shortcuts.resetAll')}</button>
      </div>
    </div>
  )
}

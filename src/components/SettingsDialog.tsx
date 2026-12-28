import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGUAGES } from '../i18n'
import { IconSettings, IconX } from './icons'
import { ShortcutsEditor } from './ShortcutsEditor'
import { COLOR_THEMES } from '@/themes'
import { PREVIEW_WIDTH_MAX, PREVIEW_WIDTH_MIN, PREVIEW_WIDTH_STEP, type Language, type Settings } from '@/shared'

interface SettingsDialogProps {
  settings: Settings
  onClose: () => void
  onChange: (patch: Partial<Settings>) => void
  initialTab?: 'general' | 'preview' | 'editor' | 'shortcuts'
}

const FONT_FAMILIES = [
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Inter', label: 'Inter' },
  { value: 'system-ui', label: 'system-ui' },
  { value: 'serif', label: 'serif' },
  { value: 'monospace', label: 'monospace' }
]

const PREVIEW_WIDTHS = Array.from(
  { length: (PREVIEW_WIDTH_MAX - PREVIEW_WIDTH_MIN) / PREVIEW_WIDTH_STEP + 1 },
  (_, i) => PREVIEW_WIDTH_MIN + i * PREVIEW_WIDTH_STEP
)

type SettingsTab = 'general' | 'preview' | 'editor' | 'shortcuts'

export function SettingsDialog({ settings, onClose, onChange, initialTab = 'general' }: SettingsDialogProps): JSX.Element {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)

  return (
    <section className="export-dialog settings-dialog" aria-label={t('settingsDialog.title')}>
      <header className="export-dialog__header">
        <h2 className="export-dialog__title">
          <IconSettings width={18} height={18} aria-hidden="true" />
          <span>{t('settingsDialog.title')}</span>
        </h2>
        <button className="iconbtn" onClick={onClose} title={t('dialog.cancel')} aria-label={t('dialog.cancel')}>
          <IconX />
        </button>
      </header>

      <div className="settings-dialog__body">
        <div className="settings-tabs" role="tablist" aria-label={t('settingsDialog.title')}>
          {(['general', 'preview', 'editor', 'shortcuts'] as const).map((tab) => (
            <button
              key={tab}
              className={`settings-tabs__button ${activeTab === tab ? 'settings-tabs__button--active' : ''}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
            >
              {t(`settingsDialog.${tab}`)}
            </button>
          ))}
        </div>

        {activeTab === 'general' && (
          <section className="settings-section" aria-labelledby="settings-general-heading">
            <h3 className="settings-section__heading" id="settings-general-heading">
              {t('settingsDialog.general')}
            </h3>

            <div className="settings-field-list">
              <label className="settings-field">
                <span className="settings-field__label">{t('toolbar.language')}</span>
                <select
                  className="select settings-field__control"
                  value={settings.language}
                  onChange={(e) => onChange({ language: e.target.value as Language })}
                >
                  {LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="settings-field settings-field--themes" role="radiogroup" aria-label={t('settingsDialog.colorTheme')}>
                <span className="settings-field__label">{t('settingsDialog.colorTheme')}</span>
                <div className="theme-picker">
                  {COLOR_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      role="radio"
                      aria-checked={settings.colorTheme === theme.id}
                      className={`theme-swatch${settings.colorTheme === theme.id ? ' theme-swatch--active' : ''}`}
                      onClick={() => onChange({ colorTheme: theme.id })}
                    >
                      <span className="theme-swatch__chip" style={{ background: theme.swatch[0] }}>
                        <span className="theme-swatch__dot" style={{ background: theme.swatch[1] }} />
                      </span>
                      <span className="theme-swatch__name">{t(`colorThemes.${theme.id}`)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.autoSave')}</span>
                <input
                  className="settings-checkbox"
                  type="checkbox"
                  checked={settings.autoSave}
                  onChange={(e) => onChange({ autoSave: e.currentTarget.checked })}
                />
              </label>
            </div>
          </section>
        )}

        {activeTab === 'preview' && (
          <section className="settings-section" aria-labelledby="settings-preview-heading">
            <h3 className="settings-section__heading" id="settings-preview-heading">
              {t('settingsDialog.preview')}
            </h3>

            <div className="settings-field-list">
              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.fontFamily')}</span>
                <select
                  className="select settings-field__control"
                  value={settings.previewFontFamily}
                  onChange={(e) => onChange({ previewFontFamily: e.target.value })}
                >
                  {FONT_FAMILIES.map((font) => (
                    <option key={font.value} value={font.value}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.fontSize')}</span>
                <input
                  className="input settings-field__control"
                  type="number"
                  min={12}
                  max={24}
                  step={1}
                  value={settings.previewFontSize}
                  onChange={(e) => {
                    if (Number.isFinite(e.currentTarget.valueAsNumber)) {
                      onChange({ previewFontSize: e.currentTarget.valueAsNumber })
                    }
                  }}
                />
              </label>

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.lineHeight')}</span>
                <input
                  className="input settings-field__control"
                  type="number"
                  min={1.2}
                  max={2.4}
                  step={0.1}
                  value={settings.previewLineHeight}
                  onChange={(e) => {
                    if (Number.isFinite(e.currentTarget.valueAsNumber)) {
                      onChange({ previewLineHeight: e.currentTarget.valueAsNumber })
                    }
                  }}
                />
              </label>

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.width')}</span>
                <select
                  className="select settings-field__control"
                  value={settings.previewWidth}
                  onChange={(e) => onChange({ previewWidth: Number(e.target.value) })}
                >
                  {PREVIEW_WIDTHS.map((width) => (
                    <option key={width} value={width}>
                      {width}%
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        )}

        {activeTab === 'editor' && (
          <section className="settings-section" aria-labelledby="settings-editor-heading">
            <h3 className="settings-section__heading" id="settings-editor-heading">
              {t('settingsDialog.editor')}
            </h3>

            <div className="settings-field-list">
              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.fontSize')}</span>
                <input
                  className="input settings-field__control"
                  type="number"
                  min={12}
                  max={24}
                  step={1}
                  value={settings.editorFontSize}
                  onChange={(e) => {
                    if (Number.isFinite(e.currentTarget.valueAsNumber)) {
                      onChange({ editorFontSize: e.currentTarget.valueAsNumber })
                    }
                  }}
                />
              </label>

              {([
                ['spellcheck', 'settingsDialog.spellcheck'],
                ['focusMode', 'settingsDialog.focusMode'],
                ['typewriterMode', 'settingsDialog.typewriterMode'],
                ['outlineMinimap', 'settingsDialog.outlineMinimap']
              ] as const).map(([key, label]) => (
                <label className="settings-field" key={key}>
                  <span className="settings-field__label">{t(label)}</span>
                  <input
                    className="settings-checkbox"
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(e) => onChange({ [key]: e.currentTarget.checked })}
                  />
                </label>
              ))}

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.spellcheckLanguage')}</span>
                <select
                  className="input settings-field__control"
                  value={settings.spellcheckLanguage}
                  onChange={(e) => onChange({ spellcheckLanguage: e.target.value })}
                >
                  <option value="">{t('settingsDialog.spellcheckSameAsUi')}</option>
                  {LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="settings-field">
                <span className="settings-field__label">{t('settingsDialog.attachmentsDir')}</span>
                <input
                  className="input settings-field__control"
                  type="text"
                  maxLength={120}
                  defaultValue={settings.attachmentsDir}
                  onBlur={(e) => {
                    const value = e.currentTarget.value.trim()
                    // Same rule as the backend: a plain relative folder that stays beside the document.
                    const valid = value !== '' && !/^[\\/]/.test(value) && !value.includes(':') && value.split(/[\\/]/).every((part) => part !== '' && part !== '.' && part !== '..')
                    if (!valid) e.currentTarget.value = settings.attachmentsDir
                    else if (value !== settings.attachmentsDir) onChange({ attachmentsDir: value })
                  }}
                />
              </label>
            </div>
          </section>
        )}

        {activeTab === 'shortcuts' && (
          <ShortcutsEditor overrides={settings.shortcuts} onChange={(shortcuts) => onChange({ shortcuts })} />
        )}
      </div>
    </section>
  )
}

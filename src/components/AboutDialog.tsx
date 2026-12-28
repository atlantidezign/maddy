import { useTranslation } from 'react-i18next'
import type { UpdateState } from '@/shared'
import { IconDownload, IconRefresh, IconX } from './icons'
import logoMark from '../assets/logo-mark-light.png'

const RELEASES_URL = 'https://github.com/atlantidezign/maddy/releases'

interface AboutDialogProps {
  version: string
  updateState: UpdateState
  onClose: () => void
  onCheckForUpdates: () => void
  onInstallUpdate: () => void
  onOpenManual: () => void
}

export function AboutDialog({ version, updateState, onClose, onCheckForUpdates, onInstallUpdate, onOpenManual }: AboutDialogProps): JSX.Element {
  const { t } = useTranslation()
  const checking = updateState.status === 'checking'
  const checkDisabled = ['unsupported', 'checking'].includes(updateState.status)

  const updateStatus =
    updateState.status === 'checking'
      ? t('aboutDialog.updateChecking')
      : updateState.status === 'up-to-date'
        ? t('aboutDialog.updateCurrent', { version: updateState.currentVersion })
        : updateState.status === 'downloading'
          ? t('aboutDialog.updateDownloading', { version: updateState.version ?? '', progress: updateState.progress === undefined ? '…' : `${updateState.progress}%` })
        : updateState.status === 'installing'
          ? t('aboutDialog.updateInstalling', { version: updateState.version ?? '' })
        : updateState.status === 'available'
          ? t('aboutDialog.updateAvailable', { version: updateState.version })
          : updateState.status === 'none'
            ? t('aboutDialog.updateNone', { version: updateState.currentVersion })
            : updateState.status === 'offline'
            ? t('aboutDialog.updateOffline')
            : updateState.status === 'error'
            ? t('aboutDialog.updateFailed', { error: updateState.error ?? '' })
            : updateState.status === 'unsupported'
              ? t('aboutDialog.updateUnsupported')
              : t('aboutDialog.updateIdle', { version: updateState.currentVersion })

  return (
    <section className="export-dialog about-dialog" aria-label={t('aboutDialog.title')}>
      <header className="export-dialog__header">
        <h2 className="export-dialog__title">{t('aboutDialog.title')}</h2>
        <button className="iconbtn" onClick={onClose} title={t('dialog.cancel')} aria-label={t('dialog.cancel')}>
          <IconX />
        </button>
      </header>

      <div className="about-dialog__body">
        <section className="about-dialog__hero">
          <div className="about-dialog__mark" aria-hidden="true">
            <img className="about-dialog__mark-img" src={logoMark} alt="" />
          </div>
          <div className="about-dialog__hero-content">
            <p className="about-dialog__eyebrow">{t('aboutDialog.application')}</p>
            <h3 className="about-dialog__name">Maddy</h3>
            <p className="about-dialog__eyebrow">INSANELY FAST (AND USEFUL) MARKDOWN EDITOR</p>
            <span className="about-dialog__badge">{t('aboutDialog.version', { version })}</span>
          </div>
        </section>

        <div className="about-dialog__manual">
          <span className="about-dialog__text about-dialog__text--muted">{t('aboutDialog.manualBody')}</span>
          <button className="btn btn--primary about-dialog__manual-button" type="button" onClick={onOpenManual}>{t('aboutDialog.manualOpen')}</button>
        </div>

        <section className="settings-section" aria-labelledby="about-author-heading">
          <h3 className="settings-section__heading" id="about-author-heading">
            {t('aboutDialog.authorTitle')}
          </h3>

          <div className="about-dialog__meta">
            <div className="about-dialog__row">
              <span className="about-dialog__label">{t('aboutDialog.authorLabel')}</span>
              <span>Alessandro Di Michele</span>
            </div>
            <div className="about-dialog__row">
              <span className="about-dialog__label">{t('aboutDialog.emailLabel')}</span>
              <a className="about-dialog__link" href="mailto:atlantidezign@gmail.com">
                atlantidezign@gmail.com
              </a>
            </div>
            <div className="about-dialog__row">
              <span className="about-dialog__label">{t('aboutDialog.repositoryLabel')}</span>
              <a
                className="about-dialog__link"
                href="https://github.com/atlantidezign/maddy"
                target="_blank"
                rel="noreferrer"
              >
                https://github.com/atlantidezign/maddy
              </a>
            </div>
          </div>
        </section>

        <section className="settings-section" aria-labelledby="about-name-heading">
          <h3 className="settings-section__heading" id="about-name-heading">
            {t('aboutDialog.whyNameTitle')}
          </h3>
          <p className="about-dialog__text">{t('aboutDialog.whyNameBody')}</p>
          <p className="about-dialog__text about-dialog__text--muted">
            Inspired by{' '}
            <a className="about-dialog__link" href="https://github.com/alexishida/Moji" target="_blank" rel="noreferrer">
              Moji
            </a>{' '}
            by Alex Ishida (MIT).
          </p>
        </section>

        <div className="about-dialog__update">
          <span className="about-dialog__update-status" aria-live="polite">{updateStatus}</span>
          {updateState.status === 'downloading' || updateState.status === 'installing' ? (
            <button className="btn" disabled>
              <IconDownload aria-hidden="true" />
              {t('aboutDialog.checkingForUpdates')}
            </button>
          ) : updateState.status === 'available' && updateState.canInstall ? (
            <>
              <button className="btn btn--primary" onClick={onInstallUpdate}>
                <IconDownload aria-hidden="true" />
                {t('aboutDialog.install')}
              </button>
              <a className="btn" href={updateState.url ?? RELEASES_URL} target="_blank" rel="noreferrer">
                {t('aboutDialog.openReleases')}
              </a>
            </>
          ) : updateState.status === 'available' ? (
            <a className="btn btn--primary" href={updateState.url ?? RELEASES_URL} target="_blank" rel="noreferrer">
              <IconRefresh aria-hidden="true" />
              {t('aboutDialog.openReleases')}
            </a>
          ) : (
            <button className="btn" onClick={onCheckForUpdates} disabled={checkDisabled}>
              <IconRefresh aria-hidden="true" />
              {checking ? t('aboutDialog.checkingForUpdates') : t('aboutDialog.checkForUpdates')}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

import { useTranslation } from 'react-i18next'
import type { UpdateState } from '@/shared'
import { IconDownload, IconRefresh, IconX } from './icons'

const RELEASES_URL = 'https://github.com/atlantidezign/maddy/releases'

interface UpdateNoticeProps {
  state: UpdateState
  onDismiss: () => void
  onRetry: () => void
  onInstall: () => void
}

export function UpdateNotice({ state, onDismiss, onRetry, onInstall }: UpdateNoticeProps): JSX.Element {
  const { t } = useTranslation()

  if (!['available', 'downloading', 'installing', 'error'].includes(state.status)) return <></>
  const busy = state.status === 'downloading' || state.status === 'installing'

  const title =
    busy ? t('update.downloadingTitle') : state.status === 'available' ? t('update.availableTitle') : t('update.errorTitle')

  const progress = state.progress === undefined ? '…' : `${state.progress}%`
  const body =
    state.status === 'downloading'
      ? t('update.downloadingBody', { version: state.version ?? '', progress })
      : state.status === 'installing'
        ? t('update.installingBody', { version: state.version ?? '' })
        : state.status === 'available'
          ? t(state.canInstall ? 'update.availableBodyInstall' : 'update.availableBody', { version: state.version })
          : t('update.errorBody', { error: state.error ?? t('update.unknownError') })

  return (
    <aside className={`update-notice update-notice--${state.status}`} aria-live="polite" aria-label={title}>
      <div className="update-notice__icon" aria-hidden="true">
        <IconDownload />
      </div>
      <div className="update-notice__content">
        <strong className="update-notice__title">{title}</strong>
        <span className="update-notice__body">{body}</span>
        <div className="update-notice__actions">
          {state.status === 'available' && state.canInstall && (
            <button className="btn btn--primary" onClick={onInstall}>
              <IconDownload aria-hidden="true" />
              {t('update.install')}
            </button>
          )}
          {state.status === 'available' && (
            <a className={state.canInstall ? 'btn' : 'btn btn--primary'} href={state.url ?? RELEASES_URL} target="_blank" rel="noreferrer">
              {state.canInstall ? null : <IconDownload aria-hidden="true" />}
              {t(state.canInstall ? 'update.releasePage' : 'update.openReleases')}
            </a>
          )}
          {state.status === 'error' && (
            <button className="btn btn--primary" onClick={onRetry}>
              <IconRefresh aria-hidden="true" />
              {t('update.retry')}
            </button>
          )}
          {!busy && (
            <button className="btn" onClick={onDismiss}>
              <IconX aria-hidden="true" />
              {t('update.later')}
            </button>
          )}
        </div>
      </div>
      {!busy && (
        <button className="update-notice__close" onClick={onDismiss} aria-label={t('update.dismiss')}>
          <IconX aria-hidden="true" />
        </button>
      )}
    </aside>
  )
}

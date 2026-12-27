import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { IconBook } from './icons'

interface StatusBarProps {
  hasDoc: boolean
  stats: {
    lines: number
    tokens: number
    words: number
    characters: number
  }
  /** Size of the editor selection, when there is one. */
  selection?: { words: number; characters: number } | null
  onGuide: () => void
}

function StatusBarView(props: StatusBarProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <footer className="statusbar">
      <div className="statusbar__left">
        <span>{t('statusbar.brand')}</span>
      </div>

      <div className="statusbar__right">
        <button className="statusbar__link" onClick={props.onGuide}>
          <IconBook width={14} height={14} />
          {t('statusbar.guide')}
        </button>
        <span className="statusbar__count">{t('statusbar.lineCount', { count: props.stats.lines })}</span>
        <span className="statusbar__count">{t('statusbar.tokenCount', { count: props.stats.tokens })}</span>
        <span className="statusbar__count">{t('statusbar.wordCount', { count: props.stats.words })}</span>
        <span className="statusbar__count">{t('statusbar.charCount', { count: props.stats.characters })}</span>
        <span className="statusbar__count">{t('statusbar.readingTime', { count: Math.max(1, Math.ceil(props.stats.words / 200)) })}</span>
        {props.selection && (
          <span className="statusbar__count statusbar__selection">
            {t('statusbar.selection', { words: props.selection.words, characters: props.selection.characters })}
          </span>
        )}
      </div>
    </footer>
  )
}

export const StatusBar = memo(StatusBarView, (previous, next) => (
  previous.hasDoc === next.hasDoc &&
  previous.onGuide === next.onGuide &&
  previous.stats.lines === next.stats.lines &&
  previous.stats.tokens === next.stats.tokens &&
  previous.stats.words === next.stats.words &&
  previous.stats.characters === next.stats.characters &&
  previous.selection?.words === next.selection?.words &&
  previous.selection?.characters === next.selection?.characters
))

import type { ComponentType } from 'react'
import { Icon } from '../../components/Icons'
import { formatOf, titleFromName } from '../../core/book'
import { useI18n } from '../../i18n'
import { useReader } from '../../viewer/ReaderContext'
import DownloadMenu from './DownloadMenu'

interface Props {
  file: File
  onExit: () => void
  onHelp: () => void
  actions: ComponentType[]
}

export default function TopBar({ file, onExit, onHelp, actions }: Props) {
  const { t } = useI18n()
  const { book, location, settings, patchSettings, panel, togglePanel, fullscreen, toggleFullscreen } =
    useReader()

  const toggleTheme = () =>
    patchSettings({ theme: settings.theme === 'industrial' ? 'paper' : 'industrial' })

  // Fixed pages without a TOC have no chapter label: the page number is the
  // useful thing to show.
  const chapter =
    location?.chapter ||
    (book?.fixedLayout && location ? t('reader.page', { n: location.index + 1 }) : t('reader.cover'))

  const read = Math.max(0, Math.min(1, location?.fraction ?? 0))

  return (
    <header className="topbar">
      <span
        className="topbar__progress"
        style={{ width: `${Math.round(read * 100)}%` }}
        aria-hidden="true"
      />
      <div className="topbar__left">
        <button className="icon-btn" type="button" onClick={onExit} title={t('reader.back')}>
          <Icon name="arrow-left" />
        </button>
        <div className="topbar__id">
          <h1 className="topbar__title">{book?.title ?? titleFromName(file.name)}</h1>
          <span className="topbar__meta">
            {book?.author || t('shelf.unknownAuthor')}
            {book ? ` · ${formatOf(file.name)}` : ''}
          </span>
        </div>
      </div>

      <div className="topbar__chapter">
        <span className="topbar__chapter-label">{chapter}</span>
      </div>

      <div className="topbar__actions">
        {actions.map((Action, index) => (
          <Action key={index} />
        ))}
        <button
          className="icon-btn topbar__help"
          type="button"
          onClick={onHelp}
          title={t('help.title')}
        >
          <Icon name="help" />
        </button>
        <button className="icon-btn" type="button" onClick={toggleTheme} title={t('reader.theme')}>
          <Icon name={settings.theme === 'industrial' ? 'sun' : 'moon'} />
        </button>
        <button
          className="icon-btn topbar__fullscreen"
          type="button"
          onClick={() => void toggleFullscreen()}
          title={t('reader.fullscreen')}
        >
          <Icon name={fullscreen ? 'shrink' : 'expand'} />
        </button>
        <button
          className={`icon-btn${panel.open ? ' is-active' : ''}`}
          type="button"
          onClick={togglePanel}
          title={t('reader.panel')}
        >
          <Icon name="list" />
        </button>
      </div>

      <DownloadMenu file={file} />
    </header>
  )
}

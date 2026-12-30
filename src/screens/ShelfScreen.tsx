import { useCallback, useEffect, useRef, useState } from 'react'
import { ACCEPTED, formatOf } from '../core/book'
import { pickBookWithHandle, supportsHandles } from '../core/handles'
import { DONATE_URL, REPO_URL } from '../core/links'
import { APP_VERSION, BUILD_DATE } from '../core/version'
import { bytes, relativeTime, percent } from '../core/format'
import {
  SharedError,
  downloadSharedBook,
  listSharedBooks,
  uploadSharedBook,
  type SharedBook,
  type SharedList,
} from '../core/shared'
import { LOCALES, LOCALE_LABEL, useI18n } from '../i18n/index'
import type { MessageKey } from '../i18n/es'
import type { LibraryEntry, Settings } from '../core/types'
import { Icon } from '../components/Icons'
import BookCover from '../components/BookCover'
import InstallButton from '../components/InstallButton'
import AppUpdate from '../components/AppUpdate'
import Dialog from '../ui/Dialog'

interface Props {
  library: LibraryEntry[]
  settings: Settings
  patchSettings: (patch: Partial<Settings>) => void
  busy: boolean
  error: string | null
  onDismissError: () => void
  onOpen: (file: File, handle?: FileSystemFileHandle) => void
  onOpenShared: (file: File) => void
  onOpenRecent: (entry: LibraryEntry) => Promise<boolean>
  onExportAll: () => void
  onImport: (file: File) => void
  onForget: (id: string) => void
  onForgetAll: () => void
}

const FORMATS = ['EPUB', 'MOBI', 'AZW3', 'FB2', 'CBZ', 'PDF']

export default function ShelfScreen({
  library,
  settings,
  patchSettings,
  busy,
  error,
  onDismissError,
  onOpen,
  onOpenShared,
  onOpenRecent,
  onExportAll,
  onImport,
  onForget,
  onForgetAll,
}: Props) {
  const { t, locale } = useI18n()
  const input = useRef<HTMLInputElement | null>(null)
  const backup = useRef<HTMLInputElement | null>(null)
  const gear = useRef<HTMLDivElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const last = library[0]

  // --- shared shelf (server API; hidden when there is no backend nearby) ----
  const [shared, setShared] = useState<SharedList | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [uploading, setUploading] = useState<{
    name: string
    progress: number
    phase: 'optimize' | 'upload'
  } | null>(null)
  const [shareError, setShareError] = useState<MessageKey | null>(null)
  const [shareOk, setShareOk] = useState<string | null>(null)
  const shareInput = useRef<HTMLInputElement | null>(null)

  const refreshShared = useCallback(async () => {
    try {
      setShared(await listSharedBooks())
    } catch {
      setShared(null)
    }
  }, [])

  useEffect(() => {
    void refreshShared()
  }, [refreshShared])

  const shareFile = async (file: File) => {
    setShareOk(null)
    setShareError(null)
    const maxBytes = shared?.maxBytes ?? 20 * 1024 * 1024
    if (formatOf(file.name) === 'LIBRO' || file.size === 0) {
      setShareError('shared.badType')
      return
    }
    if (file.size > maxBytes) {
      setShareError('shared.tooBig')
      return
    }
    setUploading({ name: file.name, progress: 0, phase: 'optimize' })
    try {
      const { optimizeBook } = await import('../core/optimizeBook')
      const optimized = await optimizeBook(file, (fraction) =>
        setUploading((current) => (current ? { ...current, progress: fraction * 0.5 } : current)),
      )
      setUploading({ name: optimized.file.name, progress: 0.5, phase: 'upload' })
      await uploadSharedBook(optimized.file, (progress) =>
        setUploading((current) => (current ? { ...current, progress: 0.5 + progress * 0.5 } : current)),
      )
      setShareOk(
        optimized.after < optimized.before
          ? t('shared.uploadedSaved', {
              from: bytes(optimized.before),
              to: bytes(optimized.after),
            })
          : t('shared.uploaded'),
      )
      await refreshShared()
    } catch (error) {
      const code = error instanceof SharedError ? error.code : 'server'
      setShareError(
        code === 'too_big'
          ? 'shared.tooBig'
          : code === 'bad_type'
            ? 'shared.badType'
            : code === 'rate_limited'
              ? 'shared.tooMany'
              : 'shared.uploadFail',
      )
    } finally {
      setUploading(null)
    }
  }

  const openShared = async (book: SharedBook) => {
    if (opening) return
    setOpening(book.id)
    setShareError(null)
    setShareOk(null)
    try {
      const file = await downloadSharedBook(book)
      onOpenShared(file)
    } catch (error) {
      const code = error instanceof SharedError ? error.code : 'server'
      if (code === 'not_found') {
        setShareError('shared.gone')
        void refreshShared()
      } else {
        setShareError('shared.openFail')
      }
    } finally {
      setOpening(null)
    }
  }

  const choose = useCallback(async () => {
    if (supportsHandles()) {
      const picked = await pickBookWithHandle()
      if (picked) onOpen(picked.file, picked.handle ?? undefined)
      return
    }
    input.current?.click()
  }, [onOpen])

  useEffect(() => {
    if (!settingsOpen) return
    const onDown = (event: MouseEvent) => {
      if (!gear.current?.contains(event.target as Node)) setSettingsOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [settingsOpen])

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      event.preventDefault()
      setDragging(true)
    }
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget) return
      setDragging(false)
    }
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const file = event.dataTransfer?.files?.[0]
      if (file) onOpen(file)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [onOpen])

  return (
    <div className={`shelf${dragging ? ' is-dragging' : ''}`}>
      <header className="shelf__bar">
        <div className="wordmark">
          <span className="wordmark__mark" aria-hidden="true" />
          <span className="wordmark__text">
            OPEN<span>READER</span>
          </span>
        </div>
        <div className="shelf__bar-right" ref={gear}>
          <span className="stamp">open-reader.eridu.top</span>
          <InstallButton />
          <button
            className="icon-btn"
            type="button"
            title={settings.theme === 'industrial' ? t('theme.light') : t('theme.dark')}
            onClick={() =>
              patchSettings({ theme: settings.theme === 'industrial' ? 'paper' : 'industrial' })
            }
          >
            <Icon name={settings.theme === 'industrial' ? 'sun' : 'moon'} />
          </button>
          <button
            className={`icon-btn${settingsOpen ? ' is-active' : ''}`}
            type="button"
            title={t('shelf.settings')}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((value) => !value)}
          >
            <Icon name="gear" />
          </button>

          {settingsOpen && (
            <div className="gear" role="dialog" aria-label={t('shelf.settings')}>
              <div className="gear__group">
                <span className="gear__label">{t('shelf.language')}</span>
                <div className="gear__langs">
                  <button
                    type="button"
                    className={settings.language === 'auto' ? 'is-on' : ''}
                    onClick={() => patchSettings({ language: 'auto' })}
                  >
                    <span>{t('shelf.languageAuto')}</span>
                    <em>{LOCALE_LABEL[locale]}</em>
                  </button>
                  {LOCALES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      className={settings.language === code ? 'is-on' : ''}
                      onClick={() => patchSettings({ language: code })}
                    >
                      {LOCALE_LABEL[code]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="gear__group">
                <span className="gear__label">{t('shelf.theme')}</span>
                <div className="seg">
                  <button
                    type="button"
                    className={settings.theme === 'paper' ? 'is-on' : ''}
                    onClick={() => patchSettings({ theme: 'paper' })}
                  >
                    {t('theme.light')}
                  </button>
                  <button
                    type="button"
                    className={settings.theme === 'industrial' ? 'is-on' : ''}
                    onClick={() => patchSettings({ theme: 'industrial' })}
                  >
                    {t('theme.dark')}
                  </button>
                </div>
              </div>
              <div className="gear__group">
                <span className="gear__label">{t('settings.app')}</span>
                <AppUpdate />
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="shelf__main">
        <section className="hero">
          <div className="hero__art" aria-hidden="true">
            <span className="hero__book hero__book--a" />
            <span className="hero__book hero__book--b" />
            <span className="hero__book hero__book--c" />
          </div>
          <p className="kicker">{t('shelf.kicker')}</p>
          <h1 className="hero__title">
            {t('shelf.title1')}
            <br />
            <em>{t('shelf.title2')}</em>
          </h1>
          <p className="hero__lead">{t('shelf.lead')}</p>
          {last && (
            <button
              className="hero__resume"
              type="button"
              onClick={async () => {
                if (!(await onOpenRecent(last))) void choose()
              }}
            >
              <BookCover title={last.title} author={last.author} small />
              <span className="hero__resume-text">
                <span className="hero__resume-label">{t('shelf.continue')}</span>
                <span className="hero__resume-title">{last.title}</span>
                <span className="hero__resume-meta">
                  {percent(last.fraction)} · {last.author || t('shelf.unknownAuthor')}
                </span>
              </span>
              <span className="hero__resume-go" aria-hidden="true">
                <Icon name="chevron-right" size={16} />
              </span>
              <span className="hero__resume-meter" aria-hidden="true">
                <span style={{ width: `${Math.round(last.fraction * 100)}%` }} />
              </span>
            </button>
          )}
        </section>

        <section className="drop">
          <div className="drop__inner">
            <Icon name="upload" size={26} />
            <p className="drop__title">{t('shelf.drop.title')}</p>
            <p className="drop__hint">{t('shelf.drop.hint')}</p>
            <button className="btn btn--accent" type="button" onClick={choose} disabled={busy}>
              {busy ? t('shelf.drop.reading') : t('shelf.drop.button')}
            </button>
            <ul className="chips" aria-label={t('shelf.formats')}>
              {FORMATS.map((format) => (
                <li key={format} className="chip">
                  {format}
                </li>
              ))}
            </ul>
          </div>
          <input
            ref={input}
            type="file"
            accept={ACCEPTED}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) onOpen(file)
              event.target.value = ''
            }}
          />
        </section>

        {error && (
          <div className="notice" role="alert">
            <span>{error}</span>
            <button className="icon-btn" type="button" onClick={onDismissError} title={t('pop.close')}>
              <Icon name="x" size={16} />
            </button>
          </div>
        )}

        <section className="shelf__recent">
          <div className="section-head">
            <h2>{t('shelf.library')}</h2>
            <span className="section-head__rule" />
            <span className="section-head__count">
              {library.length === 0
                ? t('shelf.empty')
                : library.length === 1
                  ? t('shelf.countOne')
                  : t('shelf.countMany', { n: library.length })}
            </span>
          </div>

          {library.length === 0 ? (
            <ol className="steps">
              {(['1', '2', '3'] as const).map((step) => (
                <li key={step}>
                  <span className="steps__num">0{step}</span>
                  <div>
                    <h3>{t(`shelf.steps.${step}.title` as MessageKey)}</h3>
                    <p>{t(`shelf.steps.${step}.text` as MessageKey)}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <ul className="cards">
              {library.map((entry) => (
                <li key={entry.id} className="card">
                  <div className="card__body">
                    <BookCover title={entry.title} author={entry.author} />
                    <div className="card__info">
                      <div className="card__top">
                        <span className="card__format">{entry.format}</span>
                        <button
                          className="icon-btn icon-btn--ghost"
                          type="button"
                          title={t('shelf.forget')}
                          onClick={() => onForget(entry.id)}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                      <h3 className="card__title">{entry.title}</h3>
                      <p className="card__author">{entry.author || t('shelf.unknownAuthor')}</p>
                    </div>
                  </div>
                  <div className="card__meter" aria-hidden="true">
                    <span style={{ width: `${Math.round(entry.fraction * 100)}%` }} />
                  </div>
                  <div className="card__foot">
                    <span>{percent(entry.fraction)}</span>
                    <span>{relativeTime(entry.lastOpenedAt, locale)}</span>
                  </div>
                  <button
                    className="card__action"
                    type="button"
                    onClick={async () => {
                      if (!(await onOpenRecent(entry))) void choose()
                    }}
                  >
                    {t('shelf.reopen')}
                    <Icon name="chevron-right" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {shared && (
          <section className="shared" aria-labelledby="shared-title">
            <div className="section-head">
              <h2 id="shared-title">{t('shared.title')}</h2>
              <span className="section-head__rule" />
              <span className="section-head__count">
                {t('shared.count', { n: shared.books.length, max: shared.maxItems })}
              </span>
            </div>
            <p className="shared__lead">{t('shared.lead')}</p>
            <div className="shared__bar">
              <button
                className="btn btn--ghost"
                type="button"
                onClick={() => shareInput.current?.click()}
                disabled={Boolean(uploading)}
              >
                <Icon name="upload" size={15} />{' '}
                {uploading
                  ? t(uploading.phase === 'optimize' ? 'shared.optimizing' : 'shared.uploading', {
                      name:
                        uploading.name.length > 24
                          ? `${uploading.name.slice(0, 22)}…`
                          : uploading.name,
                    })
                  : t('shared.share')}
              </button>
              <span className="shared__hint">{t('shared.shareHint')}</span>
              <input
                ref={shareInput}
                type="file"
                accept={ACCEPTED}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void shareFile(file)
                  event.target.value = ''
                }}
              />
            </div>
            {uploading && (
              <div className="shared__progress" aria-hidden="true">
                <span style={{ width: `${Math.round(uploading.progress * 100)}%` }} />
              </div>
            )}
            {shareError && (
              <div className="notice" role="alert">
                <span>{t(shareError)}</span>
                <button
                  className="icon-btn"
                  type="button"
                  onClick={() => setShareError(null)}
                  title={t('pop.close')}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            )}
            {shareOk && (
              <div className="notice notice--ok" role="status">
                <span>{shareOk}</span>
              </div>
            )}
            {shared.books.length === 0 ? (
              <p className="empty shared__empty">{t('shared.empty')}</p>
            ) : (
              <ul className="cards shared__cards">
                {shared.books.map((book) => (
                  <li key={book.id} className="card shared-card">
                    <div className="card__body">
                      <BookCover title={book.title} author={book.author ?? ''} />
                      <div className="card__info">
                        <div className="card__top">
                          <span className="card__format">{book.format}</span>
                          <span className="shared-card__size">{bytes(book.size)}</span>
                        </div>
                        <h3 className="card__title">{book.title}</h3>
                        <p className="card__author">
                          {[book.author, relativeTime(Date.parse(book.uploadedAt), locale)]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </div>
                    <button
                      className="card__action"
                      type="button"
                      onClick={() => void openShared(book)}
                      disabled={opening === book.id}
                    >
                      {opening === book.id ? t('shared.opening') : t('shared.open')}
                      <Icon name={opening === book.id ? 'refresh' : 'download'} size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <footer className="shelf__foot">
          <div className="shelf__foot-row">
            <p className="shelf__note">{t('shelf.foot')}</p>
            <div className="shelf__foot-actions">
              {library.length > 0 && (
                <button className="btn btn--ghost" type="button" onClick={() => setClearing(true)}>
                  <Icon name="trash" size={15} /> {t('shelf.clearAll')}
                </button>
              )}
              <button className="btn btn--ghost" type="button" onClick={onExportAll}>
                <Icon name="download" size={15} /> {t('shelf.export')}
              </button>
              <button
                className="btn btn--ghost"
                type="button"
                onClick={() => backup.current?.click()}
              >
                <Icon name="upload" size={15} /> {t('shelf.import')}
              </button>
              <input
                ref={backup}
                type="file"
                accept=".eridu,.json,application/json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) onImport(file)
                  event.target.value = ''
                }}
              />
            </div>
          </div>

          <div className="shelf__sign">
            <span className="shelf__sign-mark" aria-hidden="true" />
            <span>OPEN READER v{APP_VERSION}</span>
            <span className="shelf__sign-sep">·</span>
            <span>{BUILD_DATE}</span>
            <span className="shelf__sign-sep">·</span>
            <a href={DONATE_URL} target="_blank" rel="noreferrer noopener">
              <Icon name="heart-filled" size={11} /> {t('shelf.support')}
            </a>
            <span className="shelf__sign-sep">·</span>
            <a href={REPO_URL} target="_blank" rel="noreferrer noopener">
              {t('shelf.source')}
            </a>
          </div>
        </footer>
      </main>

      {dragging && (
        <div className="drop-veil" aria-hidden="true">
          <span>{t('shelf.veil')}</span>
        </div>
      )}

      <Dialog
        open={clearing}
        title={t('shelf.clearTitle')}
        onClose={() => setClearing(false)}
        actions={
          <>
            <button className="btn btn--ghost" type="button" onClick={() => setClearing(false)}>
              {t('note.cancel')}
            </button>
            <button
              className="btn btn--danger"
              type="button"
              onClick={() => {
                setClearing(false)
                onForgetAll()
              }}
            >
              {t('shelf.clearYes')}
            </button>
          </>
        }
      >
        <p className="dialog__text">{t('shelf.clearBody', { n: library.length })}</p>
      </Dialog>
    </div>
  )
}


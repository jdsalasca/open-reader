import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Icon } from '../../components/Icons'
import { formatOf } from '../../core/book'
import { bytes, downloadBlob } from '../../core/format'
import { useI18n } from '../../i18n'
import { useReader } from '../../viewer/ReaderContext'

const FONT_MIN = 85
const FONT_MAX = 150
const FONT_STEP = 10

interface Props {
  file: File
}

type Busy = 'pdf' | null

/**
 * Kebab menu in the reader bar: the original file, or a typeset A5 PDF built
 * from the book's own sections (jsPDF and fonts load only when asked for).
 */
export default function DownloadMenu({ file }: Props) {
  const { t, locale } = useI18n()
  const { book, ready, flash, settings, patchSettings } = useReader()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const format = formatOf(file.name)
  const canPdf = format !== 'PDF'

  const close = (refocus = false) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close(true)
      }
    }
    // Clicks inside the book's iframe do not reach this document; the window
    // blur they cause closes the menu instead.
    const onBlur = () => setOpen(false)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onBlur)
    }
  }, [open])

  const focusItem = (edge: 'first' | 'last') => {
    requestAnimationFrame(() => {
      const items = root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      if (!items?.length) return
      items[edge === 'first' ? 0 : items.length - 1].focus()
    })
  }

  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    )
    if (!items.length) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(index + 1) % items.length].focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(index - 1 + items.length) % items.length].focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0].focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1].focus()
    } else if (event.key === 'Tab') {
      close()
    }
  }

  const stepFont = (delta: number) =>
    patchSettings({
      fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, settings.fontSize + delta)),
    })

  const downloadOriginal = () => {
    close()
    downloadBlob(file.name, file)
    flash(t('download.originalDone', { name: file.name }))
  }

  const downloadPdf = async () => {
    if (busy || !book?.source) return
    close()
    setBusy('pdf')
    flash(t('download.pdfBusy'))
    try {
      const { exportBookPdf } = await import('../../core/exportPdf')
      const { blob, filename } = await exportBookPdf({
        file,
        book: book.source,
        title: book.title,
        author: book.author,
        locale,
      })
      downloadBlob(filename, blob)
      flash(t('download.pdfDone', { name: filename }))
    } catch (error) {
      const code = (error as { code?: string } | null)?.code
      flash(
        t(
          code === 'unsupported'
            ? 'download.error.unsupported'
            : code === 'empty'
              ? 'download.error.empty'
              : 'download.error.failed',
        ),
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="more" ref={root}>
      <button
        ref={trigger}
        className={`icon-btn${open ? ' is-active' : ''}`}
        type="button"
        title={busy ? t('download.pdfBusy') : t('reader.more')}
        aria-label={busy ? t('download.pdfBusy') : t('reader.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={Boolean(busy)}
        disabled={Boolean(busy)}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
            focusItem('first')
          }
        }}
      >
        <Icon name={busy ? 'refresh' : 'dots'} className={busy ? 'is-spinning' : undefined} />
      </button>

      {open && (
        <div className="menu" role="menu" aria-label={t('reader.more')} onKeyDown={onMenuKey}>
          <div className="menu__size" role="group" aria-label={t('reader.textSize')}>
            <span className="menu__size-label">{t('reader.textSize')}</span>
            <span className="menu__steps">
              <button
                className="menu__step"
                role="menuitem"
                type="button"
                aria-label={t('reader.textSmaller')}
                disabled={settings.fontSize <= FONT_MIN}
                onClick={() => stepFont(-FONT_STEP)}
              >
                A−
              </button>
              <span className="menu__size-value" aria-hidden="true">
                {settings.fontSize}%
              </span>
              <button
                className="menu__step"
                role="menuitem"
                type="button"
                aria-label={t('reader.textBigger')}
                disabled={settings.fontSize >= FONT_MAX}
                onClick={() => stepFont(FONT_STEP)}
              >
                A+
              </button>
            </span>
          </div>
          <span className="menu__sep" aria-hidden="true" />

          <button className="menu__item" role="menuitem" type="button" onClick={downloadOriginal}>
            <span className="menu__icon" aria-hidden="true">
              <Icon name="download" size={16} />
            </span>
            <span className="menu__text">
              <span className="menu__label">{t('download.original')}</span>
              <span className="menu__hint">
                {t('download.originalHint', { format, size: bytes(file.size) })}
              </span>
            </span>
          </button>

          {canPdf && (
            <button
              className="menu__item"
              role="menuitem"
              type="button"
              onClick={() => void downloadPdf()}
              disabled={!ready || !book?.source}
            >
              <span className="menu__icon" aria-hidden="true">
                <Icon name="note" size={16} />
              </span>
              <span className="menu__text">
                <span className="menu__label">{t('download.pdf')}</span>
                <span className="menu__hint">
                  {t(format === 'CBZ' ? 'download.pdfHintComic' : 'download.pdfHint')}
                </span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

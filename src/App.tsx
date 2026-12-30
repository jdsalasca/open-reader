import { useCallback, useEffect, useMemo, useState } from 'react'
import ReaderScreen from './screens/reader/ReaderScreen'
import ShelfScreen from './screens/ShelfScreen'
import { ErrorBoundary } from './components/ErrorBoundary'
import { fileId } from './core/book'
import {
  exportBackup,
  importBackup,
  listLibrary,
  loadBook,
  loadSettings,
  removeFromLibrary,
  requestPersistence,
  saveSettings,
} from './core/storage'
import { forgetFile, rememberFile, reopenBook } from './core/handles'
import { forgetLocalFile, saveLocalFile } from './core/localFiles'
import { idbKeys } from './core/idb'
import { downloadText } from './core/format'
import { syncDesktopTheme } from './core/desktop'
import { I18nProvider, resolveLocale, translate } from './i18n/index'
import type { MessageKey } from './i18n/es'
import type { BookRecord, LibraryEntry, Settings } from './core/types'

interface Session {
  id: string
  file: File
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [session, setSession] = useState<Session | null>(null)
  const [library, setLibrary] = useState<LibraryEntry[]>(() => listLibrary())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageKey | null>(null)

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = settings.theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', settings.theme === 'industrial' ? '#201b29' : '#f6e7d0')
    void syncDesktopTheme(settings.theme)
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    void requestPersistence()
  }, [])

  const patchSettings = useCallback(
    (patch: Partial<Settings>) => {
      if (patch.theme && patch.theme !== settings.theme) {
        // Brief cross-fade so switching personality feels like a light change.
        const root = document.documentElement
        root.classList.add('theme-anim')
        window.setTimeout(() => root.classList.remove('theme-anim'), 360)
      }
      setSettings((current) => ({ ...current, ...patch }))
    },
    [settings.theme],
  )

  const openFile = useCallback(
    async (file: File, handle?: FileSystemFileHandle, keepCopy = false) => {
      setBusy(true)
      setError(null)
      try {
        const id = await fileId(file)
        if (handle) void rememberFile(id, handle)
        // Shared downloads keep the file itself, so the server shelf can rotate.
        if (keepCopy) await saveLocalFile(id, file)
        setSession({ id, file })
      } catch {
        setError('shelf.error.read')
      } finally {
        setBusy(false)
      }
    },
    [],
  )

  const openShared = useCallback(
    (file: File) => {
      void openFile(file, undefined, true)
    },
    [openFile],
  )

  /** One click on a shelf card: reopen the saved file, no picker. */
  const openRecent = useCallback(
    async (entry: LibraryEntry): Promise<boolean> => {
      setBusy(true)
      try {
        const file = await reopenBook(entry.id)
        if (!file) return false
        await openFile(file)
        return true
      } finally {
        setBusy(false)
      }
    },
    [openFile],
  )

  const exportAll = useCallback(async () => {
    const records: BookRecord[] = []
    // Every stored book, not just the 24 slots of the shelf index.
    const ids = await idbKeys('books').catch(() => [])
    for (const id of ids) {
      if (typeof id !== 'string') continue
      const record = await loadBook(id)
      if (record) records.push(record)
    }
    downloadText('open-reader-notas.eridu', exportBackup(records))
  }, [])

  const importAll = useCallback(async (file: File) => {
    try {
      const count = await importBackup(await file.text())
      setLibrary(listLibrary())
      setError(count ? null : 'shelf.error.empty')
    } catch {
      setError('shelf.error.import')
    }
  }, [])

  const forget = useCallback((id: string) => {
    removeFromLibrary(id)
    void forgetFile(id)
    void forgetLocalFile(id)
    setLibrary(listLibrary())
  }, [])

  // vaciar la estantería, no el equipo: las notas siguen guardadas; la copia
  // local de un libro compartido sí se va con la tarjeta
  const forgetAll = useCallback(() => {
    for (const entry of listLibrary()) {
      removeFromLibrary(entry.id)
      void forgetFile(entry.id)
      void forgetLocalFile(entry.id)
    }
    setLibrary(listLibrary())
  }, [])

  const t = useMemo(() => {
    const locale = resolveLocale(settings.language)
    return (key: MessageKey, vars?: Record<string, string | number>) =>
      translate(locale, key, vars)
  }, [settings.language])

  return (
    <I18nProvider setting={settings.language}>
      <div className="app">
        <ErrorBoundary>
          {session ? (
            <ReaderScreen
              key={session.id}
              file={session.file}
              bookId={session.id}
              settings={settings}
              patchSettings={patchSettings}
              onExit={() => {
                setSession(null)
                setLibrary(listLibrary())
              }}
            />
          ) : (
            <ShelfScreen
              library={library}
              settings={settings}
              patchSettings={patchSettings}
              busy={busy}
              error={error ? t(error) : null}
              onDismissError={() => setError(null)}
              onOpen={openFile}
              onOpenShared={openShared}
              onOpenRecent={openRecent}
              onExportAll={exportAll}
              onImport={importAll}
              onForget={forget}
              onForgetAll={forgetAll}
            />
          )}
        </ErrorBoundary>
      </div>
    </I18nProvider>
  )
}

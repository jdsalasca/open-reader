import { uid } from './format'
import { idbGet, idbSet } from './idb'
import { HIGHLIGHT_COLORS, STICKY_COLORS, STYLE_KEYS } from './reading'
import { isCompactViewport } from './viewport'
import type {
  Annotation,
  BookMeta,
  BookProgress,
  BookRecord,
  HighlightColor,
  HighlightStyle,
  LibraryEntry,
  Settings,
  StickyColor,
} from './types'

const NS = 'openreader.v1'

export const SETTINGS_KEY = `${NS}.settings`
export const LIBRARY_KEY = `${NS}.library`
export const bookKey = (id: string) => `${NS}.book.${id}`

export const DEFAULT_SETTINGS: Settings = {
  theme: 'paper',
  flow: 'paginated',
  fontSize: 100,
  lineHeight: 1.55,
  justify: true,
  hyphens: true,
  columnWidth: 620,
  readingFont: 'descanso',
  zoom: 'fit-page',
  marginNotes: true,
  language: 'auto',
  railOpen: true,
  keepAwake: false,
  spread: 'single',
  pageTurn: true,
  version: 4,
}

export const EMPTY_PROGRESS = { cfi: '', fraction: 0, chapter: '' }

const storage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function read<T>(key: string): T | null {
  const ls = storage()
  if (!ls) return null
  try {
    const raw = ls.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  const ls = storage()
  if (!ls) return false
  try {
    ls.setItem(key, JSON.stringify(value))
    return true
  } catch (error) {
    console.warn('[open-reader] no se pudo guardar', error)
    return false
  }
}

const COLORS = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]
const STICKIES = Object.keys(STICKY_COLORS) as StickyColor[]

/** Drops or repairs whatever a backup (or an old version) left in one mark. */
function sanitizeAnnotation(value: unknown): Annotation | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<Annotation>
  if (typeof item.cfi !== 'string' || !item.cfi) return null
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback
  return {
    id: typeof item.id === 'string' && item.id ? item.id : uid(),
    kind: item.kind === 'bookmark' ? 'bookmark' : 'highlight',
    cfi: item.cfi,
    index: num(item.index, 0),
    text: typeof item.text === 'string' ? item.text : '',
    note: typeof item.note === 'string' ? item.note : '',
    color: COLORS.includes(item.color as HighlightColor) ? (item.color as HighlightColor) : 'amber',
    style: STYLE_KEYS.includes(item.style as HighlightStyle)
      ? (item.style as HighlightStyle)
      : 'highlight',
    chapter: typeof item.chapter === 'string' ? item.chapter : '',
    createdAt: num(item.createdAt, Date.now()),
    ...(item.liked ? { liked: true } : {}),
    ...(item.quoted ? { quoted: true } : {}),
    ...(STICKIES.includes(item.sticky as StickyColor) ? { sticky: item.sticky } : {}),
  }
}

const sanitizeAnnotations = (value: unknown): Annotation[] =>
  (Array.isArray(value) ? value : [])
    .map(sanitizeAnnotation)
    .filter((item): item is Annotation => item !== null)

const normalize = (record: BookRecord): BookRecord => ({
  meta: record.meta,
  progress: { ...EMPTY_PROGRESS, ...record.progress },
  annotations: sanitizeAnnotations(record.annotations),
})

function sanitizeMeta(value: unknown): BookMeta | null {
  if (!value || typeof value !== 'object') return null
  const meta = value as Partial<BookMeta>
  if (typeof meta.id !== 'string' || !meta.id) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Date.now())
  return {
    id: meta.id,
    title: typeof meta.title === 'string' ? meta.title : 'Sin título',
    author: typeof meta.author === 'string' ? meta.author : '',
    format: typeof meta.format === 'string' ? meta.format : 'LIBRO',
    fixedLayout: Boolean(meta.fixedLayout),
    addedAt: num(meta.addedAt),
    lastOpenedAt: num(meta.lastOpenedAt),
  }
}

function sanitizeProgress(value: unknown): BookProgress {
  const progress = (value ?? {}) as Partial<BookProgress>
  const fraction =
    typeof progress.fraction === 'number' && Number.isFinite(progress.fraction)
      ? Math.min(1, Math.max(0, progress.fraction))
      : 0
  return {
    cfi: typeof progress.cfi === 'string' ? progress.cfi : '',
    fraction,
    chapter: typeof progress.chapter === 'string' ? progress.chapter : '',
  }
}

/* --- settings and library index (small, stays in localStorage) ------------ */

export function loadSettings(): Settings {
  const saved = read<Partial<Settings>>(SETTINGS_KEY)
  const merged: Settings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) }
  // First visit: follow the system's dark preference; afterwards the reader decides.
  if (
    !saved &&
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    merged.theme = 'industrial'
  }
  if ((saved?.version ?? 1) < 2) {
    // names changed when the industrial theme replaced the old dark one, and
    // the default reading face moved from the book's own to Descanso
    const theme = merged.theme as string
    if (theme === 'light') merged.theme = 'paper'
    if (theme === 'dark') merged.theme = 'industrial'
    const font = merged.readingFont as string
    if (font === 'serif') merged.readingFont = 'editorial'
    if (font === 'sans') merged.readingFont = 'legible'
    if (font === 'book') merged.readingFont = 'descanso'
    merged.version = 2
  }
  if ((saved?.version ?? 1) < 3) {
    // On phones the 16px default felt tiny: bump the untouched default once.
    if (isCompactViewport() && merged.fontSize === 100) merged.fontSize = 115
    merged.version = 3
  }
  if ((saved?.version ?? 1) < 4) {
    // Phones read better as a continuous vertical scroll; pages stay one tap away.
    if (isCompactViewport() && merged.flow === 'paginated') merged.flow = 'scrolled'
    merged.version = 4
  }
  return merged
}

export function saveSettings(settings: Settings): boolean {
  return write(SETTINGS_KEY, settings)
}

export function listLibrary(): LibraryEntry[] {
  const list = read<LibraryEntry[]>(LIBRARY_KEY)
  if (!Array.isArray(list)) return []
  return list
    .filter((entry) => Boolean(entry?.id))
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
}

export function touchLibrary(entry: LibraryEntry): void {
  const list = listLibrary().filter((item) => item.id !== entry.id)
  // No cap: entries are tiny and dropping old ones hides books for good.
  write(LIBRARY_KEY, [entry, ...list])
}

export function removeFromLibrary(id: string): void {
  write(
    LIBRARY_KEY,
    listLibrary().filter((entry) => entry.id !== id),
  )
}

/* --- books: IndexedDB, so notes are not capped at 5 MB -------------------- */

export async function loadBook(id: string): Promise<BookRecord | null> {
  const stored = await idbGet<BookRecord>('books', id).catch(() => undefined)
  if (stored?.meta?.id) return normalize(stored)

  // one-time migration from the localStorage era
  const legacy = read<BookRecord>(bookKey(id))
  if (legacy?.meta?.id) {
    const record = normalize(legacy)
    await saveBook(record)
    storage()?.removeItem(bookKey(id))
    return record
  }
  return null
}

export async function saveBook(record: BookRecord): Promise<boolean> {
  try {
    await idbSet('books', record.meta.id, record)
    return true
  } catch (error) {
    console.warn('[open-reader] no se pudo guardar el libro', error)
    return false
  }
}

/* --- backup --------------------------------------------------------------- */

export interface Backup {
  app: 'open-reader'
  format: 'eridu'
  version: 1
  exportedAt: string
  books: BookRecord[]
}

export function exportBackup(records: BookRecord[]): string {
  const backup: Backup = {
    app: 'open-reader',
    format: 'eridu',
    version: 1,
    exportedAt: new Date().toISOString(),
    books: records,
  }
  return JSON.stringify(backup, null, 2)
}

/** Accepts a full backup or a single book record. Returns how many were stored. */
export async function importBackup(json: string): Promise<number> {
  const parsed = JSON.parse(json) as Partial<Backup> | BookRecord
  const books: BookRecord[] =
    'books' in parsed && Array.isArray(parsed.books)
      ? parsed.books
      : 'meta' in parsed && parsed.meta?.id
        ? [parsed as BookRecord]
        : []
  let stored = 0
  for (const raw of books) {
    const record = (raw ?? {}) as Partial<BookRecord>
    const meta = sanitizeMeta(record.meta)
    if (!meta) continue
    const merged: BookRecord = {
      meta,
      progress: sanitizeProgress(record.progress),
      annotations: sanitizeAnnotations(record.annotations),
    }
    if (await saveBook(merged)) {
      touchLibrary({
        id: merged.meta.id,
        title: merged.meta.title,
        author: merged.meta.author,
        format: merged.meta.format,
        fraction: merged.progress.fraction,
        lastOpenedAt: merged.meta.lastOpenedAt ?? Date.now(),
      })
      stored++
    }
  }
  return stored
}

/* --- storage meter -------------------------------------------------------- */

export async function storageEstimate(): Promise<{ used: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null
  try {
    const { usage, quota } = await navigator.storage.estimate()
    return { used: usage ?? 0, quota: quota ?? 0 }
  } catch {
    return null
  }
}

/** Asks the browser not to evict our notes when the disk gets tight. */
export async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage?.persist?.()
  } catch {
    /* not supported */
  }
}

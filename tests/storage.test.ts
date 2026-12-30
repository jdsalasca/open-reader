import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SETTINGS,
  EMPTY_PROGRESS,
  exportBackup,
  importBackup,
  listLibrary,
  loadBook,
  loadSettings,
  removeFromLibrary,
  saveBook,
  saveSettings,
  touchLibrary,
} from '../src/core/storage'
import { idbKeys, resetIdb } from '../src/core/idb'
import { COMPACT_QUERY } from '../src/core/viewport'
import type { BookRecord } from '../src/core/types'

const meta: BookRecord['meta'] = {
  id: 'abc123',
  title: 'El libro',
  author: 'Alguien',
  format: 'EPUB',
  fixedLayout: false,
  addedAt: 1,
  lastOpenedAt: 2,
}

describe('settings', () => {
  beforeEach(() => localStorage.clear())

  it('falls back to defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('round-trips a partial update on top of the defaults', () => {
    saveSettings({ ...DEFAULT_SETTINGS, theme: 'industrial', fontSize: 120 })
    expect(loadSettings()).toMatchObject({ theme: 'industrial', fontSize: 120, flow: 'paginated' })
  })

  it('survives corrupt json', () => {
    localStorage.setItem('openreader.v1.settings', '{not json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('follows the system dark preference on a first visit only', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    try {
      expect(loadSettings().theme).toBe('industrial')
      saveSettings({ ...DEFAULT_SETTINGS, theme: 'paper' })
      expect(loadSettings().theme).toBe('paper')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('migrates phone defaults once: larger type and vertical scroll', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === COMPACT_QUERY,
      media: query,
    }))
    try {
      localStorage.setItem(
        'openreader.v1.settings',
        JSON.stringify({ ...DEFAULT_SETTINGS, version: 2, fontSize: 100, flow: 'paginated' }),
      )
      const migrated = loadSettings()
      expect(migrated.fontSize).toBe(115)
      expect(migrated.flow).toBe('scrolled')
      expect(migrated.version).toBe(4)

      // A size the reader already picked is respected.
      localStorage.setItem(
        'openreader.v1.settings',
        JSON.stringify({ ...DEFAULT_SETTINGS, version: 2, fontSize: 132, flow: 'paginated' }),
      )
      const custom = loadSettings()
      expect(custom.fontSize).toBe(132)
      expect(custom.flow).toBe('scrolled')

      // Choices saved after the migration stay untouched.
      localStorage.setItem(
        'openreader.v1.settings',
        JSON.stringify({ ...DEFAULT_SETTINGS, version: 4, fontSize: 100, flow: 'paginated' }),
      )
      const kept = loadSettings()
      expect(kept.fontSize).toBe(100)
      expect(kept.flow).toBe('paginated')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps paginated flow by default on desktop', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    try {
      localStorage.clear()
      const settings = loadSettings()
      expect(settings.flow).toBe('paginated')
      expect(settings.fontSize).toBe(100)
      expect(settings.version).toBe(4)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('books', () => {
  beforeEach(async () => {
    localStorage.clear()
    await resetIdb()
  })

  it('stores notes and progress per book', async () => {
    const record: BookRecord = {
      meta,
      progress: { cfi: 'epubcfi(/6/4)', fraction: 0.4, chapter: 'Dos' },
      annotations: [
        {
          id: 'a1',
          kind: 'highlight',
          cfi: 'epubcfi(/6/4!/2,/1:0,/1:8)',
          index: 2,
          text: 'hola',
          note: '',
          color: 'amber',
          style: 'highlight',
          chapter: 'Dos',
          createdAt: 3,
        },
      ],
    }
    expect(await saveBook(record)).toBe(true)
    expect(await loadBook('abc123')).toMatchObject({
      progress: { fraction: 0.4 },
      annotations: [{ text: 'hola' }],
    })
    expect(await loadBook('otro')).toBeNull()
  })

  it('fills missing progress instead of returning undefined', async () => {
    await saveBook({ meta, progress: EMPTY_PROGRESS, annotations: [] })
    expect((await loadBook('abc123'))?.progress).toEqual(EMPTY_PROGRESS)
    expect((await loadBook('abc123'))?.annotations).toEqual([])
  })

  it('migrates a record saved in localStorage', async () => {
    localStorage.setItem(
      'openreader.v1.book.abc123',
      JSON.stringify({ meta, progress: { fraction: 0.7 }, annotations: [] }),
    )
    const record = await loadBook('abc123')
    expect(record?.progress.fraction).toBe(0.7)
    expect(localStorage.getItem('openreader.v1.book.abc123')).toBeNull()
  })

  it('keeps the most recent book first and drops duplicates', () => {
    touchLibrary({ id: 'a', title: 'A', author: '', format: 'EPUB', fraction: 0, lastOpenedAt: 1 })
    touchLibrary({ id: 'b', title: 'B', author: '', format: 'PDF', fraction: 0, lastOpenedAt: 2 })
    touchLibrary({ id: 'a', title: 'A', author: '', format: 'EPUB', fraction: 0.5, lastOpenedAt: 3 })
    expect(listLibrary().map((entry) => entry.id)).toEqual(['a', 'b'])
    removeFromLibrary('a')
    expect(listLibrary().map((entry) => entry.id)).toEqual(['b'])
  })

  it('keeps every book in the shelf, past the old 24-slot cap', async () => {
    for (let i = 0; i < 26; i++) {
      const id = `book-${i}`
      await saveBook({ meta: { ...meta, id }, progress: EMPTY_PROGRESS, annotations: [] })
      touchLibrary({ id, title: 'T', author: '', format: 'EPUB', fraction: 0, lastOpenedAt: i })
    }
    expect(listLibrary()).toHaveLength(26)
    expect((await idbKeys('books')).sort()).toHaveLength(26)
  })
})

describe('backup', () => {
  beforeEach(async () => {
    localStorage.clear()
    await resetIdb()
  })

  it('exports and re-imports a book', async () => {
    const record: BookRecord = { meta, progress: EMPTY_PROGRESS, annotations: [] }
    const json = exportBackup([record])
    expect(await importBackup(json)).toBe(1)
    expect((await loadBook('abc123'))?.meta.title).toBe('El libro')
  })

  it('rejects json that is not a backup', async () => {
    expect(await importBackup('{"hello":1}')).toBe(0)
  })

  it('repairs marks with unknown or missing values instead of throwing', async () => {
    const json = JSON.stringify({
      books: [
        {
          meta: { id: 'raro' },
          progress: { fraction: 7, cfi: 3 },
          annotations: [
            {
              id: 'a1',
              cfi: 'epubcfi(/6/2)',
              color: 'yellow',
              style: 'bogus',
              index: 'x',
              text: 5,
              note: null,
              createdAt: 'hoy',
              sticky: 'green',
              liked: 1,
            },
            { id: 'drop', cfi: '' },
            null,
          ],
        },
        { meta: { id: 'roto' }, annotations: 'no es lista' },
      ],
    })
    expect(await importBackup(json)).toBe(2)

    const fixed = await loadBook('raro')
    expect(fixed?.meta.title).toBe('Sin título')
    expect(fixed?.progress).toEqual({ cfi: '', fraction: 1, chapter: '' })
    expect(fixed?.annotations).toEqual([
      expect.objectContaining({
        id: 'a1',
        kind: 'highlight',
        color: 'amber',
        style: 'highlight',
        index: 0,
        text: '',
        note: '',
        liked: true,
      }),
    ])
    expect(fixed?.annotations[0].sticky).toBeUndefined()
    expect((await loadBook('roto'))?.annotations).toEqual([])
  })
})

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetIdb } from '../src/core/idb'
import { forgetLocalFile, loadLocalFile, saveLocalFile } from '../src/core/localFiles'
import { reopenBook } from '../src/core/handles'

const textOf = (file: File | null) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file as Blob)
  })

describe('local file copies', () => {
  beforeEach(async () => {
    await resetIdb()
  })

  it('saves and reloads the bytes, name and type of a shared book', async () => {
    const file = new File(['hola mundo'], 'cuento.pdf', { type: 'application/pdf' })
    await saveLocalFile('abc', file)
    const back = await loadLocalFile('abc')
    expect(back?.name).toBe('cuento.pdf')
    expect(back?.type).toBe('application/pdf')
    expect(await textOf(back)).toBe('hola mundo')
  })

  it('reopenBook falls back to the local copy when there is no file handle', async () => {
    await saveLocalFile('xyz', new File(['epub-ish'], 'libro.epub'))
    const reopened = await reopenBook('xyz')
    expect(reopened?.name).toBe('libro.epub')
    expect(await textOf(reopened)).toBe('epub-ish')
  })

  it('returns null for missing or forgotten copies', async () => {
    expect(await loadLocalFile('nope')).toBeNull()
    await saveLocalFile('abc', new File(['x'], 'a.epub'))
    await forgetLocalFile('abc')
    expect(await loadLocalFile('abc')).toBeNull()
  })
})

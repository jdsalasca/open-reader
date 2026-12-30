import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { optimizeBook } from '../src/core/optimizeBook'

const FB2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description><title-info><book-title>Cuento</book-title></title-info></description>
  <body><section><p>${'Había una vez un lector. '.repeat(40)}</p></section></body>
</FictionBook>`

const bytesOf = (file: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })

const EPUB = zipSync({
  mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  'META-INF/container.xml': strToU8('<container/>'),
  'OEBPS/text.xhtml': strToU8(`<html><body><p>${'texto '.repeat(200)}</p></body></html>`),
})

describe('optimizeBook', () => {
  it('packs an FB2 into a smaller deterministic FBZ', async () => {
    const file = new File([FB2], 'Cuento.fb2', { type: 'application/x-fictionbook+xml' })
    const first = await optimizeBook(file)
    expect(first.file.name).toBe('Cuento.fbz')
    expect(first.after).toBeLessThan(first.before)
    const zip = unzipSync(await bytesOf(first.file))
    expect(Object.keys(zip)).toEqual(['Cuento.fb2'])
    expect(strFromU8(zip['Cuento.fb2'])).toBe(FB2)

    const again = await optimizeBook(file)
    const a = await bytesOf(first.file)
    const b = await bytesOf(again.file)
    expect(Array.from(a)).toEqual(Array.from(b))
  })

  it('repacks an EPUB with the mimetype first and stored', async () => {
    const file = new File([EPUB], 'Libro.epub', { type: 'application/epub+zip' })
    const out = await optimizeBook(file)
    expect(out.file.name).toBe('Libro.epub')
    expect(out.after).toBeLessThanOrEqual(out.before)
    const entries = unzipSync(await bytesOf(out.file))
    expect(Object.keys(entries)[0]).toBe('mimetype')
    expect(strFromU8(entries.mimetype)).toBe('application/epub+zip')
    expect(strFromU8(entries['OEBPS/text.xhtml'])).toContain('texto')
  })

  it('leaves formats it cannot shrink untouched', async () => {
    for (const name of ['Libro.pdf', 'Libro.azw3', 'Libro.mobi']) {
      const file = new File(['contenido original'], name)
      const out = await optimizeBook(file)
      expect(out.file).toBe(file)
      expect(out.after).toBe(out.before)
    }
  })
})

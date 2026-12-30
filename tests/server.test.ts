// @vitest-environment node
// @ts-nocheck -- Node-oriented test: the app tsconfig ships DOM types only.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  authorOf,
  cleanName,
  createSharedServer,
  fileNameOf,
  titleOf,
  validFile,
} from '../server/server.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')
const pdfBytes = (tag: string) => Buffer.concat([PDF, Buffer.from(tag)])
const zipHead = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])
const mobiHead = (() => {
  const buf = Buffer.alloc(80)
  buf.write('BOOKMOBI', 60, 'latin1')
  return buf
})()

function serve(options: Parameters<typeof createSharedServer>[0]) {
  const server = createSharedServer(options)
  return new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

const upload = (base: string, name: string, bytes: Buffer) =>
  fetch(`${base}/api/books?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes,
  })

describe('magic-byte validation', () => {
  it('accepts real families and rejects mismatches', () => {
    expect(validFile('pdf', PDF)).toBe(true)
    expect(validFile('pdf', Buffer.from('<html>hola</html>'))).toBe(false)
    expect(validFile('html', Buffer.from('<html></html>'))).toBe(false)
    expect(validFile('epub', zipHead)).toBe(true)
    expect(validFile('cbz', zipHead)).toBe(true)
    expect(validFile('epub', PDF)).toBe(false)
    expect(validFile('mobi', mobiHead)).toBe(true)
    expect(validFile('azw3', mobiHead)).toBe(true)
    expect(validFile('mobi', PDF)).toBe(false)
    expect(validFile('fb2', Buffer.from('<?xml version="1.0"?><FictionBook></FictionBook>'))).toBe(true)
    expect(validFile('fb2', Buffer.from('<html></html>'))).toBe(false)
  })

  it('cleans names and derives titles', () => {
    expect(cleanName('..\\..\\evil.pdf')).toBe('evil.pdf')
    expect(cleanName('a\u0000b\nc.pdf')).toBe('abc.pdf')
    expect(cleanName('')).toBe('libro')
    expect(titleOf('Mi_libro-favorito.epub')).toBe('Mi libro-favorito')
    expect(titleOf('Cien años de soledad (edición ilustrada).epub')).toBe(
      'Cien años de soledad (edición ilustrada)',
    )
  })

  it('cleans libgen-style file names deterministically', () => {
    expect(
      titleOf('El arte de amar{Erich Fromm}(2017, ePubLibre){93711207} libgen.li.epub'),
    ).toBe('El arte de amar')
    expect(authorOf('El arte de amar{Erich Fromm}(2017, ePubLibre){93711207} libgen.li.epub')).toBe(
      'Erich Fromm',
    )

    const karamazov =
      '[Clásica Maior - Clásica Maior] Los hermanos Karamázov{Dostoevsky, Fyodor Mikhailovich}(2013, Alba Editorial){6296436} libgen.li (1).azw3'
    expect(titleOf(karamazov)).toBe('Los hermanos Karamázov')
    expect(authorOf(karamazov)).toBe('Fyodor Mikhailovich Dostoevsky')
    expect(fileNameOf(titleOf(karamazov), authorOf(karamazov), 'azw3')).toBe(
      'Los hermanos Karamázov - Fyodor Mikhailovich Dostoevsky.azw3',
    )

    // Hash braces and site names never leak into the author or title.
    expect(authorOf('Libro{12345678}(2020, Editorial){deadbeef} libgen.li.epub')).toBe('')
    expect(titleOf('Libro{12345678}(2020, Editorial){deadbeef} libgen.li.epub')).toBe('Libro')
    expect(titleOf('Algo (2019) [Serie] - libgen.li.epub')).toBe('Algo [Serie]')

    // Long names are cut at a word boundary instead of mid-word.
    const long = titleOf(`${'palabra '.repeat(30)}.epub`)
    expect(long).toMatch(/^(palabra )+palabra…$/)
    expect(long.length).toBeLessThanOrEqual(121)
  })
})

describe('shared shelf API', () => {
  let dataDir = ''
  let api: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'open-reader-shared-'))
    api = await serve({ dataDir, maxBytes: 2048, maxItems: 3, rateLimit: 40 })
  })

  afterAll(async () => {
    await api.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('starts empty and publishes the limits', async () => {
    const res = await fetch(`${api.base}/api/books`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ maxBytes: 2048, maxItems: 3, books: [] })
  })

  it('stores a PDF, lists it and serves it as a locked-down attachment', async () => {
    const res = await upload(api.base, 'Cuento de prueba.pdf', pdfBytes('uno'))
    expect(res.status).toBe(201)
    const created = await res.json()
    expect(created).toMatchObject({ name: 'Cuento de prueba.pdf', title: 'Cuento de prueba', format: 'PDF' })
    expect(created.url).toBe(`/api/books/${created.id}`)

    const list = await (await fetch(`${api.base}/api/books`)).json()
    expect(list.books).toHaveLength(1)
    expect(list.books[0].id).toBe(created.id)

    const file = await fetch(`${api.base}${created.url}`)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('application/octet-stream')
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')
    expect(file.headers.get('content-disposition')).toContain('attachment')
    expect(file.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(file.headers.get('content-security-policy')).toContain('sandbox')
    expect(Buffer.from(await file.arrayBuffer()).equals(pdfBytes('uno'))).toBe(true)

    const head = await fetch(`${api.base}${created.url}`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(pdfBytes('uno').length))
  })

  it('rejects disguised or unsupported files without storing them', async () => {
    const htmlAsPdf = await upload(api.base, 'trampa.pdf', Buffer.from('<script>alert(1)</script>'))
    expect(htmlAsPdf.status).toBe(415)
    const html = await upload(api.base, 'pagina.html', Buffer.from('<html></html>'))
    expect(html.status).toBe(415)
    const svg = await upload(api.base, 'x.svg', Buffer.from('<svg onload=alert(1)>'))
    expect(svg.status).toBe(415)
    const list = await (await fetch(`${api.base}/api/books`)).json()
    expect(list.books).toHaveLength(1)
  })

  it('rejects uploads over the size limit', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(4096, 0x41)])
    const res = await upload(api.base, 'grande.pdf', big)
    expect(res.status).toBe(413)
    const list = await (await fetch(`${api.base}/api/books`)).json()
    expect(list.books).toHaveLength(1)
  })

  it('keeps only the newest maxItems and deletes the rest from disk', async () => {
    for (const tag of ['dos', 'tres', 'cuatro']) {
      const res = await upload(api.base, `${tag}.pdf`, pdfBytes(tag))
      expect(res.status).toBe(201)
    }
    const list = await (await fetch(`${api.base}/api/books`)).json()
    expect(list.books.map((b: { title: string }) => b.title)).toEqual(['cuatro', 'tres', 'dos'])
    expect(readdirSync(join(dataDir, 'files')).filter((f) => f.endsWith('.bin'))).toHaveLength(3)
    const old = list.books.find((b: { title: string }) => b.title === 'dos')
    const gone = await fetch(`${api.base}/api/books/000000000000000000000000`)
    expect(gone.status).toBe(404)
    expect(old).toBeTruthy()
  })

  it('deduplicates identical content and moves it to the top', async () => {
    const first = await upload(api.base, 'repetido.pdf', pdfBytes('mismo'))
    const second = await upload(api.base, 'repetido.pdf', pdfBytes('mismo'))
    const a = await first.json()
    const b = await second.json()
    expect(a.id).toBe(b.id)
    const list = await (await fetch(`${api.base}/api/books`)).json()
    expect(list.books.filter((x: { id: string }) => x.id === a.id)).toHaveLength(1)
    expect(list.books[0].id).toBe(a.id)
  })

  it('stores the cleaned title, author and file name on upload', async () => {
    const res = await upload(
      api.base,
      'El arte de amar{Erich Fromm}(2017, ePubLibre){93711207} libgen.li.pdf',
      pdfBytes('fromm'),
    )
    expect(res.status).toBe(201)
    const created = await res.json()
    expect(created).toMatchObject({
      name: 'El arte de amar - Erich Fromm.pdf',
      title: 'El arte de amar',
      author: 'Erich Fromm',
      format: 'PDF',
    })
    const file = await fetch(`${api.base}${created.url}`)
    expect(file.headers.get('content-disposition')).toContain(
      encodeURIComponent('El arte de amar - Erich Fromm.pdf'),
    )
  })

  it('migrates old index entries to clean names on startup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-reader-legacy-'))
    const id = 'a'.repeat(24)
    mkdirSync(join(dir, 'files'))
    writeFileSync(join(dir, 'files', `${id}.bin`), pdfBytes('viejo'))
    writeFileSync(
      join(dir, 'index.json'),
      JSON.stringify({
        books: [
          {
            id,
            name: 'El arte de amar{Erich Fromm}(2017, ePubLibre){93711207} libgen.li.pdf',
            title: 'El arte de amar{Erich Fromm}(2017, ePubLibre){93711207} l',
            format: 'PDF',
            size: 123,
            uploadedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    )
    const legacy = await serve({ dataDir: dir, maxBytes: 2048, maxItems: 3 })
    try {
      const list = await (await fetch(`${legacy.base}/api/books`)).json()
      expect(list.books[0]).toMatchObject({
        name: 'El arte de amar - Erich Fromm.pdf',
        title: 'El arte de amar',
        author: 'Erich Fromm',
      })
    } finally {
      await legacy.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('never lets a hostile filename escape the headers or the folder', async () => {
    const res = await upload(api.base, '..\\..\\"evil\r\n.pdf', pdfBytes('hostil'))
    expect(res.status).toBe(201)
    const created = await res.json()
    expect(created.name).not.toContain('/')
    expect(created.name).not.toContain('\\')
    const file = await fetch(`${api.base}${created.url}`)
    expect(file.status).toBe(200)
    const disposition = file.headers.get('content-disposition') ?? ''
    expect(disposition).not.toContain('\n')
    expect(disposition).not.toContain('\r')
    const names = readdirSync(join(dataDir, 'files'))
    expect(names.every((f) => /^[a-f0-9]{24}\.bin$|^\.upload-/.test(f))).toBe(true)
  })

  it('throttles upload floods and rejects bad methods', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-reader-rate-'))
    const tiny = await serve({ dataDir: dir, maxBytes: 4096, maxItems: 5, rateLimit: 2 })
    try {
      expect((await upload(tiny.base, 'a.pdf', pdfBytes('a'))).status).toBe(201)
      expect((await upload(tiny.base, 'b.pdf', pdfBytes('b'))).status).toBe(201)
      expect((await upload(tiny.base, 'c.pdf', pdfBytes('c'))).status).toBe(429)
      expect((await fetch(`${tiny.base}/api/books`, { method: 'DELETE' })).status).toBe(405)
    } finally {
      await tiny.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

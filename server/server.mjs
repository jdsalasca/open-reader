// Shared shelf API for Open Reader.
//
// Zero dependencies on purpose: the NUC runs this in a node:22-alpine
// container. Uploads are anonymous but bounded: only known book formats whose
// magic bytes match, 20 MB per file, the last 10 kept. Files are stored under
// random content hashes and always served as attachments with a locked-down
// CSP, so a crafted "PDF" can never run as a page on this origin.

import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const MAX_BYTES = 20 * 1024 * 1024
export const MAX_ITEMS = 10

const FORMATS = {
  pdf: 'PDF',
  epub: 'EPUB',
  kepub: 'EPUB',
  mobi: 'MOBI',
  azw: 'MOBI',
  azw3: 'AZW3',
  kf8: 'AZW3',
  fb2: 'FB2',
  fbz: 'FB2',
  cbz: 'CBZ',
}

const extensionOf = (name) => {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim())
  return match ? match[1].toLowerCase() : ''
}

const isZip = (head) =>
  head.length >= 4 &&
  head[0] === 0x50 &&
  head[1] === 0x4b &&
  (head[2] === 3 || head[2] === 5 || head[2] === 7)

const looksLikeFb2 = (head) => {
  const text = head.toString('utf8').replace(/^\uFEFF/, '').trimStart()
  if (!text.startsWith('<')) return false
  return /<FictionBook[\s>]/i.test(text)
}

/** The extension picks the family; the first bytes have to agree with it. */
export function validFile(ext, head) {
  const kind = FORMATS[ext]
  if (!kind) return false
  if (kind === 'PDF') return head.length >= 5 && head.subarray(0, 5).toString('latin1') === '%PDF-'
  if (ext === 'epub' || ext === 'kepub' || ext === 'cbz' || ext === 'fbz') return isZip(head)
  if (kind === 'MOBI' || kind === 'AZW3') {
    if (head.length < 68) return false
    const magic = head.subarray(60, 68).toString('latin1')
    return magic === 'BOOKMOBI' || magic === 'TEXtREAd'
  }
  if (kind === 'FB2') return looksLikeFb2(head)
  return false
}

/** Keeps only a display name: no control chars, no directories, 160 chars max. */
export function cleanName(raw) {
  let name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\\/g, '/')
  name = name.split('/').pop() ?? ''
  name = name.replace(/\s+/g, ' ').trim().slice(0, 160)
  return name || 'libro'
}

const NOISE_WORDS = /\b(?:libgen(?:\.\w+)?|z-?lib(?:rary)?|1lib|annas?-?archive|epublibre|calibre)\b/gi
const YEAR_PARENS = /\(\s*(?:1[4-9]|20)\d{2}(?:\s*,\s*[^()]*)?\s*\)/g
const COPY_COUNTER = /\s*\(\s*\d{1,2}\s*\)\s*$/g
const LEADING_SERIES = /^\s*\[[^\]]*\]\s*/
const BRACE_GROUP = /\{[^{}]*\}/g
const NAME_SUFFIX = /\.[A-Za-z0-9]{1,8}$/
const EDGE_JUNK = /^[\s\-–—_,;:|."']+|[\s\-–—_,;:|."']+$/g

/** Author hidden in libgen-style names: "Title{Author, First}(2014, Editor)". */
export function authorOf(rawName) {
  let base = String(rawName ?? '').split(/[\\/]/).pop() ?? ''
  base = base.replace(NAME_SUFFIX, '')
  for (const match of base.matchAll(/\{([^{}]*)\}/g)) {
    const value = normalizeAuthor(match[1])
    if (value) return value
  }
  return ''
}

function normalizeAuthor(raw) {
  const value = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!value || value.length > 80) return ''
  const letters = value.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]/g) ?? []
  if (letters.length < 2) return ''
  if (/^[0-9a-f]{6,}$/i.test(value)) return ''
  if (/^(?:unknown|desconocido|anonymous|anónimo|autor)$/i.test(value)) return ''
  const comma = /^([^,]+),\s*(.+)$/.exec(value)
  if (comma) {
    const last = comma[1].trim()
    const rest = comma[2].trim()
    if (last && rest && last.split(/\s+/).length <= 4 && rest.split(/\s+/).length <= 5) {
      return `${rest} ${last}`
    }
  }
  return value
}

/**
 * Deterministic display title from noisy upload filenames. Cleans libgen-style
 * tags ({author}, {hash}, (year, publisher), [series], site names, copy
 * counters) without touching legitimate parentheses like "(edición ilustrada)".
 */
export function titleOf(rawName) {
  let name = String(rawName ?? '').split(/[\\/]/).pop() ?? ''
  name = name.replace(NAME_SUFFIX, '')
  name = name.replace(/[\u200b-\u200d\ufeff]/g, '')
  name = name.replace(BRACE_GROUP, ' ')
  name = name.replace(/_+/g, ' ')
  let previous
  do {
    previous = name
    name = name.replace(LEADING_SERIES, '')
  } while (name !== previous)
  name = name.replace(YEAR_PARENS, ' ')
  name = name.replace(COPY_COUNTER, ' ')
  name = name.replace(NOISE_WORDS, ' ')
  name = name.replace(/\(\s*\)|\[\s*\]/g, ' ')
  name = name.replace(/\s+/g, ' ').trim()
  name = name.replace(EDGE_JUNK, '').replace(EDGE_JUNK, '').trim()
  if (name.length > 120) {
    const cut = name.slice(0, 121)
    const space = cut.lastIndexOf(' ')
    name = `${(space > 60 ? cut.slice(0, space) : name.slice(0, 120)).trim()}…`
  }
  return name || 'Sin título'
}

/** Clean download file name: "Title - Author.ext", no path or control chars. */
export function fileNameOf(title, author, ext) {
  const clean = (value) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  let base = clean(title)
  if (!base || base === 'Sin título') base = 'libro'
  const by = clean(author)
  if (by) base = `${base} - ${by}`
  base =
    base
      .slice(0, 140)
      .replace(/[. ]+$/g, '')
      .trim() || 'libro'
  const suffix = String(ext || 'bin')
    .replace(/^\./, '')
    .toLowerCase()
  return `${base}.${suffix}`
}

const asciiFallback = (name) => {
  const flat = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .trim()
  return flat && flat !== 'libro' ? flat : 'libro.bin'
}

const DESKTOP_ORIGINS = new Set([
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
])

const sendJson = (res, status, body) => {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(text)
}

export function createSharedServer({
  dataDir,
  maxBytes = MAX_BYTES,
  maxItems = MAX_ITEMS,
  rateLimit = 10,
  rateWindowMs = 60_000,
} = {}) {
  if (!dataDir) throw new Error('dataDir is required')
  const filesDir = join(dataDir, 'files')
  const indexFile = join(dataDir, 'index.json')
  mkdirSync(filesDir, { recursive: true })

  let books = []
  try {
    const raw = JSON.parse(readFileSync(indexFile, 'utf8'))
    if (Array.isArray(raw?.books)) {
      books = raw.books
        .filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            /^[a-f0-9]{16,64}$/.test(item.id) &&
            typeof item.name === 'string' &&
            typeof item.format === 'string' &&
            existsSync(join(filesDir, `${item.id}.bin`)),
        )
        .map((item) => {
          if (item.nameVersion === 2 && typeof item.author === 'string') return item
          const ext = extensionOf(item.name) || String(item.format || 'bin').toLowerCase()
          const title = titleOf(item.name)
          const author = authorOf(item.name)
          return { ...item, name: fileNameOf(title, author, ext), title, author, nameVersion: 2 }
        })
    }
  } catch {
    books = []
  }

  const writeIndex = () => {
    const tmp = `${indexFile}.tmp`
    writeFileSync(tmp, JSON.stringify({ books }, null, 2))
    renameSync(tmp, indexFile)
  }
  writeIndex()

  // Commits (rename + index changes) run one at a time.
  let queue = Promise.resolve()
  const enqueue = (task) => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  const hits = new Map()
  const allowUpload = (ip) => {
    const now = Date.now()
    const list = (hits.get(ip) ?? []).filter((at) => now - at < rateWindowMs)
    if (list.length >= rateLimit) {
      hits.set(ip, list)
      return false
    }
    list.push(now)
    hits.set(ip, list)
    if (hits.size > 5000) hits.clear()
    return true
  }

  const publicBook = (item) => ({
    id: item.id,
    name: item.name,
    title: item.title,
    author: item.author ?? '',
    format: item.format,
    size: item.size,
    uploadedAt: item.uploadedAt,
    url: `/api/books/${item.id}`,
  })

  const handleUpload = async (req, res, url) => {
    const ip = req.socket.remoteAddress ?? 'unknown'
    if (!allowUpload(ip)) {
      res.setHeader('Retry-After', '60')
      sendJson(res, 429, { error: 'rate_limited' })
      req.resume()
      return
    }

    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) {
      sendJson(res, 413, { error: 'too_big', maxBytes })
      req.resume()
      return
    }

    const name = cleanName(url.searchParams.get('name'))
    const ext = extensionOf(name)
    if (!FORMATS[ext]) {
      sendJson(res, 415, { error: 'bad_type' })
      req.resume()
      return
    }

    const tmp = join(filesDir, `.upload-${randomBytes(8).toString('hex')}.tmp`)
    const out = createWriteStream(tmp)
    const hash = createHash('sha256')
    let size = 0
    let head = Buffer.alloc(0)
    try {
      for await (const chunk of req) {
        size += chunk.length
        if (size > maxBytes) {
          const error = new Error('too_big')
          error.code = 'TOO_BIG'
          throw error
        }
        hash.update(chunk)
        if (head.length < 1024) {
          head = Buffer.concat([head, chunk.subarray(0, 1024 - head.length)])
        }
        if (!out.write(chunk)) {
          await new Promise((resolve, reject) => {
            const onDrain = () => {
              out.off('error', onError)
              resolve()
            }
            const onError = (error) => {
              out.off('drain', onDrain)
              reject(error)
            }
            out.once('drain', onDrain)
            out.once('error', onError)
          })
        }
      }
      await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())))
    } catch (error) {
      out.destroy()
      rmSync(tmp, { force: true })
      if (error?.code === 'TOO_BIG') {
        sendJson(res, 413, { error: 'too_big', maxBytes })
        req.destroy()
      } else {
        sendJson(res, 400, { error: 'upload_failed' })
      }
      return
    }

    if (!size || !validFile(ext, head)) {
      rmSync(tmp, { force: true })
      sendJson(res, 415, { error: 'bad_type' })
      return
    }

    const sha256 = hash.digest('hex')
    const id = sha256.slice(0, 24)
    const title = titleOf(name)
    const author = authorOf(name)
    const book = {
      id,
      name: fileNameOf(title, author, ext),
      title,
      author,
      format: FORMATS[ext],
      size,
      uploadedAt: new Date().toISOString(),
      sha256,
      nameVersion: 2,
    }

    try {
      await enqueue(async () => {
        books = books.filter((item) => item.id !== id)
        rmSync(join(filesDir, `${id}.bin`), { force: true })
        renameSync(tmp, join(filesDir, `${id}.bin`))
        books.unshift(book)
        while (books.length > maxItems) {
          const dropped = books.pop()
          if (dropped) rmSync(join(filesDir, `${dropped.id}.bin`), { force: true })
        }
        writeIndex()
      })
    } catch {
      rmSync(tmp, { force: true })
      sendJson(res, 500, { error: 'store_failed' })
      return
    }
    sendJson(res, 201, publicBook(book))
  }

  const sendFile = (req, res, id, headOnly) => {
    const item = books.find((book) => book.id === id)
    if (!item) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }
    const file = join(filesDir, `${item.id}.bin`)
    let length = 0
    try {
      length = statSync(file).size
    } catch {
      sendJson(res, 404, { error: 'not_found' })
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': length,
      'Content-Disposition': `attachment; filename="${asciiFallback(item.name)}"; filename*=UTF-8''${encodeURIComponent(item.name)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': res.getHeader('Access-Control-Allow-Origin')
        ? 'cross-origin'
        : 'same-origin',
    })
    if (headOnly) {
      res.end()
      return
    }
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }

  // CORS for the Tauri desktop app, whose origin is tauri.localhost. Browsers
  // on the site itself stay same-origin and need no CORS headers.
  const allowDesktopOrigin = (req, res) => {
    const origin = req.headers.origin
    if (typeof origin !== 'string' || !DESKTOP_ORIGINS.has(origin)) return false
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    return true
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://open-reader.local')
      const path = url.pathname
      const cors = allowDesktopOrigin(req, res)

      if (req.method === 'OPTIONS') {
        if (!cors) {
          res.writeHead(403)
          res.end()
          return
        }
        res.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
        })
        res.end()
        return
      }

      if (path === '/api/books' || path === '/api/books/') {
        if (req.method === 'GET') {
          sendJson(res, 200, {
            maxBytes,
            maxItems,
            books: books.map(publicBook),
          })
          return
        }
        if (req.method === 'POST') {
          await handleUpload(req, res, url)
          return
        }
        res.setHeader('Allow', 'GET, POST')
        sendJson(res, 405, { error: 'method_not_allowed' })
        return
      }

      const match = /^\/api\/books\/([a-f0-9]{16,64})$/.exec(path)
      if (match && (req.method === 'GET' || req.method === 'HEAD')) {
        sendFile(req, res, match[1], req.method === 'HEAD')
        return
      }
      if (match) {
        res.setHeader('Allow', 'GET, HEAD')
        sendJson(res, 405, { error: 'method_not_allowed' })
        return
      }

      sendJson(res, 404, { error: 'not_found' })
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: 'server_error' })
      else res.destroy()
    }
  })
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const port = Number(process.env.PORT) || 3000
  const host = process.env.HOST || '0.0.0.0'
  const server = createSharedServer({
    dataDir: process.env.DATA_DIR || join(process.cwd(), 'data'),
    maxBytes: Number(process.env.MAX_BYTES) || MAX_BYTES,
    maxItems: Number(process.env.MAX_ITEMS) || MAX_ITEMS,
  })
  server.listen(port, host, () => {
    console.log(`[open-reader] shared shelf API on http://${host}:${port}`)
  })
}

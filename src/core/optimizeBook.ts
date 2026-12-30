// Upload optimizer for the shared shelf: re-encodes heavy images inside EPUB
// and CBZ, repacks ZIPs without wasting deflate on JPEGs, and packs FB2 as FBZ.
// Lazy-loaded only when someone shares a book; any failure keeps the original.

import { unzipSync, zipSync, type Zippable } from 'fflate'
import { extensionOf } from './book'

export interface OptimizedBook {
  file: File
  before: number
  after: number
}

interface ImageOptions {
  maxEdge: number
  quality: number
  minBytes: number
  png: boolean
}

/** Fixed timestamp so the repacked ZIP is deterministic for equal inputs. */
const FIXED_MTIME = new Date(Date.UTC(2000, 0, 1))
const STORED = /\.(?:jpe?g|png|gif|webp|woff2?|mp3|m4a|mp4|zip)$/i
const MAX_PIXELS = 40_000_000
// A repacked image must beat the original by at least 8% to be worth it.
const MIN_GAIN = 0.92

export async function optimizeBook(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<OptimizedBook> {
  const ext = extensionOf(file.name)
  try {
    if (ext === 'epub' || ext === 'kepub') {
      const out = await optimizeZip(
        file,
        { maxEdge: 900, quality: 0.74, minBytes: 30_000, png: true },
        false,
        onProgress,
      )
      return better(file, out)
    }
    if (ext === 'cbz') {
      const out = await optimizeZip(
        file,
        { maxEdge: 1600, quality: 0.8, minBytes: 60_000, png: false },
        true,
        onProgress,
      )
      return better(file, out)
    }
    if (ext === 'fb2') {
      const out = await packFb2(file)
      return better(file, out)
    }
  } catch {
    // A malformed image or zip must never block sharing the original file.
  }
  return { file, before: file.size, after: file.size }
}

async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

function better(original: File, candidate: File): OptimizedBook {
  if (candidate.size < original.size) {
    return { file: candidate, before: original.size, after: candidate.size }
  }
  return { file: original, before: original.size, after: original.size }
}

async function packFb2(file: File): Promise<File> {
  const bytes = await readBytes(file)
  const base = file.name.replace(/\.(?:fb2)$/i, '') || 'libro'
  const zip = zipSync(
    {
      [`${base}.fb2`]: [bytes, { level: 9, mtime: FIXED_MTIME }],
    },
    { level: 9 },
  )
  return new File([zip], `${base}.fbz`, { type: 'application/zip' })
}

async function optimizeZip(
  file: File,
  opts: ImageOptions,
  comic: boolean,
  onProgress?: (fraction: number) => void,
): Promise<File> {
  const raw = await readBytes(file)
  const entries = unzipSync(raw)
  const names = Object.keys(entries)
  const candidates = names.filter(
    (name) =>
      !name.startsWith('__MACOSX/') &&
      /\.(?:jpe?g|png)$/i.test(name) &&
      entries[name].length >= opts.minBytes,
  )
  const replaced = new Map<string, Uint8Array>()
  for (let index = 0; index < candidates.length; index += 1) {
    const name = candidates[index]
    const smaller = await optimizeImage(name, entries[name], opts)
    if (smaller) replaced.set(name, smaller)
    onProgress?.((index + 1) / candidates.length)
  }

  const isEpub = !comic && file.name.toLowerCase().endsWith('.epub')
  const mimetype = isEpub ? entries.mimetype : undefined
  const zippable: Zippable = {}
  if (mimetype) zippable.mimetype = [mimetype, { level: 0, mtime: FIXED_MTIME }]
  for (const name of names) {
    if (name === 'mimetype' && mimetype) continue
    const data = replaced.get(name) ?? entries[name]
    // Already-compressed payloads gain nothing from deflate; store them as is.
    const store = name === 'mimetype' || STORED.test(name)
    zippable[name] = [data, { level: store ? 0 : 9, mtime: FIXED_MTIME }]
  }
  const zipped = zipSync(zippable, { level: 9 })
  const type = comic ? 'application/vnd.comicbook+zip' : 'application/epub+zip'
  return new File([zipped], file.name, { type })
}

async function optimizeImage(
  name: string,
  bytes: Uint8Array,
  opts: ImageOptions,
): Promise<Uint8Array | null> {
  const isPng = /\.png$/i.test(name)
  const isJpeg = /\.jpe?g$/i.test(name)
  if (!isJpeg && !(isPng && opts.png)) return null
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(bytes)], { type: isPng ? 'image/png' : 'image/jpeg' }),
    )
  } catch {
    return null
  }
  try {
    if (bitmap.width * bitmap.height > MAX_PIXELS) return null
    const scale = Math.min(1, opts.maxEdge / Math.max(bitmap.width, bitmap.height))
    if (isPng && scale === 1 && bytes.length < 250_000) return null
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    if (!isPng) {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, isPng ? 'image/png' : 'image/jpeg', isPng ? undefined : opts.quality),
    )
    if (!blob || blob.size >= bytes.length * MIN_GAIN) return null
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    bitmap.close?.()
  }
}

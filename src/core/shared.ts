import { isDesktop } from '../core/desktop'

export interface SharedBook {
  id: string
  name: string
  title: string
  author?: string
  format: string
  size: number
  uploadedAt: string
  url: string
}

export interface SharedList {
  maxBytes: number
  maxItems: number
  books: SharedBook[]
}

export type SharedErrorCode =
  | 'too_big'
  | 'bad_type'
  | 'rate_limited'
  | 'not_found'
  | 'network'
  | 'server'

export class SharedError extends Error {
  constructor(public code: SharedErrorCode) {
    super(code)
    this.name = 'SharedError'
  }
}

const codeOf = (status: number): SharedErrorCode => {
  if (status === 413) return 'too_big'
  if (status === 415) return 'bad_type'
  if (status === 429) return 'rate_limited'
  if (status === 404) return 'not_found'
  return 'server'
}

const DESKTOP_API = 'https://open-reader.eridu.top'

/** Absolute API URL inside the desktop app, where the site is not the origin. */
export function apiUrl(path: string, desktop = isDesktop()): string {
  if (!desktop || !path.startsWith('/')) return path
  return `${DESKTOP_API}${path}`
}

export async function listSharedBooks(): Promise<SharedList> {
  let res: Response
  try {
    res = await fetch(apiUrl('/api/books'), { headers: { accept: 'application/json' } })
  } catch {
    throw new SharedError('network')
  }
  if (!res.ok) throw new SharedError(codeOf(res.status))
  const data = (await res.json().catch(() => null)) as SharedList | null
  if (!data || !Array.isArray(data.books)) throw new SharedError('server')
  return data
}

/** Raw body upload so the server can stream it under a hard size cap. */
export function uploadSharedBook(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<SharedBook> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', apiUrl(`/api/books?name=${encodeURIComponent(file.name)}`))
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    }
    xhr.onerror = () => reject(new SharedError('network'))
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
        resolve(xhr.response as SharedBook)
      } else {
        reject(new SharedError(codeOf(xhr.status)))
      }
    }
    xhr.send(file)
  })
}

export async function downloadSharedBook(book: SharedBook): Promise<File> {
  let res: Response
  try {
    res = await fetch(apiUrl(book.url))
  } catch {
    throw new SharedError('network')
  }
  if (!res.ok) throw new SharedError(codeOf(res.status))
  const blob = await res.blob()
  return new File([blob], book.name || 'libro', {
    type: blob.type || 'application/octet-stream',
  })
}

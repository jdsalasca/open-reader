import { idbDel, idbGet, idbSet } from './idb'

interface StoredFile {
  name: string
  type: string
  bytes: ArrayBuffer
}

async function bytesOf(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()
  // older Safari / jsdom
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

/**
 * Keeps a copy of a book (bytes included) in IndexedDB. Shared books use it so
 * they stay on the reader's device after the server shelf rotates them out.
 */
export async function saveLocalFile(id: string, file: File): Promise<void> {
  try {
    const bytes = await bytesOf(file)
    await idbSet('files', id, { name: file.name, type: file.type, bytes } satisfies StoredFile)
  } catch (error) {
    console.warn('[open-reader] no se pudo guardar la copia local', error)
  }
}

export async function loadLocalFile(id: string): Promise<File | null> {
  try {
    const stored = await idbGet<StoredFile>('files', id)
    if (!stored?.bytes) return null
    return new File([stored.bytes], stored.name || 'libro', {
      type: stored.type || 'application/octet-stream',
    })
  } catch {
    return null
  }
}

export async function forgetLocalFile(id: string): Promise<void> {
  await idbDel('files', id).catch(() => undefined)
}

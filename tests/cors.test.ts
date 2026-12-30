// @ts-nocheck -- Node-oriented test: the app tsconfig ships DOM types only.
// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSharedServer } from '../server/server.mjs'

describe('desktop CORS', () => {
  let api: { base: string; close: () => Promise<void> }
  const dir = mkdtempSync(join(tmpdir(), 'or-cors-'))

  beforeAll(async () => {
    const server = createSharedServer({ dataDir: dir })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo
        api = {
          base: `http://127.0.0.1:${port}`,
          close: () => new Promise((done) => server.close(() => done())),
        }
        resolve()
      })
    })
  })

  afterAll(async () => {
    await api?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('allows the Tauri desktop origin and its preflight', async () => {
    const res = await fetch(`${api.base}/api/books`, {
      headers: { Origin: 'http://tauri.localhost' },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost')

    const pre = await fetch(`${api.base}/api/books`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://tauri.localhost',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost')
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST')
    expect(pre.headers.get('access-control-allow-headers')).toContain('Content-Type')
  })

  it('does not open the API to arbitrary web origins', async () => {
    const res = await fetch(`${api.base}/api/books`, {
      headers: { Origin: 'https://evil.example' },
    })
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    const pre = await fetch(`${api.base}/api/books`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    })
    expect(pre.status).toBe(403)
    expect(pre.headers.get('access-control-allow-origin')).toBeNull()
  })
})

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const EPUB = path.resolve('tests/fixtures/lector.epub')
const PDF_BYTES = fs.readFileSync(path.resolve('tests/fixtures/prueba.pdf'))
const SHARED_ID = 'aaaabbbbccccddddeeeeffff'

const sharedBook = (over: Record<string, unknown> = {}) => ({
  id: SHARED_ID,
  name: 'Cuento compartido.pdf',
  title: 'Cuento compartido',
  format: 'PDF',
  size: PDF_BYTES.length,
  uploadedAt: new Date().toISOString(),
  url: `/api/books/${SHARED_ID}`,
  ...over,
})

test('la estantería compartida abre un libro y queda guardado en local aunque el servidor lo rote', async ({
  page,
}) => {
  let books = [sharedBook()]
  await page.route('**/api/books**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/books' && request.method() === 'GET') {
      return route.fulfill({ json: { maxBytes: 20 * 1024 * 1024, maxItems: 10, books } })
    }
    if (url.pathname === `/api/books/${SHARED_ID}` && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
        body: PDF_BYTES,
      })
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })

  await page.goto('/')
  await expect(page.locator('.shared')).toBeVisible()
  await expect(page.locator('.shared .card')).toHaveCount(1)
  await expect(page.locator('.shared .card')).toContainText('Cuento compartido')

  // Open the shared book: it downloads into the reader.
  await page.locator('.shared .card__action').click()
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page).toHaveTitle(/· Open Reader$/, { timeout: 30_000 })

  // Back on the shelf it is now a local book too.
  await page.locator('.topbar .topbar__left button').first().click()
  await expect(page.locator('.shelf__recent li.card')).toHaveCount(1)

  // The server shelf rotates the book out; the local copy still reopens.
  books = []
  await page.reload()
  await expect(page.locator('.shared__empty')).toBeVisible()
  await expect(page.locator('.shelf__recent li.card')).toHaveCount(1)
  await page.locator('.shelf__recent .card__action').click()
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page).toHaveTitle(/· Open Reader$/, { timeout: 30_000 })
})

test('si la API compartida falla, la estantería local sigue funcionando (fail-open)', async ({ page }) => {
  await page.route('**/api/books**', (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('.shared')).toHaveCount(0)
  await expect(page.locator('section.drop')).toBeVisible()
  await expect(page.locator('.hero')).toBeVisible()
  await page.setInputFiles('input[type=file]', EPUB)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
})

test('compartir un libro rechaza formatos raros en el cliente y sube los válidos', async ({ page }) => {
  const uploaded: unknown[] = []
  let posts = 0
  await page.route('**/api/books**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/books' && request.method() === 'GET') {
      return route.fulfill({
        json: { maxBytes: 20 * 1024 * 1024, maxItems: 10, books: uploaded },
      })
    }
    if (url.pathname === '/api/books' && request.method() === 'POST') {
      posts += 1
      const name = url.searchParams.get('name') ?? 'libro.epub'
      const book = sharedBook({
        id: 'f'.repeat(24),
        name,
        title: name.replace(/\.[^.]+$/, ''),
        format: 'EPUB',
        url: `/api/books/${'f'.repeat(24)}`,
      })
      uploaded.unshift(book)
      return route.fulfill({ status: 201, json: book })
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })

  await page.goto('/')
  await expect(page.locator('.shared')).toBeVisible()
  await expect(page.locator('.shared__empty')).toBeVisible()

  // A webpage disguised as a book never leaves the browser.
  await page.locator('.shared input[type=file]').setInputFiles({
    name: 'virus.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<script>alert(1)</script>'),
  })
  await expect(page.locator('.shared .notice')).toBeVisible()
  expect(posts).toBe(0)
  expect(uploaded).toHaveLength(0)

  // A real book uploads and shows up in the shared shelf.
  await page.locator('.shared input[type=file]').setInputFiles(EPUB)
  await expect(page.locator('.shared .notice--ok')).toBeVisible()
  await expect(page.locator('.shared .card')).toHaveCount(1)
  expect(posts).toBe(1)
  expect(uploaded).toHaveLength(1)
})

test('optimiza al compartir: EPUB pesado y FB2 a FBZ', async ({ page }) => {
  const uploads: { name: string; body: Buffer }[] = []
  await page.route('**/api/books**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/books' && request.method() === 'GET') {
      return route.fulfill({ json: { maxBytes: 20 * 1024 * 1024, maxItems: 10, books: [] } })
    }
    if (url.pathname === '/api/books' && request.method() === 'POST') {
      const name = url.searchParams.get('name') ?? ''
      uploads.push({ name, body: request.postDataBuffer() ?? Buffer.alloc(0) })
      return route.fulfill({
        status: 201,
        json: sharedBook({
          id: 'a'.repeat(24),
          name,
          title: 'Libro',
          format: name.endsWith('.fbz') ? 'FB2' : 'EPUB',
          url: `/api/books/${'a'.repeat(24)}`,
        }),
      })
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })

  await page.goto('/')
  await expect(page.locator('.shared')).toBeVisible()

  const heavyPath = path.resolve('tests/fixtures/pesado.epub')
  const heavySize = fs.statSync(heavyPath).size
  await page.locator('.shared input[type=file]').setInputFiles(heavyPath)
  await expect(page.locator('.shared .notice--ok')).toContainText('→')
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0].name).toBe('pesado.epub')
  expect(uploads[0].body.subarray(0, 2).toString()).toBe('PK')
  expect(uploads[0].body.length).toBeLessThan(heavySize * 0.6)

  // The optimized EPUB still opens in the reader.
  const optimized = test.info().outputPath('optimizado.epub')
  fs.writeFileSync(optimized, uploads[0].body)
  await page.locator('input[accept*=".epub"]').first().setInputFiles(optimized)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page).toHaveTitle(/El libro pesado · Open Reader/, { timeout: 30_000 })
  await page.locator('.topbar .topbar__left button').first().click()

  // FB2 is packed as FBZ.
  const fb2Path = path.resolve('tests/fixtures/mini.fb2')
  const fb2Size = fs.statSync(fb2Path).size
  await page.locator('.shared input[type=file]').setInputFiles(fb2Path)
  await expect.poll(() => uploads.length).toBe(2)
  expect(uploads[1].name).toBe('mini.fbz')
  expect(uploads[1].body.subarray(0, 2).toString()).toBe('PK')
  expect(uploads[1].body.length).toBeLessThan(fb2Size)
})

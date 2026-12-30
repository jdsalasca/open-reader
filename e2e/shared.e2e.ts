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

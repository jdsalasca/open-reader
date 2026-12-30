import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const LONG_BOOK = path.resolve('tests/fixtures/libro-largo.epub')

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Minimal FB2 with one section; each entry is a line (or <empty-line/>). */
function makeFb2(title: string, lines: string[]): string {
  const body = lines
    .map((line) => (line === '<empty-line/>' ? line : `<p>${escapeXml(line)}</p>`))
    .join('')
  return `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description>
    <title-info><book-title>${escapeXml(title)}</book-title><lang>es</lang></title-info>
    <document-info><id>reflow-test</id></document-info>
  </description>
  <body><section>${body}</section></body>
</FictionBook>`
}

const BROKEN_LINES = [
  'Lineas de prueba',
  'La casa estaba al final del camino de tierra',
  'y nadie recordaba quien habia plantado el viejo',
  'arbol del jardin. Cada manana el sol entraba',
  'por la ventana y la luz dibujaba figuras en',
  'el suelo de madera mientras el silencio se',
  'instalaba en la cocina como un huesped que',
  'no necesitaba invitacion. Entonces la mujer',
  'abria la puerta y salia a respirar el aire',
  'frio de la montana.',
  'Los ninos corrian hacia el rio con sus redes',
  'improvisadas y volvian al mediodia con los',
  'bolsillos llenos de piedras y de historias',
  'que contaban a gritos mientras la abuela',
  'murmuraba una cancion antigua que nadie re-',
  'cordaba y que hablaba de barcos y de viajes',
  'largos por el mar del norte. La tarde caia',
  'despacio sobre los tejados del pueblo y el',
  'humo subia recto hacia un cielo sin nubes.',
  '<empty-line/>',
  'Mas tarde el viajero llamo a la puerta con',
  'energia y pregunto por una habitacion para',
  'pasar la noche antes de seguir su camino.',
  '—Pase usted —dijo la mujer—, aqui hay sitio',
  'para quedarse hasta que amanezca manana.',
]

const BROKEN_PARAGRAPHS = [
  'Lineas de prueba',
  'La casa estaba al final del camino de tierra y nadie recordaba quien habia plantado el viejo arbol del jardin. Cada manana el sol entraba por la ventana y la luz dibujaba figuras en el suelo de madera mientras el silencio se instalaba en la cocina como un huesped que no necesitaba invitacion. Entonces la mujer abria la puerta y salia a respirar el aire frio de la montana.',
  'Los ninos corrian hacia el rio con sus redes improvisadas y volvian al mediodia con los bolsillos llenos de piedras y de historias que contaban a gritos mientras la abuela murmuraba una cancion antigua que nadie recordaba y que hablaba de barcos y de viajes largos por el mar del norte. La tarde caia despacio sobre los tejados del pueblo y el humo subia recto hacia un cielo sin nubes.',
  'Mas tarde el viajero llamo a la puerta con energia y pregunto por una habitacion para pasar la noche antes de seguir su camino.',
  '—Pase usted —dijo la mujer—, aqui hay sitio para quedarse hasta que amanezca manana.',
]

async function openBuffer(page: Page, name: string, text: string) {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', {
    name,
    mimeType: 'application/x-fictionbook+xml',
    buffer: Buffer.from(text, 'utf8'),
  })
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(1200)
}

async function bookParagraphs(page: Page) {
  return page.evaluate(() => {
    const view = document.querySelector('foliate-view') as unknown as {
      renderer: { getContents: () => { doc: Document }[] }
      lastLocation?: { fraction: number }
    }
    const doc = view.renderer.getContents()[0].doc
    return {
      reflow: doc.documentElement.getAttribute('data-or-reflow'),
      paragraphs: Array.from(doc.querySelectorAll('p'))
        .map((p) => ({ text: (p.textContent ?? '').trim(), cls: p.className }))
        .filter((p) => p.text),
    }
  })
}

test.describe('reflujo estructural al cargar', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('une las líneas rotas de un FB2 y respeta títulos, pausas y diálogo', async ({ page }) => {
    await page.route('**/api/books**', (route) =>
      route.fulfill({ json: { maxBytes: 20_971_520, maxItems: 10, books: [] } }),
    )
    await openBuffer(page, 'lineas.fb2', makeFb2('Lineas', BROKEN_LINES))
    const info = await bookParagraphs(page)
    expect(info.reflow).toBe('1')
    expect(info.paragraphs.map((p) => p.text)).toEqual(BROKEN_PARAGRAPHS)
    expect(info.paragraphs[2].text).toContain('recordaba')
    expect(info.paragraphs[2].text).not.toMatch(/re-\s*cordaba/)
    // Smart justification still runs on the rebuilt paragraphs.
    expect(info.paragraphs.some((p) => p.cls.includes('or-justify') || p.cls.includes('or-ragged'))).toBe(
      true,
    )
  })

  test('no toca un EPUB normal', async ({ page }) => {
    await page.route('**/api/books**', (route) =>
      route.fulfill({ json: { maxBytes: 20_971_520, maxItems: 10, books: [] } }),
    )
    await page.goto('/')
    await page.setInputFiles('input[type=file]', LONG_BOOK)
    await page.waitForSelector('foliate-view', { timeout: 30_000 })
    await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
    await page.waitForTimeout(800)
    const info = await bookParagraphs(page)
    expect(info.reflow).toBeNull()
    expect(info.paragraphs.length).toBeGreaterThan(3)
  })

  test('al reabrir un libro reflotado retoma cerca de la página donde se dejó', async ({ page }) => {
    const lines: string[] = []
    for (let i = 0; i < 14; i++) lines.push(...BROKEN_LINES.slice(1, 19))
    const buffer = Buffer.from(makeFb2('Largo', lines), 'utf8')
    const id = 'a'.repeat(24)
    await page.route('**/api/books**', (route) => {
      const request = route.request()
      const pathname = new URL(request.url()).pathname
      if (pathname === `/api/books/${id}`) {
        return route.fulfill({
          status: 200,
          contentType: 'application/octet-stream',
          body: buffer,
        })
      }
      if (request.method() === 'GET') {
        return route.fulfill({
          json: {
            maxBytes: 20_971_520,
            maxItems: 10,
            books: [
              {
                id,
                name: 'largo.fb2',
                title: 'Largo',
                author: '',
                format: 'FB2',
                size: buffer.length,
                uploadedAt: new Date().toISOString(),
                url: `/api/books/${id}`,
              },
            ],
          },
        })
      }
      return route.fulfill({ status: 404, json: { error: 'not_found' } })
    })
    await page.goto('/')
    await page.waitForSelector('.shared .card__action')
    await page.locator('.shared .card__action').click()
    await page.waitForSelector('foliate-view', { timeout: 30_000 })
    await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
    await page.waitForTimeout(1200)
    expect((await bookParagraphs(page)).reflow).toBe('1')

    const before = await page.evaluate(async () => {
      const view = document.querySelector('foliate-view') as unknown as {
        goToFraction: (fraction: number) => Promise<void>
        lastLocation?: { fraction: number }
      }
      await view.goToFraction(0.5)
      return view.lastLocation?.fraction ?? 0
    })
    expect(before).toBeGreaterThan(0.3)
    await page.waitForTimeout(1100)
    await page.locator('.topbar__left button').first().click()
    await page.waitForSelector('.shelf__recent .card__action')
    await page.locator('.shelf__recent .card__action').first().click()
    await page.waitForSelector('foliate-view', { timeout: 30_000 })
    await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
    await page.waitForTimeout(1500)
    const after = await page.evaluate(
      () =>
        (document.querySelector('foliate-view') as unknown as { lastLocation?: { fraction: number } })
          .lastLocation?.fraction ?? 0,
    )
    expect(after).toBeGreaterThan(0.3)
    expect(after).toBeLessThan(0.7)
  })
})

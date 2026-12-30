import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const BOOK = path.resolve('tests/fixtures/libro-largo.epub')

const BASE = {
  theme: 'paper',
  language: 'es',
  version: 4,
  flow: 'paginated',
  justify: true,
  hyphens: true,
  columnWidth: 620,
  spread: 'single',
  railOpen: false,
}

async function openBook(page: Page, settings: Record<string, unknown>) {
  await page.addInitScript((value) => {
    localStorage.setItem('openreader.v1.settings', JSON.stringify(value))
  }, settings)
  await page.route('**/api/books**', (route) =>
    route.fulfill({ json: { maxBytes: 20_971_520, maxItems: 10, books: [] } }),
  )
  await page.goto('/')
  await page.setInputFiles('input[type=file]', BOOK)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(1000)
}

/** Reads the smart-justification classes from the book's own document. */
async function blockInfo(page: Page, id?: string) {
  return page.evaluate((target) => {
    const view = document.querySelector('foliate-view') as unknown as {
      renderer: { getContents: () => { doc: Document }[] }
    }
    const doc = view.renderer.getContents()[0].doc
    const one = (el: Element) => ({
      cls: el.className,
      align: doc.defaultView!.getComputedStyle(el).textAlign,
    })
    if (target) return one(doc.getElementById(target)!)
    const blocks = Array.from(doc.querySelectorAll('p, li, blockquote, dd, dt, figcaption'))
    return {
      justify: blocks.filter((el) => el.classList.contains('or-justify')).length,
      ragged: blocks.filter((el) => el.classList.contains('or-ragged')).length,
      first: one(blocks[0]),
    }
  }, id) as Promise<{
    cls: string
    align: string
    justify?: number
    ragged?: number
    first?: { cls: string; align: string }
  }>
}

test.describe('justificación inteligente', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('justifica lo parejo y deja a la izquierda lo que se estiraría', async ({ page }) => {
    await openBook(page, { ...BASE, fontSize: 100 })

    // Normal column: the fixture's prose is comfortable justified text.
    await expect.poll(async () => (await blockInfo(page)).justify).toBeGreaterThan(0)
    const normal = await blockInfo(page)
    expect(normal.first!.cls).toContain('or-justify')
    expect(normal.first!.align).toBe('justify')

    // Inject edge cases and trigger a layout pass with A+.
    await page.evaluate(() => {
      const view = document.querySelector('foliate-view') as unknown as {
        renderer: { getContents: () => { doc: Document }[] }
      }
      const doc = view.renderer.getContents()[0].doc
      const ns = doc.documentElement.namespaceURI
      const host = doc.createElementNS(ns, 'div')
      const paragraph = (id: string, align?: string) => {
        const el = doc.createElementNS(ns, 'p')
        el.setAttribute('id', id)
        if (align) el.setAttribute('style', `text-align:${align}`)
        host.appendChild(el)
        return el
      }
      const bad = paragraph('t-bad')
      bad.appendChild(doc.createTextNode('Uno dos '))
      const gap = doc.createElementNS(ns, 'span')
      gap.setAttribute('style', 'display:inline-block;width:28%')
      bad.appendChild(gap)
      bad.appendChild(
        doc.createTextNode(
          ' tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince.',
        ),
      )
      const centered = paragraph('t-center', 'center')
      centered.appendChild(
        doc.createTextNode(
          'Este párrafo está centrado a propósito por el libro y debe seguir centrado aunque tenga muchas palabras para justificar.',
        ),
      )
      const broken = paragraph('t-br')
      broken.appendChild(doc.createTextNode('Primera línea con varias palabras'))
      broken.appendChild(doc.createElementNS(ns, 'br'))
      broken.appendChild(doc.createTextNode('Segunda línea con varias palabras'))
      broken.appendChild(doc.createElementNS(ns, 'br'))
      broken.appendChild(doc.createTextNode('Tercera línea con varias palabras'))
      doc.body.appendChild(host)
    })

    await page.locator('.more > button').click()
    await page.locator('.menu__step').nth(1).click()
    await page.waitForTimeout(700)

    expect(await blockInfo(page, 't-bad')).toMatchObject({ cls: 'or-ragged', align: 'start' })
    expect(await blockInfo(page, 't-center')).toMatchObject({ cls: '', align: 'center' })
    expect(await blockInfo(page, 't-br')).toMatchObject({ cls: 'or-ragged', align: 'start' })

    // Turning the setting off removes the smart classes and left-aligns all.
    await page.locator('.more > button').click()
    await page.keyboard.press('Escape')
    await page.getByTitle('Panel lateral').click()
    await page.getByRole('tab', { name: 'Ajustes' }).click()
    await page.getByRole('switch', { name: 'Justificar texto' }).click()
    await expect.poll(async () => (await blockInfo(page)).justify).toBe(0)
    expect((await blockInfo(page)).ragged).toBe(0)
    expect((await blockInfo(page)).first!.align).toBe('start')
  })
})

test.describe('justificación inteligente en celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('con letra grande y columna estrecha no fuerza espacios enormes', async ({ page }) => {
    await openBook(page, { ...BASE, fontSize: 150, columnWidth: 360 })
    await expect.poll(async () => (await blockInfo(page)).ragged).toBeGreaterThan(0)
    const info = await blockInfo(page)
    expect(info.justify).toBe(0)
    expect(info.first).toMatchObject({ align: 'start' })
    expect(info.first!.cls).toContain('or-ragged')
  })
})

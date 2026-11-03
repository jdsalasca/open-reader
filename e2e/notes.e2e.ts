import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const BOOK = path.resolve('tests/fixtures/lector.epub')
const LONG_BOOK = path.resolve('tests/fixtures/libro-largo.epub')
const PDF = path.resolve('tests/fixtures/prueba.pdf')

const SIZES = [
  { name: 'compu', width: 1440, height: 900 },
  { name: 'tablet', width: 834, height: 1112 },
  { name: 'celular', width: 390, height: 844 },
]

/** Selecciona un párrafo dentro del visor y avisa a la app, como un arrastre. */
async function selectParagraph(page: Page, index: number) {
  await page.evaluate((i) => {
    const view = document.querySelector('foliate-view') as unknown as {
      renderer: { getContents: () => Array<{ doc: Document }> }
    }
    const [{ doc }] = view.renderer.getContents()
    const paragraphs = doc.querySelectorAll('p')
    const range = doc.createRange()
    range.selectNodeContents(paragraphs[i])
    const selection = doc.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    doc.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  }, index)
  await page.locator('.selbar').waitFor({ state: 'visible' })
}

async function openBook(page: Page, file = BOOK) {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', file)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await page.waitForTimeout(1500)
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } })

    test('la estantería no desborda', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator('section.drop')).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow).toBeLessThanOrEqual(0)
    })

    test('abre un PDF', async ({ page }) => {
      await page.goto('/')
      await page.setInputFiles('input[type=file]', PDF)
      // el título solo lleva el sufijo cuando el visor logra montar el documento
      await expect(page).toHaveTitle(/· Open Reader$/, { timeout: 30_000 })
    })

    test('vaciar la estantería', async ({ page }) => {
      await openBook(page)
      await page.locator('.topbar .topbar__left button').first().click()
      await expect(page.locator('li.card')).toHaveCount(1)

      await page.locator('.shelf__foot-actions button').first().click()
      const dialog = page.locator('dialog[open]')
      await dialog.locator('.btn--danger').click()
      await expect(page.locator('li.card')).toHaveCount(0)
    })

    test('exporta e importa las notas', async ({ page }) => {
      await openBook(page)
      await page.locator('.topbar .topbar__left button').first().click()
      await expect(page.locator('li.card')).toHaveCount(1)

      const download = page.waitForEvent('download')
      await page.locator('.shelf__foot-actions button').nth(1).click()
      const file = await (await download).path()

      await page.setInputFiles('input[accept*=".eridu"]', file)
      await expect(page.locator('li.card')).toHaveCount(1)
      await expect(page.locator('.notice')).toHaveCount(0)
    })

    test('subrayar no cambia de página', async ({ page }) => {
      await openBook(page, LONG_BOOK)
      const slider = page.locator('.progress')
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press('ArrowRight')
        await page.waitForTimeout(120)
      }
      await page.waitForTimeout(900)
      const before = await slider.inputValue()

      await selectParagraph(page, 0)
      await page.locator('.selbar .swatch').first().click()
      await page.waitForTimeout(1400)

      expect(await slider.inputValue()).toBe(before)
    })

    test('subrayar, comentar y borrar', async ({ page }) => {
      await openBook(page)

      // un subrayado sin texto no dibuja burbuja: solo la banda
      await selectParagraph(page, 1)
      await page.locator('.selbar .swatch').first().click()
      await expect(page.locator('.comment-bubble')).toHaveCount(0)

      // con comentario sí aparece la burbuja numerada
      await selectParagraph(page, 1)
      await page.locator('.selbar__action').first().click()
      const dialog = page.locator('dialog[open]')
      await dialog.locator('textarea').fill('una nota de prueba')
      await dialog.locator('button[type=submit]').click()
      await expect(page.locator('.comment-bubble')).toHaveCount(1)

      // abrir la nota y borrarla pide confirmación en dos pasos
      await page.locator('.comment-bubble').click()
      await expect(dialog.locator('textarea')).toHaveValue('una nota de prueba')
      await dialog.locator('.btn--danger').click()
      await expect(page.locator('.comment-bubble')).toHaveCount(1)
      await dialog.locator('.btn--danger').click()
      await expect(page.locator('.comment-bubble')).toHaveCount(0)
    })
  })
}

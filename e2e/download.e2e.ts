import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const EPUB = path.resolve('tests/fixtures/lector.epub')
const PDF = path.resolve('tests/fixtures/prueba.pdf')
const CBZ = path.resolve('tests/fixtures/mini.cbz')

async function openBook(page: Page, file: string) {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', file)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(800)
}

test.describe('descargar y exportar a PDF', () => {
  test('el menú de tres puntos baja el original y un PDF con portada', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('openreader.v1.settings', JSON.stringify({ language: 'es', theme: 'paper', version: 2 })),
    )
    await openBook(page, EPUB)
    const more = page.locator('.more > button')
    await expect(more).toHaveAttribute('aria-haspopup', 'menu')
    await more.click()
    const menu = page.locator('.menu')
    await expect(menu).toBeVisible()
    await expect(menu.locator('.menu__item')).toHaveCount(2)
    await expect(menu).toContainText('Descargar original')
    await expect(menu).toContainText('EPUB')
    await expect(menu).toContainText('Descargar en PDF')

    const originalPromise = page.waitForEvent('download')
    await menu.locator('.menu__item').nth(0).click()
    const original = await originalPromise
    expect(original.suggestedFilename()).toBe('lector.epub')
    await expect(page.locator('.menu')).toHaveCount(0)

    await more.click()
    const pdfPromise = page.waitForEvent('download', { timeout: 60_000 })
    await page.locator('.menu__item').nth(1).click()
    const pdf = await pdfPromise
    expect(pdf.suggestedFilename()).toBe('el-taller-de-papel.pdf')
    const bytes = fs.readFileSync((await pdf.path())!)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(20_000)
    await expect(page.locator('.toast')).toContainText('PDF listo')
  })

  test('un cómic CBZ se exporta con sus páginas', async ({ page }) => {
    await openBook(page, CBZ)
    await page.locator('.more > button').click()
    const pdfPromise = page.waitForEvent('download', { timeout: 60_000 })
    await page.locator('.menu__item').nth(1).click()
    const pdf = await pdfPromise
    expect(pdf.suggestedFilename()).toBe('mini-cbz.pdf')
    const bytes = fs.readFileSync((await pdf.path())!)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(10_000)
  })

  test('un PDF original no se re-exporta: solo ofrece descargarlo', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('openreader.v1.settings', JSON.stringify({ language: 'es', theme: 'paper', version: 2 })),
    )
    await openBook(page, PDF)
    await page.locator('.more > button').click()
    const items = page.locator('.menu__item')
    await expect(items).toHaveCount(1)
    await expect(items.first()).toContainText('Descargar original')
    await expect(items.first()).toContainText('PDF')
  })

  test('el menú se cierra con Escape y con clic fuera', async ({ page }) => {
    await openBook(page, EPUB)
    const more = page.locator('.more > button')
    await more.click()
    await expect(page.locator('.menu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.menu')).toHaveCount(0)
    await more.click()
    await page.mouse.click(720, 450)
    await expect(page.locator('.menu')).toHaveCount(0)
  })

  test('el teclado abre el menú y recorre sus opciones', async ({ page }) => {
    await openBook(page, EPUB)
    const more = page.locator('.more > button')
    await more.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.menu')).toBeVisible()
    await expect(page.locator('.menu__step').first()).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.menu__step').nth(1)).toBeFocused()
  })

  test('el menú agranda la letra sin cerrarse', async ({ page }) => {
    await openBook(page, EPUB)
    const before = await page.evaluate(
      () => JSON.parse(localStorage.getItem('openreader.v1.settings') ?? '{}').fontSize,
    )
    await page.locator('.more > button').click()
    await page.locator('.menu__step').nth(1).click()
    await expect(page.locator('.menu')).toBeVisible()
    await expect(page.locator('.menu__size-value')).toHaveText(`${before + 10}%`)
    const after = await page.evaluate(
      () => JSON.parse(localStorage.getItem('openreader.v1.settings') ?? '{}').fontSize,
    )
    expect(after).toBe(before + 10)
  })
})

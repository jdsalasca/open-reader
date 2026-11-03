import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import path from 'node:path'

const BOOK = path.resolve('tests/fixtures/lector.epub')

const SIZES = [
  { name: 'compu', width: 1440, height: 900 },
  { name: 'tablet', width: 834, height: 1112 },
  { name: 'celular', width: 390, height: 844 },
]

const THEMES = ['paper', 'industrial']

/** Deja el tema fijado antes de que arranque la app (evita un parpadeo). */
async function useTheme(page: import('@playwright/test').Page, theme: string) {
  await page.addInitScript(
    (value) =>
      localStorage.setItem(
        'openreader.v1.settings',
        JSON.stringify({ theme: value, language: 'es', version: 2 }),
      ),
    theme,
  )
}

async function serious(page: import('@playwright/test').Page) {
  const report = await new AxeBuilder({ page }).analyze()
  return report.violations
    .filter((item) => item.impact === 'serious' || item.impact === 'critical')
    .map((item) => `${item.id}: ${item.nodes.length}`)
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    test.describe(`accesibilidad · ${size.name} · ${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height } })

      test('la estantería no tiene fallos graves', async ({ page }) => {
        await useTheme(page, theme)
        await page.goto('/')
        expect(await serious(page)).toEqual([])
      })

      test('el lector no tiene fallos graves', async ({ page }) => {
        await useTheme(page, theme)
        await page.goto('/')
        await page.setInputFiles('input[type=file]', BOOK)
        await page.waitForSelector('foliate-view', { timeout: 30_000 })
        await page.waitForTimeout(1800)
        expect(await serious(page)).toEqual([])
      })
    })
  }
}

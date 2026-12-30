import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const BOOK = path.resolve('tests/fixtures/libro-largo.epub')

async function openBook(page: Page, file: string) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('openreader.v1.settings')) {
      localStorage.setItem('openreader.v1.settings', JSON.stringify({ language: 'es', version: 2 }))
    }
  })
  await page.goto('/')
  await page.setInputFiles('input[type=file]', file)
  await page.waitForSelector('foliate-view', { timeout: 30_000 })
  await expect(page.locator('.stage__loading')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(800)
}

test.describe('lectura en celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('arranca en vertical a pantalla completa y el menú se esconde y vuelve', async ({
    page,
  }) => {
    await openBook(page, BOOK)
    const flow = () =>
      page.evaluate(
        () =>
          (document.querySelector('foliate-view') as unknown as { renderer: HTMLElement }).renderer.getAttribute(
            'flow',
          ),
      )
    expect(await flow()).toBe('scrolled')
    const settings = () =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('openreader.v1.settings') ?? '{}') as Record<string, unknown>,
      )
    await expect.poll(async () => (await settings()).flow).toBe('scrolled')
    expect(await settings()).toMatchObject({ fontSize: 115, version: 4 })

    const reader = page.locator('.reader')
    await expect(reader).toHaveClass(/is-compact/)
    await expect(reader).not.toHaveClass(/is-chrome-hidden/)

    // Full-bleed paper on phones: no rounded floating card.
    const box = await page.locator('.stage__sheet').boundingBox()
    expect(Math.round(box!.width)).toBe(390)
    expect(Math.round(box!.x)).toBe(0)

    // The chrome slides away on its own after a few seconds; the position
    // pill stays behind so the reader always knows where they are.
    await expect(reader).toHaveClass(/is-chrome-hidden/, { timeout: 7000 })
    const hud = page.locator('.reader__hud')
    await expect(hud).toBeVisible()
    await expect(hud).toContainText('%')
    const firstHud = await hud.innerText()
    await page.evaluate(async () => {
      const view = document.querySelector('foliate-view') as unknown as {
        goToFraction: (fraction: number) => Promise<void>
      }
      await view.goToFraction(0.5)
    })
    await expect.poll(async () => await hud.innerText()).not.toBe(firstHud)

    const tapPage = () =>
      page.evaluate(() => {
        const view = document.querySelector('foliate-view') as unknown as {
          renderer: { getContents: () => { doc: Document }[] }
        }
        const [{ doc }] = view.renderer.getContents()
        const frame = doc.defaultView!.frameElement!.getBoundingClientRect()
        const x = -frame.left + 8
        const y = 420 - frame.top
        doc.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
        doc.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
      })

    // Tapping the page brings the compact chrome back; the pill steps aside.
    await tapPage()
    await expect(reader).not.toHaveClass(/is-chrome-hidden/)
    await expect(hud).toBeHidden()

    const titles = await page
      .locator('.topbar .icon-btn:visible, .more > .icon-btn:visible')
      .evaluateAll((els) => els.map((el) => el.getAttribute('title')))
    expect(titles).toContain('Volver a la estantería')
    expect(titles).toContain('Panel lateral')
    expect(titles.some((title) => /Atajos|Pantalla completa|Mantener/.test(title ?? ''))).toBe(false)

    // Hiding the chrome again brings the pill back; tapping the pill opens the menu.
    await tapPage()
    await expect(reader).toHaveClass(/is-chrome-hidden/)
    await expect(hud).toBeVisible()
    await hud.click()
    await expect(reader).not.toHaveClass(/is-chrome-hidden/)
  })

  test('A+ agranda la letra y Ajustes permite volver a páginas', async ({ page }) => {
    await openBook(page, BOOK)
    await page.locator('.more > button').click()
    // The menu is opaque so the page text cannot bleed through it.
    const menuAlpha = await page.locator('.menu').evaluate((el) => {
      const parts = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
      return parts.length > 3 ? parts[3] : 1
    })
    expect(menuAlpha).toBe(1)
    await page.locator('.menu__step').nth(1).click()
    await expect(page.locator('.menu__size-value')).toHaveText('125%')
    await page.keyboard.press('Escape')

    await page.getByTitle('Panel lateral').click()
    await page.getByRole('tab', { name: 'Ajustes' }).click()
    // Overlay panel: solid surface, touch-sized close, no floating collapse tab.
    await expect(page.locator('.rail__close')).toBeVisible()
    await expect(page.locator('.rail__collapse')).toBeHidden()
    const panelAlpha = await page.locator('.rail').evaluate((el) => {
      const parts = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
      return parts.length > 3 ? parts[3] : 1
    })
    expect(panelAlpha).toBe(1)
    const sliderFill = await page
      .locator('.field input[type=range]')
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--p').trim())
    expect(sliderFill).toMatch(/%$/)
    await page.getByRole('button', { name: 'Páginas', exact: true }).click()
    const flow = () =>
      page.evaluate(
        () =>
          (document.querySelector('foliate-view') as unknown as { renderer: HTMLElement }).renderer.getAttribute(
            'flow',
          ),
      )
    await expect.poll(flow).toBe('paginated')

    // In page mode a side tap turns the page; center tap toggles chrome.
    await page.getByTitle('Panel lateral').click()
    await page.waitForTimeout(400)
    const before = await page.evaluate(
      () => (document.querySelector('foliate-view') as unknown as { lastLocation?: { fraction: number } }).lastLocation?.fraction ?? 0,
    )
    await page.evaluate(() => {
      const view = document.querySelector('foliate-view') as unknown as {
        renderer: { getContents: () => { doc: Document }[] }
      }
      const [{ doc }] = view.renderer.getContents()
      const frame = doc.defaultView!.frameElement!.getBoundingClientRect()
      const width = window.innerWidth
      // right zone in the visible page
      const x = -frame.left + width - 30
      const y = 420 - frame.top
      doc.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
      doc.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
    })
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (document.querySelector('foliate-view') as unknown as { lastLocation?: { fraction: number } })
                .lastLocation?.fraction ?? 0,
          ),
      )
      .toBeGreaterThan(before)
  })
})

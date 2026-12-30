import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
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

test.describe('teclado y estantería', () => {
  test('Space activa el botón enfocado en vez de pasar de página', async ({ page }) => {
    await openBook(page)
    const panelButton = page.locator('.topbar__actions button').last()
    const before = await page.locator('.rail').count()
    await panelButton.focus()
    await page.keyboard.press('Space')
    await expect.poll(() => page.locator('.rail').count()).not.toBe(before)
  })

  test('la ayuda muestra los atajos y el marcador cuelga una cinta', async ({ page }) => {
    await useSpanish(page)
    await openBook(page)
    await page.keyboard.press('?')
    const dialog = page.locator('dialog[open]')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('kbd').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.keyboard.press('b')
    await expect(page.locator('.stage__ribbon')).toHaveCount(1)
    await page.keyboard.press('b')
    await expect(page.locator('.stage__ribbon')).toHaveCount(0)
  })

  test('soltar un libro sobre la zona de carga lo abre una sola vez', async ({ page }) => {
    const bytes = fs.readFileSync(BOOK).toString('base64')
    await page.addInitScript(() => {
      const original = crypto.subtle.digest.bind(crypto.subtle)
      const counter = { value: 0 }
      ;(window as unknown as { __digests?: { value: number } }).__digests = counter
      crypto.subtle.digest = (...args) => {
        counter.value += 1
        return original(...args)
      }
    })
    await page.goto('/')
    await page.evaluate((b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const file = new File([bin], 'lector.epub', { type: 'application/epub+zip' })
      const data = new DataTransfer()
      data.items.add(file)
      const zone = document.querySelector('section.drop')!
      zone.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }),
      )
    }, bytes)
    await page.waitForSelector('foliate-view', { timeout: 30_000 })
    const digests = await page.evaluate(
      () => (window as unknown as { __digests: { value: number } }).__digests.value,
    )
    expect(digests).toBe(1)
  })

  test('conserva la última página al salir enseguida', async ({ page }) => {
    await openBook(page, LONG_BOOK)
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowRight')
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(250)
    await page.locator('.topbar .topbar__left button').first().click()

    const storedFraction = () =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('open-reader')
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        const books = await new Promise<Array<{ progress: { fraction: number } }>>(
          (resolve, reject) => {
            const request = db.transaction('books', 'readonly').objectStore('books').getAll()
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          },
        )
        db.close()
        return books[0]?.progress.fraction ?? -1
      })
    await expect.poll(storedFraction).toBeGreaterThan(0)
  })

  test('la portada ofrece continuar el último libro', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'openreader.v1.library',
        JSON.stringify([
          {
            id: 'a',
            title: 'Cien años de soledad',
            author: 'García Márquez',
            format: 'EPUB',
            fraction: 0.62,
            lastOpenedAt: Date.now(),
          },
        ]),
      ),
    )
    await page.goto('/')
    const resume = page.locator('.hero__resume')
    await expect(resume).toBeVisible()
    await expect(resume).toContainText('Cien años de soledad')
    await expect(page.locator('.hero__art')).toHaveCount(1)
  })

  test('limpiar la búsqueda vacía también el campo', async ({ page }) => {
    await openBook(page)
    await page.locator('.rail__tabs button').nth(1).click()
    const input = page.locator('.search input[type=search]')
    await input.fill('libro')
    await input.press('Enter')
    await page.locator('.search__clear').click()
    await expect(input).toHaveValue('')
  })
})

/** Fija el idioma para que los botones de Ajustes se puedan buscar por texto. */
async function useSpanish(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem('openreader.v1.settings', JSON.stringify({ language: 'es', version: 2 })),
  )
}

test.describe('dos páginas y animación', () => {
  test('el EPUB pasa a dos páginas y vuelve a una', async ({ page }) => {
    await useSpanish(page)
    await openBook(page)
    const gap = () =>
      page.evaluate(() => {
        const view = document.querySelector('foliate-view') as unknown as {
          renderer?: HTMLElement
        }
        return view?.renderer?.getAttribute('gap') ?? null
      })
    expect(await gap()).toBe('15%')

    await page.getByRole('tab', { name: 'Ajustes' }).click()
    await page.getByRole('button', { name: 'Dos', exact: true }).click()
    await expect(page.locator('.stage__sheet')).toHaveClass(/stage__sheet--spread/)
    await expect.poll(gap).toBe('6%')
    await expect(page.locator('.stage__folio')).toBeVisible()

    await page.getByRole('button', { name: 'Una', exact: true }).click()
    await expect(page.locator('.stage__sheet')).not.toHaveClass(/stage__sheet--spread/)
    await expect.poll(gap).toBe('15%')
  })

  test('pasar página usa la transición de libro', async ({ page }) => {
    await page.addInitScript(() => {
      const original = document.startViewTransition?.bind(document)
      const state = { count: 0 }
      ;(window as unknown as { __turns?: { count: number } }).__turns = state
      if (!original) return
      document.startViewTransition = ((callback?: () => void | Promise<void>) => {
        state.count += 1
        return original(callback)
      }) as typeof document.startViewTransition
    })
    await openBook(page)
    const turns = () =>
      page.evaluate(() => (window as unknown as { __turns: { count: number } }).__turns.count)
    await page.keyboard.press('ArrowRight')
    await expect.poll(turns, { timeout: 5000 }).toBe(1)
    await expect(page.locator('html')).toHaveAttribute('data-turn', 'next')
    await expect(page.locator('html')).toHaveAttribute('data-spread', 'single')

    // La siguiente pulsación entra en cuanto la anterior termina.
    await expect
      .poll(
        async () => {
          await page.keyboard.press('ArrowRight')
          return turns()
        },
        { intervals: [350], timeout: 6000 },
      )
      .toBe(2)
  })

  test('el folio muestra título, capítulo y progreso sin cortar la cabecera', async ({ page }) => {
    await useSpanish(page)
    await openBook(page)
    const folio = page.locator('.stage__folio')
    await expect(folio).toBeVisible()
    await expect(folio).toContainText('El taller de papel')
    await expect(folio).toContainText('Leer es un acto de resistencia')
    await expect(folio).toContainText('%')
    const fits = await page
      .locator('.topbar__chapter-label')
      .evaluate((el) => el.scrollWidth <= el.clientWidth)
    expect(fits).toBe(true)

    await page.getByRole('tab', { name: 'Ajustes' }).click()
    await page.getByRole('button', { name: 'Vertical', exact: true }).click()
    await expect(page.locator('.stage__folio')).toHaveCount(0)
    await page.getByRole('button', { name: 'Páginas', exact: true }).click()
    await expect(page.locator('.stage__folio')).toBeVisible()
  })

  test('el PDF pasa a dos páginas y vuelve a una', async ({ page }) => {
    await useSpanish(page)
    await page.goto('/')
    await page.setInputFiles('input[type=file]', PDF)
    await page.waitForSelector('foliate-view', { timeout: 30_000 })
    await page.waitForTimeout(1500)
    // A PDF without a table of contents shows the page number, not "Cover"/"no location".
    await expect(page.locator('.statusbar__readout')).toContainText('pág. 1')
    await expect(page.locator('.topbar__chapter-label')).toContainText('pág. 1')
    await expect(page.locator('.stage__folio')).toHaveCount(0)
    const spread = () =>
      page.evaluate(() => {
        const view = document.querySelector('foliate-view') as unknown as {
          renderer?: { spread?: string }
        }
        return view?.renderer?.spread ?? null
      })
    expect(await spread()).toBe('none')

    await page.getByRole('tab', { name: 'Ajustes' }).click()
    await page.getByRole('button', { name: 'Dos', exact: true }).click()
    await expect.poll(spread, { timeout: 10_000 }).toBe('both')

    // Tras la portada, la siguiente vista trae dos páginas.
    await page.waitForTimeout(600)
    await page.keyboard.press('ArrowRight')
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const view = document.querySelector('foliate-view') as unknown as {
              renderer: { getContents: () => unknown[] }
            }
            return view.renderer.getContents().length
          }),
        { timeout: 10_000 },
      )
      .toBe(2)

    await page.getByRole('button', { name: 'Una', exact: true }).click()
    await expect.poll(spread, { timeout: 10_000 }).toBe('none')
  })

  test('el tamaño de letra cambia en el EPUB', async ({ page }) => {
    await useSpanish(page)
    await openBook(page)
    await page.getByRole('tab', { name: 'Ajustes' }).click()
    const fontPx = () =>
      page.evaluate(() => {
        const view = document.querySelector('foliate-view') as unknown as {
          renderer: { getContents: () => { doc: Document }[] }
        }
        const doc = view.renderer.getContents()[0]?.doc
        return doc ? parseFloat(getComputedStyle(doc.documentElement).fontSize) : 0
      })
    const before = await fontPx()
    expect(before).toBeGreaterThan(0)
    const slider = page.locator('.rail__panel input[type=range]').first()
    await slider.focus()
    await page.keyboard.press('End')
    await expect.poll(fontPx, { timeout: 5000 }).toBeGreaterThan(before)
  })
})

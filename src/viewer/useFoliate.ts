import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Annotation,
  LocationInfo,
  SelectionInfo,
  Settings,
  ThemeMode,
  TocItem,
} from '../core/types'
import { bookStyles, SPREAD_GAP, spreadNominalWidth } from '../core/reading'
import { smartJustifyDocument } from '../core/justify'
import { repairLineBrokenDocument } from '../core/reflow'
import { drawAnnotation, searchDraw, searchDrawOptions } from '../core/mark'
import {
  bookAuthor,
  bookTitle,
  createView,
  toLocation,
  type FoliateBook,
  type FoliateLocation,
  type FoliateView,
} from '../core/foliate'
import { normalizeToc } from '../core/toc'
import { visibleAnchors, type DrawnMark, type VisibleWindow } from '../core/markers'

export interface BookInfo {
  title: string
  author: string
  toc: TocItem[]
  fixedLayout: boolean
  /** The engine's parsed book, for exporting its sections. */
  source: FoliateBook
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export type TapZone = 'left' | 'center' | 'right'

export interface FoliateHandlers {
  onBook: (info: BookInfo) => void
  onLocation: (location: LocationInfo) => void
  onSelection: (selection: SelectionInfo | null) => void
  onAnnotationClick: (id: string, rect: Rect) => void
  onError: (error: unknown) => void
  onReady: () => void
  onKeyDown: (event: KeyboardEvent) => void
  /** Short tap on the page, for mobile tap zones and the chrome toggle. */
  onTap?: (zone: TapZone) => void
  /** The reader started scrolling/swiping; mobile chrome hides itself. */
  onInteract?: () => void
}

export interface FoliateOptions extends FoliateHandlers {
  file: File | null
  initialCfi: string
  initialFraction?: number
  settings: Settings
  theme: ThemeMode
  annotations: Annotation[]
}

const frameRectOf = (doc: Document): DOMRect | null => {
  const frame = doc.defaultView?.frameElement as HTMLElement | null
  return frame ? frame.getBoundingClientRect() : null
}

/**
 * The sheet, not the viewport, decides the text column: a huge
 * `max-inline-size` keeps the paginator at one page at a time, and the gap
 * becomes the page margin (see `sheetWidth()` in ReaderScreen).
 */
function applyLayout(view: FoliateView, settings: Settings): void {
  if (view.isFixedLayout) {
    view.renderer.setAttribute('zoom', settings.zoom)
    return
  }
  view.renderer.setAttribute('flow', settings.flow)
  if (settings.flow === 'scrolled') {
    view.renderer.setAttribute('max-inline-size', `${settings.columnWidth}px`)
    view.renderer.removeAttribute('gap')
  } else if (settings.spread === 'double') {
    // Two columns per sheet: the paginator splits the width in two.
    view.renderer.setAttribute('max-inline-size', `${spreadNominalWidth(settings.columnWidth)}px`)
    view.renderer.setAttribute('gap', `${SPREAD_GAP}%`)
  } else {
    view.renderer.setAttribute('max-inline-size', '4000px')
    // Phones get slimmer page margins so the text column is comfortable.
    const width = window.innerWidth
    view.renderer.setAttribute('gap', width <= 480 ? '8%' : width <= 700 ? '10%' : '15%')
  }
}

/**
 * Waits for the next page to be painted before the "after" snapshot is taken.
 * Timers instead of requestAnimationFrame: rAF is delayed inside a view
 * transition callback. PDF canvases and fixed-layout images load async.
 */
async function settle(view: FoliateView): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
  if (!view.isFixedLayout) return
  const deadline = performance.now() + 1200
  const ready = () =>
    (view.renderer.getContents?.() ?? []).every(({ doc }) => {
      if (!doc) return true
      const pdf = doc.querySelector('#canvas')
      if (pdf && doc.documentElement.dataset.orReady !== '1') return false
      return Array.from(doc.images ?? []).every((image) => image.complete)
    })
  while (!ready() && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
}

/**
 * Inside a view-transition update callback requestAnimationFrame is delayed
 * until the snapshot is taken. pdf.js paints its pages on rAF, so the "after"
 * snapshot would catch blank canvases. Swap rAF for timers while the fixed
 * pages render, then restore it.
 */
async function withTimerFrames<T>(run: () => Promise<T>): Promise<T> {
  const raf = window.requestAnimationFrame
  const caf = window.cancelAnimationFrame
  window.requestAnimationFrame = (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 0)
  window.cancelAnimationFrame = (id: number) => window.clearTimeout(id)
  try {
    return await run()
  } finally {
    window.requestAnimationFrame = raf
    window.cancelAnimationFrame = caf
  }
}

export function useFoliate(options: FoliateOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<FoliateView | null>(null)
  const handlers = useRef(options)
  const annotationsRef = useRef(options.annotations)
  const settingsRef = useRef(options.settings)
  /** CFIs ya entregados al motor, para poder retirarlos cuando se borran. */
  const painted = useRef(new Set<string>())
  /**
   * Where the engine actually drew each mark, in page coordinates. Sale de los
   * rectángulos que foliate ya calcula al pintar: no hay que resolver CFIs ni
   * adivinar cuándo está listo el DOM.
   */
  const drawn = useRef(new Map<string, DrawnMark>())
  /** Sube cada vez que el motor pinta una marca: avisa a la capa de burbujas. */
  const [marksVersion, setMarksVersion] = useState(0)
  const redrawRef = useRef<() => void>(() => undefined)
  const retryTimer = useRef<number | undefined>(undefined)
  const retries = useRef(0)
  const searchToken = useRef(0)
  /** Last CFI the engine reported, to reopen a fixed-layout book where it was. */
  const resumeCfi = useRef('')
  const openedFile = useRef<File | null>(null)
  const spreadRef = useRef(options.settings.spread)
  const turning = useRef(false)
  const resizeTimer = useRef<number | undefined>(undefined)
  /** Forces a reopen of fixed-layout books, whose spreads are baked at open. */
  const [reopenTick, setReopenTick] = useState(0)

  handlers.current = options
  annotationsRef.current = options.annotations
  settingsRef.current = options.settings

  /** Re-evaluate smart justification on every loaded content document. */
  const applySmartJustify = useCallback((only?: Document[]) => {
    const view = viewRef.current
    if (!view || view.isFixedLayout || !view.renderer?.getContents) return
    const docs = only ?? (view.renderer.getContents() ?? []).map((content) => content.doc)
    const on = settingsRef.current.justify
    for (const doc of docs) {
      if (!doc) continue
      try {
        smartJustifyDocument(doc, on)
      } catch (error) {
        console.warn('[justify]', error)
      }
    }
  }, [])

  /** A page can still be painting its text layer: try again in a moment. */
  const scheduleRetry = useCallback(() => {
    if (retryTimer.current || retries.current > 8) return
    retries.current += 1
    retryTimer.current = window.setTimeout(() => {
      retryTimer.current = undefined
      redrawRef.current()
    }, 220)
  }, [])

  const redraw = useCallback(
    () => {
      const view = viewRef.current
      if (!view?.renderer?.getContents) return

      const highlights = annotationsRef.current.filter((item) => item.kind === 'highlight')
      const wanted = new Set(highlights.map((item) => item.cfi))

      // fuera las que ya no existen
      for (const cfi of painted.current) {
        if (wanted.has(cfi)) continue
        painted.current.delete(cfi)
        void view.deleteAnnotation({ value: cfi }).catch(() => undefined)
      }

      // dentro todas: foliate decide en qué documento va cada CFI. No se filtra
      // por sección porque el motor reporta el índice de la primera sección de
      // la página, y las notas de la segunda quedaban fuera sin avisar.
      for (const mark of highlights) {
        painted.current.add(mark.cfi)
        void view
          .addAnnotation({ ...mark, value: mark.cfi })
          .then(() => {
            retries.current = 0
          })
          .catch(scheduleRetry)
      }
    },
    [scheduleRetry],
  )

  redrawRef.current = redraw

  useEffect(
    () => () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current)
    },
    [],
  )

  // --- open / close the book -------------------------------------------------
  useEffect(() => {
    const container = containerRef.current
    const file = options.file
    if (!container || !file) return

    if (openedFile.current !== file) {
      openedFile.current = file
      resumeCfi.current = ''
    }
    let disposed = false
    const view = createView()
    view.style.display = 'block'
    view.style.width = '100%'
    view.style.height = '100%'
    container.replaceChildren(view)
    viewRef.current = view
    painted.current.clear()
    drawn.current.clear()

    // Books without annotations get line-broken paragraphs rebuilt in place.
    // Existing CFIs would point to old paragraph indexes, so annotated books
    // keep their structure (smart justification still smooths them).
    const allowReflow = annotationsRef.current.length === 0
    const repairedDocs = new WeakSet<Document>()
    let initializing = true
    let repairedOnOpen = false

    const emitSelection = (doc: Document, index: number, range: Range | null) => {
      const text = range ? range.toString().replace(/\s+/g, ' ').trim() : ''
      if (!range || !text) {
        handlers.current.onSelection(null)
        return
      }
      // Triple-click selects an element, not text; move the ends into the
      // deepest text nodes so the CFI describes a real range.
      const normalized = range.cloneRange()
      const deepStart = (node: Node): Text | null =>
        node.nodeType === Node.TEXT_NODE
          ? (node as Text)
          : node.firstChild
            ? deepStart(node.firstChild)
            : null
      const deepEnd = (node: Node): Text | null =>
        node.nodeType === Node.TEXT_NODE
          ? (node as Text)
          : node.lastChild
            ? deepEnd(node.lastChild)
            : null
      if (normalized.startContainer.nodeType !== Node.TEXT_NODE) {
        const start = deepStart(normalized.startContainer)
        if (start) normalized.setStart(start, 0)
      }
      if (normalized.endContainer.nodeType !== Node.TEXT_NODE) {
        const end = deepEnd(normalized.endContainer)
        if (end) normalized.setEnd(end, end.textContent?.length ?? 0)
      }
      const rects = Array.from(normalized.getClientRects()).filter(
        (r) => r.width > 1 && r.height > 1,
      )
      const first = rects[0]
      const last = rects[rects.length - 1]
      const frame = frameRectOf(doc)
      let cfi = ''
      try {
        cfi = view.getCFI(index, normalized)
      } catch {
        return
      }
      handlers.current.onSelection({
        cfi,
        index,
        text,
        rect: {
          left: (frame?.left ?? 0) + (first?.left ?? 0),
          top: (frame?.top ?? 0) + (first?.top ?? 0),
          width: (last?.right ?? 0) - (first?.left ?? 0),
          height: (last?.bottom ?? 0) - (first?.top ?? 0),
        },
      })
    }

    const readSelection = (doc: Document, index: number) => {
      const selection = doc.getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        handlers.current.onSelection(null)
        return
      }
      emitSelection(doc, index, selection.getRangeAt(0))
    }

    const onLoad = (event: Event) => {
      const { doc, index } = (event as CustomEvent).detail as { doc: Document; index: number }
      let press: { x: number; y: number; t: number } | null = null
      doc.addEventListener('pointerdown', (event) => {
        handlers.current.onSelection(null)
        press = { x: event.clientX, y: event.clientY, t: performance.now() }
      })
      doc.addEventListener('pointercancel', () => {
        press = null
      })
      doc.addEventListener('click', (event) => {
        const start = press
        press = null
        if (!start || event.defaultPrevented) return
        if (performance.now() - start.t > 500) return
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) return
        const target = event.target as Element | null
        if (
          target?.closest?.(
            'a, button, input, textarea, select, summary, label, [role="button"], [contenteditable="true"]',
          )
        ) {
          return
        }
        const current = doc.getSelection()
        if (current && !current.isCollapsed && current.toString().trim()) return
        const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
        if (!frame || frame.width <= 0) return
        const viewport = window.innerWidth || document.documentElement.clientWidth
        const relative = (frame.left + event.clientX) / Math.max(1, viewport)
        const zone: TapZone = relative < 0.28 ? 'left' : relative > 0.72 ? 'right' : 'center'
        // Let the annotation / selection handlers settle before acting on a tap.
        window.setTimeout(() => {
          const selection = doc.getSelection()
          if (selection && !selection.isCollapsed && selection.toString().trim()) return
          handlers.current.onTap?.(zone)
        }, 40)
      })
      doc.addEventListener('touchmove', () => handlers.current.onInteract?.(), { passive: true })
      doc.addEventListener('wheel', () => handlers.current.onInteract?.(), { passive: true })
      doc.addEventListener('pointerup', () => setTimeout(() => readSelection(doc, index), 10))
      doc.addEventListener('keyup', () => setTimeout(() => readSelection(doc, index), 10))
      // La selección es la del navegador (con sus asas, que funcionan muy bien).
      // `selectionchange` se dispara mientras se arrastran, así que las opciones
      // aparecen durante el sombreado y no solo al soltar.
      let settle = 0
      doc.addEventListener('selectionchange', () => {
        window.clearTimeout(settle)
        settle = window.setTimeout(() => readSelection(doc, index), 120)
      })
      doc.addEventListener('keydown', (event) => handlers.current.onKeyDown(event as KeyboardEvent))
      if (!view.isFixedLayout && allowReflow && !repairedDocs.has(doc)) {
        repairedDocs.add(doc)
        try {
          if (repairLineBrokenDocument(doc) && initializing) repairedOnOpen = true
        } catch (error) {
          console.warn('[reflow]', error)
        }
      }
      doc.fonts?.ready
        .then(() => {
          if (!disposed && doc.defaultView) applySmartJustify([doc])
        })
        .catch(() => undefined)
      requestAnimationFrame(() => {
        applySmartJustify([doc])
        redraw()
      })
    }

    const onRelocate = (event: Event) => {
      const location = toLocation((event as CustomEvent).detail as FoliateLocation)
      if (location.cfi) resumeCfi.current = location.cfi
      handlers.current.onLocation(location)
      // al cambiar de sección las alturas cambian aunque no se pinte ninguna
      // marca nueva: hay que volver a medirlas
      setMarksVersion((value) => value + 1)
    }

    const onDraw = (event: Event) => {
      const { draw, annotation } = (event as CustomEvent).detail as {
        draw: (fn: unknown, options: unknown) => void
        annotation: Annotation
      }
      // `draw` nos entrega los rectángulos de la marca: de ahí sale su altura
      const capture =
        (next: (rects: DOMRect[], options: unknown) => SVGGElement) =>
        (rects: DOMRect[], options: unknown) => {
          const first = rects[0]
          if (first) {
            drawn.current.set(annotation.id, {
              index: annotation.index,
              top: first.top,
              left: first.left,
            })
            setMarksVersion((value) => value + 1)
          }
          return next(rects, options)
        }
      drawAnnotation(
        (fn, options) => draw(capture((rects, opts) => fn(rects, opts as never)), options),
        annotation,
      )
    }

    const onShowAnnotation = (event: Event) => {
      const { value, range } = (event as CustomEvent).detail as { value: string; range: Range }
      const annotation = annotationsRef.current.find((item) => item.cfi === value)
      if (!annotation) return
      const rect = range.getBoundingClientRect()
      const frame = frameRectOf(range.startContainer.ownerDocument ?? document)
      handlers.current.onAnnotationClick(annotation.id, {
        left: (frame?.left ?? 0) + rect.left,
        top: (frame?.top ?? 0) + rect.bottom,
        width: rect.width,
        height: rect.height,
      })
    }

    view.addEventListener('load', onLoad)
    view.addEventListener('relocate', onRelocate)
    view.addEventListener('draw-annotation', onDraw)
    view.addEventListener('show-annotation', onShowAnnotation)

    void (async () => {
      try {
        await view.open(file, { spread: settingsRef.current.spread })
        if (disposed) return

        const fixedLayout = Boolean(view.isFixedLayout)
        const settings = settingsRef.current
        handlers.current.onBook({
          title: bookTitle(view.book.metadata) || 'Sin título',
          author: bookAuthor(view.book.metadata),
          toc: normalizeToc(view.book.toc),
          fixedLayout,
          source: view.book,
        })

        if (!fixedLayout) {
          view.renderer.setAttribute('animated', '')
        }
        applyLayout(view, settings)
        view.renderer.setStyles?.(bookStyles(settings, options.theme, fixedLayout))

        try {
          await view.init({
            lastLocation: (resumeCfi.current || options.initialCfi) || undefined,
            showTextStart: true,
          })
        } catch {
          await view.goTo(0).catch(() => undefined)
        }
        if (disposed) return
        initializing = false
        // Merging paragraphs changes the DOM indexes an old CFI points to:
        // resume by book fraction instead so the reader lands close by.
        if (repairedOnOpen && (options.initialFraction ?? 0) > 0) {
          await view.goToFraction(options.initialFraction ?? 0).catch(() => undefined)
          if (disposed) return
        }
        // the first section can finish loading before the renderer exposes its
        // contents, so paint once more now that the page is definitely there
        requestAnimationFrame(() => {
          redraw()
          applySmartJustify()
        })
        handlers.current.onReady()
      } catch (error) {
        if (!disposed) handlers.current.onError(error)
      }
    })()

    return () => {
      disposed = true
      view.removeEventListener('load', onLoad)
      view.removeEventListener('relocate', onRelocate)
      view.removeEventListener('draw-annotation', onDraw)
      view.removeEventListener('show-annotation', onShowAnnotation)
      try {
        view.close()
      } catch {
        /* already gone */
      }
      view.remove()
      if (viewRef.current === view) viewRef.current = null
    }
    // Re-opens only when the file changes (or a fixed-layout spread is
    // switched); settings and marks are pushed into the live view below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.file, reopenTick])

  // --- spread ---------------------------------------------------------------
  useEffect(() => {
    if (spreadRef.current === options.settings.spread) return
    spreadRef.current = options.settings.spread
    // Reflowable books relayout in place; fixed-layout spreads are set at open.
    if (viewRef.current?.isFixedLayout) setReopenTick((tick) => tick + 1)
  }, [options.settings.spread])

  // --- settings --------------------------------------------------------------
  useEffect(() => {
    const view = viewRef.current
    if (!view?.renderer) return
    applyLayout(view, options.settings)
    view.renderer.setStyles?.(bookStyles(options.settings, options.theme, view.isFixedLayout))
    const frame = requestAnimationFrame(() => applySmartJustify())
    return () => cancelAnimationFrame(frame)
  }, [options.settings, options.theme, applySmartJustify])

  // Rotation or a resized window changes which margin rule applies.
  useEffect(() => {
    const onResize = () => {
      const view = viewRef.current
      if (view?.renderer) applyLayout(view, settingsRef.current)
      window.clearTimeout(resizeTimer.current)
      resizeTimer.current = window.setTimeout(() => applySmartJustify(), 120)
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.clearTimeout(resizeTimer.current)
    }
  }, [applySmartJustify])

  // --- annotations -----------------------------------------------------------
  useEffect(() => {
    redraw()
  }, [options.annotations, redraw])

  const goTo = useCallback(async (target: string | number) => {
    await viewRef.current?.goTo(target).catch(() => undefined)
  }, [])

  const goToFraction = useCallback(async (fraction: number) => {
    await viewRef.current?.goToFraction(fraction).catch(() => undefined)
  }, [])

  const turnPage = useCallback(async (direction: 1 | -1) => {
    const view = viewRef.current
    if (!view) return
    const step = () => (direction > 0 ? view.next() : view.prev())
    const settings = settingsRef.current
    const paginated = view.isFixedLayout || settings.flow === 'paginated'
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    const canTurn = settings.pageTurn && paginated && !reduced
    if (!canTurn) {
      await step().catch(() => undefined)
      return
    }
    if (turning.current) return
    turning.current = true

    const root = document.documentElement
    const sheet = containerRef.current?.closest('.stage__sheet') as HTMLElement | null
    const rtl = view.book?.dir === 'rtl'
    const forward = (direction > 0) !== rtl
    root.dataset.turn = forward ? 'next' : 'prev'
    root.dataset.spread = sheet?.classList.contains('stage__sheet--spread') ? 'double' : 'single'

    try {
      if (typeof document.startViewTransition !== 'function') {
        await step().catch(() => undefined)
        return
      }
      const animated = view.renderer.hasAttribute('animated')
      // The paginator's own slide would play under the frozen snapshot.
      if (animated) view.renderer.removeAttribute('animated')
      let started = false
      try {
        const transition = document.startViewTransition(async () => {
          const update = async () => {
            await step().catch(() => undefined)
            await settle(view)
          }
          if (view.isFixedLayout) await withTimerFrames(update)
          else await update()
        })
        started = true
        await transition.finished.catch(() => undefined)
      } catch {
        if (!started) await step().catch(() => undefined)
      } finally {
        if (animated) view.renderer.setAttribute('animated', '')
      }
    } finally {
      turning.current = false
    }
  }, [])

  const next = useCallback(() => {
    void turnPage(1)
  }, [turnPage])

  const prev = useCallback(() => {
    void turnPage(-1)
  }, [turnPage])

  const deselect = useCallback(() => viewRef.current?.deselect(), [])

  const addAnnotation = useCallback((annotation: Annotation) => {
    void viewRef.current
      ?.addAnnotation({ ...annotation, value: annotation.cfi })
      .catch(() => undefined)
  }, [])

  const removeAnnotation = useCallback((annotation: Annotation) => {
    void viewRef.current
      ?.deleteAnnotation({ value: annotation.cfi })
      .catch(() => undefined)
  }, [])

  /**
   * Whole-book search. foliate walks the sections and yields progress plus the
   * matches of each one, so the panel can fill up while it works.
   */
  const search = useCallback(
    async (
      query: string,
      onProgress: (value: number) => void,
      onResults: (
        label: string,
        items: { cfi: string; excerpt: { pre: string; match: string; post: string } }[],
      ) => void,
    ) => {
      const view = viewRef.current
      if (!view?.search) return
      searchToken.current += 1
      const token = searchToken.current
      view.clearSearch()
      try {
        for await (const chunk of view.search({
          query,
          draw: searchDraw,
          drawOptions: {
            ...searchDrawOptions,
            // The rust box vanishes on the dark paper; use the copper accent.
            color: settingsRef.current.theme === 'industrial' ? '#f0b27a' : searchDrawOptions.color,
          },
        })) {
          if (searchToken.current !== token) return
          if (chunk === 'done') break
          if ('progress' in chunk) onProgress(chunk.progress)
          if ('subitems' in chunk && chunk.subitems.length) {
            onResults(chunk.label ?? '', chunk.subitems)
          }
        }
      } catch (error) {
        console.warn('[search]', error)
      }
    },
    [],
  )

  const clearSearch = useCallback(() => {
    searchToken.current += 1
    viewRef.current?.clearSearch()
  }, [])

  /** Y position (viewport px) de las marcas que están en la página abierta. */
  const markAnchors = useCallback((): Record<string, number> => {
    const view = viewRef.current
    if (!view?.renderer?.getContents) return {}
    let frameTop = 0
    let window: VisibleWindow = { from: 0, to: 0 }
    let live = new Set<number>()
    try {
      const contents = view.renderer.getContents()
      const doc = contents[0]?.doc
      const frame = frameRectOf(doc ?? document)
      const host = view.getBoundingClientRect()
      frameTop = frame?.top ?? 0
      // el paginador desplaza el iframe: lo visible es la rebanada del capítulo
      // que cae dentro del ancho de la hoja
      if (frame && host.width > 0) {
        window = { from: host.left - frame.left, to: host.right - frame.left }
      }
      live = new Set(contents.map((content) => content.index))
    } catch {
      return {}
    }
    return visibleAnchors(drawn.current, live, window, frameTop)
  }, [])
  return {
    containerRef,
    goTo,
    goToFraction,
    next,
    prev,
    deselect,
    addAnnotation,
    removeAnnotation,
    redraw,
    search,
    clearSearch,
    markAnchors,
    marksVersion,
  }
}


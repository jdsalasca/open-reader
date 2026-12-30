/**
 * Smart justification for reflowable books.
 *
 * `text-align: justify` stretches the spaces of every line except the last
 * one. In a narrow column, with a big font or with a long unbreakable word,
 * those gaps can grow huge and the page looks broken. CSS cannot cap word
 * spacing, so this pass measures each text block after layout: blocks whose
 * gaps stay close to the font's natural space get `.or-justify`; the rest fall
 * back to `.or-ragged` (start-aligned). Book-provided centered or right-aligned
 * blocks and blocks with explicit line breaks are left alone.
 */

const CANDIDATE_SELECTOR = 'p, li, blockquote, dd, dt, figcaption'
const BLOCK_INTERIOR =
  'p, div, ul, ol, li, blockquote, dl, table, pre, figure, section, article, header, footer, h1, h2, h3, h4, h5, h6'
const ALIGNABLE = new Set(['start', 'left', 'justify'])
const MIN_WORDS = 4

/** Extra space per gap (in em) that still reads as comfortable justification. */
export const MAX_EXTRA_GAP_EM = 0.45
const MIN_EXTRA_GAP_PX = 1.5

/** True when a gap stretches visibly beyond the font's natural word space. */
export function excessiveGap(gap: number, naturalGap: number, fontSize: number): boolean {
  return gap - naturalGap > Math.max(fontSize * MAX_EXTRA_GAP_EM, MIN_EXTRA_GAP_PX)
}

interface WordRect {
  left: number
  right: number
  top: number
  height: number
}

const spaceCache = new WeakMap<Document, Map<string, number>>()

function naturalGapFor(doc: Document, style: CSSStyleDeclaration): number {
  const fontSize = parseFloat(style.fontSize) || 16
  const px = (value: string) => (value.endsWith('px') ? parseFloat(value) || 0 : 0)
  const extraSpacing = px(style.wordSpacing) + px(style.letterSpacing)
  const key = `${style.fontStyle}|${style.fontWeight}|${style.fontSize}|${style.fontFamily}|${extraSpacing}`
  let cache = spaceCache.get(doc)
  if (!cache) {
    cache = new Map()
    spaceCache.set(doc, cache)
  }
  const cached = cache.get(key)
  if (cached !== undefined) return cached

  let space = fontSize * 0.28
  try {
    const ctx = doc.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const measured = ctx.measureText(' ').width
      if (measured > 0) space = measured
    }
  } catch {
    /* keep the em estimate */
  }
  const gap = space + extraSpacing
  cache.set(key, gap)
  return gap
}

function wordRectsOf(doc: Document, el: HTMLElement): WordRect[][] {
  const words: WordRect[][] = []
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode() as Text | null
  while (node) {
    const text = node.data
    const parent = node.parentElement
    if (
      text &&
      /\S/.test(text) &&
      !parent?.closest('script, style, rt, rp, svg, math')
    ) {
      const pattern = /\S+/g
      let match: RegExpExecArray | null
      while ((match = pattern.exec(text))) {
        const range = doc.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        const rects: WordRect[] = []
        for (const rect of Array.from(range.getClientRects())) {
          if (rect.width > 0 && rect.height > 0) {
            rects.push({
              left: rect.left,
              right: rect.right,
              top: rect.top,
              height: rect.height,
            })
          }
        }
        if (rects.length) words.push(rects)
      }
    }
    node = walker.nextNode() as Text | null
  }
  return words
}

function hasStretchedGaps(doc: Document, el: HTMLElement): boolean {
  const style = doc.defaultView!.getComputedStyle(el)
  const fontSize = parseFloat(style.fontSize) || 16
  const natural = naturalGapFor(doc, style)
  const words = wordRectsOf(doc, el)
  for (let i = 0; i + 1 < words.length; i++) {
    const previous = words[i][words[i].length - 1]
    const next = words[i + 1][0]
    const height = Math.min(previous.height, next.height)
    if (height <= 0) continue
    // Different lines (or different columns) never share a gap.
    const centerDelta = Math.abs(
      previous.top + previous.height / 2 - (next.top + next.height / 2),
    )
    if (centerDelta > height * 0.4) continue
    const gap = next.left - previous.right
    if (gap > 0 && excessiveGap(gap, natural, fontSize)) return true
  }
  return false
}

export function smartJustifyDocument(doc: Document, enabled: boolean): void {
  const win = doc.defaultView
  if (!win || !doc.body) return

  // Remove the previous decision so computed alignment is the book's again.
  for (const el of Array.from(doc.querySelectorAll('.or-justify, .or-ragged'))) {
    el.classList.remove('or-justify', 'or-ragged')
  }
  if (!enabled) return

  const candidates: HTMLElement[] = []
  const ragged: HTMLElement[] = []

  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR))) {
    if (el.querySelector(BLOCK_INTERIOR)) continue
    const align = win.getComputedStyle(el).textAlign
    if (!ALIGNABLE.has(align)) continue
    if (el.getClientRects().length === 0) continue
    const text = (el.textContent ?? '').trim()
    const words = text ? text.split(/\s+/).length : 0
    if (words < MIN_WORDS || el.querySelector('br')) {
      ragged.push(el)
      continue
    }
    candidates.push(el)
  }

  for (const el of candidates) el.classList.add('or-justify')
  for (const el of ragged) el.classList.add('or-ragged')

  const reverted: HTMLElement[] = []
  for (const el of candidates) {
    if (hasStretchedGaps(doc, el)) reverted.push(el)
  }
  for (const el of reverted) {
    el.classList.remove('or-justify')
    el.classList.add('or-ragged')
  }
}

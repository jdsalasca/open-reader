/**
 * Structural repair for line-broken books.
 *
 * Some conversions (classic FB2 dumps, OCR output) turn every printed line
 * into its own paragraph. The text is readable but every line breaks, is
 * indented and justified on its own. This pass detects that pattern and joins
 * the wrapped lines back into real paragraphs.
 *
 * Detection is deliberately conservative: a run of sibling paragraphs is only
 * touched when most lines have a similar short length and most boundaries fall
 * mid-sentence (no closing punctuation, a line-end hyphen, or lowercase start),
 * like a page of printed text. Normal novels, poems, epigraphs and headings
 * are left alone.
 */

export type LineJoin = 'hyphen' | 'tight' | 'space' | 'break'

const TERMINAL_RE = /[.!?…»”"'’)\]}]+$/u
const HYPHEN_END_RE = /[\p{L}][-\u2010\u2011]$/u
const LOWERCASE_START_RE = /^[¡¿"«(]*[\p{Ll}]/u
const DIALOGUE_START_RE = /^[—–]/
const CLOSING_START_RE = /^[,.;:!?…»”"'’)\]}]+/u
const URL_START_RE = /^(?:https?:\/\/|www\.)/i

/** A paragraph-ending line stays under this share of the typical line length. */
const TERMINAL_BREAK_RATIO = 0.95
/** Very short lines (titles, author, links) never merge with what follows. */
const SHORT_STANDALONE_RATIO = 0.5

export function collapseSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function medianLength(lines: string[]): number {
  if (!lines.length) return 0
  const lengths = lines.map((line) => line.length).sort((a, b) => a - b)
  const middle = lengths.length >> 1
  return lengths.length % 2 ? lengths[middle] : (lengths[middle - 1] + lengths[middle]) / 2
}

/**
 * Decides what to do between two consecutive printed lines:
 * - `hyphen`: the line ends in a hyphenated word; drop the hyphen and join.
 * - `tight`: join without a space (next line starts with closing punctuation).
 * - `space`: join with a normal word space.
 * - `break`: a genuine paragraph boundary.
 */
export function decideLineJoin(prevRaw: string, nextRaw: string, typical: number): LineJoin {
  const prev = collapseSpace(prevRaw)
  const next = collapseSpace(nextRaw)
  if (!prev || !next) return 'break'
  const ratio = typical > 0 ? prev.length / typical : 1

  if (HYPHEN_END_RE.test(prev)) return 'hyphen'
  const terminal = TERMINAL_RE.test(prev)
  // A dash after a closed sentence is a new dialogue turn; inside an open
  // sentence it is just an incidental clause continuing on the next line.
  if (DIALOGUE_START_RE.test(next) && (terminal || ratio <= SHORT_STANDALONE_RATIO)) return 'break'
  if (CLOSING_START_RE.test(next)) return 'tight'
  if (URL_START_RE.test(prev)) return 'break'
  if (terminal) {
    if (LOWERCASE_START_RE.test(next)) return 'space'
    return ratio <= TERMINAL_BREAK_RATIO ? 'break' : 'space'
  }
  if (ratio <= SHORT_STANDALONE_RATIO) return 'break'
  return 'space'
}

export interface LineRunAnalysis {
  broken: boolean
  median: number
  regularRatio: number
  joinRatio: number
}

/** Is this run a block of printed lines disguised as paragraphs? */
export function analyzeLineRun(rawLines: string[]): LineRunAnalysis {
  const lines = rawLines.map(collapseSpace).filter(Boolean)
  const median = medianLength(lines)
  const empty = { broken: false, median, regularRatio: 0, joinRatio: 0 }
  if (lines.length < 10 || median < 18 || median > 110) return empty

  const regularRatio =
    lines.filter((line) => line.length >= median * 0.55 && line.length <= median * 1.5).length /
    lines.length
  let joins = 0
  for (let i = 0; i + 1 < lines.length; i++) {
    if (decideLineJoin(lines[i], lines[i + 1], median) !== 'break') joins++
  }
  const joinRatio = joins / (lines.length - 1)
  const hyphenRatio = lines.filter((line) => HYPHEN_END_RE.test(line)).length / lines.length
  const broken =
    regularRatio >= 0.62 && (joinRatio >= 0.55 || (joinRatio >= 0.35 && hyphenRatio >= 0.04))
  return { broken, median, regularRatio, joinRatio }
}

// --- DOM side ---------------------------------------------------------------

const BLOCK_CHILD = 'p, div, ul, ol, dl, li, blockquote, pre, table, figure, section, article, header, footer, h1, h2, h3, h4, h5, h6'
const EXCLUDED_ANCESTOR =
  'blockquote, aside, nav, pre, table, figure, .notesBodyType, .poem, .epigraph, .stanza, .cite'
const EXCLUDED_PARAGRAPH =
  '.poem, .epigraph, .stanza, .cite, .text-author, .date, .subtitle, .title, .notesBodyType p'

interface LineEntry {
  el: HTMLElement
  text: string
}

function lastTextNode(node: Node): Text | null {
  for (let child = node.lastChild; child; child = child.previousSibling) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child as Text).data.trim()) return child as Text
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const found = lastTextNode(child)
      if (found) return found
    }
  }
  return null
}

function stripTrailingWhitespace(node: Node): void {
  let child = node.lastChild
  while (child) {
    const previous = child.previousSibling
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child as Text
      text.data = text.data.replace(/\s+$/u, '')
      if (text.data) return
      child.remove()
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      stripTrailingWhitespace(child)
      if (child.textContent) return
      child.remove()
    }
    child = previous
  }
}

function stripLeadingWhitespace(node: Node): void {
  let child = node.firstChild
  while (child) {
    const next = child.nextSibling
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child as Text
      text.data = text.data.replace(/^\s+/u, '')
      if (text.data) return
      child.remove()
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      stripLeadingWhitespace(child)
      if (child.textContent) return
      child.remove()
    }
    child = next
  }
}

function mergeLine(root: HTMLElement, line: HTMLElement, join: LineJoin): void {
  const doc = root.ownerDocument
  if (join === 'hyphen') {
    stripTrailingWhitespace(root)
    const last = lastTextNode(root)
    if (last) last.data = last.data.replace(/[-\u2010\u2011]$/u, '')
    stripLeadingWhitespace(line)
  } else if (join === 'tight') {
    stripTrailingWhitespace(root)
    stripLeadingWhitespace(line)
  } else {
    const last = lastTextNode(root)
    if (!last || !/\s$/.test(last.data)) root.append(doc.createTextNode(' '))
  }
  const fragment = doc.createDocumentFragment()
  while (line.firstChild) fragment.append(line.firstChild)
  root.append(fragment)
  line.remove()
}

function runtimeEligible(entry: LineEntry, win: Window): boolean {
  const style = win.getComputedStyle(entry.el)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  return /^(start|left|justify|auto)$/.test(style.textAlign)
}

/**
 * Joins line-broken paragraphs inside one content document.
 * Returns true when at least one paragraph was rebuilt.
 */
export function repairLineBrokenDocument(doc: Document): boolean {
  const win = doc.defaultView
  if (!win || !doc.body) return false

  const parents = new Set<HTMLElement>()
  for (const p of Array.from(doc.body.querySelectorAll('p'))) {
    const parent = p.parentElement
    if (parent) parents.add(parent)
  }

  let changed = false
  for (const parent of parents) {
    if (parent.closest(EXCLUDED_ANCESTOR)) continue
    // Cheap pass first: normal books fail the gate without touching styles.
    const lines: Array<LineEntry | null> = Array.from(parent.children).map((child) => {
      if (child.localName !== 'p' || child.id) return null
      if (child.children.length && (child.querySelector(BLOCK_CHILD) || child.querySelector('br'))) {
        return null
      }
      if (child.matches(EXCLUDED_PARAGRAPH)) return null
      const text = collapseSpace(child.textContent ?? '')
      return text ? { el: child as HTMLElement, text } : null
    })
    const present = lines.filter((entry): entry is LineEntry => entry !== null)
    if (present.length < 10) continue
    const analysis = analyzeLineRun(present.map((entry) => entry.text))
    if (!analysis.broken) continue

    const entries = lines.map((entry) =>
      entry && runtimeEligible(entry, win) ? entry : null,
    )
    let current: HTMLElement | null = null
    let prevText = ''
    for (const entry of entries) {
      if (!entry) {
        current = null
        prevText = ''
        continue
      }
      if (!current) {
        current = entry.el
        prevText = entry.text
        continue
      }
      const join = decideLineJoin(prevText, entry.text, analysis.median)
      if (join === 'break') {
        current = entry.el
        prevText = entry.text
        continue
      }
      mergeLine(current, entry.el, join)
      prevText = entry.text
      changed = true
    }
  }

  if (changed) doc.documentElement.setAttribute('data-or-reflow', '1')
  return changed
}

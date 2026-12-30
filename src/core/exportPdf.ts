// Beautiful PDF export: a small typesetter that turns the book's own sections
// into an A5 edition — cover, title page, chapters, justified text with
// italics/bold, running heads and page numbers. Lazy-loaded: the jsPDF chunk
// and the serif fonts only arrive when someone exports.

import { unzipSync } from 'fflate'
import { formatOf } from './book'
import { coverOf } from './covers'
import { slug } from './format'
import type { FoliateBook } from './foliate'

export type RunStyle = 'normal' | 'bold' | 'italic' | 'bolditalic'
export interface Run {
  text: string
  style: RunStyle
}
export type BlockKind = 'heading' | 'subheading' | 'paragraph' | 'quote' | 'item' | 'break'
export interface Block {
  kind: BlockKind
  runs: Run[]
}
export interface Chapter {
  title: Block | null
  blocks: Block[]
}
export interface Word {
  text: string
  runs: Run[]
}
export interface WordLine {
  words: Word[]
  indent: number
}

export class ExportError extends Error {
  constructor(public code: 'unsupported' | 'empty' | 'failed') {
    super(code)
    this.name = 'ExportError'
  }
}

/* --- extraction ----------------------------------------------------------- */

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'HEAD',
  'NOSCRIPT',
  'SVG',
  'IMG',
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'OBJECT',
  'CANVAS',
  'NAV',
  'TEMPLATE',
  'MAP',
  'AREA',
])
const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

const styleOf = (el: Element, inherited: RunStyle): RunStyle => {
  const tag = el.tagName.toUpperCase()
  let bold = inherited === 'bold' || inherited === 'bolditalic'
  let italic = inherited === 'italic' || inherited === 'bolditalic'
  if (tag === 'B' || tag === 'STRONG') bold = true
  if (tag === 'I' || tag === 'EM' || tag === 'CITE' || tag === 'VAR') italic = true
  return bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal'
}

const isHidden = (el: Element) =>
  el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true'

function collectInline(el: Node, style: RunStyle): Run[] {
  const out: Run[] = []
  collectRuns(el, style, out)
  return normalizeRuns(out)
}

function collectRuns(node: Node, style: RunStyle, out: Run[]) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out.push({ text: child.nodeValue ?? '', style })
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const el = child as Element
    const tag = el.tagName.toUpperCase()
    if (SKIP_TAGS.has(tag) || isHidden(el)) continue
    if (tag === 'BR') {
      out.push({ text: ' ', style })
      continue
    }
    collectRuns(el, styleOf(el, style), out)
  }
}

export function normalizeRuns(runs: Run[]): Run[] {
  // Merge first so whitespace at the seam of two same-style runs collapses too.
  const merged: Run[] = []
  for (const run of runs) {
    if (!run.text) continue
    const last = merged[merged.length - 1]
    if (last && last.style === run.style) last.text += run.text
    else merged.push({ text: run.text, style: run.style })
  }
  const out: Run[] = []
  for (const run of merged) {
    let text = run.text.replace(/\s+/g, ' ')
    const prev = out[out.length - 1]
    if (prev && prev.text.endsWith(' ') && text.startsWith(' ')) text = text.slice(1)
    if (text) out.push({ text, style: run.style })
  }
  while (out.length) {
    const trimmed = out[0].text.replace(/^\s+/, '')
    if (trimmed) {
      out[0].text = trimmed
      break
    }
    out.shift()
  }
  while (out.length) {
    const last = out[out.length - 1]
    const trimmed = last.text.replace(/\s+$/, '')
    if (trimmed) {
      last.text = trimmed
      break
    }
    out.pop()
  }
  return out
}

const pushBlock = (out: Block[], kind: BlockKind, runs: Run[]) => {
  const clean = normalizeRuns(runs)
  if (clean.length) out.push({ kind, runs: clean })
}

function liContent(li: Element, style: RunStyle): { runs: Run[]; nested: Element[] } {
  const runs: Run[] = []
  const nested: Element[] = []
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      runs.push({ text: child.nodeValue ?? '', style })
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const el = child as Element
    const tag = el.tagName.toUpperCase()
    if (tag === 'UL' || tag === 'OL') {
      nested.push(el)
      continue
    }
    if (SKIP_TAGS.has(tag) || isHidden(el)) continue
    collectRuns(el, styleOf(el, style), runs)
  }
  return { runs, nested }
}

function walkList(list: Element, out: Block[], style: RunStyle) {
  for (const child of Array.from(list.children)) {
    if (child.tagName.toUpperCase() !== 'LI') continue
    const { runs, nested } = liContent(child, style)
    pushBlock(out, 'item', runs)
    for (const inner of nested) walkList(inner, out, style)
  }
}

function walkContainer(container: Node, out: Block[], style: RunStyle) {
  let inline: Run[] = []
  const flush = () => {
    if (inline.length) {
      pushBlock(out, 'paragraph', inline)
      inline = []
    }
  }

  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      inline.push({ text: child.nodeValue ?? '', style })
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const el = child as Element
    if (isHidden(el)) continue
    const tag = el.tagName.toUpperCase()
    if (SKIP_TAGS.has(tag)) continue
    if (tag === 'BR') {
      inline.push({ text: ' ', style })
      continue
    }
    if (HEADING_TAGS.has(tag)) {
      flush()
      const runs = collectInline(el, 'bold')
      pushBlock(out, tag === 'H1' || tag === 'H2' ? 'heading' : 'subheading', runs)
      continue
    }
    if (tag === 'P' || tag === 'FIGCAPTION' || tag === 'DT' || tag === 'DD' || tag === 'TD' || tag === 'TH') {
      flush()
      pushBlock(out, 'paragraph', collectInline(el, styleOf(el, style)))
      continue
    }
    if (tag === 'BLOCKQUOTE') {
      flush()
      pushBlock(out, 'quote', collectInline(el, styleOf(el, style)))
      continue
    }
    if (tag === 'PRE') {
      flush()
      pushBlock(out, 'quote', collectInline(el, styleOf(el, style)))
      continue
    }
    if (tag === 'HR') {
      flush()
      out.push({ kind: 'break', runs: [] })
      continue
    }
    if (tag === 'UL' || tag === 'OL') {
      flush()
      walkList(el, out, style)
      continue
    }
    if (tag === 'LI') {
      flush()
      const { runs, nested } = liContent(el, style)
      pushBlock(out, 'item', runs)
      for (const inner of nested) walkList(inner, out, style)
      continue
    }
    const inlineTag =
      tag === 'SPAN' ||
      tag === 'A' ||
      tag === 'EM' ||
      tag === 'I' ||
      tag === 'B' ||
      tag === 'STRONG' ||
      tag === 'SMALL' ||
      tag === 'SUP' ||
      tag === 'SUB' ||
      tag === 'U' ||
      tag === 'MARK' ||
      tag === 'CODE' ||
      tag === 'FONT' ||
      tag === 'ABBR' ||
      tag === 'TIME'
    if (inlineTag) {
      inline.push(...collectInline(el, styleOf(el, style)))
      continue
    }
    flush()
    walkContainer(el, out, styleOf(el, style))
  }
  flush()
}

export function blocksFromDocument(doc: Document): Block[] {
  const out: Block[] = []
  if (doc.body) walkContainer(doc.body, out, 'normal')
  return out
}

export async function chaptersFromBook(book: FoliateBook): Promise<Chapter[]> {
  const chapters: Chapter[] = []
  for (const section of book.sections ?? []) {
    if (typeof section.createDocument !== 'function') continue
    let doc: Document
    try {
      doc = await section.createDocument()
    } catch {
      continue
    }
    const blocks = blocksFromDocument(doc)
    if (!blocks.length) continue
    let title: Block | null = null
    if (blocks[0].kind === 'heading' || blocks[0].kind === 'subheading') {
      title = blocks.shift() ?? null
    }
    chapters.push({ title, blocks })
  }
  return chapters
}

const UNSUPPORTED_TEXT =
  /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|\p{Extended_Pictographic}/u

/** Latin-script books only: the bundled serif has no CJK/RTL/emoji glyphs. */
export function isExportableText(chapters: Chapter[]): boolean {
  for (const chapter of chapters) {
    const blocks = chapter.title ? [chapter.title, ...chapter.blocks] : chapter.blocks
    for (const block of blocks) {
      for (const run of block.runs) if (UNSUPPORTED_TEXT.test(run.text)) return false
    }
  }
  return true
}

export const plainText = (runs: Run[]): string => runs.map((run) => run.text).join('')

/* --- text layout (pure, testable) ----------------------------------------- */

export function wordsOf(runs: Run[]): Word[] {
  const words: Word[] = []
  let current: Word | null = null
  for (const run of runs) {
    for (const piece of run.text.split(/(\s+)/)) {
      if (!piece) continue
      if (/^\s+$/.test(piece)) {
        current = null
        continue
      }
      if (current) {
        const last = current.runs[current.runs.length - 1]
        if (last.style === run.style) last.text += piece
        else current.runs.push({ text: piece, style: run.style })
        current.text += piece
      } else {
        current = { text: piece, runs: [{ text: piece, style: run.style }] }
        words.push(current)
      }
    }
  }
  return words
}

export function breakWords(
  words: Word[],
  measure: (word: Word) => number,
  width: number,
  space: number,
  firstIndent = 0,
): WordLine[] {
  const lines: WordLine[] = []
  let current: Word[] = []
  let used = 0
  let indent = firstIndent
  const push = () => {
    lines.push({ words: current, indent })
    current = []
    used = 0
    indent = 0
  }
  for (const word of words) {
    const w = measure(word)
    const extra = current.length ? space + w : w
    if (current.length && used + extra > width - indent) push()
    current.push(word)
    used += current.length === 1 ? w : space + w
  }
  if (current.length) lines.push({ words: current, indent })
  return lines
}

/* --- PDF rendering --------------------------------------------------------- */

type JsPdf = InstanceType<(typeof import('jspdf'))['jsPDF']>

const FONT_FILES: Record<RunStyle, string> = {
  normal: 'IBMPlexSerif-Regular.ttf',
  bold: 'IBMPlexSerif-Bold.ttf',
  italic: 'IBMPlexSerif-Italic.ttf',
  bolditalic: 'IBMPlexSerif-BoldItalic.ttf',
}
const FONT_FAMILY = 'PlexSerif'
let fontPromise: Promise<Record<RunStyle, string>> | null = null

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function loadFonts(): Promise<Record<RunStyle, string>> {
  if (!fontPromise) {
    fontPromise = (async () => {
      const entries = await Promise.all(
        (Object.keys(FONT_FILES) as RunStyle[]).map(async (style) => {
          const url = `${import.meta.env.BASE_URL}fonts/pdf/${FONT_FILES[style]}`
          const res = await fetch(url)
          if (!res.ok) throw new ExportError('failed')
          const bytes = new Uint8Array(await res.arrayBuffer())
          return [style, bytesToBase64(bytes)] as const
        }),
      )
      return Object.fromEntries(entries) as Record<RunStyle, string>
    })().catch((error) => {
      fontPromise = null
      throw error
    })
  }
  return fontPromise
}

const hex = (value: string): [number, number, number] => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
]
const mix = (
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
]

const PAPER: [number, number, number] = [251, 245, 231]
const INK: [number, number, number] = [69, 58, 48]
const SOFT = mix(INK, PAPER, 0.45)
const FAINT = mix(INK, PAPER, 0.78)
const ACCENT: [number, number, number] = [165, 82, 53]

const PAGE_W = 419.53
const PAGE_H = 595.28
const ML = 50
const MR = 46
const MT = 66
const MB = 60
const TEXT_W = PAGE_W - ML - MR

interface RenderOptions {
  chapters: Chapter[]
  title: string
  author: string
  fonts: Record<RunStyle, string>
  locale: string
  source: string
}

const IMPRINT: Record<string, { pdf: string; year: (d: Date) => string }> = {
  es: { pdf: 'Edición en PDF', year: (d) => d.getFullYear().toString() },
  en: { pdf: 'PDF edition', year: (d) => d.getFullYear().toString() },
  zh: { pdf: 'PDF 版', year: (d) => d.getFullYear().toString() },
}

export async function renderTextPdf({
  chapters,
  title,
  author,
  fonts,
  locale,
  source,
}: RenderOptions): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a5', compress: true })
  for (const style of Object.keys(FONT_FILES) as RunStyle[]) {
    doc.addFileToVFS(FONT_FILES[style], fonts[style])
    doc.addFont(FONT_FILES[style], FONT_FAMILY, style)
  }
  doc.setProperties({ title, author, creator: 'Open Reader', subject: title })
  const imprint = IMPRINT[locale] ?? IMPRINT.es
  const now = new Date()

  const paintPaper = () => {
    doc.setFillColor(...PAPER)
    doc.rect(0, 0, PAGE_W, PAGE_H, 'F')
  }
  const setFont = (style: RunStyle, size: number) => {
    doc.setFont(FONT_FAMILY, style)
    doc.setFontSize(size)
  }
  const textWidth = (text: string, style: RunStyle, size: number): number => {
    setFont(style, size)
    return doc.getTextWidth(text)
  }
  const drawText = (
    text: string,
    x: number,
    y: number,
    opts: { align?: 'left' | 'center' | 'right'; charSpace?: number } = {},
  ) => doc.text(text, x, y, opts)

  /* --- cover -------------------------------------------------------------- */
  const palette = coverOf(title)
  const coverBg = hex(palette.bg)
  const coverInk = hex(palette.ink)
  const coverSoft = mix(coverInk, coverBg, 0.38)
  doc.setFillColor(...coverBg)
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F')
  doc.setDrawColor(...coverSoft)
  doc.setLineWidth(0.9)
  doc.rect(24, 24, PAGE_W - 48, PAGE_H - 48)
  doc.setLineWidth(0.4)
  doc.rect(28.5, 28.5, PAGE_W - 57, PAGE_H - 57)
  // top ornament
  doc.setFillColor(...coverInk)
  doc.rect(PAGE_W / 2 - 16, 72, 32, 2.2, 'F')
  // title, centered
  const coverWords = wordsOf([{ text: title, style: 'bold' }])
  const coverMeasure = (w: Word) => textWidth(w.text, 'bold', 25)
  const coverLines = breakWords(coverWords, coverMeasure, PAGE_W - 120, textWidth(' ', 'bold', 25))
  const coverLead = 32
  let cy = PAGE_H * 0.42 - (coverLines.length * coverLead) / 2
  setFont('bold', 25)
  doc.setTextColor(...coverInk)
  for (const line of coverLines) {
    drawText(
      line.words.map((w) => w.text).join(' '),
      PAGE_W / 2,
      cy,
      { align: 'center' },
    )
    cy += coverLead
  }
  cy += 10
  doc.setFillColor(...coverSoft)
  doc.rect(PAGE_W / 2 - 21, cy, 42, 1.4, 'F')
  cy += 28
  if (author) {
    setFont('normal', 10.5)
    doc.setTextColor(...coverSoft)
    drawText(author, PAGE_W / 2, cy, { align: 'center', charSpace: 0.8 })
  }
  // imprint at the foot
  setFont('normal', 7.5)
  doc.setTextColor(...coverSoft)
  drawText('OPEN READER', PAGE_W / 2, PAGE_H - 74, { align: 'center', charSpace: 2.2 })
  setFont('italic', 8)
  drawText(`${imprint.pdf} · ${imprint.year(now)}`, PAGE_W / 2, PAGE_H - 58, { align: 'center' })

  /* --- title page --------------------------------------------------------- */
  doc.addPage('a5', 'portrait')
  paintPaper()
  doc.setFillColor(...ACCENT)
  doc.rect(ML, 128, 34, 2.4, 'F')
  const titleWords = wordsOf([{ text: title, style: 'bold' }])
  const titleLines = breakWords(
    titleWords,
    (w) => textWidth(w.text, 'bold', 21),
    TEXT_W,
    textWidth(' ', 'bold', 21),
  )
  let ty = 172
  setFont('bold', 21)
  doc.setTextColor(...INK)
  for (const line of titleLines) {
    drawText(line.words.map((w) => w.text).join(' '), ML, ty)
    ty += 27
  }
  if (author) {
    ty += 8
    setFont('italic', 11.5)
    doc.setTextColor(...SOFT)
    drawText(author, ML, ty)
  }
  // colophon
  doc.setDrawColor(...FAINT)
  doc.setLineWidth(0.6)
  doc.line(ML, PAGE_H - 96, ML + 160, PAGE_H - 96)
  setFont('normal', 7.5)
  doc.setTextColor(...SOFT)
  drawText(
    `${source} · ${imprint.pdf} · ${now.toLocaleDateString(locale === 'zh' ? 'zh-CN' : locale === 'en' ? 'en-US' : 'es-CO', { year: 'numeric', month: 'long', day: 'numeric' })}`,
    ML,
    PAGE_H - 78,
    { charSpace: 0.4 },
  )
  setFont('normal', 7)
  drawText('Open Reader', ML, PAGE_H - 64, { charSpace: 1.2 })

  /* --- body ---------------------------------------------------------------- */
  const BODY = 10.5
  const LEAD = 16.4
  const PARA_GAP = 2.2
  const INDENT = 14
  let baseline = MT
  let bodyPages = 0

  const newBodyPage = () => {
    doc.addPage('a5', 'portrait')
    paintPaper()
    baseline = MT
    bodyPages += 1
  }

  const ensure = (height: number) => {
    if (baseline + height > PAGE_H - MB) newBodyPage()
  }

  const normalizeStyle = (style: RunStyle, quote: boolean): RunStyle => {
    if (!quote) return style
    return style === 'normal' ? 'italic' : style === 'bold' ? 'bolditalic' : style
  }

  const measureWord = (word: Word, size: number, quote = false) =>
    word.runs.reduce((sum, part) => {
      setFont(normalizeStyle(part.style, quote), size)
      return sum + doc.getTextWidth(part.text)
    }, 0)

  const drawLine = (
    words: Word[],
    indent: number,
    size: number,
    justify: boolean,
    quote: boolean,
  ) => {
    const widths = words.map((w) => measureWord(w, size, quote))
    const sum = widths.reduce((a, b) => a + b, 0)
    const spaceW = textWidth(' ', normalizeStyle('normal', quote), size)
    let gap = spaceW
    if (justify && words.length > 1) {
      const extra = TEXT_W - indent - sum
      const candidate = extra / (words.length - 1)
      if (candidate <= spaceW * 2.8) gap = candidate
    }
    let x = ML + indent
    for (let index = 0; index < words.length; index++) {
      for (const part of words[index].runs) {
        const style = normalizeStyle(part.style, quote)
        setFont(style, size)
        drawText(part.text, x, baseline)
        x += doc.getTextWidth(part.text)
      }
      x += gap
    }
  }

  const renderParagraph = (
    block: Block,
    indentFirst: boolean,
    opts: { size?: number; lead?: number; left?: number; quote?: boolean } = {},
  ) => {
    const size = opts.size ?? BODY
    const lead = opts.lead ?? LEAD
    const left = opts.left ?? 0
    const quote = Boolean(opts.quote)
    const words = wordsOf(block.runs)
    if (!words.length) return
    const lines = breakWords(
      words,
      (w) => measureWord(w, size, quote),
      TEXT_W - left,
      textWidth(' ', normalizeStyle('normal', quote), size),
      indentFirst ? INDENT : 0,
    )
    const segments: { page: number; top: number; bottom: number }[] = []
    let segTop = baseline - size * 0.85
    doc.setTextColor(...INK)
    for (let index = 0; index < lines.length; index++) {
      const pageBefore = doc.getCurrentPageInfo().pageNumber
      const baselineBefore = baseline
      ensure(lead)
      if (quote && doc.getCurrentPageInfo().pageNumber !== pageBefore) {
        segments.push({ page: pageBefore, top: segTop, bottom: baselineBefore - lead + size * 0.35 })
        segTop = baseline - size * 0.85
      }
      const line = lines[index]
      drawLine(line.words, left + line.indent, size, index < lines.length - 1, quote)
      baseline += lead
    }
    if (quote) {
      const current = doc.getCurrentPageInfo().pageNumber
      segments.push({ page: current, top: segTop, bottom: baseline - lead + size * 0.35 })
      doc.setFillColor(...ACCENT)
      for (const segment of segments) {
        doc.setPage(segment.page)
        doc.rect(ML + 4, segment.top, 2, Math.max(4, segment.bottom - segment.top), 'F')
      }
      doc.setPage(current)
    }
  }

  const renderHeading = (runs: Run[]) => {
    const words = wordsOf(runs.map((run) => ({ ...run, style: 'bold' as RunStyle })))
    if (!words.length) return
    ensure(86)
    doc.setFillColor(...ACCENT)
    doc.rect(ML, baseline - 6, 24, 2.2, 'F')
    baseline += 22
    const lines = breakWords(words, (w) => measureWord(w, 19.5), TEXT_W, textWidth(' ', 'bold', 19.5))
    doc.setTextColor(...INK)
    for (const line of lines) {
      ensure(26)
      setFont('bold', 19.5)
      drawText(line.words.map((w) => w.text).join(' '), ML, baseline)
      baseline += 25.5
    }
    baseline += 6
    doc.setDrawColor(...FAINT)
    doc.setLineWidth(0.6)
    doc.line(ML, baseline - 4, ML + TEXT_W, baseline - 4)
    baseline += 20
  }

  const renderSubheading = (runs: Run[]) => {
    baseline += 10
    ensure(30)
    const words = wordsOf(runs.map((run) => ({ ...run, style: 'bold' as RunStyle })))
    const lines = breakWords(words, (w) => measureWord(w, 12.5), TEXT_W, textWidth(' ', 'bold', 12.5))
    doc.setTextColor(...INK)
    for (const line of lines) {
      ensure(19)
      setFont('bold', 12.5)
      drawText(line.words.map((w) => w.text).join(' '), ML, baseline)
      baseline += 18
    }
    baseline += 8
  }

  const renderItem = (runs: Run[]) => {
    const words = wordsOf(runs)
    if (!words.length) return
    const lines = breakWords(words, (w) => measureWord(w, BODY), TEXT_W - 16, textWidth(' ', 'normal', BODY))
    doc.setTextColor(...INK)
    for (let index = 0; index < lines.length; index++) {
      ensure(LEAD)
      if (index === 0) {
        doc.setFillColor(...ACCENT)
        doc.circle(ML + 5, baseline - 3.4, 1.5, 'F')
      }
      drawLine(lines[index].words, 16, BODY, false, false)
      baseline += LEAD
    }
    baseline += 1.5
  }

  const renderBreak = () => {
    ensure(30)
    baseline += 14
    doc.setFillColor(...ACCENT)
    for (const dx of [-9, 0, 9]) doc.circle(PAGE_W / 2 + dx, baseline, 1.3, 'F')
    baseline += 16
  }

  chapters.forEach((chapter, chapterIndex) => {
    if (chapterIndex === 0 || chapter.title) newBodyPage()
    let firstParagraph = true
    if (chapter.title) {
      renderHeading(chapter.title.runs)
    }
    for (const block of chapter.blocks) {
      if (block.kind === 'heading') {
        if (!firstParagraph) newBodyPage()
        renderHeading(block.runs)
        firstParagraph = true
      } else if (block.kind === 'subheading') {
        renderSubheading(block.runs)
        firstParagraph = true
      } else if (block.kind === 'quote') {
        if (baseline > MT) baseline += 5
        renderParagraph(block, false, { size: 9.8, lead: 15, left: 16, quote: true })
        baseline += 6
        firstParagraph = true
      } else if (block.kind === 'item') {
        renderItem(block.runs)
      } else if (block.kind === 'break') {
        renderBreak()
        firstParagraph = true
      } else {
        renderParagraph(block, !firstParagraph)
        baseline += PARA_GAP
        firstParagraph = false
      }
    }
  })
  if (bodyPages === 0) {
    newBodyPage()
    renderParagraph(
      { kind: 'paragraph', runs: [{ text: title, style: 'normal' }] },
      false,
    )
  }

  /* --- running heads and page numbers ------------------------------------ */
  const pages = doc.getNumberOfPages()
  const headerText = title.length > 64 ? `${title.slice(0, 62)}…` : title
  for (let page = 3; page <= pages; page++) {
    doc.setPage(page)
    doc.setTextColor(...SOFT)
    setFont('normal', 7)
    drawText(headerText, PAGE_W / 2, 34, { align: 'center', charSpace: 0.5 })
    doc.setFillColor(...FAINT)
    doc.rect(PAGE_W / 2 - 150, 42, 300, 0.5, 'F')
    const number = page - 2
    doc.setFillColor(...ACCENT)
    doc.rect(PAGE_W / 2 - 7, PAGE_H - 38, 14, 1.2, 'F')
    doc.setTextColor(...SOFT)
    setFont('normal', 8.5)
    drawText(String(number), PAGE_W / 2, PAGE_H - 24, { align: 'center' })
  }

  return doc.output('blob')
}

/* --- comics (CBZ -> image PDF) ------------------------------------------- */

async function comicPdf(file: File): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = unzipSync(bytes)
  const names = Object.keys(entries)
    .filter((name) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  if (!names.length) throw new ExportError('empty')
  const W = 480
  let doc: JsPdf | null = null
  let pageW = 420
  let pageH = 620
  let page = 0
  for (const name of names) {
    const blob = new Blob([entries[name]])
    const bitmap = await createImageBitmap(blob).catch(() => null)
    if (!bitmap) continue
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close?.()
    const data = canvas.toDataURL('image/jpeg', 0.9)
    if (!doc) {
      const ratio = canvas.height / canvas.width
      pageW = W
      pageH = Math.round(W * ratio * 100) / 100
      doc = new jsPDF({ unit: 'pt', format: [pageW, pageH], compress: true })
      doc.setProperties({ title: file.name, creator: 'Open Reader' })
    } else {
      doc.addPage([pageW, pageH], pageH >= pageW ? 'portrait' : 'landscape')
    }
    const fit = Math.min(pageW / canvas.width, pageH / canvas.height)
    const dw = canvas.width * fit
    const dh = canvas.height * fit
    doc.setFillColor(255, 255, 255)
    doc.rect(0, 0, pageW, pageH, 'F')
    doc.addImage(data, 'JPEG', (pageW - dw) / 2, (pageH - dh) / 2, dw, dh, undefined, 'FAST')
    page += 1
  }
  if (!doc || page === 0) throw new ExportError('empty')
  return doc.output('blob')
}

/* --- public entry ---------------------------------------------------------- */

export interface ExportPdfOptions {
  file: File
  book: FoliateBook | null
  title: string
  author: string
  locale?: string
}

export async function exportBookPdf({
  file,
  book,
  title,
  author,
  locale = 'es',
}: ExportPdfOptions): Promise<{ blob: Blob; filename: string }> {
  const format = formatOf(file.name)
  const cleanTitle = title.trim() || 'Libro'
  const filename = `${slug(cleanTitle, 'libro')}.pdf`
  if (format === 'CBZ') {
    return { blob: await comicPdf(file), filename }
  }
  if (!book) throw new ExportError('failed')
  let chapters: Chapter[] = []
  try {
    chapters = await chaptersFromBook(book)
  } catch {
    throw new ExportError('failed')
  }
  if (!chapters.length) throw new ExportError('empty')
  if (!isExportableText(chapters)) throw new ExportError('unsupported')
  const fonts = await loadFonts()
  const blob = await renderTextPdf({
    chapters,
    title: cleanTitle,
    author: author.trim(),
    fonts,
    locale,
    source: format,
  })
  return { blob, filename }
}

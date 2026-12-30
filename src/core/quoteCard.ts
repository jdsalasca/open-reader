import { HIGHLIGHT_COLORS } from './reading'
import type { HighlightColor } from './types'

export interface QuoteCardOptions {
  text: string
  author: string
  title: string
  color: HighlightColor
}

const W = 1200
const H = 800
const PAPER = '#f6e7d0'
const SHEET = '#fffcf4'
const INK = '#33261c'
const SOFT = '#5a4433'
const MUTE = '#7e6451'
const RULE = '#ead3b4'

const wrap = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] => {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

/** Keeps the card inside its frame: extra lines never reach the footer. */
export function clampLines(lines: string[], maxLines: number): string[] {
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  const last = kept[kept.length - 1]
  const trimmed = last.replace(/\s+\S*$/, '')
  kept[kept.length - 1] = `${trimmed || last}…`
  return kept
}

/**
 * The shareable card: paper, one accent rule, the quote in the reading serif
 * and the book under it. Drawn on canvas so it can be downloaded as a PNG
 * without any image dependency.
 */
export async function drawQuoteCard(
  canvas: HTMLCanvasElement,
  options: QuoteCardOptions,
): Promise<void> {
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  try {
    await document.fonts.ready
    await Promise.all([
      document.fonts.load('italic 46px Literata'),
      document.fonts.load('600 21px "IBM Plex Sans"'),
      document.fonts.load('600 18px Fraunces'),
      document.fonts.load('24px Literata'),
    ])
  } catch {
    /* fall back to whatever is loaded */
  }

  // Warm lofi paper with soft peach / sky / lilac glows around the card.
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, W, H)
  const glow = (x: number, y: number, r: number, rgb: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(${rgb}, 0.62)`)
    g.addColorStop(0.65, `rgba(${rgb}, 0.22)`)
    g.addColorStop(1, `rgba(${rgb}, 0)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  glow(110, 70, 520, '255, 158, 105')
  glow(1110, 110, 480, '126, 178, 224')
  glow(1040, 760, 500, '214, 146, 186')
  glow(160, 760, 420, '252, 205, 110')

  // grain, so the card reads like paper and not like a screenshot
  ctx.save()
  ctx.globalAlpha = 0.035
  ctx.fillStyle = INK
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * W
    const y = Math.random() * H
    ctx.fillRect(x, y, 1.5, 1.5)
  }
  ctx.restore()

  // Soft ivory sheet card.
  ctx.save()
  ctx.shadowColor = 'rgba(122, 64, 34, 0.28)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 26
  ctx.fillStyle = SHEET
  ctx.beginPath()
  ctx.roundRect(44, 44, W - 88, H - 88, 40)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = RULE
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(44, 44, W - 88, H - 88, 40)
  ctx.stroke()

  const accent = HIGHLIGHT_COLORS[options.color]?.hex ?? HIGHLIGHT_COLORS.amber.hex

  const text = options.text.replace(/\s+/g, ' ').trim()
  let size = 46
  let lines: string[] = []
  const maxWidth = 840
  const maxLines = 8
  for (;;) {
    ctx.font = `italic ${size}px Literata, Georgia, serif`
    lines = wrap(ctx, text, maxWidth)
    if (lines.length <= maxLines || size <= 26) break
    size -= 4
  }
  lines = clampLines(lines, maxLines)

  const lineHeight = size * 1.42
  const block = lines.length * lineHeight
  const blockTop = 150 + Math.max(0, (390 - block) / 2)

  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.roundRect(110, blockTop - 14, 9, Math.min(390, block + 30), 5)
  ctx.fill()

  let y = blockTop + size * 0.85

  ctx.fillStyle = INK
  ctx.textBaseline = 'alphabetic'
  for (const line of lines) {
    ctx.fillText(line, 152, y)
    y += lineHeight
  }

  // Divider and attribution.
  ctx.fillStyle = RULE
  ctx.fillRect(110, 610, 140, 2)

  ctx.fillStyle = INK
  ctx.font = '600 21px "IBM Plex Sans", system-ui, sans-serif'
  ctx.fillText(options.author || 'Autor desconocido', 110, 656)

  ctx.fillStyle = SOFT
  ctx.font = 'italic 23px Literata, Georgia, serif'
  const title =
    options.title.length > 62 ? `${options.title.slice(0, 60)}…` : options.title
  ctx.fillText(title, 110, 694)

  // Wordmark and site, right aligned.
  ctx.textAlign = 'right'
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.arc(W - 110, 640, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = INK
  ctx.font = '600 19px Fraunces, Georgia, serif'
  ctx.fillText('Open Reader', W - 128, 647)
  ctx.fillStyle = MUTE
  ctx.font = '14px "IBM Plex Sans", system-ui, sans-serif'
  ctx.fillText('open-reader.eridu.top', W - 110, 675)
  ctx.textAlign = 'left'
}

export function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

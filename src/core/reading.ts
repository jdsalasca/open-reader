import type { HighlightColor, HighlightStyle, ReadingFont, Settings, ThemeMode } from './types'

export const HIGHLIGHT_COLORS: Record<HighlightColor, { hex: string; deep: string }> = {
  amber: { hex: '#efc14a', deep: '#8a6414' },
  rust: { hex: '#e0673c', deep: '#8a2f14' },
  sage: { hex: '#8aa96c', deep: '#3f5727' },
  sky: { hex: '#5f9fc4', deep: '#1f4e68' },
  iris: { hex: '#9285c9', deep: '#413a75' },
}

export const COLOR_KEYS = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]

/** Los post-it son papel de color, no un resaltado: tono propio y más vivo. */
export const STICKY_COLORS: Record<'yellow' | 'purple', string> = {
  yellow: '#f3d34a',
  purple: '#b58ce0',
}

export const STYLE_KEYS: HighlightStyle[] = ['highlight', 'underline', 'squiggly', 'strike']

/** Two-page spread: column gap as a percentage of the spread width. */
export const SPREAD_GAP = 6
const SPREAD_K = SPREAD_GAP / (100 - SPREAD_GAP)

/**
 * Inverse of the paginator's column math: with two columns and this gap, a
 * container of `2 * nominal` shows columns exactly `columnWidth` wide.
 */
export const spreadNominalWidth = (columnWidth: number) =>
  Math.round(columnWidth / (1 - 2 * SPREAD_K))

/** Max width of the sheet in two-page mode. */
export const spreadSheetWidth = (columnWidth: number) => spreadNominalWidth(columnWidth) * 2

const READING_THEME: Record<
  ThemeMode,
  { paper: string; ink: string; accent: string; blend: string; opacity: string }
> = {
  paper: {
    paper: '#fffcf4',
    ink: '#372a20',
    accent: '#b84a24',
    blend: 'multiply',
    opacity: '0.34',
  },
  industrial: {
    paper: '#221e2a',
    ink: '#e8dfd0',
    accent: '#e9a27c',
    blend: 'screen',
    opacity: '0.4',
  },
}

/**
 * Descanso is the default: low stroke contrast, so the text does not shimmer
 * in long sessions. Editorial is Literata (made for screens), Legible is
 * Atkinson Hyperlegible (distinct letterforms, tested for low vision).
 */
const READING_FONT: Record<ReadingFont, string> = {
  book: '',
  descanso: `font-family: 'Source Serif 4', Georgia, 'Times New Roman', serif !important;`,
  editorial: `font-family: 'Literata', Georgia, serif !important;`,
  legible: `font-family: 'Atkinson Hyperlegible', system-ui, -apple-system, sans-serif !important;`,
}

export function bookStyles(
  settings: Settings,
  theme: ThemeMode,
  fixedLayout = false,
): string {
  const t = READING_THEME[theme]
  // PDF and comic pages are white whatever the theme is: multiply keeps the
  // text readable under the mark.
  const blend = fixedLayout ? 'multiply' : t.blend
  const opacity = fixedLayout ? '0.3' : t.opacity
  return `
    :root {
      color-scheme: ${theme === 'paper' ? 'light' : 'dark'};
      --overlayer-highlight-opacity: ${opacity};
      --overlayer-highlight-blend-mode: ${blend};
    }
    html {
      font-size: ${settings.fontSize}% !important;
      background: ${t.paper} !important;
      color: ${t.ink} !important;
    }
    body {
      color: ${t.ink} !important;
      background: ${t.paper} !important;
      ${READING_FONT[settings.readingFont]}
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    p, li, blockquote, dd, dt, figcaption {
      line-height: ${settings.lineHeight} !important;
      -webkit-hyphens: ${settings.hyphens ? 'auto' : 'manual'};
      hyphens: ${settings.hyphens ? 'auto' : 'manual'};
    }
    ${
      settings.justify
        ? fixedLayout
          ? ''
          : `
    /* Smart justification: decided block by block in justify.ts */
    .or-justify { text-align: justify !important; text-align-last: start !important; }
    .or-ragged { text-align: start !important; text-align-last: start !important; }
    `
        : 'p, li, blockquote, dd, dt, figcaption { text-align: start !important; }'
    }
    a, a:visited { color: ${t.accent}; text-decoration-color: currentColor; }
    img, svg, video { max-width: 100% !important; height: auto !important; }
    ::selection { background: ${t.accent}44; }
    h1, h2, h3, h4 { color: ${t.ink}; }
    ${
      !fixedLayout && settings.flow === 'scrolled'
        ? 'body { padding-block: 18px 56px !important; }'
        : ''
    }
  `
}

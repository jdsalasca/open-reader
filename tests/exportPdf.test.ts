import { describe, expect, it } from 'vitest'
import {
  breakWords,
  blocksFromDocument,
  chaptersFromBook,
  ExportError,
  exportBookPdf,
  isExportableText,
  normalizeRuns,
  plainText,
  wordsOf,
  type Run,
} from '../src/core/exportPdf'

const docOf = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('blocksFromDocument', () => {
  it('extracts headings, paragraphs, quotes, lists and rules in order', () => {
    const doc = docOf(`<body>
      <h1>Capítulo <em>uno</em></h1>
      <p>Hola <b>mundo</b>.</p>
      <blockquote>Una cita</blockquote>
      <ul><li>primero</li><li>segundo<ul><li>anidado</li></ul></li></ul>
      <hr>
      <h3>Sección</h3>
      <p>Final.</p>
    </body>`)
    const blocks = blocksFromDocument(doc)
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'quote',
      'item',
      'item',
      'item',
      'break',
      'subheading',
      'paragraph',
    ])
    expect(plainText(blocks[0].runs)).toBe('Capítulo uno')
    expect(blocks[0].runs.map((r) => r.style)).toEqual(['bold', 'bolditalic'])
    expect(plainText(blocks[1].runs)).toBe('Hola mundo.')
  })

  it('skips scripts, styles, images and hidden nodes', () => {
    const doc = docOf(`<body>
      <style>.x{color:red}</style>
      <script>alert(1)</script>
      <p>Visible<span hidden>oculto</span> <span aria-hidden="true">no</span></p>
      <figure><img src="x.png"><figcaption>Pie</figcaption></figure>
    </body>`)
    const blocks = blocksFromDocument(doc)
    expect(blocks.map((b) => plainText(b.runs))).toEqual(['Visible', 'Pie'])
  })

  it('keeps punctuation glued to its styled word', () => {
    const doc = docOf('<body><p>Esto es <em>énfasis</em>, ¿sí? Y <b>muy</b> fuerte.</p></body>')
    const words = wordsOf(blocksFromDocument(doc)[0].runs)
    expect(words.map((w) => w.text)).toEqual(['Esto', 'es', 'énfasis,', '¿sí?', 'Y', 'muy', 'fuerte.'])
    expect(words[2].runs.map((r) => r.style)).toEqual(['italic', 'normal'])
    expect(words[2].runs.map((r) => r.text)).toEqual(['énfasis', ','])
  })
})

describe('normalizeRuns', () => {
  it('collapses whitespace, merges same styles and trims the edges', () => {
    const runs: Run[] = [
      { text: '  hola  ', style: 'normal' },
      { text: 'mundo', style: 'normal' },
      { text: ' gris ', style: 'italic' },
      { text: ' fin', style: 'normal' },
    ]
    expect(normalizeRuns(runs)).toEqual([
      { text: 'hola mundo', style: 'normal' },
      { text: ' gris ', style: 'italic' },
      { text: 'fin', style: 'normal' },
    ])
  })

  it('drops runs with no visible text', () => {
    expect(normalizeRuns([{ text: '   ', style: 'normal' }])).toEqual([])
  })
})

describe('chaptersFromBook', () => {
  it('pulls each section document and lifts its first heading as the chapter title', async () => {
    const book = {
      sections: [
        { id: 0, createDocument: async () => docOf('<body><h1>Uno</h1><p>Texto</p></body>') },
        { id: 1, createDocument: async () => docOf('<body><p>Sin título</p></body>') },
        { id: 2, createDocument: async () => docOf('<body><script>x</script></body>') },
        { id: 3 },
      ],
    }
    const chapters = await chaptersFromBook(book)
    expect(chapters).toHaveLength(2)
    expect(plainText(chapters[0].title!.runs)).toBe('Uno')
    expect(plainText(chapters[0].blocks[0].runs)).toBe('Texto')
    expect(chapters[1].title).toBeNull()
    expect(plainText(chapters[1].blocks[0].runs)).toBe('Sin título')
  })

  it('skips a section whose document fails to load', async () => {
    const book = {
      sections: [
        { id: 0, createDocument: async () => { throw new Error('boom') } },
        { id: 1, createDocument: async () => docOf('<body><p>Bien</p></body>') },
      ],
    }
    const chapters = await chaptersFromBook(book)
    expect(chapters).toHaveLength(1)
    expect(plainText(chapters[0].blocks[0].runs)).toBe('Bien')
  })
})

describe('isExportableText', () => {
  const chapter = (text: string) => [{ title: null, blocks: [{ kind: 'paragraph' as const, runs: [{ text, style: 'normal' as const }] }] }]

  it('accepts Latin scripts with accents and Spanish punctuation', () => {
    expect(isExportableText(chapter('¿Qué tal, señor Muñoz? ¡Bien! —dijo él. Ça va, über.'))).toBe(true)
  })

  it('rejects CJK, Arabic, Hebrew and emoji', () => {
    expect(isExportableText(chapter('你好世界'))).toBe(false)
    expect(isExportableText(chapter('مرحبا'))).toBe(false)
    expect(isExportableText(chapter('שלום'))).toBe(false)
    expect(isExportableText(chapter('hola 😀'))).toBe(false)
  })
})

describe('breakWords', () => {
  const word = (text: string, style: Run['style'] = 'normal') => ({ text, runs: [{ text, style }] })
  const measure = (w: { text: string }) => w.text.length * 10

  it('wraps by measured width and indents only the first line', () => {
    const words = ['uno', 'dos', 'tres', 'cuatro'].map((w) => word(w))
    const lines = breakWords(words, measure, 70, 10, 20)
    expect(lines.map((l) => l.words.map((w) => w.text))).toEqual([
      ['uno'],
      ['dos'],
      ['tres'],
      ['cuatro'],
    ])
    expect(lines.map((l) => l.indent)).toEqual([20, 0, 0, 0])
  })

  it('packs as many words as fit on each line', () => {
    const words = ['aa', 'bb', 'cc', 'dd', 'ee'].map((w) => word(w))
    const lines = breakWords(words, measure, 70, 10)
    expect(lines.map((l) => l.words.map((w) => w.text))).toEqual([
      ['aa', 'bb'],
      ['cc', 'dd'],
      ['ee'],
    ])
  })

  it('leaves an empty list empty', () => {
    expect(breakWords([], measure, 100, 10)).toEqual([])
  })
})

describe('exportBookPdf guards', () => {
  it('rejects an empty book with the empty code', async () => {
    const file = new File(['x'], 'vacio.epub')
    await expect(exportBookPdf({ file, book: { sections: [] }, title: 'Vacío', author: '' })).rejects.toMatchObject({ code: 'empty' })
  })

  it('rejects unsupported scripts before loading fonts', async () => {
    const book = { sections: [{ id: 0, createDocument: async () => docOf('<body><p>你好</p></body>') }] }
    const file = new File(['x'], 'chino.epub')
    await expect(exportBookPdf({ file, book, title: 'Chino', author: '' })).rejects.toBeInstanceOf(ExportError)
    await expect(exportBookPdf({ file, book, title: 'Chino', author: '' })).rejects.toMatchObject({
      code: 'unsupported',
    })
  })
})

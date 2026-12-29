import { describe, expect, it } from 'vitest'
import { normalizeToc } from '../src/core/toc'

describe('normalizeToc', () => {
  it('returns an empty list for missing or non-array input', () => {
    expect(normalizeToc(undefined)).toEqual([])
    expect(normalizeToc(null)).toEqual([])
    expect(normalizeToc({ label: 'x' } as never)).toEqual([])
  })

  it('cleans labels, keeps hrefs and walks subitems', () => {
    const toc = normalizeToc([
      {
        label: ' CHAPTER I. ',
        href: 'c1.xhtml',
        subitems: [{ label: 'Notas del autor', href: 's2.xhtml' }],
      },
      null as never,
      { label: undefined as never, href: undefined as never },
    ])
    expect(toc).toEqual([
      {
        label: 'Capítulo I',
        href: 'c1.xhtml',
        subitems: [{ label: 'Notas del autor', href: 's2.xhtml', subitems: [] }],
      },
      { label: 'Sin título', href: '', subitems: [] },
    ])
  })
})

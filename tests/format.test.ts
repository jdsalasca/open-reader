import { describe, expect, it } from 'vitest'
import { bytes, percent, slug } from '../src/core/format'

describe('format helpers', () => {
  it('turns a title into a safe file name', () => {
    expect(slug('El taller de papel')).toBe('el-taller-de-papel')
    expect(slug('¿¡…!?')).toBe('libro')
    expect(slug('', 'open-reader')).toBe('open-reader')
  })

  it('formats and clamps percentages', () => {
    expect(percent(0.734)).toBe('73 %')
    expect(percent(9)).toBe('100 %')
    expect(percent(-2)).toBe('0 %')
    expect(percent(Number.NaN)).toBe('0 %')
  })

  it('formats byte sizes', () => {
    expect(bytes(0)).toBe('0 B')
    expect(bytes(512)).toBe('512 B')
    expect(bytes(2048)).toBe('2 KB')
  })
})

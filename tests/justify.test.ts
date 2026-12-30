import { describe, expect, it } from 'vitest'
import { excessiveGap, MAX_EXTRA_GAP_EM } from '../src/core/justify'

describe('excessiveGap', () => {
  it('accepts natural and moderately stretched justified spaces', () => {
    expect(excessiveGap(4.5, 4.5, 16)).toBe(false)
    expect(excessiveGap(4.5 + 16 * 0.3, 4.5, 16)).toBe(false)
    const limit = 4.5 + 16 * MAX_EXTRA_GAP_EM
    expect(excessiveGap(limit - 0.01, 4.5, 16)).toBe(false)
  })

  it('rejects gaps stretched beyond the threshold', () => {
    const limit = 4.5 + 16 * MAX_EXTRA_GAP_EM
    expect(excessiveGap(limit + 0.5, 4.5, 16)).toBe(true)
    expect(excessiveGap(20, 5, 20)).toBe(true)
    expect(excessiveGap(4, 5, 16)).toBe(false)
  })

  it('keeps a floor for tiny fonts', () => {
    expect(excessiveGap(2.5, 1, 6)).toBe(false)
    expect(excessiveGap(4, 1, 6)).toBe(true)
  })
})

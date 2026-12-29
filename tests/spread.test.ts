import { describe, expect, it } from 'vitest'
import { SPREAD_GAP, spreadNominalWidth, spreadSheetWidth } from '../src/core/reading'

describe('spread geometry', () => {
  it('gives each of the two columns the requested width', () => {
    const k = SPREAD_GAP / (100 - SPREAD_GAP)
    for (const column of [440, 620, 900]) {
      const sheet = spreadSheetWidth(column)
      const rendered = sheet / 2 - k * sheet
      expect(Math.abs(rendered - column)).toBeLessThanOrEqual(1)
    }
  })

  it('doubles the nominal column for the sheet', () => {
    expect(spreadSheetWidth(620)).toBe(spreadNominalWidth(620) * 2)
  })
})

import { describe, expect, it } from 'vitest'
import { clampLines } from '../src/core/quoteCard'

describe('clampLines', () => {
  it('leaves text that fits untouched', () => {
    expect(clampLines(['uno', 'dos'], 2)).toEqual(['uno', 'dos'])
  })

  it('cuts the overflow and marks the last kept line', () => {
    const out = clampLines(['one two three', 'four five', 'six', 'seven'], 2)
    expect(out).toEqual(['one two three', 'four…'])
  })

  it('does not leave a dangling space before the ellipsis', () => {
    expect(clampLines(['uno', 'dos tres', 'cuatro'], 2)[1]).toBe('dos…')
  })
})

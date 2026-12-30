import { describe, expect, it } from 'vitest'
import { apiUrl } from '../src/core/shared'

describe('apiUrl', () => {
  it('keeps relative URLs in the browser and leaves absolute ones alone', () => {
    expect(apiUrl('/api/books', false)).toBe('/api/books')
    expect(apiUrl('https://example.com/x', true)).toBe('https://example.com/x')
  })

  it('points the desktop app at the shared shelf server', () => {
    expect(apiUrl('/api/books', true)).toBe('https://open-reader.eridu.top/api/books')
    expect(apiUrl('/api/books/abc', true)).toBe('https://open-reader.eridu.top/api/books/abc')
  })
})

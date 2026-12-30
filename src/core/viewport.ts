/** Phones (portrait and landscape). Tablets keep the roomier desktop layout. */
export const COMPACT_QUERY = '(max-width: 720px), (max-height: 480px)'

export function isCompactViewport(): boolean {
  if (typeof globalThis.matchMedia === 'function') return globalThis.matchMedia(COMPACT_QUERY).matches
  return typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth <= 720 : false
}

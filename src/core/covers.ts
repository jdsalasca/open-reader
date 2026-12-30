// Deterministic cover palettes: the same book always gets the same colours,
// on the shelf and in the PDF export.
export const COVER_PALETTE = [
  { bg: '#5f7a6a', ink: '#f6efdf' },
  { bg: '#a65f4e', ink: '#fbf1e4' },
  { bg: '#5c6b8a', ink: '#f3eee0' },
  { bg: '#a98a5a', ink: '#fdf6e6' },
  { bg: '#7c5d7a', ink: '#f8eff0' },
  { bg: '#4f7a80', ink: '#f1f3e9' },
  { bg: '#5a5560', ink: '#f1e9dd' },
]

export function coverOf(title: string) {
  let hash = 0
  for (const char of title) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0
  return COVER_PALETTE[hash % COVER_PALETTE.length]
}

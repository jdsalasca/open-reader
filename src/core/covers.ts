// Deterministic cover palettes: the same book always gets the same colours,
// on the shelf and in the PDF export.
export const COVER_PALETTE = [
  { bg: '#b05a45', ink: '#fff4e8' },
  { bg: '#5c6b8a', ink: '#f4efe2' },
  { bg: '#b98a4e', ink: '#fff8ea' },
  { bg: '#7c5d7a', ink: '#f9eff2' },
  { bg: '#5a5560', ink: '#f1e9dd' },
  { bg: '#a4627a', ink: '#fff2f5' },
  { bg: '#6a6192', ink: '#f4f0fb' },
]

export function coverOf(title: string) {
  let hash = 0
  for (const char of title) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0
  return COVER_PALETTE[hash % COVER_PALETTE.length]
}

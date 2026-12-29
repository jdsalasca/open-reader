import type { CSSProperties } from 'react'

// Deterministic shelf covers: the same book always gets the same cover, in
// both themes. Decorative only — the title and author are also in the card.
const COVERS = [
  { bg: '#2f4a3f', ink: '#f4ecd8' },
  { bg: '#8a3a20', ink: '#f9eedc' },
  { bg: '#2f3f63', ink: '#f1ead9' },
  { bg: '#7a5a18', ink: '#fbf2d9' },
  { bg: '#5a2f47', ink: '#f7e9df' },
  { bg: '#2e4a52', ink: '#eff0e4' },
  { bg: '#3d3a36', ink: '#f1e9d6' },
]

function coverOf(title: string) {
  let hash = 0
  for (const char of title) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0
  return COVERS[hash % COVERS.length]
}

export default function BookCover({
  title,
  author,
  small = false,
}: {
  title: string
  author: string
  small?: boolean
}) {
  const name = title || 'Sin título'
  const cover = coverOf(name)
  const style = { '--cover-bg': cover.bg, '--cover-ink': cover.ink } as CSSProperties

  return (
    <span className={`cover${small ? ' cover--sm' : ''}`} style={style} aria-hidden="true">
      <span className="cover__title">{name}</span>
      {author ? <span className="cover__author">{author}</span> : null}
    </span>
  )
}
